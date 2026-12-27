// The stage: the one object that owns three.js. It draws the paper (every layer
// of the folded stack), its shadow and the lights on a transparent WebGL canvas
// over the backdrop, and renders on demand: nothing is drawn until something
// calls `invalidate()`, and then exactly one frame.
//
// World coordinates are the view's (see view.ts): the paper group is turned by
// the frame's angle so the wedge points down the screen, and the camera looks
// straight down −z from above the view's center. While cutting, the camera
// follows the view; while the paper unfolds it follows the reveal's path
// (reveal.ts), which keeps all of the opening paper in frame. The paper group
// sits in a flake group that rises and turns about the sheet's center. As the
// paper opens, the paper group turns from the cutting angle to OPEN_SPIN (edge A
// straight up), and the shadow turns with it.
//
// `playReveal` and `foldBack` run on the same loop: while one plays, each
// drawn frame steps it by the frame's time and asks for the next frame; when
// it ends the loop stops and its promise resolves. Both ease the camera
// between the cutting view and the reveal's path, so neither starts or ends
// with a jump: the path starts at the cutting view's home framing, and is
// planned when the paper's order or the screen changes, not at the tap. Each reads its timeline (`revealFrame`, `foldBackFrame`), applies
// the channels the stage owns, and publishes every frame and each cue it passes
// to `onReveal` listeners, so the rest of the app follows the same clock.
// `finishReveal` jumps a playing one to its end. When the reveal passes its `burst` cue the
// snow burst (burst.ts) leaves from behind the flake and runs on its own clock.
//
// The twin (`setTwin`) is a second, ice-blue copy of the open flake a little behind the first,
// turned by the wedge's angle. It is the same geometry drawn again, in the paper group, so it
// turns and rises with the flake; it shows only while the flake lies fully open. The two sheets
// are flat and parallel, so which is in front depends only on the side the camera is on: they
// are drawn in that order, the nearer one last over a cleared depth buffer (`orderSheets`), and
// the depth test never has to tell them apart.

import { FrameStats } from './frameStats.ts';
import {
  Color,
  CustomBlending,
  DataTexture,
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  NoToneMapping,
  OneFactor,
  OneMinusSrcAlphaFactor,
  PerspectiveCamera,
  PlaneGeometry,
  RGBAFormat,
  SRGBColorSpace,
  SrcAlphaFactor,
  Scene,
  WebGLRenderer,
} from 'three';
import { toRings, type Region } from '../core/paper.ts';
import type { FoldPlan } from '../core/symmetry.ts';
import { colors } from '../design/tokens.ts';
import {
  CAMERA_CLIP,
  CAMERA_FOV_DEG,
  FOLD_BACK_TIMING,
  LIGHTS,
  MAX_PIXEL_RATIO,
  PRESENT,
  TROUBLE,
  REVEAL_FADE,
  REVEAL_LOOK,
  SHADOW,
  SNAPSHOT,
  THICKNESS,
  TWIN,
} from './layout.ts';
import { Burst } from './burst.ts';
import { fadeFrom } from './crossfade.ts';
import { MARKS, markOnce } from '../marks.ts';
import { PaperMesh } from './paperMesh.ts';
import { PresentPose } from './present.ts';
import { Scraps } from './scraps.ts';
import {
  foldBackCamera,
  foldBackFrame,
  foldBackPath,
  restingFoldBackFrame,
  restingRevealFrame,
  revealCamera,
  revealCues,
  revealEnd,
  revealFrame,
  revealPath,
  revealSpin,
  unfoldThetas,
  type RevealCamera,
  type FoldBackFrame,
  type FoldBackFrameEvent,
  type FoldBackStart,
  type RevealCueEvent,
  type RevealEvent,
  type RevealFrame,
  type RevealFrameEvent,
  type RevealKind,
  type RevealLook,
  type RevealPath,
  type RevealStart,
} from './reveal.ts';
import {
  barInsets,
  isHome,
  cameraDistance,
  fitView,
  NO_INSETS,
  openArea,
  openShift,
  type Area,
  type Insets,
  type View,
  type ViewFrame,
} from './view.ts';

/** Turns a point about the origin by `angle` radians. */
function turned(x: number, y: number, angle: number): [number, number] {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return [c * x - s * y, s * x + c * y];
}

/**
 * One running animation: stepped at t seconds from its first frame; returns true when done,
 * which it is from `duration` on.
 */
interface Animation {
  timeline: 'reveal' | 'foldBack';
  start: number;
  duration: number;
  step: (t: number) => boolean;
  resolve: () => void;
}

const lerp = (a: number, b: number, f: number): number => a + (b - a) * f;

/** The twin's paper: `iceBlue` mixed TWIN.mix into `paper`, channel by channel as displayed. */
function twinColour(): Color {
  const paper = new Color(colors.paper).getRGB({ r: 0, g: 0, b: 0 }, SRGBColorSpace);
  const ice = new Color(colors.iceBlue).getRGB({ r: 0, g: 0, b: 0 }, SRGBColorSpace);
  return new Color().setRGB(
    lerp(paper.r, ice.r, TWIN.mix),
    lerp(paper.g, ice.g, TWIN.mix),
    lerp(paper.b, ice.b, TWIN.mix),
    SRGBColorSpace,
  );
}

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

/** What `Stage.onPose` publishes: the open flake's yaw and the backdrop's channels. */
export interface StagePose {
  yaw: number;
  backdropBlend: number;
  lampRadius: number;
}

/** Why nothing can be drawn: the WebGL context is gone, or every frame throws. */
export type Trouble = 'lost' | 'broken';

