// The reveal: how the folded stack opens into the flat flake, where the camera
// is while it does, and how the flake rises and turns once it is flat.
//
// Unfold progress p runs 0 (folded) to 1 (flat). The folds open one after
// another, the last one made first, each over its share of p (UNFOLD_SHARES in
// layout.ts) and eased in and out, so each fold starts and ends at rest and
// there is no jump where one fold hands over to the next.
//
// The camera keeps everything unfolded so far in frame. It starts where the cutting
// view's home framing is, so the wedge does not change size when the controls go.
// Its target moves with the folds, from there to the sheet's centre O, and its
// height eases over the first fold from the cutting view's to one that keeps every
// corner of every layer inside a circle REVEAL_FIT_MARGIN wider than the corners'
// own, on the shorter side of the screen. Layers that swing up toward the camera
// mid-fold are measured where they are, perspective included, and every corner stays
// inside the screen (REVEAL_SCREEN_MARGIN), so the paper never leaves the frame. The
// height is planned once per sheet and screen (`revealPath`) so it pulls back in one
// smooth breath.
//
// The reveal is one timeline, a function of time from the tap. `revealFrame` gives
// every channel at a moment: the hush (still folded, the camera easing onto the
// path), the unfold, then the lift, where the flat flake rises toward the camera
// and turns about the screen's vertical axis, easing out, to end face-on; and the
// look (scale, lights, shadow, backdrop, lamp): the lamp pool narrows in the hush; at the
// end of each fold the flake settles with a small scale overshoot (REVEAL_SETTLE); over the
// lift the backdrop, the rim and key lights and the shadow move together from the table's
// (REVEAL_LOOK) to the lifted flake's (REVEAL_OPEN_LOOK). `revealCues` lists the moments
// something happens once: the hush begins, each fold ends, the snow burst, the
// Present state. The stage applies the frames and publishes frames and cues.
//
// While it unfolds, the paper also turns about the screen's normal (`spin`), from
// the cutting view's `90° − ω/2` to OPEN_SPIN, so the open flake rests with edge A,
// a mirror line, straight up. Seen from behind, a flake with an upright mirror line
// is the same picture, so the lift's turn runs from −turn to 0: it starts at a pose
// that looks like the one the unfold ended on, and every reveal ends at yaw 0.
//
// Folding back runs the other way in 0.9 s (`foldBackFrame`): the flake turns
// face-on and comes down while the folds close, first opened last, and the paper
// turns back to the cutting view's angle. Its camera
// (`foldBackPath`) glides from where it is to the cutting view, pulling back
// only as far as the closing layers need to stay inside the screen.
//
// Pure arithmetic: no three.js, no DOM.

import {
  layerMatrix,
  layerMatrixInto,
  mat4Apply,
  unfoldAngles,
  type FoldPlan,
  type Vec2,
} from '../core/symmetry.ts';
import {
  CAMERA_FOV_DEG,
  FOLD_BACK_FIT_MARGIN,
  FOLD_BACK_TIMING,
  OPEN_SPIN,
  REVEAL_CAMERA_SMOOTHING,
  REVEAL_FIT_MARGIN,
  REVEAL_HUSH,
  REVEAL_LIFT,
  REVEAL_LOOK,
  REVEAL_OPEN_LOOK,
  REVEAL_SCREEN_MARGIN,
  REVEAL_SETTLE,
  REVEAL_TIMING,
  THICKNESS,
  UNFOLD_SHARES,
} from './layout.ts';
import { wedgeAngle } from './view.ts';

/** Which timing a reveal plays: the first of a session, or a quicker later one. */
export type RevealKind = keyof typeof REVEAL_TIMING;

/** Where the camera is during the reveal, in world (turned paper) coordinates. */
export interface RevealCamera {
  /** The point straight below the camera. */
  cx: number;
  cy: number;
  /** Height above the table. */
  distance: number;
}

/**
 * How the flake and its surroundings look at a moment of the reveal or the fold-back, apart
 * from where things are: the stage applies the first four, the backdrop reads the last two.
 */
export interface RevealLook {
  /** The whole flake's scale; 1 is its own size. */
  scale: number;
  /** Intensity of the cool rim light from behind. */
  rim: number;
  /** Intensity of the key light. */
  key: number;
  /** The shadow under the paper, as a share of its full opacity (SHADOW.alpha). */
  shadow: number;
  /** The backdrop's cross-fade, 0 "table" to 1 "window". */
  backdropBlend: number;
  /** The lamp pool's radius, as a multiple of its resting radius. */
  lampRadius: number;
}

