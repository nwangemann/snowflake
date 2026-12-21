// The stage: the one object that owns three.js. It draws the paper (every layer
// of the folded stack), its shadow and the lights on a transparent WebGL canvas
// over the backdrop, and renders on demand: nothing is drawn until something
// calls `invalidate()`, and then exactly one frame.
//
// World coordinates are the view's (see view.ts): the paper group is turned by
// the frame's angle so the wedge points down the screen, and the camera looks
// straight down −z from above the view's centre. While cutting, the camera
// follows the view; while the paper unfolds it follows the reveal's path
// (reveal.ts), which keeps all of the opening paper in frame. The paper group
// sits in a flake group that rises and turns about the sheet's centre.

import {
  Color,
  DataTexture,
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  NoToneMapping,
  PerspectiveCamera,
  PlaneGeometry,
  RGBAFormat,
  SRGBColorSpace,
  Scene,
  WebGLRenderer,
} from 'three';
import type { Region } from '../core/paper.ts';
import type { FoldPlan } from '../core/symmetry.ts';
import { colors } from '../design/tokens.ts';
import {
  CAMERA_CLIP,
  CAMERA_FOV_DEG,
  LIGHTS,
  MAX_PIXEL_RATIO,
  SHADOW,
  THICKNESS,
} from './layout.ts';
import { PaperMesh } from './paperMesh.ts';
import {
  revealCamera,
  revealPath,
  revealPose,
  unfoldThetas,
  type RevealKind,
  type RevealPath,
} from './reveal.ts';
import { cameraDistance, fitView, type View, type ViewFrame } from './view.ts';

/** A radial gradient in alpha: opaque out to SHADOW.core of the radius, then easing to clear at the edge. */
function shadowTexture(): DataTexture {
  const size = SHADOW.textureSize;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const r = Math.hypot((x + 0.5) / size - 0.5, (y + 0.5) / size - 0.5) * 2;
      const t = Math.min(1, Math.max(0, (1 - r) / (1 - SHADOW.core)));
      data[(y * size + x) * 4 + 3] = Math.round(255 * t * t * (3 - 2 * t));
    }
  }
  const texture = new DataTexture(data, size, size, RGBAFormat);
  texture.needsUpdate = true;
  return texture;
}