export class Stage {
  /** Frames drawn since the stage was made: idle should leave it still. */
  framesDrawn = 0;
  /** Each frame's time, work and draw calls, for the `?perf` readout. */
  readonly stats = new FrameStats();

  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(CAMERA_FOV_DEG, 1, 0.1, 10);
  private readonly paperGroup = new Group();
  /** Holds the paper group; rises and turns about the sheet's center in the reveal. */
  private readonly flakeGroup = new Group();
  private readonly paperMesh = new PaperMesh();
  /** The twin: the paper's geometry drawn again in its own color, behind the flake. */
  private readonly twinMesh = new PaperMesh(twinColour());
  private readonly twinGroup = new Group();
  /** Whether the twin is asked for; it is drawn only while the flake lies fully open. */
  private twin = false;
  private readonly scraps = new Scraps();
  private readonly burst = new Burst();
  private readonly reducedMotion: () => boolean;
  private readonly onTrouble: (trouble: Trouble | null) => void;
  /** Frames in a row that threw. */
  private failedFrames = 0;
  private lostTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly shadowMap = shadowTexture();
  private readonly shadow: Mesh<PlaneGeometry, MeshBasicMaterial>;
  private readonly rim: DirectionalLight;
  private readonly key: DirectionalLight;
  private plan: FoldPlan | null = null;
  /** How far the paper reaches from the sheet's center, in paper units (the burst starts inside it). */
  private reach = 1;
  private thetas: number[] = [];
  private unfold = 0;
  private frame: ViewFrame | null = null;
  private view: View | null = null;
  /** Which camera is in charge: the cutting view, or the reveal's path. */
  private cameraMode: 'view' | 'reveal' = 'view';
  /**
   * The reveal's camera path for this plan and screen: planned soon after the order or the
   * screen changes (`pathTimer`), or when first needed if that comes sooner.
   */
  private path: RevealPath | null = null;
  private pathTimer: ReturnType<typeof setTimeout> | undefined;
  private width = 1;
  private height = 1;
  /** The device's safe areas (notches, rounded corners, the home indicator), in CSS pixels. */
  private safe: Insets = NO_INSETS;
  /** What the options take over the bars' own room, in CSS pixels (see `setRoom`). */
  private room = 0;
  /** The card's box while the flake is open, in CSS pixels; the open flake is framed clear of it. */
  private card: Area | null = null;
  /**
   * How far the reveal's framing has moved into the open area (`openArea`): 0 is the whole
   * canvas, as the cutting view; 1 is clear of the card. Follows the reveal's `centred`.
   */
  private shift = 0;
  /** Where `shift` 1 takes the picture: kept, so the render loop allocates nothing. */
  private open = { scale: 1, x: 0, y: 0 };
  private request = 0;
  /** The last frame drawn (its timestamp), and whether scraps or the burst asked for more. */
  private lastDraw = Number.NEGATIVE_INFINITY;
  private busy = false;
  /** The Present zoom: the camera sits at the fitted distance divided by this. */
  private zoom = 1;
  /** The reveal or fold-back playing, if any. */
  private animation: Animation | null = null;
  /** True while an animation steps inside a frame: its changes need no extra frame. */
  private stepping = false;
  /** True while `finishReveal` jumps an animation to its end. */
  private finishing = false;
  /** The reveal last played (or playing): a later one keeps its camera's breath wider. */
  private revealKind: RevealKind = 'first';
  /** While a skip jumps the reveal to its end, the cross-fade it is shown with, in ms. */
  private jumpFade = 0;
  private readonly viewListeners = new Set<() => void>();
  /** The open flake's pose while it is looked at; null unless `beginPresent` is on. */
  private present: PresentPose | null = null;
  private idleTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly revealListeners = new Set<(event: RevealEvent) => void>();
  private readonly poseListeners = new Set<(pose: StagePose) => void>();
  /** The backdrop's blend as last applied (the reveal's and the fold-back's channel). */
  private blend = 0;
  /** The lamp pool's radius as last applied, a multiple of its resting radius. */
  private lamp: number = REVEAL_LOOK.lampRadius;
  private readonly poseOut: StagePose = { yaw: 0, backdropBlend: 0, lampRadius: 1 };
  /** Kept and filled in place while playing, so the render loop allocates nothing. */
  private readonly revealOut: RevealFrame = restingRevealFrame();
  private readonly foldBackOut: FoldBackFrame = restingFoldBackFrame();

  /**
   * `reducedMotion` says whether motion should be kept to a minimum (no snow burst). `onTrouble`
   * hears that nothing can be drawn, and `null` when a lost context is back after that.
   */
  constructor(
    canvas: HTMLCanvasElement,
    options: { reducedMotion?: () => boolean; onTrouble?: (trouble: Trouble | null) => void } = {},
  ) {
    this.canvas = canvas;
    this.onTrouble = options.onTrouble ?? (() => {});
    this.reducedMotion = options.reducedMotion ?? (() => false);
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
    this.key = new DirectionalLight(new Color(key.color), key.intensity);
    this.key.position.set(...key.position);
    this.rim = new DirectionalLight(new Color(colors.iceBlue), rim.intensity);
    this.rim.position.set(...rim.position);
    this.scene.add(this.key, this.rim);

    // The shadow lies on the table under everything: drawn first, blended, with no depth test,
    // so the paper always covers it, even where a turning flake dips below the table's plane.
    // (A transparent material would be drawn after the paper and darken whatever dips below.)
    this.shadow = new Mesh(
      new PlaneGeometry(1, 1),
      new MeshBasicMaterial({
        color: 0x000000,
        map: this.shadowMap,
        transparent: false,
        blending: CustomBlending,
        blendSrc: SrcAlphaFactor,
        blendDst: OneMinusSrcAlphaFactor,
        blendSrcAlpha: OneFactor,
        blendDstAlpha: OneMinusSrcAlphaFactor,
        opacity: SHADOW.alpha,
        depthTest: false,
        depthWrite: false,
      }),
    );
    this.shadow.renderOrder = -1;
    this.shadow.visible = false;
    this.scene.add(this.shadow);

    this.paperGroup.add(this.paperMesh.faces, this.paperMesh.walls);
    this.twinGroup.add(this.twinMesh.faces, this.twinMesh.walls);
    this.twinGroup.position.z = -TWIN.behind;
    this.twinGroup.scale.setScalar(TWIN.scale);
    this.twinGroup.visible = false;
    this.paperGroup.add(this.twinGroup);
    this.paperGroup.visible = false;
    this.flakeGroup.add(this.paperGroup);
    this.flakeGroup.add(this.scraps.group);
    // The burst rises and turns with the flake, so it stays behind the paper's plane.
    this.flakeGroup.add(this.burst.points);
    this.scene.add(this.flakeGroup);

    document.addEventListener('visibilitychange', this.onVisibility);
    // three.js keeps the scene through a lost context; once it is back, draw it again.
    canvas.addEventListener('webglcontextlost', this.onLost);
    canvas.addEventListener('webglcontextrestored', this.onRestored);
    this.resize();
    // Build every shader now, off the first cut's frame: the falling pieces' shader took a
    // frame of several hundred milliseconds on a slow phone when it was first needed.
    void this.renderer.compileAsync(this.scene, this.camera).catch(() => {});
    markOnce(MARKS.stage);
  }