/** The reveal at one moment: every channel, apart from the camera, which the stage plans. */
export interface RevealFrame extends RevealLook {
  /** Unfold progress, 0 folded to 1 flat. */
  p: number;
  /** How far the flake has risen toward the camera, in paper units. */
  lift: number;
  /** The flake's turn about the screen's vertical axis, in radians; 0 is face-on. */
  yaw: number;
  /** The paper's turn about the screen's normal, in radians (the paper group's z turn). */
  spin: number;
  /**
   * The camera's eased progress during the hush from wherever it was to the reveal's path,
   * 0 to 1; 1 from the end of the hush on.
   */
  hush: number;
  /**
   * How far the paper has moved from where the cutting view shows it (the middle of the area
   * the bars leave free) to the middle of the canvas, 0 to 1: it moves with the first fold.
   */
  centred: number;
}

/** Something that happens once in a reveal, at `t` seconds from the tap. */
export type RevealCue =
  /** The tap: controls go, the hush begins. */
  | { type: 'hush'; t: number }
  /** A fold has finished opening; `index` counts in opening order from 0. */
  | { type: 'foldEnd'; t: number; index: number }
  /** The snow burst leaves from behind the flake. */
  | { type: 'burst'; t: number }
  /** The lift has ended face-on: the Present state begins. */
  | { type: 'present'; t: number };

const clamp01 = (t: number): number => Math.min(1, Math.max(0, t));

/** Cubic ease in and out on [0, 1]. */
export function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
}

/** Cubic ease out on [0, 1]: quick start, gentle arrival. */
export function easeOutCubic(t: number): number {
  return 1 - (1 - t) ** 3;
}

/** Each fold's share of the unfold, in opening order, for a plan. */
export function unfoldShares(plan: FoldPlan): readonly number[] {
  const shares = UNFOLD_SHARES[plan.accordions.length];
  if (!shares) throw new Error(`no unfold shares for ${plan.accordions.length} folds`);
  return shares;
}

/** The fold angles (π folded, 0 open) at unfold progress p, clamped to [0, 1]. */
export function unfoldThetas(plan: FoldPlan, p: number): number[] {
  return unfoldAngles(plan, clamp01(p), unfoldShares(plan), easeInOutCubic);
}

function turn(p: Vec2, angle: number): [number, number] {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return [c * p[0] - s * p[1], s * p[0] + c * p[1]];
}

/**
 * The paper's turn about z at unfold progress p: the cutting view's angle folded, OPEN_SPIN
 * flat (edge A straight up), eased in and out so it starts and ends at rest.
 */
export function revealSpin(plan: FoldPlan, p: number): number {
  const from = wedgeAngle(plan);
  return from + (OPEN_SPIN - from) * easeInOutCubic(clamp01(p));
}

/** Where the first fold ends, as unfold progress p. */
function firstFoldEnd(plan: FoldPlan): number {
  const folds = plan.accordions.length;
  if (folds <= 1) return 1;
  const shares = unfoldShares(plan);
  let total = 0;
  for (let s = 0; s < folds; s++) total += shares[s]!;
  return shares[0]! / total;
}

/** The first fold's own eased progress at unfold progress p, 0 to 1. */
function firstFoldEase(plan: FoldPlan, p: number): number {
  return easeInOutCubic(clamp01(p / firstFoldEnd(plan)));
}

interface Circle {
  x: number;
  y: number;
  r: number;
}

const holds = (c: Circle, p: Vec2): boolean => Math.hypot(p[0] - c.x, p[1] - c.y) <= c.r + 1e-9;

function circleOf2(a: Vec2, b: Vec2): Circle {
  return {
    x: (a[0] + b[0]) / 2,
    y: (a[1] + b[1]) / 2,
    r: Math.hypot(a[0] - b[0], a[1] - b[1]) / 2,
  };
}

function circleOf3(a: Vec2, b: Vec2, c: Vec2): Circle {
  const d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]));
  if (Math.abs(d) < 1e-12) {
    // In a line: the widest pair's circle holds all three.
    return [circleOf2(a, b), circleOf2(a, c), circleOf2(b, c)].reduce((m, q) =>
      q.r > m.r ? q : m,
    );
  }
  const aa = a[0] ** 2 + a[1] ** 2;
  const bb = b[0] ** 2 + b[1] ** 2;
  const cc = c[0] ** 2 + c[1] ** 2;
  const x = (aa * (b[1] - c[1]) + bb * (c[1] - a[1]) + cc * (a[1] - b[1])) / d;
  const y = (aa * (c[0] - b[0]) + bb * (a[0] - c[0]) + cc * (b[0] - a[0])) / d;
  return { x, y, r: Math.hypot(a[0] - x, a[1] - y) };
}

