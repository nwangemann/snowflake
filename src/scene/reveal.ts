// The reveal: how the folded stack opens into the flat flake, where the camera
// is while it does, and how the flake rises and turns once it is flat.
//
// Unfold progress p runs 0 (folded) to 1 (flat). The folds open one after
// another, the last one made first, each over its share of p (UNFOLD_SHARES in
// layout.ts) and eased in and out, so each fold starts and ends at rest and
// there is no jump where one fold hands over to the next.
//
// The camera keeps everything unfolded so far in frame. Its target moves with
// the folds, from the folded wedge's centre to the sheet's centre O, and its
// height keeps every corner of every layer inside a circle REVEAL_FIT_MARGIN
// wider than the corners' own, on the shorter side of the screen. Layers that
// swing up toward the camera mid-fold are measured where they are, perspective
// included, so the paper never leaves the frame. The height is planned once per
// sheet and screen (`revealPath`) so it pulls back in one smooth breath.
//
// `revealPose` is the timeline as a function of time: hush (still folded),
// unfold, then the lift, where the flat flake rises toward the camera and turns
// about the screen's vertical axis, easing out, to end face-on.
//
// Folding back runs the other way in 0.9 s (`foldBackPose`): the flake turns
// face-on and comes down while the folds close, first opened last. Its camera
// (`foldBackPath`) glides from where it is to the cutting view, pulling back
// only as far as the closing layers need to stay inside the screen.
//
// Pure arithmetic: no three.js, no DOM.

import {
  layerMatrix,
  mat4Apply,
  unfoldAngles,
  type FoldPlan,
  type Vec2,
} from '../core/symmetry.ts';
import {
  CAMERA_FOV_DEG,
  FOLD_BACK_FIT_MARGIN,
  FOLD_BACK_TIMING,
  REVEAL_CAMERA_SMOOTHING,
  REVEAL_FIT_MARGIN,
  REVEAL_LIFT,
  REVEAL_TIMING,
  THICKNESS,
  UNFOLD_SHARES,
} from './layout.ts';
import { wedgeAngle, wedgeBounds } from './view.ts';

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

/** The reveal at one moment, apart from the camera. */
export interface RevealPose {
  /** Unfold progress, 0 folded to 1 flat. */
  p: number;
  /** How far the flake has risen toward the camera, in paper units. */
  lift: number;
  /** The flake's turn about the screen's vertical axis, in radians; 0 is face-on. */
  yaw: number;
}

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