  private readonly onRestored = (): void => {
    clearTimeout(this.lostTimer);
    this.onTrouble(null);
    this.invalidate();
  };

  /** A phone may take the context of a page out of view, and gives it back when it is shown. */
  private readonly onLost = (): void => {
    clearTimeout(this.lostTimer);
    if (document.hidden) return;
    this.lostTimer = setTimeout(() => {
      if (!document.hidden) this.onTrouble('lost');
    }, TROUBLE.lostMs);
  };

  /**
   * The device's safe areas, in CSS pixels: the cutting view fits the wedge inside them, as
   * the bars do, and the open flake is framed inside them. The view returns home.
   */
  setInsets(safe: Insets): void {
    if (
      safe.top === this.safe.top &&
      safe.right === this.safe.right &&
      safe.bottom === this.safe.bottom &&
      safe.left === this.safe.left
    )
      return;
    this.safe = { ...safe };
    this.placeOpen();
    this.refit();
    this.invalidate();
  }

  /**
   * Room the options take over the bars' own, in CSS pixels at the bottom: the paper at rest is
   * fitted above it. A view the visitor has zoomed or moved stays where it is.
   */
  setRoom(room: number): void {
    if (room === this.room) return;
    const { frame, view } = this;
    const kept = frame && view && !isHome(frame, view) ? view : null;
    this.room = room;
    this.refit();
    if (kept) this.setView(kept);
    this.invalidate();
  }

  /**
   * The card's box (CSS pixels from the canvas's top-left), or null for none: the reveal ends
   * with the open flake framed in the larger area the card leaves free (see `openArea`).
   */
  setCard(card: Area | null): void {
    const same =
      card === this.card ||
      (card !== null &&
        this.card !== null &&
        card.x === this.card.x &&
        card.y === this.card.y &&
        card.width === this.card.width &&
        card.height === this.card.height);
    if (same) return;
    this.card = card ? { ...card } : null;
    this.placeOpen();
    if (this.cameraMode === 'reveal' && !this.animation) {
      this.placeRevealCamera();
      this.invalidate();
    }
  }

  /** Where the open flake's center sits on screen when the reveal ends, in CSS pixels. */
  openCentre(): { x: number; y: number } {
    return { x: this.open.x, y: this.open.y };
  }

  /** Recomputes where the open flake is framed, after a resize, new safe areas or a new card. */
  private placeOpen(): void {
    const area = openArea(this.width, this.height, this.safe, this.card);
    this.open = openShift(this.width, this.height, area);
  }

  /** Fits the wedge to the screen less the bars and the safe areas. */
  private fit(plan: FoldPlan): ReturnType<typeof fitView> {
    const bars = barInsets(this.width, this.height, this.safe);
    return fitView(plan, this.width, this.height, { ...bars, bottom: bars.bottom + this.room });
  }

  /** The idle turn draws nothing while the page is hidden, and carries on when it is shown. */
  private readonly onVisibility = (): void => {
    if (!document.hidden && this.present?.moving) this.invalidate();
    if (this.renderer.getContext().isContextLost()) this.onLost();
  };

