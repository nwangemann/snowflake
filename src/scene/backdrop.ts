// The backdrop painter: the 2D canvas behind the paper. The "table" is the night ground with
// the lamp pool; the "window" is a night gradient with far lights and slow snow. `blend`
// cross-fades the two. Every colour inside the paper zone is held to a relative luminance of at
// most PAPER_ZONE_MAX_LUMINANCE so the paper always reads at 12:1 or more, and the far lights
// and the snow never enter the clear disc around the paper at all. The far lights and the snow
// are data in the state, so more flakes (thumbnails of kept snowflakes) can join the same list.

import { luminance } from '../design/contrast.ts';
import { colors } from '../design/tokens.ts';
import { LAMP_RADIUS_SHARE, PAPER_ZONE_SHARE } from './layout.ts';

export interface BackdropState {
  mode: 'table' | 'window';
  /** 0 = table, 1 = window (cross-fade). */
  blend: number;
  /** Scales the lamp pool. */
  lampRadius: number;
  /** Parallax yaw in radians (window mode). */
  yaw: number;
  /** Where the paper sits on screen, in CSS pixels; defaults to the canvas centre. */
  center?: { x: number; y: number };
  /** The far lights of the window, in canvas fractions. */
  lights: readonly FarLight[];
  /** The snow of the window, in canvas fractions; drawn as dots. */
  snow: readonly SnowFlake[];
}

/** A soft far light: centre as canvas fractions, radius as a share of the shorter side. */
export interface FarLight {
  u: number;
  v: number;
  radius: number;
  alpha: number;
}

/** One snowflake: start position as canvas fractions, size and speed in CSS pixels. */
export interface SnowFlake {
  u: number;
  v: number;
  size: number;
  alpha: number;
  /** Fall speed in pixels per second. */
  speed: number;
  /** Sway phase in radians. */
  phase: number;
}

/**
 * The window's numbers (S8.2): how many lights and flakes, their ranges, the seed that places
 * them, the radius of the clear disc around the paper as a share of the shorter side (it holds
 * the whole fitted flake), the width over which snow fades in beyond it, the parallax shift
 * per unit of sine yaw as a share of the shorter side, and the snow's frame rate.
 */
export const WINDOW = {
  lights: 9,
  lightRadius: [0.03, 0.07],
  lightAlpha: [0.25, 0.6],
  snow: 60,
  snowSize: [1, 2.5],
  snowAlpha: [0.25, 0.6],
  snowSpeed: [12, 30],
  sway: 6,
  swayRate: 0.7,
  seed: 0x71d0,
  clearShare: 0.5,
  fadeShare: 0.1,
  parallax: 0.1,
  fps: 30,
} as const;

/** A value in [lo, hi] from a unit random number. */
const lerpRange = (range: readonly [number, number], r: number): number =>
  range[0] + (range[1] - range[0]) * r;

/** The window's far lights, placed by a fixed seed. */
export function makeLights(seed: number = WINDOW.seed): FarLight[] {
  const rand = mulberry32(seed);
  return Array.from({ length: WINDOW.lights }, () => ({
    u: rand(),
    v: rand(),
    radius: lerpRange(WINDOW.lightRadius, rand()),
    alpha: lerpRange(WINDOW.lightAlpha, rand()),
  }));
}

/** The window's snow, placed by a fixed seed. */
export function makeSnow(seed: number = WINDOW.seed + 1): SnowFlake[] {
  const rand = mulberry32(seed);
  return Array.from({ length: WINDOW.snow }, () => ({
    u: rand(),
    v: rand(),
    size: lerpRange(WINDOW.snowSize, rand()),
    alpha: lerpRange(WINDOW.snowAlpha, rand()),
    speed: lerpRange(WINDOW.snowSpeed, rand()),
    phase: rand() * 2 * Math.PI,
  }));
}

export const DEFAULT_BACKDROP: BackdropState = {
  mode: 'table',
  blend: 0,
  lampRadius: 1,
  yaw: 0,
  lights: makeLights(),
  snow: makeSnow(),
};

/** Highest relative luminance any backdrop colour may have inside the paper zone. */
export const PAPER_ZONE_MAX_LUMINANCE = 0.029;

/** The grain tile: its side in pixels, and the alpha it is drawn with. */
export const GRAIN = { size: 128, alpha: 0.04, seed: 0x5eed } as const;