/** The smallest circle around a set of points (incremental, exact; the sets here are small). */
function enclosingCircle(points: readonly Vec2[]): Circle {
  let c: Circle = { x: points[0]![0], y: points[0]![1], r: 0 };
  for (let i = 1; i < points.length; i++) {
    if (holds(c, points[i]!)) continue;
    c = { x: points[i]![0], y: points[i]![1], r: 0 };
    for (let j = 0; j < i; j++) {
      if (holds(c, points[j]!)) continue;
      c = circleOf2(points[i]!, points[j]!);
      for (let k = 0; k < j; k++) {
        if (!holds(c, points[k]!)) c = circleOf3(points[i]!, points[j]!, points[k]!);
      }
    }
  }
  return c;
}

/** Every corner of every layer at the given fold angles, in paper coordinates with height. */
function corners(plan: FoldPlan, thetas: readonly number[]): [number, number, number][] {
  const out: [number, number, number][] = [];
  for (let k = 0; k < plan.layers; k++) {
    const m = layerMatrix(plan, k, thetas, THICKNESS);
    for (const v of plan.wedge) out.push(mat4Apply(m, [v[0], v[1], 0]));
  }
  return out;
}

let cornerBuffer = new Float64Array(0);
const cornerMatrix = new Float64Array(16);

/**
 * `corners` as x, y, z triples in one buffer that is reused from call to call (read it before
 * the next call): what the camera checks every frame, without allocating.
 */
function cornerTriples(plan: FoldPlan, thetas: readonly number[]): Float64Array {
  const size = plan.layers * plan.wedge.length * 3;
  if (cornerBuffer.length !== size) cornerBuffer = new Float64Array(size);
  let o = 0;
  for (let k = 0; k < plan.layers; k++) {
    const m = layerMatrixInto(cornerMatrix, plan, k, thetas, THICKNESS);
    for (const [x, y] of plan.wedge) {
      cornerBuffer[o++] = m[0]! * x + m[4]! * y + m[12]!;
      cornerBuffer[o++] = m[1]! * x + m[5]! * y + m[13]!;
      cornerBuffer[o++] = m[2]! * x + m[6]! * y + m[14]!;
    }
  }
  return cornerBuffer;
}

/** Where the unfold's camera starts: the cutting view's home camera, in paper coordinates. */
export interface RevealStart {
  /** The point straight below the camera, in paper (not turned) coordinates. */
  readonly target: Vec2;
  /** Height above the table. */
  readonly distance: number;
}

/**
 * The camera's path through one unfold, for a plan, a canvas aspect (width ÷ height) and the
 * cutting view's home camera. Built once per sheet and screen size; `revealCamera` reads it
 * at any p.
 */
export interface RevealPath {
  /** Where each fold's opening starts and ends, in p: folds + 1 entries from 0 to 1. */
  readonly bounds: readonly number[];
  /** The target at each of those moments, in paper coordinates: the cutting view's centre,
   * then the centre of the smallest circle around what lies flat once each fold is open. */
  readonly targets: readonly Vec2[];
  /** Camera height per unit of corner distance from the target (the fit's slope). */
  readonly slope: number;
  /** Tangents of the screen's half-angles, narrowed by REVEAL_SCREEN_MARGIN. */
  readonly tanX: number;
  readonly tanY: number;
  /** Camera heights sampled evenly over p, each at least what that moment needs. */
  readonly heights: Float64Array;
  /** The same for a later reveal: its quicker unfold takes the breath spread wider. */
  readonly laterHeights: Float64Array;
}

/** Where the target is at progress p: it moves with each fold, on that fold's own ease. */
function targetAt(path: Pick<RevealPath, 'bounds' | 'targets'>, p: number): Vec2 {
  const { bounds, targets } = path;
  let s = bounds.length - 2;
  while (s > 0 && p < bounds[s]!) s--;
  const local = clamp01((p - bounds[s]!) / (bounds[s + 1]! - bounds[s]!));
  const e = easeInOutCubic(local);
  const a = targets[s]!;
  const b = targets[s + 1]!;
  return [a[0] + (b[0] - a[0]) * e, a[1] + (b[1] - a[1]) * e];
}

