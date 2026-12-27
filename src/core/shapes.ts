// Starting shapes: a sheet can begin plain (the whole folded polygon), round
// or pointed. A shape is nothing special in the document: it is cut 0, an
// ordinary closed scissors outline that takes the rim away, so it replays,
// saves, shares and undoes like any other cut. What makes it a starting shape
// is only that cut 0 equals the outline this module makes for the document's
// order; `startingShape` reads it back that way, and `userCuts` counts the
// cuts made after it.
//
// With M the wedge's far corner on edge B (the last vertex of the wedge):
// - round removes everything beyond the arc of radius |OM| about the center
//   (the largest disc the sheet holds),
//   so the sheet unfolds to a disc;
// - pointed removes everything beyond the line from the corner on edge A to
//   a point part of the way along edge B, so the sheet unfolds to a star.
// Both outlines reach past the sheet and past the fold edges on purpose, so
// no sliver is left along a fold.

import { EPS } from './constants.ts';
import { QUANT, quantise, type CutSource, type FlakeDocument } from './document.ts';
import { foldPlan, type FoldPlan, type SymmetryOrder, type Vec2 } from './symmetry.ts';
import { hypot } from './geom/vec.ts';

export type StartingShape = 'plain' | 'round' | 'pointed';

/** The shapes a new sheet can start as; the first is the uncut sheet. */
export const STARTING_SHAPES: readonly StartingShape[] = ['plain', 'round', 'pointed'];

export const SHAPES = {
  round: {
    /** How far past each fold edge the arc runs, in radians. */
    over: 0.05,
    /** The arc has a point at least this often, in radians (2°). */
    step: Math.PI / 90,
  },
  pointed: {
    /** The star's inner corner, as a share of the way from the center to M along edge B. */
    inner: 0.55,
    /** How far the cut runs on past the inner corner, in paper units. */
    past: 0.05,
    /** How far past edge B the outline's outer corner is turned, in radians. */
    over: 0.1,
  },
  /** The radius of the outline's outer corners: beyond the sheet, whose corners are at 1. */
  outside: 1.1,
  /** How far past a rim side's ends (as a share of the side) a ray still counts as meeting it. */
  rimSlack: 1e-6,
} as const;

const polar = (r: number, angle: number): Vec2 => [r * Math.cos(angle), r * Math.sin(angle)];

/** The wedge's far corner on edge B. */
const farCorner = (plan: FoldPlan): Vec2 => plan.wedge[plan.wedge.length - 1]!;

/**
 * The radius of the largest disc the sheet holds: the rim's nearest distance to the center. On
 * the offered orders that is |OM|, the rim meeting edge B at a right angle.
 */
function inradius(plan: FoldPlan): number {
  let least = Infinity;
  for (let i = 1; i + 1 < plan.wedge.length; i++) {
    const a = plan.wedge[i]!;
    const b = plan.wedge[i + 1]!;
    const ex = b[0] - a[0];
    const ey = b[1] - a[1];
    const t = Math.min(1, Math.max(0, -(a[0] * ex + a[1] * ey) / (ex * ex + ey * ey)));
    least = Math.min(least, hypot(a[0] + ex * t, a[1] + ey * t));
  }
  return least;
}

function roundOutline(plan: FoldPlan): Vec2[] {
  const { over, step } = SHAPES.round;
  const reach = inradius(plan);
  const from = -over;
  const to = plan.omega + over;
  const parts = Math.ceil((to - from) / step);
  const points: Vec2[] = [];
  for (let i = 0; i <= parts; i++) points.push(polar(reach, from + ((to - from) * i) / parts));
  points.push(polar(SHAPES.outside, to), polar(SHAPES.outside, from));
  return points;
}

/** The pointed sheet's inner corner on edge B. */
function innerCorner(plan: FoldPlan): Vec2 {
  const m = farCorner(plan);
  return [m[0] * SHAPES.pointed.inner, m[1] * SHAPES.pointed.inner];
}

function pointedOutline(plan: FoldPlan): Vec2[] {
  const { past, over } = SHAPES.pointed;
  const tip = plan.wedge[1]!;
  const p = innerCorner(plan);
  const dx = p[0] - tip[0];
  const dy = p[1] - tip[1];
  const length = hypot(dx, dy);
  return [
    tip,
    [tip[0] * SHAPES.outside, tip[1] * SHAPES.outside],
    polar(SHAPES.outside, plan.omega + over),
    [p[0] + (dx / length) * past, p[1] + (dy / length) * past],
  ];
}

/**
 * The cut that makes a sheet of order `n` start as `shape`, quantized as every stored source is;
 * null for the plain sheet, which has none.
 */
export function shapeSource(n: SymmetryOrder, shape: StartingShape): CutSource | null {
  if (shape === 'plain') return null;
  const plan = foldPlan(n);
  const points = shape === 'round' ? roundOutline(plan) : pointedOutline(plan);
  return quantise({ tool: 'scissors', closed: true, points, keep: 0 });
}

/** The whole quantizing steps a coordinate stands for. */
const steps = (v: number): number => Math.round(v * QUANT.length);

/** True when two quantized sources are the same closed scissors outline. */
function sameOutline(a: CutSource, b: CutSource): boolean {
  if (a.tool !== 'scissors' || b.tool !== 'scissors') return false;
  if (!a.closed || !b.closed || a.keep !== b.keep || a.points.length !== b.points.length)
    return false;
  // Both are on the quantizing grid: compare the whole steps each coordinate stands for.
  return a.points.every((p, i) => {
    const q = b.points[i]!;
    return steps(p[0]) === steps(q[0]) && steps(p[1]) === steps(q[1]);
  });
}

/**
 * The cut of each starting shape at each order, for telling a first cut by: worked out once, since
 * it takes a fold plan and every saved snowflake is asked what it started as. Never handed out, so
 * no document shares it.
 */
