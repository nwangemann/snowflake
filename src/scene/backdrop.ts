// The backdrop: the 2D canvas behind the paper. Only the "table" mode is painted so far; the
// window mode shows the table until it is built. Every colour inside the paper zone is held to a
// relative luminance of at most PAPER_ZONE_MAX_LUMINANCE so the paper always reads at 12:1 or more.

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
}

export const DEFAULT_BACKDROP: BackdropState = { mode: 'table', blend: 0, lampRadius: 1, yaw: 0 };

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
function mulberry32(seed: number): () => number {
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

/**
 * Paints the backdrop into `ctx`, whose size is `w` × `h` CSS pixels (the context's transform
 * already maps CSS pixels to device pixels). `timeSeconds` drives snow in window mode.
 */
export function paintBackdrop(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  state: BackdropState = DEFAULT_BACKDROP,
  _timeSeconds = 0,
): void {
  const short = Math.min(w, h);
  const cx = state.center?.x ?? w / 2;
  const cy = state.center?.y ?? h / 2;

  // Night ground. Inside the paper zone the colours are already within the clamp (see the test).
  ctx.fillStyle = colors.night;
  ctx.fillRect(0, 0, w, h);

  // The lamp pool under the paper.
  const lampR = short * LAMP_RADIUS_SHARE * state.lampRadius;
  const pool = ctx.createRadialGradient(cx, cy, 0, cx, cy, lampR);
  pool.addColorStop(0, colors.lamp);
  pool.addColorStop(1, colors.night);
  ctx.fillStyle = pool;
  ctx.fillRect(0, 0, w, h);

  // Vignette to the deep night at the corners.
  const corner = Math.hypot(Math.max(cx, w - cx), Math.max(cy, h - cy));
  const vig = ctx.createRadialGradient(cx, cy, corner * VIGNETTE_START, cx, cy, corner);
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

/** Half-side of the paper zone in CSS pixels, for a canvas of the given size. */
export function paperZoneHalfSide(w: number, h: number): number {
  return (Math.min(w, h) * PAPER_ZONE_SHARE) / 2;
}