/** Vignette: where the fall-off to `nightDeep` starts, as a share of the corner distance. */
export const VIGNETTE_START = 0.45;

/** Alpha limit for far lights (window mode). */
export const EMBER_MAX_ALPHA = 0.6;

function parse(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function toHex(rgb: readonly number[]): string {
  const [r, g, b] = rgb.map((c) => Math.round(Math.min(255, Math.max(0, c))));
  return `#${((1 << 24) | (r! << 16) | (g! << 8) | b!).toString(16).slice(1)}`;
}

/** `top` drawn over `base` at `alpha`, as the canvas blends it (in sRGB space). */
export function over(base: string, top: string, alpha: number): string {
  const b = parse(base);
  const t = parse(top);
  return toHex(b.map((c, i) => c + (t[i]! - c) * alpha));
}

/** Darkens a colour toward black until its luminance is at most `max`. Dark colours pass through. */
export function clampLuminance(hex: string, max = PAPER_ZONE_MAX_LUMINANCE): string {
  if (luminance(hex) <= max) return hex;
  let lo = 0;
  let hi = 1;
  const rgb = parse(hex);
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (luminance(toHex(rgb.map((c) => c * mid))) <= max) lo = mid;
    else hi = mid;
  }
  return toHex(rgb.map((c) => Math.floor(c * lo)));
}

/** The brightest grain pixel drawn over a colour: white at the grain alpha. */
export function withGrain(hex: string): string {
  return over(hex, '#FFFFFF', GRAIN.alpha);
}

/**
 * The brightest colour each mode can put inside the paper zone, grain included. Used to size the
 * clamp and checked by the test.
 */
export function paperZoneColors(mode: 'table' | 'window'): string[] {
  if (mode === 'table') {
    return [colors.lamp, colors.night, colors.nightDeep].map((c) => withGrain(clampLuminance(c)));
  }
  const base = [colors.windowTop, colors.windowBottom].map((c) => clampLuminance(c));
  const lights = base.map((b) => over(b, colors.ember, EMBER_MAX_ALPHA));
  return [...base, ...lights].map((c) =>
    withGrain(clampLuminance(c, PAPER_ZONE_MAX_LUMINANCE - 0.004)),
  );
}

/** A small deterministic random sequence. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let grainPattern: { ctx: CanvasRenderingContext2D; pattern: CanvasPattern } | undefined;

/** The grain tile as a pattern for `ctx`; made once per context. */
function grainFor(ctx: CanvasRenderingContext2D): CanvasPattern | null {
  if (grainPattern?.ctx === ctx) return grainPattern.pattern;
  const tile = document.createElement('canvas');
  tile.width = tile.height = GRAIN.size;
  const tctx = tile.getContext('2d');
  if (!tctx) return null;
  const img = tctx.createImageData(GRAIN.size, GRAIN.size);
  const rand = mulberry32(GRAIN.seed);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = rand() < 0.5 ? 0 : 255;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
    img.data[i + 3] = Math.round(GRAIN.alpha * 255);
  }
  tctx.putImageData(img, 0, 0);
  const pattern = ctx.createPattern(tile, 'repeat');
  if (!pattern) return null;
  grainPattern = { ctx, pattern };
  return pattern;
}

/** The clear disc around the paper, in CSS pixels. */
export function clearRadius(w: number, h: number): number {
  return Math.min(w, h) * WINDOW.clearShare;
}

/** Where a far light is drawn: shifted by the parallax, then kept outside the clear disc. */
export function lightPosition(
  light: FarLight,
  w: number,
  h: number,
  centre: { x: number; y: number },
  yaw: number,
): { x: number; y: number; r: number } {
  const short = Math.min(w, h);
  const r = light.radius * short;
  let x = light.u * w + Math.sin(yaw) * WINDOW.parallax * short;
  let y = light.v * h;
  const reach = clearRadius(w, h) + r + 2;
  const d = Math.hypot(x - centre.x, y - centre.y);
  if (d < reach) {
    // Push straight out; a light on the centre goes up.
    const dx = d > 1e-6 ? (x - centre.x) / d : 0;
    const dy = d > 1e-6 ? (y - centre.y) / d : -1;
    x = centre.x + dx * reach;
    y = centre.y + dy * reach;
  }
  return { x, y, r };
}