/** The least camera height that keeps every corner inside the grown circle, perspective included. */
function heightNeeded(
  path: Pick<RevealPath, 'slope'>,
  points: readonly [number, number, number][],
  target: Vec2,
): number {
  let height = 0;
  for (const [x, y, z] of points) {
    // Seen from height d, a corner r from the target at height z sits at r / (d − z) of
    // tan: keep that within the fit's tan, so d ≥ z + slope · r.
    height = Math.max(height, z + path.slope * Math.hypot(x - target[0], y - target[1]));
  }
  return height;
}

/**
 * The least height above `target` that keeps every corner inside the screen narrowed by
 * REVEAL_SCREEN_MARGIN, perspective included, with the paper turned by `spin` on screen.
 */
function screenHeight(
  path: Pick<RevealPath, 'tanX' | 'tanY'>,
  points: Float64Array,
  target: Vec2,
  spin: number,
): number {
  const c = Math.cos(spin);
  const s = Math.sin(spin);
  let height = 0;
  for (let i = 0; i < points.length; i += 3) {
    const z = points[i + 2]!;
    const dx = points[i]! - target[0];
    const dy = points[i + 1]! - target[1];
    const reach = Math.max(
      Math.abs(c * dx - s * dy) / path.tanX,
      Math.abs(s * dx + c * dy) / path.tanY,
    );
    height = Math.max(height, z + reach);
  }
  return height;
}

/** The lower of the running highest from the start and from the end: one rise, one settle. */
function oneBreath(need: Float64Array): Float64Array {
  const last = need.length - 1;
  const fromStart = new Float64Array(last + 1);
  const fromEnd = new Float64Array(last + 1);
  for (let i = 0; i <= last; i++) fromStart[i] = Math.max(need[i]!, i > 0 ? fromStart[i - 1]! : 0);
  for (let i = last; i >= 0; i--) fromEnd[i] = Math.max(need[i]!, i < last ? fromEnd[i + 1]! : 0);
  return need.map((_, i) => Math.min(fromStart[i]!, fromEnd[i]!));
}

/**
 * Widens by the highest within `spread` samples, then averages over the same window: every
 * value averaged is at least the value at the centre, so the result never falls below it.
 */
function soften(values: Float64Array, spread: number): Float64Array {
  const last = values.length - 1;
  const wide = values.map((_, i) => {
    let m = -Infinity;
    for (let j = Math.max(0, i - spread); j <= Math.min(last, i + spread); j++) {
      m = Math.max(m, values[j]!);
    }
    return m;
  });
  return wide.map((_, i) => {
    let sum = 0;
    let count = 0;
    for (let j = Math.max(0, i - spread); j <= Math.min(last, i + spread); j++) {
      sum += wide[j]!;
      count += 1;
    }
    return sum / count;
  });
}

/**
 * Plans the camera for an unfold that starts at the cutting view's home camera `start`.
 * The comfortable height (the circle fit) rises and falls as layers swing up toward the
 * camera; the path keeps one breath of it: it never comes closer and then pulls back again,
 * widened and softened by REVEAL_CAMERA_SMOOTHING so it has no corners. Over the first fold
 * the height eases from the cutting view's to that one, as the target does, never lower than
 * what keeps every corner on screen; what that adds is kept to one breath and softened too.
 */