export class Stage {
  /** Frames drawn since the stage was made: idle should leave it still. */
  framesDrawn = 0;

  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(CAMERA_FOV_DEG, 1, 0.1, 10);
  private readonly paperGroup = new Group();
  /** Holds the paper group; rises and turns about the sheet's centre in the reveal. */
  private readonly flakeGroup = new Group();
  private readonly paperMesh = new PaperMesh();
  private readonly shadowMap = shadowTexture();
  private readonly shadow: Mesh<PlaneGeometry, MeshBasicMaterial>;
  private readonly rim: DirectionalLight;
  private plan: FoldPlan | null = null;
  private thetas: number[] = [];
  private unfold = 0;
  private frame: ViewFrame | null = null;
  private view: View | null = null;
  /** Which camera is in charge: the cutting view, or the reveal's path. */
  private cameraMode: 'view' | 'reveal' = 'view';
  /** The reveal's camera path for this plan and screen; made when first needed. */
  private path: RevealPath | null = null;
  private width = 1;
  private height = 1;
  private request = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.renderer = new WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true,
      premultipliedAlpha: true,
    });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.toneMapping = NoToneMapping;
    this.renderer.outputColorSpace = SRGBColorSpace;

    const { hemisphere, key, rim } = LIGHTS;
    const hemisphereLight = new HemisphereLight(
      new Color(hemisphere.sky),
      new Color(hemisphere.ground),
      hemisphere.intensity,
    );
    hemisphereLight.position.set(...hemisphere.position);
    this.scene.add(hemisphereLight);
    const keyLight = new DirectionalLight(new Color(key.color), key.intensity);
    keyLight.position.set(...key.position);
    this.rim = new DirectionalLight(new Color(colors.iceBlue), rim.intensity);
    this.rim.position.set(...rim.position);
    this.scene.add(keyLight, this.rim);

    this.shadow = new Mesh(
      new PlaneGeometry(1, 1),
      new MeshBasicMaterial({
        color: 0x000000,
        map: this.shadowMap,
        transparent: true,
        opacity: SHADOW.alpha,
        depthWrite: false,
      }),
    );
    this.shadow.renderOrder = -1;
    this.shadow.visible = false;
    this.scene.add(this.shadow);

    this.paperGroup.add(this.paperMesh.faces, this.paperMesh.walls);
    this.paperGroup.visible = false;
    this.flakeGroup.add(this.paperGroup);
    this.scene.add(this.flakeGroup);

    this.resize();
  }

  /** Follows the canvas's CSS size and the device pixel ratio; the view returns home. */
  resize(): void {
    this.width = Math.max(1, this.canvas.clientWidth);
    this.height = Math.max(1, this.canvas.clientHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO));
    this.renderer.setSize(this.width, this.height, false);
    this.camera.aspect = this.width / this.height;
    this.refit();
    this.invalidate();
  }

  /** Shows a new paper for a fold plan, folded. A new order fits the view afresh. */
  setPaper(region: Region, plan: FoldPlan): void {
    const newPlan = this.plan?.n !== plan.n;
    this.plan = plan;
    this.paperMesh.setPaper(region, plan);
    if (newPlan) {
      this.unfold = 0;
      this.thetas = unfoldThetas(plan, 0);
      this.paperMesh.setFold(plan, this.thetas);
      this.flakeGroup.position.set(0, 0, 0);
      this.flakeGroup.rotation.set(0, 0, 0);
      this.cameraMode = 'view';
      this.refit();
    }
    this.paperGroup.visible = true;
    this.shadow.visible = true;
    this.invalidate();
  }

  /**
   * Opens the stack to unfold progress p: 0 folded, 1 flat. The folds open one at
   * a time, the last made first, and the camera follows the reveal's path so all
   * of the opening paper stays in frame (see reveal.ts). `setView` hands the
   * camera back to the cutting view.
   */
  setUnfold(p: number): void {
    if (!this.plan) return;
    this.unfold = Math.min(1, Math.max(0, p));
    this.thetas = unfoldThetas(this.plan, this.unfold);
    this.paperMesh.setFold(this.plan, this.thetas);
    this.cameraMode = 'reveal';
    this.placeRevealCamera();
    this.invalidate();
  }

  /**
   * Shows the reveal at t seconds from the tap: the unfold, then the flat flake
   * rising toward the camera and turning about the screen's vertical axis to end
   * face-on (see reveal.ts).
   */
  setReveal(kind: RevealKind, t: number): void {
    const pose = revealPose(kind, t);
    this.flakeGroup.position.z = pose.lift;
    this.flakeGroup.rotation.set(0, pose.yaw, 0);
    this.setUnfold(pose.p);
  }

  /** Turns the flake about the screen's vertical (yaw) and horizontal (pitch) axes, in radians. */
  setTurn(yaw: number, pitch: number): void {
    this.flakeGroup.rotation.set(pitch, yaw, 0);
    this.invalidate();
  }

  /** The current unfold progress, 0 folded to 1 flat. */
  getUnfold(): number {
    return this.unfold;
  }

  /** Moves the camera to a view (world coordinates, see view.ts). */
  setView(view: View): void {
    this.view = { ...view };
    this.cameraMode = 'view';
    this.placeCamera();
    this.invalidate();
  }

  /** The current frame (screen size and fit), for the overlay and tools; null before a paper. */
  getFrame(): ViewFrame | null {
    return this.frame;
  }

  /** The current view; null before a paper. */
  getView(): View | null {
    return this.view ? { ...this.view } : null;
  }

  /** Asks for one frame to be drawn at the next animation frame. */
  invalidate(): void {
    if (this.request === 0) this.request = requestAnimationFrame(this.draw);
  }

  dispose(): void {
    if (this.request !== 0) cancelAnimationFrame(this.request);
    this.request = 0;
    this.paperMesh.dispose();
    this.shadow.geometry.dispose();
    this.shadow.material.dispose();
    this.shadowMap.dispose();
    this.renderer.dispose();
  }

  private readonly draw = (): void => {
    this.request = 0;
    this.renderer.render(this.scene, this.camera);
    this.framesDrawn += 1;
  };

  /** Recomputes the frame for the screen and the plan, and sends the view home. */
  private refit(): void {
    if (!this.plan) return;
    const { frame, view } = fitView(this.plan, this.width, this.height);
    this.frame = frame;
    this.view = view;
    this.path = null;
    this.paperGroup.rotation.z = frame.angle;
    const { bounds } = frame;
    const grow = 1 + SHADOW.margin;
    this.shadow.scale.set(
      (bounds.maxX - bounds.minX) * grow,
      (bounds.maxY - bounds.minY) * grow,
      1,
    );
    this.shadow.position.set(
      (bounds.minX + bounds.maxX) / 2 + SHADOW.offset[0],
      (bounds.minY + bounds.maxY) / 2 + SHADOW.offset[1],
      -SHADOW.depth * THICKNESS,
    );
    if (this.cameraMode === 'reveal') this.placeRevealCamera();
    else this.placeCamera();
  }

  private placeCamera(): void {
    if (!this.frame || !this.view) return;
    this.aim(this.view.cx, this.view.cy, cameraDistance(this.frame, this.view));
  }

  private placeRevealCamera(): void {
    if (!this.plan) return;
    this.path ??= revealPath(this.plan, this.width / this.height);
    const { cx, cy, distance } = revealCamera(this.plan, this.path, this.thetas, this.unfold);
    this.aim(cx, cy, distance);
  }

  /** Puts the camera at height d above (cx, cy), looking straight down. */
  private aim(cx: number, cy: number, d: number): void {
    this.camera.position.set(cx, cy, d);
    this.camera.near = d * CAMERA_CLIP.near;
    this.camera.far = d * CAMERA_CLIP.far;
    this.camera.updateProjectionMatrix();
  }
}