  /** Follows the canvas's CSS size and the device pixel ratio; the view returns home. */
  resize(): void {
    this.width = Math.max(1, this.canvas.clientWidth);
    this.height = Math.max(1, this.canvas.clientHeight);
    const pixelRatio = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO);
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(this.width, this.height, false);
    this.paperMesh.setScreen(this.width * pixelRatio, this.height * pixelRatio, pixelRatio);
    this.twinMesh.setScreen(this.width * pixelRatio, this.height * pixelRatio, pixelRatio);
    this.burst.setScreen(this.height * pixelRatio);
    this.camera.aspect = this.width / this.height;
    this.placeOpen();
    this.refit();
    this.invalidate();
  }

  /**
   * Cross-fades from what is on the canvas now to whatever is drawn next: a copy of the
   * current frame is laid over the canvas and fades out over `ms`, then goes. Call it just
   * before `setPaper` for a new order.
   */
  crossfade(ms: number): void {
    if (!this.canvas.parentElement) return;
    this.render();
    fadeFrom(this.canvas, ms);
  }

  /**
   * Draws the open flake alone, face-on, into a new 2D canvas of `width` × `height` pixels on a
   * clear ground, and returns it (null before a paper). The flake is posed as the reveal leaves
   * it, whatever is happening on screen: flat, upright (an arm straight up), yaw and pitch 0,
   * lifted as in Present, at its resting scale, with the look the reveal ends on, centered and
   * sized by `fill` (its reach as a share of half the shorter side); the Present zoom, the framing clear of the card, the falling pieces and
   * the snow burst play no part. The twin is drawn behind it only when `twin` says so, whatever
   * the screen shows, and reaches a little past `fill`. Null too while the WebGL context is
   * lost, when nothing can be drawn. The stage's own canvas is resized to the picture for one
   * render, so the picture has the canvas's own antialiasing, and copied out in the same task;
   * then the canvas's size, pixel ratio, camera and pose are put back and the screen's frame is
   * drawn again, all before the browser shows anything.
   */
  snapshot(
    width: number,
    height: number,
    fill: number = SNAPSHOT.fill,
    twin = false,
  ): HTMLCanvasElement | null {
    const plan = this.plan;
    if (!plan || width < 1 || height < 1) return null;
    if (this.renderer.getContext().isContextLost()) return null;
    const out = document.createElement('canvas');
    out.width = width;
    out.height = height;
    const ctx = out.getContext('2d');
    if (!ctx) return null;

    // What is put back afterward.
    const flake = this.flakeGroup;
    const saved = {
      rotation: flake.rotation.clone(),
      position: flake.position.clone(),
      scale: flake.scale.clone(),
      spin: this.paperGroup.rotation.z,
      camera: this.camera.position.clone(),
      aspect: this.camera.aspect,
      shift: this.shift,
      burst: this.burst.points.visible,
      scraps: this.scraps.group.visible,
      twin: this.twinGroup.visible,
      rim: this.rim.intensity,
      key: this.key.intensity,
      shadow: this.shadow.material.opacity,
      pixelRatio: this.renderer.getPixelRatio(),
    };

    // The pose and the look the reveal ends on.
    const rest = revealFrame(
      this.revealKind,
      plan,
      revealEnd(this.revealKind),
      restingRevealFrame(),
    );
    this.paperMesh.setFold(plan, unfoldThetas(plan, 1));
    this.turnPaper(revealSpin(plan, 1));
    flake.rotation.set(0, 0, 0);
    flake.scale.setScalar(rest.scale);
    flake.position.set(0, 0, rest.lift);
    this.rim.intensity = rest.rim;
    this.key.intensity = rest.key;
    this.shadow.material.opacity = SHADOW.alpha * rest.shadow;
    this.burst.points.visible = false;
    this.scraps.group.visible = false;
    if (twin) this.placeTwin(plan);
    this.twinGroup.visible = twin;

    // A camera straight above the sheet's center, far enough that the flake's reach is
    // `fill` of half the shorter side.
    const aspect = width / height;
    const tan = Math.tan(((CAMERA_FOV_DEG / 2) * Math.PI) / 180);
    const distance = (this.reach * rest.scale) / (fill * tan * Math.min(1, aspect));
    this.camera.aspect = aspect;
    this.shift = 0;
    this.aim(0, 0, rest.lift + distance);
    this.camera.updateProjectionMatrix();

    const ratio = Math.min(width, height) / SNAPSHOT.shortCss;
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(width, height, false);
    this.paperMesh.setScreen(width, height, ratio);
    this.twinMesh.setScreen(width, height, ratio);
    this.render();
    ctx.drawImage(this.canvas, 0, 0, width, height);

    // Back to the screen, in the same task.
    flake.rotation.copy(saved.rotation);
    flake.position.copy(saved.position);
    flake.scale.copy(saved.scale);
    this.paperMesh.setFold(plan, this.thetas);
    this.turnPaper(saved.spin);
    this.rim.intensity = saved.rim;
    this.key.intensity = saved.key;
    this.shadow.material.opacity = saved.shadow;
    this.burst.points.visible = saved.burst;
    this.scraps.group.visible = saved.scraps;
    this.twinGroup.visible = saved.twin;
    this.renderer.setPixelRatio(saved.pixelRatio);
    this.renderer.setSize(this.width, this.height, false);
    for (const mesh of [this.paperMesh, this.twinMesh])
      mesh.setScreen(
        this.width * saved.pixelRatio,
        this.height * saved.pixelRatio,
        saved.pixelRatio,
      );
    this.camera.aspect = saved.aspect;
    this.shift = saved.shift;
    this.aim(saved.camera.x, saved.camera.y, saved.camera.z);
    this.camera.updateProjectionMatrix();
    this.render();
    return out;
  }

  /** The picture the snow burst's sprites take, or null for plain round ones (see `Burst`). */
  setBurstPicture(picture: OffscreenCanvas | null): void {
    this.renderer.initTexture(this.burst.setPicture(picture));
  }

  /** Shows a new paper for a fold plan, folded. A new order fits the view afresh. */
  setPaper(region: Region, plan: FoldPlan): void {
    const newPlan = this.plan?.n !== plan.n;
    this.plan = plan;
    this.paperMesh.setPaper(region, plan);
    this.reach = 0;
    for (const ring of toRings(region))
      for (const [x, y] of ring) this.reach = Math.max(this.reach, Math.hypot(x, y));
    if (newPlan) {
      this.burst.stop();
      this.unfold = 0;
      this.thetas = unfoldThetas(plan, 0);
      this.paperMesh.setFold(plan, this.thetas);
      this.flakeGroup.position.set(0, 0, 0);
      this.flakeGroup.rotation.set(0, 0, 0);
      this.applyLook(restingRevealFrame());
      this.publishPose(0);
      this.cameraMode = 'view';
      this.refit();
    }
    this.paperGroup.visible = true;
    this.shadow.visible = true;
    this.scraps.clearReturning();
    this.showTwin();
    this.invalidate();
  }

  /**
   * Turns the twin on or off. It shows only while the flake lies fully open, so a reveal or a
   * fold-back is played with it off. A change that shows is a cross-fade of `fade` milliseconds.
   */
  setTwin(on: boolean, fade: number = TWIN.fadeMs): void {
    if (on === this.twin) return;
    const shows = this.plan !== null && this.unfold === 1;
    if (shows && fade > 0) this.crossfade(fade);
    this.twin = on;
    this.showTwin();
    this.invalidate();
  }

  /** Shows the twin when it is asked for and the flake lies fully open, on the paper shown now. */
  private showTwin(): void {
    const plan = this.plan;
    const shown = this.twin && plan !== null && this.unfold === 1;
    if (shown) this.placeTwin(plan);
    this.twinGroup.visible = shown;
  }

  /** Draws one frame of the scene as it stands. */
  private render(): void {
    this.orderSheets();
    this.renderer.render(this.scene, this.camera);
    if (this.paperGroup.visible) markOnce(MARKS.paper);
  }

  /**
   * The drawing order of the flake and its twin for the frame about to be drawn. Both are flat
   * and parallel, so the one on the camera's side of the other covers it everywhere: it is
   * drawn second, over a cleared depth buffer. A cut edge's depth offset grows without limit
   * as the edge turns edge-on, and under the depth test alone it could reach through the other
   * sheet. Without the twin the flake is drawn in the usual place.
   */
  private orderSheets(): void {
    if (!this.twinGroup.visible) {
      this.paperMesh.setOrder(0, false);
      return;
    }
    // The flake's normal (its +z turned by pitch about x after yaw about y) against the camera.
    const { x: pitch, y: yaw } = this.flakeGroup.rotation;
    const from = this.flakeGroup.position;
    const eye = this.camera.position;
    const facing =
      Math.sin(yaw) * (eye.x - from.x) -
      Math.sin(pitch) * Math.cos(yaw) * (eye.y - from.y) +
      Math.cos(pitch) * Math.cos(yaw) * (eye.z - from.z);
    const front = facing >= 0;
    this.twinMesh.setOrder(front ? 1 : 3, !front);
    this.paperMesh.setOrder(front ? 3 : 1, front);
  }

  /** Gives the twin the paper's geometry, flat, turned by the wedge's angle. */
  private placeTwin(plan: FoldPlan): void {
    this.twinMesh.borrow(this.paperMesh, plan);
    this.twinMesh.setFold(plan, unfoldThetas(plan, 1));
    this.twinGroup.rotation.z = plan.omega;
  }

  /**
   * Lets the pieces a cut removed fall away from the top of the stack (they fade in place
   * with reduced motion, and are gone sooner when `quick`). Call it after `setPaper` shows the paper without them.
   */
  dropScraps(pieces: Region[], reduced: boolean, quick = false): void {
    if (!this.plan || pieces.length === 0) return;
    this.scraps.drop(
      pieces,
      this.plan,
      this.paperGroup.rotation.z,
      this.topHeight(),
      reduced,
      quick,
    );
    this.invalidate();
  }

  /**
   * Undo: shows the pieces fading back in on the paper as it was, then resolves. The caller
   * then calls `setPaper` with the paper that includes them, which takes their place.
   */
  returnScraps(pieces: Region[], quick = false): Promise<void> {
    if (!this.plan) return Promise.resolve();
    const done = this.scraps.fadeIn(
      pieces,
      this.plan,
      this.paperGroup.rotation.z,
      this.topHeight(),
      quick,
    );
    this.invalidate();
    return done;
  }

  /** Height of the top layer of the folded stack. */
  private topHeight(): number {
    return this.plan ? Math.max(...this.plan.height) * THICKNESS : 0;
  }

  /**
   * Opens the stack to unfold progress p: 0 folded, 1 flat. The folds open one at
   * a time, the last made first, and the camera follows the reveal's path so all
   * of the opening paper stays in frame (see reveal.ts). `setView` hands the
   * camera back to the cutting view.
   */
  setUnfold(p: number): void {
    if (!this.plan) return;
    this.settle();
    this.openTo(p);
  }

  private openTo(p: number): void {
    if (!this.plan) return;
    this.unfold = Math.min(1, Math.max(0, p));
    this.thetas = unfoldThetas(this.plan, this.unfold);
    this.paperMesh.setFold(this.plan, this.thetas);
    this.showTwin();
    this.turnPaper(revealSpin(this.plan, this.unfold));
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
    this.settle();
    this.applyReveal(kind, t);
  }

  /**
   * Plays the reveal from the folded stack, starting from wherever the camera is: the
   * hush eases it onto the reveal's path, then the stack unfolds, rises and turns. Resolves
   * when the lift ends, face-on (the Present state begins there). The cutting view is
   * sent home, so `foldBack` returns to it. Every frame and each cue is published to the
   * `onReveal` listeners. With reduced motion it is only a cross-fade (REVEAL_FADE) from the
   * wedge to the flat, face-on flake at the end of the lift: no camera travel, turn or burst;
   * every cue is published at its first frame, and it resolves when the fade is over.
   */
  playReveal(kind: RevealKind): Promise<void> {
    const plan = this.plan;
    if (!plan) return Promise.resolve();
    this.settle();
    this.endPresent();
    this.burst.stop();
    this.revealKind = kind;
    const end = revealEnd(kind);
    const cues: RevealCueEvent[] = revealCues(kind, plan).map((cue) => ({
      type: 'cue',
      kind,
      cue,
    }));
    const event: RevealFrameEvent = {
      type: 'frame',
      timeline: 'reveal',
      kind,
      t: 0,
      frame: this.revealOut,
      fade: 0,
    };
    let next = 0;
    // Where the camera starts the hush from: the cutting view as a view, so a resize during
    // the hush keeps it in step with the screen, else wherever the camera is.
    const fromView = this.cameraMode === 'view' && this.view ? { ...this.view } : null;
    const { x, y, z } = this.camera.position;
    const from: RevealCamera = { cx: x, cy: y, distance: z };
    this.view = this.fit(plan).view;
    if (this.reducedMotion()) {
      const seconds = REVEAL_FADE.reducedSeconds;
      let jumped = false;
      return this.animate('reveal', seconds, (t) => {
        if (!jumped) {
          jumped = true;
          this.crossfade(seconds * 1000);
          this.applyReveal(kind, end);
          for (const cue of cues) this.publish(cue);
          event.t = end;
          event.fade = seconds * 1000;
          this.publish(event);
          event.fade = 0;
        }
        return t >= seconds;
      });
    }
    return this.animate('reveal', end, (t) => {
      const at = Math.min(t, end);
      const frame = this.applyReveal(kind, at);
      // During the hush the camera eases from where it was onto the path's start (the cutting
      // view's home framing), both read afresh each frame.
      if (frame.hush < 1) {
        if (fromView && this.frame) {
          from.cx = fromView.cx;
          from.cy = fromView.cy;
          from.distance = cameraDistance(this.frame, fromView);
        }
        const f = frame.hush;
        const rest = this.camera.position;
        this.aim(
          lerp(from.cx, rest.x, f),
          lerp(from.cy, rest.y, f),
          lerp(from.distance, rest.z, f),
        );
      }
      while (next < cues.length && cues[next]!.cue.t <= at) {
        const passed = cues[next++]!;
        // The snow burst leaves from behind the flake, timed from its cue, not from this frame.
        // A reveal jumped to its end (`finishReveal`) goes straight to rest, with no burst.
        if (passed.cue.type === 'burst' && !this.finishing && !this.reducedMotion())
          this.burst.start(this.reach, at - passed.cue.t);
        this.publish(passed);
      }
      event.t = at;
      event.fade = this.jumpFade;
      this.publish(event);
      return t >= end;
    });
  }

  /**
   * Shows a paper as an open flake at once, resting face-on where a reveal would have left it: no
   * unfolding, burst or cues, only a cross-fade of `fade` milliseconds (by default the short one
   * a skipped reveal has). A flake already open stays open, whatever its order was: the new one
   * takes its place face-on, upright and framed as before. The cutting view is sent home, so
   * `foldBack` returns to it, and the frame is published so the backdrop follows.
   */
  showOpen(region: Region, plan: FoldPlan, fade: number = REVEAL_FADE.skipSeconds * 1000): void {
    this.settle();
    this.endPresent();
    this.crossfade(fade);
    this.burst.stop();
    this.scraps.clear();
    this.setPaper(region, plan);
    this.view = this.fit(plan).view;
    this.revealKind = 'later';
    const t = revealEnd(this.revealKind);
    const frame = this.applyReveal(this.revealKind, t);
    this.publish({ type: 'frame', timeline: 'reveal', kind: this.revealKind, t, frame, fade });
  }

  /**
   * Folds the flake back into the stack (Keep cutting): it turns face-on and comes down
   * while the folds close in reverse order, and the camera eases from the reveal's path
   * back to the cutting view. Resolves when the stack is folded and the view is home.
   * Every frame is published to the `onReveal` listeners. With reduced motion it is only a
   * cross-fade (REVEAL_FADE) from the flake to the folded wedge in the cutting view.
   */
  foldBack(): Promise<void> {
    const plan = this.plan;
    if (!plan) return Promise.resolve();
    this.settle();
    this.endPresent();
    const start: FoldBackStart = {
      p: this.unfold,
      lift: this.flakeGroup.position.z,
      yaw: this.flakeGroup.rotation.y,
      pitch: this.flakeGroup.rotation.x,
      spin: this.paperGroup.rotation.z,
      blend: this.blend,
      lamp: this.lamp,
    };
    const { frame, view } = this.fit(plan);
    this.frame = frame;
    this.view = view;
    const { x, y, z } = this.camera.position;
    const path = foldBackPath(
      plan,
      this.width / this.height,
      start,
      { cx: x, cy: y, distance: z },
      { cx: view.cx, cy: view.cy, distance: cameraDistance(frame, view) },
    );
    const duration = FOLD_BACK_TIMING.duration;
    const event: FoldBackFrameEvent = {
      type: 'frame',
      timeline: 'foldBack',
      t: 0,
      frame: this.foldBackOut,
      fade: 0,
    };
    /** Puts the flake where it is `at` seconds in; at the end, folded and at the cutting view. */
    const apply = (at: number): void => {
      const pose = foldBackFrame(plan, start, at, this.foldBackOut);
      this.flakeGroup.rotation.set(pose.pitch, pose.yaw, 0);
      this.turnPaper(pose.spin);
      this.flakeGroup.position.set(0, 0, pose.lift);
      this.applyLook(pose);
      this.unfold = pose.p;
      this.thetas = unfoldThetas(plan, pose.p);
      this.paperMesh.setFold(plan, this.thetas);
      if (this.twinGroup.visible) this.showTwin();
      const camera = foldBackCamera(plan, path, pose, this.thetas, at);
      this.shift = 1 - pose.home;
      this.aim(camera.cx, camera.cy, camera.distance);
      if (at >= duration) {
        this.flakeGroup.rotation.set(0, 0, 0);
        this.cameraMode = 'view';
        this.turnPaper(frame.angle);
        this.placeCamera();
        this.notifyView();
      }
      event.t = at;
      this.publish(event);
    };
    if (this.reducedMotion()) {
      const seconds = REVEAL_FADE.foldBackSeconds;
      let jumped = false;
      return this.animate('foldBack', seconds, (t) => {
        if (!jumped) {
          jumped = true;
          this.crossfade(seconds * 1000);
          event.fade = seconds * 1000;
          apply(duration);
        }
        return t >= seconds;
      });
    }
    return this.animate('foldBack', duration, (t) => {
      apply(Math.min(t, duration));
      return t >= duration;
    });
  }

  /**
   * Jumps the reveal or the fold-back that is playing to its end state: every cue not yet
   * passed is published, in order, then the last frame, and its promise resolves. Does
   * nothing when neither plays.
   */
  finishReveal(): void {
    const playing = this.animation;
    if (!playing) return;
    this.stepping = true;
    this.finishing = true;
    playing.step(playing.duration);
    this.finishing = false;
    this.stepping = false;
    this.animation = null;
    playing.resolve();
    this.invalidate();
  }

  /**
   * Skips the reveal that is playing (a tap, click or key during it): it jumps to its end under a
   * cross-fade of REVEAL_FADE.skipSeconds, every cue not yet passed is published in order, a
   * burst in flight goes with the fade and none starts, and its promise resolves, so the Present
   * state begins on the same resting frame as a reveal left to play. Does nothing otherwise.
   */
  skipReveal(): void {
    if (this.animation?.timeline !== 'reveal') return;
    const ms = REVEAL_FADE.skipSeconds * 1000;
    this.crossfade(ms);
    this.burst.stop();
    this.jumpFade = ms;
    this.finishReveal();
    this.jumpFade = 0;
  }

  /**
   * Calls `listener` with every frame of the reveal and the fold-back while they play, and
   * with each reveal cue as it is passed (see `RevealEvent`). Returns a function that removes it.
   */
  onReveal(listener: (event: RevealEvent) => void): () => void {
    this.revealListeners.add(listener);
    return () => this.revealListeners.delete(listener);
  }

  /**
   * Calls `listener` when the open flake is turned outside the reveal (a drag, a coast, the
   * idle ease, `setTurn`) and when a new order resets the look, with the flake's yaw and the
   * backdrop channels. The pose object is reused: read it during the call.
   */
  onPose(listener: (pose: StagePose) => void): () => void {
    this.poseListeners.add(listener);
    return () => this.poseListeners.delete(listener);
  }

  private publishPose(yaw: number): void {
    if (this.poseListeners.size === 0) return;
    this.poseOut.yaw = yaw;
    this.poseOut.backdropBlend = this.blend;
    this.poseOut.lampRadius = this.lamp;
    for (const listener of this.poseListeners) listener(this.poseOut);
  }

  private publish(event: RevealEvent): void {
    for (const listener of this.revealListeners) listener(event);
  }

  /**
   * Starts the Present state: the open flake begins its slow idle turn (none under reduced
   * motion, nor while the page is hidden) and can be turned, zoomed and left to ease back into
   * it. Call it when the reveal has ended. Any later reveal, fold-back or `setPaper`
   * for a new order ends it.
   */
  beginPresent(): void {
    this.endPresent();
    this.present = new PresentPose(
      this.flakeGroup.rotation.y,
      this.flakeGroup.rotation.x,
      !this.reducedMotion(),
    );
    this.invalidate();
  }

  /** Ends the Present state; the flake keeps its pose and the camera its distance. */
  endPresent(): void {
    this.present = null;
    clearTimeout(this.idleTimer);
    this.idleTimer = undefined;
    this.zoom = 1;
  }

  /** A pointer holds the flake and moves it by (dx, dy) screen pixels at time `t` ms. */
  presentDrag(dx: number, dy: number, t: number): void {
    if (!this.present) return;
    clearTimeout(this.idleTimer);
    this.present.drag(dx, dy, t);
    this.applyPose();
    this.invalidate();
  }

  /** The pointer lets go at time `t` ms: a fling coasts on, then the flake rests. */
  presentRelease(t: number): void {
    if (!this.present) return;
    this.present.release(t);
    this.restIdle();
    this.invalidate();
  }

  /** Zooms the camera by a factor (a pinch or the wheel), within the Present limits. */
  presentZoom(factor: number): void {
    if (!this.present) return;
    this.present.zoomBy(factor);
    this.restIdle();
    this.applyPose();
    this.invalidate();
  }

  /** Eases the flake back into its idle turn at the fitted distance (double tap). */
  presentReset(): void {
    if (!this.present) return;
    clearTimeout(this.idleTimer);
    this.present.easeHome(true);
    this.invalidate();
  }

  /** True once the open flake is being looked at. */
  isPresenting(): boolean {
    return this.present !== null;
  }

  /** After `PRESENT.idleMs` untouched, the flake eases back into its idle turn. */
  private restIdle(): void {
    clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => {
      this.present?.easeHome(false);
      this.invalidate();
    }, PRESENT.idleMs);
  }

  /** Puts the flake and the camera where the Present pose says. */
  private applyPose(): void {
    const pose = this.present;
    if (!pose) return;
    this.flakeGroup.rotation.set(pose.pitch, pose.yaw, 0);
    // The camera moves only with the zoom, not with every frame of a turn.
    if (pose.zoom !== this.zoom) {
      this.zoom = pose.zoom;
      this.placeRevealCamera();
    }
    this.publishPose(pose.yaw);
  }

  /** True while the reveal or the fold-back is playing. */
  isPlaying(): boolean {
    return this.animation !== null;
  }

  /** Puts the flake, the look and the camera where the reveal is at t; returns the frame. */
  private applyReveal(kind: RevealKind, t: number): RevealFrame {
    if (!this.plan) return this.revealOut;
    const frame = revealFrame(kind, this.plan, t, this.revealOut);
    this.shift = frame.centred;
    this.flakeGroup.rotation.set(0, frame.yaw, 0);
    this.applyLook(frame);
    this.openTo(frame.p);
    // The settle's scale is about the point under the camera, so the flake breathes in place.
    const grow = 1 - frame.scale;
    this.flakeGroup.position.set(
      this.camera.position.x * grow,
      this.camera.position.y * grow,
      frame.lift,
    );
    return frame;
  }

  /** The look channels the stage owns: the flake's scale, the lights and the shadow. */
  private applyLook(look: RevealLook): void {
    this.flakeGroup.scale.setScalar(look.scale);
    this.rim.intensity = look.rim;
    this.key.intensity = look.key;
    this.shadow.material.opacity = SHADOW.alpha * look.shadow;
    this.blend = look.backdropBlend;
    this.lamp = look.lampRadius;
  }

  /** Turns the flake about the screen's vertical (yaw) and horizontal (pitch) axes, in radians. */
  setTurn(yaw: number, pitch: number): void {
    this.settle();
    this.endPresent();
    this.flakeGroup.rotation.set(pitch, yaw, 0);
    this.publishPose(yaw);
    this.invalidate();
  }

  /** The current unfold progress, 0 folded to 1 flat. */
  getUnfold(): number {
    return this.unfold;
  }

  /** Moves the camera to a view (world coordinates, see view.ts). */
  setView(view: View): void {
    this.settle();
    this.view = { ...view };
    this.cameraMode = 'view';
    this.placeCamera();
    this.invalidate();
    this.notifyView();
  }

  /**
   * Calls `listener` whenever the cutting view or its frame changes (a pan, a zoom, a resize,
   * a new order), so the overlay can redraw what it keeps in paper coordinates.
   * Returns a function that removes it.
   */
  onViewChange(listener: () => void): () => void {
    this.viewListeners.add(listener);
    return () => this.viewListeners.delete(listener);
  }

  private notifyView(): void {
    for (const listener of this.viewListeners) listener();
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
    if (this.stepping) return;
    if (this.request === 0) this.request = requestAnimationFrame(this.draw);
  }

  dispose(): void {
    this.settle();
    this.endPresent();
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.canvas.removeEventListener('webglcontextlost', this.onLost);
    this.canvas.removeEventListener('webglcontextrestored', this.onRestored);
    clearTimeout(this.lostTimer);
    clearTimeout(this.pathTimer);
    if (this.request !== 0) cancelAnimationFrame(this.request);
    this.request = 0;
    this.scraps.dispose();
    this.burst.dispose();
    this.twinMesh.dispose();
    this.paperMesh.dispose();
    this.shadow.geometry.dispose();
    this.shadow.material.dispose();
    this.shadowMap.dispose();
    this.renderer.dispose();
  }

  /** Starts an animation on the render loop; it replaces any that is playing. */
  private animate(
    timeline: Animation['timeline'],
    duration: number,
    step: (t: number) => boolean,
  ): Promise<void> {
    return new Promise((resolve) => {
      this.animation = { timeline, start: -1, duration, step, resolve };
      this.invalidate();
    });
  }

  /** Stops the animation playing, where it is, and resolves its promise. */
  private settle(): void {
    const playing = this.animation;
    this.animation = null;
    playing?.resolve();
  }

  /** A frame that throws is tried again: one bad frame is not seen, and only a run of them ends it. */
  private readonly draw = (now: number): void => {
    this.request = 0;
    try {
      this.drawFrame(now);
      this.failedFrames = 0;
    } catch (error) {
      this.stepping = false;
      this.failedFrames += 1;
      if (this.failedFrames < TROUBLE.tries) this.invalidate();
      else if (this.failedFrames === TROUBLE.tries) this.onTrouble('broken');
      throw error;
    }
  };

  private drawFrame(now: number): void {
    // The idle turn alone draws at PRESENT.idleFps, not at the display's rate.
    if (
      !this.animation &&
      !this.busy &&
      this.present?.idling &&
      !this.reducedMotion() &&
      now - this.lastDraw < 1000 / PRESENT.idleFps - PRESENT.idleSlackMs
    ) {
      if (!document.hidden) this.request = requestAnimationFrame(this.draw);
      return;
    }
    const started = performance.now();
    this.lastDraw = now;
    const playing = this.animation;
    if (playing) {
      if (playing.start < 0) playing.start = now;
      this.stepping = true;
      const done = playing.step((now - playing.start) / 1000);
      this.stepping = false;
      if (done) {
        this.animation = null;
        playing.resolve();
      } else this.invalidate();
    }
    if (this.present) {
      this.present.idleAllowed = !this.reducedMotion();
      const was = this.present.moving;
      const more = this.present.step(now);
      if (was) this.applyPose();
      if (more && !document.hidden) this.invalidate();
    }
    const falling = this.scraps.step(now);
    const bursting = this.burst.step(now);
    this.busy = falling || bursting;
    if (this.busy) this.invalidate();
    this.render();
    this.framesDrawn += 1;
    const { calls, triangles } = this.renderer.info.render;
    this.stats.record(now, performance.now() - started, calls, triangles);
  }

  /** Recomputes the frame for the screen and the plan, and sends the view home. */
  private refit(): void {
    if (!this.plan) return;
    const { frame, view } = this.fit(this.plan);
    this.frame = frame;
    this.view = view;
    this.path = null;
    this.schedulePath();
    const { bounds } = frame;
    const grow = 1 + SHADOW.margin;
    this.shadow.scale.set(
      (bounds.maxX - bounds.minX) * grow,
      (bounds.maxY - bounds.minY) * grow,
      1,
    );
    this.turnPaper(this.cameraMode === 'reveal' ? revealSpin(this.plan, this.unfold) : frame.angle);
    if (this.cameraMode === 'reveal') this.placeRevealCamera();
    else this.placeCamera();
    this.notifyView();
  }

  /**
   * Turns the paper group about z to `spin`, and the shadow about the sheet's center by as
   * much as the paper has turned from the cutting angle, so it stays under the paper.
   */
  private turnPaper(spin: number): void {
    const frame = this.frame;
    if (!frame) return;
    this.paperGroup.rotation.z = spin;
    const delta = spin - frame.angle;
    const { bounds } = frame;
    const x = (bounds.minX + bounds.maxX) / 2;
    const y = (bounds.minY + bounds.maxY) / 2;
    const c = Math.cos(delta);
    const s = Math.sin(delta);
    this.shadow.rotation.z = delta;
    this.shadow.position.set(
      c * x - s * y + SHADOW.offset[0],
      s * x + c * y + SHADOW.offset[1],
      -SHADOW.depth * THICKNESS,
    );
  }

  private placeCamera(): void {
    if (!this.frame || !this.view) return;
    this.shift = 0;
    this.aim(this.view.cx, this.view.cy, cameraDistance(this.frame, this.view));
  }

  /**
   * Plans the reveal's camera path a moment after the order or the screen changed (a run of
   * resizes plans once), so a tap on Unfold finds it ready.
   */
  private schedulePath(): void {
    clearTimeout(this.pathTimer);
    this.pathTimer = setTimeout(() => {
      this.pathTimer = undefined;
      this.path ??= this.planPath();
    }, 0);
  }

  /** The reveal's camera path for this plan and screen, from the cutting view's home framing. */
  private planPath(): RevealPath | null {
    const { plan, frame } = this;
    if (!plan || !frame) return null;
    const home = frame.home;
    const start: RevealStart = {
      target: turned(home.cx, home.cy, -frame.angle),
      distance: cameraDistance(frame, home),
    };
    return revealPath(plan, this.width / this.height, start);
  }

  private placeRevealCamera(): void {
    if (!this.plan) return;
    this.path ??= this.planPath();
    if (!this.path) return;
    const { cx, cy, distance } = revealCamera(
      this.plan,
      this.path,
      this.thetas,
      this.unfold,
      this.revealKind,
    );
    this.aim(cx, cy, distance / this.zoom);
  }

  /** Puts the camera at height d above (cx, cy), looking straight down. */
  private aim(cx: number, cy: number, d: number): void {
    this.camera.position.set(cx, cy, d);
    this.camera.near = d * CAMERA_CLIP.near;
    this.camera.far = d * CAMERA_CLIP.far;
    this.applyShift();
  }

  /**
   * Moves the picture into the open area by `shift`: a view offset on the camera that scales
   * the whole frame about its center and moves that center, so nothing is distorted and the
   * reveal's own framing (planned for the whole canvas) carries over unchanged.
   */
  private applyShift(): void {
    const { width, height, open: to } = this;
    const scale = lerp(1, to.scale, this.shift);
    const x = lerp(width / 2, to.x, this.shift);
    const y = lerp(height / 2, to.y, this.shift);
    if (scale === 1 && x === width / 2 && y === height / 2) {
      this.camera.clearViewOffset();
      return;
    }
    // The planned frame is drawn `scale` times its size: the canvas shows more than it.
    const fullWidth = width * scale;
    const fullHeight = height * scale;
    this.camera.setViewOffset(
      fullWidth,
      fullHeight,
      fullWidth / 2 - x,
      fullHeight / 2 - y,
      width,
      height,
    );
  }
}
