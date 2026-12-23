// The backdrop painter: the 2D canvas behind the paper. The "table" is the night ground with
// the lamp pool; the "window" is a night gradient with far lights and slow snow. `blend`
// cross-fades the two. Every colour inside the paper zone is held to a relative luminance of at
// most PAPER_ZONE_MAX_LUMINANCE so the paper always reads at 12:1 or more, and the far lights
// and the snow never enter the clear disc around the paper at all. The far lights and the snow
// are data in the state. Some of the snow is the open flake itself, once its pictures are there
// (`copies`): small ones in place of some dots, a few large ones among the thumbnails. The
// thumbnails of the visitor's own kept snowflakes are data there too: they drift with the window's
// snow, and over the table until the first cut (`arrival`), in the band outside the clear disc,
// clear of the paper and inside `area`.

import type { Vec2 } from '../core/symmetry.ts';
import { luminance } from '../design/contrast.ts';
import { colors } from '../design/tokens.ts';
import { LAMP_RADIUS_SHARE, PAPER_ZONE_SHARE } from './layout.ts';
import { nearestInHull, type Insets } from './view.ts';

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
  /** Pictures of kept snowflakes, one per place in THUMBS (null: that place is empty). */
  thumbs: readonly (CanvasImageSource | null)[];
  /** Pictures of the open flake for its copies in the window's snow; null: plain snow. */
  copies: FlakeCopies | null;
  /** How far the thumbnails show over the table, 0 to 1; in the window they show with `blend`. */
  arrival: number;
  /** The thumbnails keep inside the canvas less these edges, in CSS pixels. */
  area: Insets;
  /** The point the thumbnails' lanes are laid either side of; defaults to `center`. */
  lanes?: { x: number; y: number };
  /** The paper's convex outline on screen, counter-clockwise, which thumbnails keep clear of. */
  paper: readonly Vec2[] | null;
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
  /** For a dot that gives its place to a copy of the open flake: the copy's size and its turn. */
  copy: { size: number; turn: number } | null;
}

/** The open flake filled small, on a clear ground: for its small copies and its large ones. */
export interface FlakeCopies {
  small: ImageBitmap;
  large: ImageBitmap;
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

/**
 * The thumbnails of kept snowflakes: `count` places, alternately left and right of the paper,
 * spaced evenly down each side. A side falls at one speed (`speed`: left, right; pixels per second)
 * so its flakes never meet. `size` is the range of their widths in pixels, `turn` of their spin in
 * radians per second, either way. A lane is at least `lane` pixels wide where the paper leaves no
 * room beside it. They fade over `fade` pixels before the clear disc, the paper and the area's top
 * and bottom, which are kept `gap` pixels off. Over the table they appear in `fadeIn` seconds and
 * go in `fadeOut`. Standing still, each takes the first clear spot of `stillSteps` down its lane.
 */
export const THUMBS = {
  count: 7,
  size: [36, 64],
  alpha: 0.35,
  speed: [13, 16],
  turn: [0.08, 0.2],
  sway: 6,
  swayRate: 0.25,
  lane: 110,
  fade: 24,
  gap: 4,
  fadeIn: 1.2,
  fadeOut: 0.2,
  stillSteps: 48,
  seed: 0x5f1a,
} as const;

/**
 * The open flake's copies in the window: `small` of the snow's dots are drawn as copies of it,
 * and `large` more fall in the thumbnails' lanes, at their speed, each halfway between two of
 * their places. Sizes are the ranges of their widths in pixels; `alpha` is the large ones' (a
 * small one keeps its dot's). Both turn as the thumbnails do.
 */
export const COPIES = {
  small: 18,
  smallSize: [6, 14],
  large: 5,
  largeSize: [26, 44],
  alpha: 0.3,
  seed: 0x2c0b,
} as const;

/** A thumbnail's place: its side and lane, and how it moves. */
interface ThumbPlace {
  side: 0 | 1;
  /** Across its lane, 0 to 1. */
  u: number;
  /** Down the area at time 0, 0 to 1. */
  v: number;
  size: number;
  phase: number;
  /** Radians per second. */
  turn: number;
}

/** A value in [lo, hi] from a unit random number. */
const lerpRange = (range: readonly [number, number], r: number): number =>
  range[0] + (range[1] - range[0]) * r;

/** A slow turn, either way. */
const turnRate = (rand: () => number): number =>
  lerpRange(THUMBS.turn, rand()) * (rand() < 0.5 ? -1 : 1);

/** How many of the thumbnails' places are on a side. */
const placesOn = (side: 0 | 1): number =>
  side === 0 ? Math.ceil(THUMBS.count / 2) : Math.floor(THUMBS.count / 2);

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
  const copies = mulberry32(COPIES.seed);
  return Array.from({ length: WINDOW.snow }, (_, i) => ({
    u: rand(),
    v: rand(),
    size: lerpRange(WINDOW.snowSize, rand()),
    alpha: lerpRange(WINDOW.snowAlpha, rand()),
    speed: lerpRange(WINDOW.snowSpeed, rand()),
    phase: rand() * 2 * Math.PI,
    copy:
      i < COPIES.small
        ? { size: lerpRange(COPIES.smallSize, copies()), turn: turnRate(copies) }
        : null,
  }));
}

