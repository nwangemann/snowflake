// The snow burst: when the reveal passes its `burst` cue, BURST.count small copies of the flake
// leave from behind the lifted flake, straight out from its center, and fade. They are one `Points`
// object (one draw call) whose sprites are placed once, as a direction, a start radius, a speed,
// a size, an opacity and a turn each; the vertex shader moves and fades them from one uniform, the
// burst's age. Their picture is set ahead of the burst (`setPicture`); without one they are soft
// round dots. Stepping it changes that uniform and nothing else, so the render loop allocates
// nothing and uploads no buffers.
//
// The sprites sit a little behind the flake's plane, in the flake's own space (the stage adds
// them to the group that rises and turns), so the paper hides each one until it passes the
// flake's edge or a hole, whichever way the flake is turned. The burst keeps its own clock, so it runs on after the
// reveal's animation has ended.

import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DataTexture,
  LinearFilter,
  Points,
  ShaderMaterial,
  type IUniform,
  type Texture,
} from 'three';
import { colors } from '../design/tokens.ts';
import { mulberry32 } from './backdrop.ts';
import { BURST, CAMERA_FOV_DEG } from './layout.ts';

const VERTEX = /* glsl */ `
uniform float age;
uniform float seconds;
uniform float fadeIn;
uniform float pixels;
uniform float reach;
attribute vec4 motion;
varying float alpha;
varying vec2 turn;
void main() {
  float u = clamp(age / seconds, 0.0, 1.0);
  float r = position.z * reach + motion.x * age;
  vec4 view = modelViewMatrix * vec4(position.xy * r, 0.0, 1.0);
  gl_Position = projectionMatrix * view;
  gl_PointSize = motion.y * pixels / -view.z;
  alpha = motion.z * smoothstep(0.0, fadeIn, u) * (1.0 - u * u);
  turn = vec2(cos(motion.w), sin(motion.w));
}
`;

const FRAGMENT = /* glsl */ `
uniform vec3 color;
uniform sampler2D map;
varying float alpha;
varying vec2 turn;
void main() {
  vec2 p = gl_PointCoord - 0.5;
  vec2 at = vec2(turn.x * p.x - turn.y * p.y, turn.y * p.x + turn.x * p.y) + 0.5;
  float a = alpha * texture2D(map, at).a;
  if (a <= 0.0) discard;
  gl_FragColor = vec4(color, a);
  #include <colorspace_fragment>
}
`;

/** The share of the round sprite's radius that is solid. */
const DOT_CORE = 0.25;

/** The round sprite, for a sheet that has no picture of its own: solid within, soft to its rim. */
function dotTexture(): DataTexture {
  const side = BURST.pixels;
  const data = new Uint8Array(side * side * 4);
  for (let i = 0; i < side * side; i++) {
    const x = (((i % side) + 0.5) / side) * 2 - 1;
    const y = ((Math.floor(i / side) + 0.5) / side) * 2 - 1;
    const u = Math.min(1, Math.max(0, (Math.hypot(x, y) - DOT_CORE) / (1 - DOT_CORE)));
    data[i * 4 + 3] = Math.round(255 * (1 - u * u * (3 - 2 * u)));
  }
  const texture = new DataTexture(data, side, side);
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

export class Burst {
  /** Add this to the scene; it is hidden while no burst runs. */
  readonly points: Points<BufferGeometry, ShaderMaterial>;
  private readonly uniforms: {
    age: IUniform<number>;
    seconds: IUniform<number>;
    fadeIn: IUniform<number>;
    pixels: IUniform<number>;
    reach: IUniform<number>;
    color: IUniform<Color>;
    map: IUniform<Texture>;
  };
  private readonly dot = dotTexture();
  private active = false;
  /** Frame time the burst left at, in milliseconds; negative until its first step. */
  private startedAt = -1;
  /** Seconds the burst had already run when it was started (a cue passed late, a skip). */
  private offset = 0;

  constructor() {
    const rand = mulberry32(BURST.seed);
    const range = (r: readonly [number, number]): number => r[0] + (r[1] - r[0]) * rand();
    const turns = mulberry32(BURST.seed + 1);
    const place = new Float32Array(BURST.count * 3);
    const motion = new Float32Array(BURST.count * 4);
    for (let i = 0; i < BURST.count; i++) {
      // Directions spread evenly round the circle, each nudged, so no side is left bare.
      const angle = ((i + rand()) / BURST.count) * 2 * Math.PI;
      place[i * 3] = Math.cos(angle);
      place[i * 3 + 1] = Math.sin(angle);
      place[i * 3 + 2] = range(BURST.startRadius);
      motion[i * 4] = range(BURST.speed);
      motion[i * 4 + 1] = range(BURST.size);
      motion[i * 4 + 2] = range(BURST.alpha);
      motion[i * 4 + 3] = turns() * 2 * Math.PI;
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(place, 3));
    geometry.setAttribute('motion', new BufferAttribute(motion, 4));
    this.uniforms = {
      age: { value: 0 },
      seconds: { value: BURST.seconds },
      fadeIn: { value: BURST.fadeIn },
      pixels: { value: 1 },
      reach: { value: 1 },
      color: { value: new Color(colors.paper) },
      map: { value: this.dot },
    };
    const material = new ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      transparent: true,
      depthWrite: false,
    });
    this.points = new Points(geometry, material);
    // The positions hold directions, not places: the bounds three.js would cull by are wrong.
    this.points.frustumCulled = false;
    this.points.visible = false;
    // In the flake's own space (it moves and turns with the flake), just behind the paper.
    this.points.position.set(0, 0, -BURST.behind);
  }

  /** Follows the drawing buffer's height in pixels, so a sprite's size is in paper units. */
  setScreen(bufferHeight: number): void {
    this.uniforms.pixels.value =
      bufferHeight / (2 * Math.tan(((CAMERA_FOV_DEG / 2) * Math.PI) / 180));
  }

  /**
   * What the next burst's sprites are: a square picture whose alpha is their shape, or null for
   * the round dot. Returns the texture, so it can be sent to the graphics card ahead of time.
   */
  setPicture(picture: OffscreenCanvas | null): Texture {
    const { map } = this.uniforms;
    if (map.value !== this.dot) map.value.dispose();
    map.value = picture ? new CanvasTexture(picture) : this.dot;
    // A point sprite's coordinates count down the screen, as a canvas's rows do.
    map.value.flipY = false;
    return map.value;
  }

  /**
   * Starts a burst behind a flake whose paper reaches `reach` units from its center (the start
   * radii are shares of it), as if it had left `age` seconds ago. Its clock starts at the next
   * `step`.
   */
  start(reach: number, age = 0): void {
    this.uniforms.reach.value = reach;
    this.offset = age;
    this.startedAt = -1;
    this.uniforms.age.value = age;
    this.active = true;
    this.points.visible = true;
  }

  /** Ends any burst at once. */
  stop(): void {
    this.active = false;
    this.points.visible = false;
  }

  /** Moves the burst to frame time `now` (ms); returns true while it still runs. */
  step(now: number): boolean {
    if (!this.active) return false;
    if (this.startedAt < 0) this.startedAt = now - this.offset * 1000;
    const age = (now - this.startedAt) / 1000;
    if (age >= BURST.seconds) {
      this.stop();
      return false;
    }
    this.uniforms.age.value = age;
    return true;
  }

  dispose(): void {
    this.setPicture(null);
    this.dot.dispose();
    this.points.geometry.dispose();
    this.points.material.dispose();
  }
}