export function revealPath(plan: FoldPlan, aspect: number, start: RevealStart): RevealPath {
  const tanHalf = Math.tan(((CAMERA_FOV_DEG / 2) * Math.PI) / 180);
  const slope = (1 + REVEAL_FIT_MARGIN) / (tanHalf * Math.min(1, aspect));
  const tanY = tanHalf / (1 + REVEAL_SCREEN_MARGIN);
  const tanX = tanY * aspect;
  const folds = plan.accordions.length;
  const shares = unfoldShares(plan).slice(0, folds);
  const total = shares.reduce((a, b) => a + b, 0);
  const bounds = [0];
  const targets: Vec2[] = [[start.target[0], start.target[1]]];
  const thetas = plan.accordions.map(() => Math.PI);
  for (let s = 0; s < folds; s++) {
    bounds.push(s === folds - 1 ? 1 : bounds[s]! + shares[s]! / total);
    thetas[folds - 1 - s] = 0;
    const c = enclosingCircle(corners(plan, thetas).map(([x, y]) => [x, y] as Vec2));
    targets.push(s === folds - 1 ? [0, 0] : [c.x, c.y]);
  }
  const { samples, spread, laterSpread } = REVEAL_CAMERA_SMOOTHING;
  const partial = { bounds, targets, slope, tanX, tanY };
  const need = new Float64Array(samples + 1);
  const hard = new Float64Array(samples + 1);
  const ease = new Float64Array(samples + 1);
  for (let i = 0; i <= samples; i++) {
    const p = i / samples;
    const target = targetAt(partial, p);
    const points = corners(plan, unfoldThetas(plan, p));
    need[i] = heightNeeded(partial, points, target);
    hard[i] = screenHeight(
      partial,
      cornerTriples(plan, unfoldThetas(plan, p)),
      target,
      revealSpin(plan, p),
    );
    ease[i] = firstFoldEase(plan, p);
  }
  const settled = oneBreath(need);
  const heightsFor = (width: number): Float64Array => {
    const comfort = soften(settled, width);
    comfort[samples] = settled[samples]!;
    // From the cutting view's height to the comfortable one over the first fold, then whatever
    // more the screen needs, as one breath, softened and added back.
    const glide = comfort.map((c, i) => start.distance + (c - start.distance) * ease[i]!);
    const breath = oneBreath(glide.map((g, i) => Math.max(g, hard[i]!)));
    const extra = soften(
      breath.map((b, i) => b - glide[i]!),
      width,
    );
    const heights = glide.map((g, i) => g + extra[i]!);
    // The ends are exact: the cutting view at the start, the whole sheet's fit at the end.
    heights[0] = Math.max(start.distance, hard[0]!);
    heights[samples] = glide[samples]!;
    return heights;
  };
  return { ...partial, heights: heightsFor(spread), laterHeights: heightsFor(laterSpread) };
}

/**
 * The camera at unfold progress p, with `thetas` the fold angles at p. Reads the planned
 * path, and checks it against what this moment needs to keep every corner on screen, so the
 * paper is never clipped even between the path's samples.
 */
export function revealCamera(
  plan: FoldPlan,
  path: RevealPath,
  thetas: readonly number[],
  p: number,
  kind: RevealKind = 'first',
): RevealCamera {
  const q = clamp01(p);
  const target = targetAt(path, q);
  const heights = kind === 'later' ? path.laterHeights : path.heights;
  const last = heights.length - 1;
  const at = q * last;
  const i = Math.min(last - 1, Math.floor(at));
  const f = at - i;
  const planned = heights[i]! * (1 - f) + heights[i + 1]! * f;
  const spin = revealSpin(plan, q);
  const distance = Math.max(planned, screenHeight(path, cornerTriples(plan, thetas), target, spin));
  const [cx, cy] = turn(target, spin);
  return { cx, cy, distance };
}

/** The reveal's length in seconds, present segment included. */
export function revealDuration(kind: RevealKind): number {
  const t = REVEAL_TIMING[kind];
  return t.hush + t.unfold + t.lift + t.present;
}

/** When the reveal's animation ends, in seconds from the tap: the end of the lift. */
export function revealEnd(kind: RevealKind): number {
  const t = REVEAL_TIMING[kind];
  return t.hush + t.unfold + t.lift;
}

/** A frame with every channel at rest, to fill in place. */
export function restingRevealFrame(): RevealFrame {
  return { p: 0, lift: 0, yaw: 0, spin: 0, hush: 0, centred: 0, ...REVEAL_LOOK };
}

/**
 * The flake's scale at t seconds from the tap: 1, but for a smooth pulse of REVEAL_SETTLE's
 * overshoot (sin²) over its `seconds` after each fold ends.
 */
function settleScale(kind: RevealKind, plan: FoldPlan, t: number): number {
  const timing = REVEAL_TIMING[kind];
  const folds = plan.accordions.length;
  const shares = unfoldShares(plan);
  let total = 0;
  for (let s = 0; s < folds; s++) total += shares[s]!;
  let end = 0;
  for (let s = 0; s < folds; s++) {
    end = s === folds - 1 ? 1 : end + shares[s]! / total;
    const u = (t - timing.hush - timing.unfold * end) / REVEAL_SETTLE.seconds;
    if (u > 0 && u < 1)
      return REVEAL_LOOK.scale * (1 + REVEAL_SETTLE.overshoot * Math.sin(Math.PI * u) ** 2);
  }
  return REVEAL_LOOK.scale;
}

/** Puts the look channels at their resting values into `out`. */
function restLook(out: RevealLook): void {
  out.scale = REVEAL_LOOK.scale;
  out.rim = REVEAL_LOOK.rim;
  out.key = REVEAL_LOOK.key;
  out.shadow = REVEAL_LOOK.shadow;
  out.backdropBlend = REVEAL_LOOK.backdropBlend;
  out.lampRadius = REVEAL_LOOK.lampRadius;
}