const MADE = new Map<string, CutSource | null>();

function madeShape(n: SymmetryOrder, shape: StartingShape): CutSource | null {
  const key = `${n} ${shape}`;
  let made = MADE.get(key);
  if (made === undefined) {
    made = shapeSource(n, shape);
    MADE.set(key, made);
  }
  return made;
}

/** The shape `source` makes on a sheet of order `n` when it is that sheet's first cut. */
export function shapeOfSource(n: SymmetryOrder, source: CutSource | undefined): StartingShape {
  if (source?.tool !== 'scissors' || !source.closed) return 'plain';
  const q = quantise(source);
  for (const shape of STARTING_SHAPES) {
    const made = madeShape(n, shape);
    if (made && sameOutline(q, made)) return shape;
  }
  return 'plain';
}

/** The shape a document's sheet started as: what its first cut is, if that is a starting shape. */
export function startingShape(doc: FlakeDocument): StartingShape {
  return shapeOfSource(doc.n, doc.cuts[0]);
}

/** How many cuts were made on the sheet after its starting shape. */
export function userCuts(doc: FlakeDocument): number {
  return doc.cuts.length - (startingShape(doc) === 'plain' ? 0 : 1);
}

/** Where a starting sheet's own edges are, for whatever points at them. */
export interface SheetMarks {
  /** The end of the paper along fold edge A, and along fold edge B. */
  aEnd: Vec2;
  bEnd: Vec2;
  /** The middle of the sheet's outer edge. */
  rim: Vec2;
  /** The direction, of length 1, that leaves the paper at `rim`. */
  out: Vec2;
}

/** The distance from O along the ray at `angle` to the nearest side of the open path `sides`. */
function rayReach(sides: readonly Vec2[], angle: number): number {
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  let best = Infinity;
  for (let i = 0; i + 1 < sides.length; i++) {
    const a = sides[i]!;
    const b = sides[i + 1]!;
    const ex = b[0] - a[0];
    const ey = b[1] - a[1];
    const across = dx * ey - dy * ex;
    if (Math.abs(across) < EPS) continue;
    const along = (a[0] * ey - a[1] * ex) / across;
    const share = (a[0] * dy - a[1] * dx) / across;
    if (along > 0 && share > -SHAPES.rimSlack && share < 1 + SHAPES.rimSlack) {
      best = Math.min(best, along);
    }
  }
  return best;
}

/**
 * The rim of a sheet of this plan that starts as `shape`: the distance from the center to the
 * sheet's own outer edge along the ray at an angle within [0, ω]. Plain: the wedge's outer sides.
 * Round: the arc at the inradius. Pointed: the line from the corner on edge A to the inner corner
 * on edge B.
 */
export function sheetRim(plan: FoldPlan, shape: StartingShape): (angle: number) => number {
  if (shape === 'round') {
    const radius = inradius(plan);
    return () => radius;
  }
  // The plain rim is every side of the wedge but the two that meet at O.
  const sides = shape === 'pointed' ? [plan.wedge[1]!, innerCorner(plan)] : plan.wedge.slice(1);
  return (angle) => rayReach(sides, angle);
}

/** The marks of a sheet of this plan that starts as `shape`. */
export function sheetMarks(plan: FoldPlan, shape: StartingShape): SheetMarks {
  const tip = plan.wedge[1]!;
  const m = farCorner(plan);
  if (shape === 'round') {
    const reach = inradius(plan);
    const out = polar(1, plan.omega / 2);
    const far = hypot(m[0], m[1]);
    const bEnd: Vec2 = [(m[0] / far) * reach, (m[1] / far) * reach];
    return { aEnd: [reach, 0], bEnd, rim: [out[0] * reach, out[1] * reach], out };
  }
  const bEnd = shape === 'pointed' ? innerCorner(plan) : m;
  const rim: Vec2 = [(tip[0] + bEnd[0]) / 2, (tip[1] + bEnd[1]) / 2];
  if (shape === 'plain') {
    const far = hypot(rim[0], rim[1]);
    return { aEnd: tip, bEnd, rim, out: [rim[0] / far, rim[1] / far] };
  }
  const dx = bEnd[0] - tip[0];
  const dy = bEnd[1] - tip[1];
  const length = hypot(dx, dy);
  // The rim runs counter-clockwise from A to B, so its right-hand side is outside.
  return { aEnd: tip, bEnd, rim, out: [dy / length, -dx / length] };
}

/** The lines of the open sheet round the folded wedge: what the wedge is one part of. */
export interface SheetLines {
  /** The sheet's edge from the wedge's edge B round to its edge A, without the wedge's own rim. */
  rim: Vec2[];
  /** The far ends of the creases from the center, without the wedge's own two edges. */
  creases: Vec2[];
}

/** The lines of a sheet of this plan that starts as `shape`. */
export function sheetLines(plan: FoldPlan, shape: StartingShape): SheetLines {
  const reach = sheetRim(plan, shape);
  // Even wedges are turned copies of the wedge, odd ones mirror images. Straight rims bend only
  // where a crease meets them; the round one gets points in between.
  const parts = shape === 'round' ? Math.ceil(plan.omega / SHAPES.round.step) : 1;
  const rim: Vec2[] = [];
  const creases: Vec2[] = [];
  for (let k = 1; k < plan.layers; k++) {
    for (let i = 0; i < parts; i++) {
      const share = i / parts;
      const angle = (k + share) * plan.omega;
      const point = polar(reach((k % 2 === 0 ? share : 1 - share) * plan.omega), angle);
      rim.push(point);
      if (i === 0 && k > 1) creases.push(point);
    }
  }
  rim.push(polar(reach(0), 0));
  return { rim, creases };
}