/** The thumbnails' places, by a fixed seed. */
const THUMB_PLACES: readonly ThumbPlace[] = (() => {
  const rand = mulberry32(THUMBS.seed);
  return Array.from({ length: THUMBS.count }, (_, i): ThumbPlace => {
    const side = i % 2 === 0 ? 0 : 1;
    return {
      side,
      u: rand(),
      v: ((i >> 1) + 0.5 * side + 0.25) / placesOn(side),
      size: lerpRange(THUMBS.size, rand()),
      phase: rand() * 2 * Math.PI,
      turn: turnRate(rand),
    };
  });
})();

/** The large copies' places: down the same lanes, each halfway between two thumbnails. */
const COPY_PLACES: readonly ThumbPlace[] = (() => {
  const rand = mulberry32(COPIES.seed + 1);
  return Array.from({ length: COPIES.large }, (_, i): ThumbPlace => {
    const side = i % 2 === 0 ? 0 : 1;
    return {
      side,
      u: rand(),
      v: (((i >> 1) + 0.5 * side + 0.75) / placesOn(side)) % 1,
      size: lerpRange(COPIES.largeSize, rand()),
      phase: rand() * 2 * Math.PI,
      turn: turnRate(rand),
    };
  });
})();

export const DEFAULT_BACKDROP: BackdropState = {
  mode: 'table',
  blend: 0,
  lampRadius: 1,
  yaw: 0,
  lights: makeLights(),
  snow: makeSnow(),
  thumbs: [],
  copies: null,
  arrival: 0,
  area: { top: 0, right: 0, bottom: 0, left: 0 },
  paper: null,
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

/**
 * Where a flake `size` pixels wide is drawn at `time` seconds, and its alpha factor from the clear
 * disc (0..1).
 */
export function snowPosition(
  flake: SnowFlake,
  w: number,
  h: number,
  centre: { x: number; y: number },
  time: number,
  size: number = flake.size,
): { x: number; y: number; fade: number } {
  // It comes in and goes out whole, out of sight.
  const edge = Math.max(4, size);
  const span = h + 2 * edge;
  const y = ((((flake.v * h + flake.speed * time) % span) + span) % span) - edge;
  const x = flake.u * w + WINDOW.sway * Math.sin(flake.phase + time * WINDOW.swayRate * Math.PI);
  const d = Math.hypot(x - centre.x, y - centre.y);
  const clear = clearRadius(w, h);
  const fade = Math.min(1, Math.max(0, (d - clear - size) / (WINDOW.fadeShare * Math.min(w, h))));
  return { x, y, fade };
}

/**
 * Paints the backdrop into `ctx`, whose size is `w` × `h` CSS pixels (the context's transform
 * already maps CSS pixels to device pixels). `timeSeconds` drives the snow; `still` places the
 * thumbnails where they can be seen without moving.
 */
export function paintBackdrop(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  state: BackdropState = DEFAULT_BACKDROP,
  timeSeconds = 0,
  still = false,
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

  // Over the vignette, which would all but hide them in the corners they drift through.
  const shown = Math.max(blend, state.arrival);
  if (shown > 0 && (state.thumbs.length > 0 || state.copies)) {
    paintDrifting(ctx, w, h, state, centre, blend, still ? null : timeSeconds);
  }

  // Static grain; it also breaks up banding in the dark gradients.
  const grain = grainFor(ctx);
  if (grain) {
    ctx.fillStyle = grain;
    ctx.fillRect(0, 0, w, h);
  }
}

/** Where a thumbnail is drawn at `time` seconds, its turn, and its alpha factor (0..1). */
function thumbPosition(
  place: ThumbPlace,
  w: number,
  h: number,
  state: BackdropState,
  centre: { x: number; y: number },
  time: number,
): { x: number; y: number; r: number; turn: number; fade: number; path: number } {
  const { area, paper } = state;
  const r = place.size / 2;
  const clear = clearRadius(w, h);
  const mid = state.lanes ?? centre;
  const right = w - area.right;
  // The lane: the band beside the clear disc, or a strip along the edge where there is none.
  const beside = place.side === 0 ? mid.x - clear - area.left : right - mid.x - clear;
  const lane = Math.max(THUMBS.lane, beside);
  const from = place.side === 0 ? area.left : right - lane;
  const room = Math.max(0, lane - place.size - 2 * THUMBS.sway);
  const swing = place.phase + time * THUMBS.swayRate * 2 * Math.PI;
  const x = from + r + THUMBS.sway * (1 + Math.sin(swing)) + place.u * room;
  const bottom = h - area.bottom;
  const span = Math.max(1, bottom - area.top);
  // Down the lane, passing over the part the clear disc hides from a flake in the lane's middle,
  // so a narrow screen is not empty while they cross it. The part is one for the whole side.
  const reach = clear + THUMBS.size[1] / 2;
  const half = Math.sqrt(Math.max(0, reach ** 2 - (from + lane / 2 - mid.x) ** 2));
  const hideFrom = Math.max(0, mid.y - half - area.top);
  const hidden = Math.max(0, Math.min(span, mid.y + half - area.top) - hideFrom);
  const path = Math.max(1, span - hidden);
  const along = (place.v * path + THUMBS.speed[place.side] * time) % path;
  const y = area.top + along + (along > hideFrom ? hidden : 0);
  let gap = Math.min(Math.hypot(x - centre.x, y - centre.y) - clear, y - area.top, bottom - y);
  if (paper) {
    const near = nearestInHull(paper, [x, y]);
    gap = Math.min(gap, Math.hypot(near[0] - x, near[1] - y));
  }
  const fade = Math.min(1, Math.max(0, (gap - r - THUMBS.gap) / THUMBS.fade));
  return { x, y, r, turn: place.phase + place.turn * time, fade, path };
}

/**
 * What drifts in the lanes at `time` seconds, null standing it still, each in clear view: the kept
 * snowflakes' thumbnails and, in the window only (`blend`), the open flake's large copies, but not
 * on a side too short to hold one between two thumbnails.
 */
function paintDrifting(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  state: BackdropState,
  centre: { x: number; y: number },
  blend: number,
  time: number | null,
): void {
  const placed: { x: number; y: number; r: number }[] = [];
  const span = Math.max(1, h - state.area.top - state.area.bottom);
  ctx.save();
  ctx.imageSmoothingQuality = 'high';
  const draw = (place: ThumbPlace, image: CanvasImageSource, alpha: number, copy: boolean) => {
    let spot = thumbPosition(place, w, h, state, centre, time ?? 0);
    if (time === null) {
      const step = span / THUMBS.speed[place.side] / THUMBS.stillSteps;
      const free = (s: typeof spot): boolean =>
        s.fade >= 1 && placed.every((p) => Math.hypot(p.x - s.x, p.y - s.y) > p.r + s.r);
      for (let k = 1; k < THUMBS.stillSteps && !free(spot); k++) {
        spot = thumbPosition(place, w, h, state, centre, k * step);
      }
      if (!free(spot)) return;
      placed.push(spot);
    } else if (copy && spot.path / placesOn(place.side) < place.size + THUMBS.size[1]) return;
    if (spot.fade <= 0) return;
    ctx.globalAlpha = alpha * spot.fade;
    drawTurned(ctx, image, spot.x, spot.y, place.size, spot.turn);
  };
  const shown = Math.max(blend, state.arrival);
  for (const [i, place] of THUMB_PLACES.entries()) {
    const image = state.thumbs[i];
    if (image) draw(place, image, shown * THUMBS.alpha, false);
  }
  const { copies } = state;
  if (copies && blend > 0) {
    for (const place of COPY_PLACES) draw(place, copies.large, blend * COPIES.alpha, true);
  }
  ctx.restore();
}

/** An image centred on (x, y), `size` wide and turned by `turn`. */
function drawTurned(
  ctx: CanvasRenderingContext2D,
  image: CanvasImageSource,
  x: number,
  y: number,
  size: number,
  turn: number,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(turn);
  ctx.drawImage(image, -size / 2, -size / 2, size, size);
  ctx.restore();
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
  ctx.imageSmoothingQuality = 'high';
  for (const flake of state.snow) {
    const copy = state.copies && flake.copy;
    const { x, y, fade } = snowPosition(flake, w, h, centre, time, copy?.size);
    if (fade <= 0) continue;
    ctx.globalAlpha = blend * flake.alpha * fade;
    if (state.copies && copy) {
      drawTurned(ctx, state.copies.small, x, y, copy.size, flake.phase + copy.turn * time);
      continue;
    }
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