/**
 * Puts the look `open` of the way from the table (REVEAL_LOOK) to the lifted flake
 * (REVEAL_OPEN_LOOK) into `out`: the backdrop's blend, the rim and key lights and the shadow
 * move together, so the reveal and the fold-back share one channel.
 */
function openLook(out: RevealLook, open: number): void {
  restLook(out);
  out.backdropBlend = open;
  out.rim = REVEAL_LOOK.rim + (REVEAL_OPEN_LOOK.rim - REVEAL_LOOK.rim) * open;
  out.key = REVEAL_LOOK.key + (REVEAL_OPEN_LOOK.key - REVEAL_LOOK.key) * open;
  out.shadow = REVEAL_LOOK.shadow + (REVEAL_OPEN_LOOK.shadow - REVEAL_LOOK.shadow) * open;
}

/**
 * The reveal at t seconds from the tap, for a plan: every channel. Fills `out` when given (the
 * stage passes one it keeps, so playing allocates nothing), else a new frame.
 */
export function revealFrame(
  kind: RevealKind,
  plan: FoldPlan,
  t: number,
  out: RevealFrame = restingRevealFrame(),
): RevealFrame {
  const timing = REVEAL_TIMING[kind];
  const lifting = t >= timing.hush + timing.unfold;
  const rise = easeOutCubic(clamp01((t - timing.hush - timing.unfold) / timing.lift));
  out.p = clamp01((t - timing.hush) / timing.unfold);
  out.lift = REVEAL_LIFT * rise;
  // Face-on until the lift; then from −turn (the same picture: a whole turn, or the back of a
  // flake whose mirror line is upright) easing to exactly 0.
  out.yaw = !lifting || rise === 1 ? 0 : -timing.turn * (1 - rise);
  out.spin = revealSpin(plan, out.p);
  out.hush = t < timing.hush ? easeInOutCubic(clamp01(t / timing.hush)) : 1;
  out.centred = firstFoldEase(plan, out.p);
  // Over the whole lift the backdrop cross-fades from the table to the window, the rim light
  // rises, the key drops and the shadow fades.
  openLook(out, easeInOutCubic(clamp01((t - timing.hush - timing.unfold) / timing.lift)));
  // The hush narrows the lamp pool; each fold settles with a small overshoot.
  out.lampRadius =
    REVEAL_LOOK.lampRadius + (REVEAL_HUSH.lampRadius - REVEAL_LOOK.lampRadius) * out.hush;
  out.scale = settleScale(kind, plan, t);
  return out;
}

/**
 * The reveal's cues for a plan, in the order they happen: the hush at the tap, the end of each
 * fold's opening (at the same shares of the unfold as `unfoldThetas`), the snow burst during
 * the lift, and the Present state at the end of the lift.
 */
export function revealCues(kind: RevealKind, plan: FoldPlan): RevealCue[] {
  const timing = REVEAL_TIMING[kind];
  const folds = plan.accordions.length;
  const shares = unfoldShares(plan).slice(0, folds);
  const total = shares.reduce((a, b) => a + b, 0);
  const cues: RevealCue[] = [{ type: 'hush', t: 0 }];
  let end = 0;
  for (let index = 0; index < folds; index++) {
    end = index === folds - 1 ? 1 : end + shares[index]! / total;
    cues.push({ type: 'foldEnd', t: timing.hush + timing.unfold * end, index });
  }
  cues.push({ type: 'burst', t: timing.hush + timing.unfold + timing.burst });
  cues.push({ type: 'present', t: revealEnd(kind) });
  return cues;
}

/** Where folding back starts from: the pose the flake is in when it begins. */
export interface FoldBackStart {
  p: number;
  lift: number;
  yaw: number;
  pitch: number;
  /** The paper group's turn about z. */
  spin: number;
  /** The backdrop's blend when folding back starts (1 when the window is fully shown). */
  blend: number;
  /** The lamp pool's radius when folding back starts, as a multiple of its resting radius. */
  lamp: number;
}

/**
 * The fold-back at one moment: the flake's pose, how far the camera is on its way home, and
 * the same look channels as the reveal.
 */
export interface FoldBackFrame extends RevealLook {
  p: number;
  lift: number;
  yaw: number;
  pitch: number;
  /** The paper group's turn about z, back to the cutting view's angle as the folds close. */
  spin: number;
  /** The camera's progress from where it started to the cutting view, 0 to 1. */
  home: number;
}