/** Where a flake is drawn at `time` seconds, and its alpha factor from the clear disc (0..1). */
export function snowPosition(
  flake: SnowFlake,
  w: number,
  h: number,
  centre: { x: number; y: number },
  time: number,
): { x: number; y: number; fade: number } {
  const span = h + 8;
  const y = ((((flake.v * h + flake.speed * time) % span) + span) % span) - 4;
  const x = flake.u * w + WINDOW.sway * Math.sin(flake.phase + time * WINDOW.swayRate * Math.PI);
  const d = Math.hypot(x - centre.x, y - centre.y);
  const clear = clearRadius(w, h);
  const fade = Math.min(
    1,
    Math.max(0, (d - clear - flake.size) / (WINDOW.fadeShare * Math.min(w, h))),
  );
  return { x, y, fade };
}

/**
 * Paints the backdrop into `ctx`, whose size is `w` × `h` CSS pixels (the context's transform
 * already maps CSS pixels to device pixels). `timeSeconds` drives the snow.
 */
export function paintBackdrop(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  state: BackdropState = DEFAULT_BACKDROP,
  timeSeconds = 0,
): void {
  const short = Math.min(w, h);
  const centre = { x: state.center?.x ?? w / 2, y: state.center?.y ?? h / 2 };
  const blend = Math.min(1, Math.max(0, state.blend));

  // Night ground. Inside the paper zone the colours are already within the clamp (see the test).
  ctx.fillStyle = colors.night;
  ctx.fillRect(0, 0, w, h);

  // The lamp pool under the paper.
  const lampR = short * LAMP_RADIUS_SHARE * state.lampRadius;
  const pool = ctx.createRadialGradient(centre.x, centre.y, 0, centre.x, centre.y, lampR);
  pool.addColorStop(0, colors.lamp);
  pool.addColorStop(1, colors.night);
  ctx.fillStyle = pool;
  ctx.fillRect(0, 0, w, h);

  if (blend > 0) paintWindow(ctx, w, h, state, centre, blend, timeSeconds);

  // Vignette to the deep night at the corners.
  const corner = Math.hypot(Math.max(centre.x, w - centre.x), Math.max(centre.y, h - centre.y));
  const vig = ctx.createRadialGradient(
    centre.x,
    centre.y,
    corner * VIGNETTE_START,
    centre.x,
    centre.y,
    corner,
  );
  vig.addColorStop(0, `${colors.nightDeep}00`);
  vig.addColorStop(1, colors.nightDeep);
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, w, h);

  // Static grain; it also breaks up banding in the dark gradients.
  const grain = grainFor(ctx);
  if (grain) {
    ctx.fillStyle = grain;
    ctx.fillRect(0, 0, w, h);
  }
}

/** The window layer, drawn over the table at `blend`. */
function paintWindow(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  state: BackdropState,
  centre: { x: number; y: number },
  blend: number,
  time: number,
): void {
  ctx.save();
  ctx.globalAlpha = blend;
  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, colors.windowTop);
  sky.addColorStop(1, colors.windowBottom);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);

  for (const light of state.lights) {
    const { x, y, r } = lightPosition(light, w, h, centre, state.yaw);
    if (x + r < 0 || x - r > w || y + r < 0 || y - r > h) continue;
    const glow = ctx.createRadialGradient(x, y, 0, x, y, r);
    glow.addColorStop(0, `${colors.ember}${alphaHex(light.alpha)}`);
    glow.addColorStop(1, `${colors.ember}00`);
    ctx.fillStyle = glow;
    ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
  }

  ctx.fillStyle = '#FFFFFF';
  for (const flake of state.snow) {
    const { x, y, fade } = snowPosition(flake, w, h, centre, time);
    if (fade <= 0) continue;
    ctx.globalAlpha = blend * flake.alpha * fade;
    ctx.beginPath();
    ctx.arc(x, y, flake.size / 2, 0, 2 * Math.PI);
    ctx.fill();
  }
  ctx.restore();
}

/** Two hex digits for an alpha in 0..1. */
function alphaHex(alpha: number): string {
  return Math.round(Math.min(1, Math.max(0, alpha)) * 255)
    .toString(16)
    .padStart(2, '0');
}

/** Half-side of the paper zone in CSS pixels, for a canvas of the given size. */
export function paperZoneHalfSide(w: number, h: number): number {
  return (Math.min(w, h) * PAPER_ZONE_SHARE) / 2;
}