/** The folded wedge's centre (the middle of its on-screen bounds), in paper coordinates. */
function wedgeCentre(plan: FoldPlan): Vec2 {
  const b = wedgeBounds(plan);
  return turn([(b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2], -wedgeAngle(plan));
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

/**
 * The camera's path through one unfold, for a plan and a canvas aspect (width ÷ height).
 * Built once per sheet and screen size; `revealCamera` reads it at any p.
 */
export interface RevealPath {
  /** Where each fold's opening starts and ends, in p: folds + 1 entries from 0 to 1. */
  readonly bounds: readonly number[];
  /** The target at each of those moments, in paper coordinates: the folded wedge's centre,
   * then the centre of the smallest circle around what lies flat once each fold is open. */
  readonly targets: readonly Vec2[];
  /** Camera height per unit of corner distance from the target (the fit's slope). */
  readonly slope: number;
  /** Camera heights sampled evenly over p, each at least what that moment needs. */
  readonly heights: Float64Array;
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
 * Plans the camera for an unfold. The height needed rises and falls as layers swing up
 * toward the camera; the path keeps one breath of it: it never comes closer and then pulls
 * back again (the lower of the highest need before and the highest need after each moment),
 * widened and softened by REVEAL_CAMERA_SMOOTHING so it has no corners.
 */
export function revealPath(plan: FoldPlan, aspect: number): RevealPath {
  const tanFit = Math.tan(((CAMERA_FOV_DEG / 2) * Math.PI) / 180) * Math.min(1, aspect);
  const slope = (1 + REVEAL_FIT_MARGIN) / tanFit;
  const folds = plan.accordions.length;
  const shares = unfoldShares(plan).slice(0, folds);
  const total = shares.reduce((a, b) => a + b, 0);
  const bounds = [0];
  const targets: Vec2[] = [wedgeCentre(plan)];
  const thetas = plan.accordions.map(() => Math.PI);
  for (let s = 0; s < folds; s++) {
    bounds.push(s === folds - 1 ? 1 : bounds[s]! + shares[s]! / total);
    thetas[folds - 1 - s] = 0;
    const c = enclosingCircle(corners(plan, thetas).map(([x, y]) => [x, y] as Vec2));
    targets.push(s === folds - 1 ? [0, 0] : [c.x, c.y]);
  }
  const { samples, spread } = REVEAL_CAMERA_SMOOTHING;
  const partial = { bounds, targets, slope };
  const need = new Float64Array(samples + 1);
  for (let i = 0; i <= samples; i++) {
    const p = i / samples;
    const target = targetAt(partial, p);
    need[i] = heightNeeded(partial, corners(plan, unfoldThetas(plan, p)), target);
  }
  // One breath: the lower of the running highest from the start and from the end.
  const fromStart = new Float64Array(samples + 1);
  const fromEnd = new Float64Array(samples + 1);
  for (let i = 0; i <= samples; i++)
    fromStart[i] = Math.max(need[i]!, i > 0 ? fromStart[i - 1]! : 0);
  for (let i = samples; i >= 0; i--) {
    fromEnd[i] = Math.max(need[i]!, i < samples ? fromEnd[i + 1]! : 0);
  }
  const breath = need.map((_, i) => Math.min(fromStart[i]!, fromEnd[i]!));
  // Widen by the highest within `spread` samples, then average over the same window: every
  // value averaged is at least the need at the centre, so the result never falls below it.
  const wide = breath.map((_, i) => {
    let m = 0;
    for (let j = Math.max(0, i - spread); j <= Math.min(samples, i + spread); j++) {
      m = Math.max(m, breath[j]!);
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
    return sum / count;
  });
  // The ends are exact: the cutting fit's circle at the start, the whole sheet at the end.
  heights[0] = breath[0]!;
  heights[samples] = breath[samples]!;
  return { bounds, targets, slope, heights };
}

/**
 * The camera at unfold progress p, with `thetas` the fold angles at p. Reads the planned
 * path, and checks it against what this moment needs, so the paper is never clipped even
 * between the path's samples.
 */
export function revealCamera(
  plan: FoldPlan,
  path: RevealPath,
  thetas: readonly number[],
  p: number,
): RevealCamera {
  const q = clamp01(p);
  const target = targetAt(path, q);
  const last = path.heights.length - 1;
  const at = q * last;
  const i = Math.min(last - 1, Math.floor(at));
  const f = at - i;
  const planned = path.heights[i]! * (1 - f) + path.heights[i + 1]! * f;
  const distance = Math.max(planned, heightNeeded(path, corners(plan, thetas), target));
  const [cx, cy] = turn(target, wedgeAngle(plan));
  return { cx, cy, distance };
}

/** The reveal's length in seconds, present segment included. */
export function revealDuration(kind: RevealKind): number {
  const t = REVEAL_TIMING[kind];
  return t.hush + t.unfold + t.lift + t.present;
}

/** The reveal at time t seconds from the tap: unfold progress, lift and turn. */
export function revealPose(kind: RevealKind, t: number): RevealPose {
  const timing = REVEAL_TIMING[kind];
  const p = clamp01((t - timing.hush) / timing.unfold);
  const rise = easeOutCubic(clamp01((t - timing.hush - timing.unfold) / timing.lift));
  // A whole turn ends where it began; any other ends at its own angle.
  const yaw = rise === 1 ? timing.turn % (2 * Math.PI) : timing.turn * rise;
  return { p, lift: REVEAL_LIFT * rise, yaw };
}

/** Where folding back starts from: the pose the flake is in when it begins. */
export interface FoldBackStart {
  p: number;
  lift: number;
  yaw: number;
  pitch: number;
}

/** The fold-back at one moment: the flake's pose, and how far the camera is on its way home. */
export interface FoldBackPose {
  p: number;
  lift: number;
  yaw: number;
  pitch: number;
  /** The camera's progress from where it started to the cutting view, 0 to 1. */
  home: number;
}

/** Eased progress, 0 to 1, of time t through a window [from, to] in seconds. */
function windowed(t: number, [from, to]: readonly [number, number]): number {
  return easeInOutCubic(clamp01((t - from) / (to - from)));
}

/**
 * The fold-back at t seconds: the flake turns to the nearest face-on angle and comes down,
 * and the folds close in reverse order while the camera heads home (FOLD_BACK_TIMING).
 */
export function foldBackPose(start: FoldBackStart, t: number): FoldBackPose {
  const timing = FOLD_BACK_TIMING;
  const face = windowed(t, timing.turn);
  const fold = windowed(t, timing.fold);
  const faceOn = Math.round(start.yaw / (2 * Math.PI)) * 2 * Math.PI;
  return {
    p: start.p * (1 - fold),
    lift: start.lift * (1 - windowed(t, timing.lower)),
    yaw: start.yaw + (faceOn - start.yaw) * face,
    pitch: start.pitch * (1 - face),
    home: windowed(t, timing.camera),
  };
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
  target: Vec2,
): number {
  const angle = wedgeAngle(plan);
  let height = 0;
  for (const [x, y, z] of corners(plan, thetas)) {
    const [wx, wy] = turn([x, y], angle);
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
    const pose = foldBackPose(start, (i / samples) * FOLD_BACK_TIMING.duration);
    glide[i] = from.distance + (to.distance - from.distance) * pose.home;
    const target = foldBackTarget(partial, pose.home);
    const thetas = unfoldThetas(plan, pose.p);
    need[i] = Math.max(glide[i]!, screenNeed(plan, partial, thetas, pose.lift, target));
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
  pose: FoldBackPose,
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
  const distance = Math.max(planned, screenNeed(plan, path, thetas, pose.lift, [cx, cy]));
  return { cx, cy, distance };
}