/** A fold-back frame with every channel at rest, to fill in place. */
export function restingFoldBackFrame(): FoldBackFrame {
  return { p: 0, lift: 0, yaw: 0, pitch: 0, spin: 0, home: 0, ...REVEAL_LOOK };
}

/** Linear progress, 0 to 1, of time t through a window [from, to] in seconds. */
function through(t: number, [from, to]: readonly [number, number]): number {
  return clamp01((t - from) / (to - from));
}

/** Eased progress, 0 to 1, of time t through a window [from, to] in seconds. */
function windowed(t: number, window: readonly [number, number]): number {
  return easeInOutCubic(through(t, window));
}

/**
 * The fold-back at t seconds: the flake turns to the nearest face-on angle and comes down,
 * and the folds close in reverse order, the paper turning back to the cutting view's angle,
 * while the camera heads home (FOLD_BACK_TIMING). Fills `out` when given, else a new frame.
 */
export function foldBackFrame(
  plan: FoldPlan,
  start: FoldBackStart,
  t: number,
  out: FoldBackFrame = restingFoldBackFrame(),
): FoldBackFrame {
  const timing = FOLD_BACK_TIMING;
  const face = windowed(t, timing.turn);
  // Linear: each fold's own ease inside its share starts and ends it at rest.
  const fold = through(t, timing.fold);
  const faceOn = Math.round(start.yaw / (2 * Math.PI)) * 2 * Math.PI;
  out.p = start.p * (1 - fold);
  out.lift = start.lift * (1 - windowed(t, timing.lower));
  out.yaw = start.yaw + (faceOn - start.yaw) * face;
  out.pitch = start.pitch * (1 - face);
  out.spin = start.spin + (wedgeAngle(plan) - start.spin) * easeInOutCubic(fold);
  out.home = windowed(t, timing.camera);
  // The window gives way to the table, and the lights and the shadow return to the table's,
  // while the flake turns face-on.
  openLook(out, start.blend * (1 - face));
  // The lamp pool widens again as the camera heads home.
  out.lampRadius = start.lamp + (REVEAL_LOOK.lampRadius - start.lamp) * out.home;
  return out;
}

/** The camera's plan for one fold-back: where it starts, where it ends, its heights over time. */
export interface FoldBackPath {
  readonly from: RevealCamera;
  readonly to: RevealCamera;
  /** Camera heights sampled evenly over the fold-back's duration. */
  readonly heights: Float64Array;
  /** Tangents of the screen's half-angles, narrowed by FOLD_BACK_FIT_MARGIN. */
  readonly tanX: number;
  readonly tanY: number;
}

/** The camera's centre at a moment of the fold-back. */
function foldBackTarget(path: Pick<FoldBackPath, 'from' | 'to'>, home: number): Vec2 {
  const { from, to } = path;
  return [from.cx + (to.cx - from.cx) * home, from.cy + (to.cy - from.cy) * home];
}

/**
 * The least height above `target` (world coordinates) that keeps every corner on screen,
 * lift and perspective included: each corner within the narrowed half-angles on both axes.
 */
function screenNeed(
  plan: FoldPlan,
  path: Pick<FoldBackPath, 'tanX' | 'tanY'>,
  thetas: readonly number[],
  lift: number,
  spin: number,
  target: Vec2,
): number {
  const c = Math.cos(spin);
  const s = Math.sin(spin);
  const points = cornerTriples(plan, thetas);
  let height = 0;
  for (let i = 0; i < points.length; i += 3) {
    const x = points[i]!;
    const y = points[i + 1]!;
    const z = points[i + 2]!;
    // The corner turned by `spin`, as `turn` does.
    const wx = c * x - s * y;
    const wy = s * x + c * y;
    const reach = Math.max(
      Math.abs(wx - target[0]) / path.tanX,
      Math.abs(wy - target[1]) / path.tanY,
    );
    height = Math.max(height, z + lift + reach);
  }
  return height;
}

/**
 * Plans the camera for a fold-back from camera `from` to the cutting view's camera `to`.
 * The height glides from one to the other, and wherever the closing layers would leave the
 * screen it pulls back just enough, as one breath (as `revealPath`), smoothed.
 */
export function foldBackPath(
  plan: FoldPlan,
  aspect: number,
  start: FoldBackStart,
  from: RevealCamera,
  to: RevealCamera,
): FoldBackPath {
  const tan = Math.tan(((CAMERA_FOV_DEG / 2) * Math.PI) / 180) / (1 + FOLD_BACK_FIT_MARGIN);
  const partial = { from, to, tanX: tan * aspect, tanY: tan };
  const { samples, spread } = FOLD_BACK_TIMING;
  const glide = new Float64Array(samples + 1);
  const need = new Float64Array(samples + 1);
  for (let i = 0; i <= samples; i++) {
    const pose = foldBackFrame(plan, start, (i / samples) * FOLD_BACK_TIMING.duration);
    glide[i] = from.distance + (to.distance - from.distance) * pose.home;
    const target = foldBackTarget(partial, pose.home);
    const thetas = unfoldThetas(plan, pose.p);
    need[i] = Math.max(glide[i]!, screenNeed(plan, partial, thetas, pose.lift, pose.spin, target));
  }
  need[0] = from.distance;
  need[samples] = to.distance;
  // One breath: the lower of the running highest from the start and from the end.
  const fromStart = new Float64Array(samples + 1);
  const fromEnd = new Float64Array(samples + 1);
  for (let i = 0; i <= samples; i++)
    fromStart[i] = Math.max(need[i]!, i > 0 ? fromStart[i - 1]! : 0);
  for (let i = samples; i >= 0; i--) {
    fromEnd[i] = Math.max(need[i]!, i < samples ? fromEnd[i + 1]! : 0);
  }
  // What the breath adds over the glide is softened (widened, then averaged over the same
  // window, so it never falls below the need) and added back: the ends stay exact.
  const extra = need.map((_, i) => Math.min(fromStart[i]!, fromEnd[i]!) - glide[i]!);
  const wide = extra.map((_, i) => {
    let m = 0;
    for (let j = Math.max(0, i - spread); j <= Math.min(samples, i + spread); j++) {
      m = Math.max(m, extra[j]!);
    }
    return m;
  });
  const heights = wide.map((_, i) => {
    let sum = 0;
    let count = 0;
    for (let j = Math.max(0, i - spread); j <= Math.min(samples, i + spread); j++) {
      sum += wide[j]!;
      count += 1;
    }
    return glide[i]! + sum / count;
  });
  heights[0] = from.distance;
  heights[samples] = to.distance;
  return { ...partial, heights };
}

/**
 * The camera at t seconds into a fold-back, with the pose at t: the planned height, checked
 * against what this moment needs so the paper stays on screen between samples.
 */
export function foldBackCamera(
  plan: FoldPlan,
  path: FoldBackPath,
  pose: FoldBackFrame,
  thetas: readonly number[],
  t: number,
): RevealCamera {
  const [cx, cy] = foldBackTarget(path, pose.home);
  const last = path.heights.length - 1;
  const at = clamp01(t / FOLD_BACK_TIMING.duration) * last;
  const i = Math.min(last - 1, Math.floor(at));
  const f = at - i;
  const planned = path.heights[i]! * (1 - f) + path.heights[i + 1]! * f;
  if (at >= last) return { cx, cy, distance: path.to.distance };
  const distance = Math.max(
    planned,
    screenNeed(plan, path, thetas, pose.lift, pose.spin, [cx, cy]),
  );
  return { cx, cy, distance };
}

/**
 * What the stage publishes while the reveal or the fold-back plays (`Stage.onReveal`): every
 * frame drawn, and each reveal cue as it is passed, once and in order, before the frame that
 * passed it. A frame event is reused from frame to frame: read it during the call, do not keep it.
 */
export type RevealEvent = RevealFrameEvent | FoldBackFrameEvent | RevealCueEvent;

/**
 * A frame of the reveal, at `t` seconds from the tap. `fade` is 0, or, for a frame that jumps
 * (a skipped reveal, the reduced-motion reveal), how many milliseconds the jump is cross-faded
 * over: whatever paints from the frame should cross-fade to it over as long.
 */
export interface RevealFrameEvent {
  type: 'frame';
  timeline: 'reveal';
  kind: RevealKind;
  t: number;
  frame: RevealFrame;
  fade: number;
}

/** A frame of the fold-back, at `t` seconds from its start. `fade` is as for the reveal's frame. */
export interface FoldBackFrameEvent {
  type: 'frame';
  timeline: 'foldBack';
  t: number;
  frame: FoldBackFrame;
  fade: number;
}

/** A reveal cue, as the reveal passes it. */
export interface RevealCueEvent {
  type: 'cue';
  kind: RevealKind;
  cue: RevealCue;
}
