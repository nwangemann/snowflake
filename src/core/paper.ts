// The paper: an exact polygon in the cut wedge, and what one cut does to it.
//
// A region is a list of rings on an integer grid (paper units × GRID), outer
// rings counter-clockwise and holes clockwise, filled by the non-zero rule.
// The integer grid is what makes the boolean operations robust; nothing
// outside this file needs to know about it except through toRegion / toRings.
//
// One rule decides every cut: take the cut's shape away, then keep the piece
// of paper that is largest once unfolded. Everything else falls.

import {
  ClipType,
  EndType,
  FillRule,
  JoinType,
  PolyTree64,
  type PolyPath64,
  area as ringArea,
  booleanOpWithPolyTree,
  difference,
  inflatePaths,
  intersect,
  union,
} from 'clipper2-ts';
import type { FoldPlan, Vec2 } from './symmetry.ts';
import { hypot } from './geom/vec.ts';

export interface GridPoint {
  x: number;
  y: number;
}
export type Ring = GridPoint[];
export type Region = Ring[];

/** Grid units per paper unit (the sheet's circumradius is 1). */
export const GRID = 1_000_000;
/** Width of the line a pair of scissors removes. */
export const KERF = 0.002;
/** Paper narrower than twice this is removed after a cut: no hairline bridges. */
export const MIN_NECK = 0.003;
/** Gaps narrower than twice this heal after a cut: a slit leaves no mark. */
export const HEAL = 0.0015;
/** A piece counts as joined across a fold when it shares at least this much of the fold line. */
// Kept tiny on purpose: paper that visibly touches its mirror image is joined to it.
export const MIN_CONTACT = 1e-4;
/** Pieces smaller than this (in paper units squared) vanish without falling. */
export const MIN_PIECE_AREA = 2e-6;
/** A cut that changes less area than this and drops nothing is no cut at all. */
export const MIN_CHANGE_AREA = 1e-5;
const MITER_LIMIT = 10;
/** A point this near a fold line lies on it, in grid units. */
export const ON_EDGE = 4;

export function toRegion(rings: readonly (readonly Vec2[])[]): Region {
  return rings.map((ring) =>
    ring.map((p) => ({ x: Math.round(p[0] * GRID), y: Math.round(p[1] * GRID) })),
  );
}

export function toRings(region: Region): Vec2[][] {
  return region.map((ring) => ring.map((p): Vec2 => [p.x / GRID, p.y / GRID]));
}

/** Area in paper units squared (holes count negative). */
export function regionArea(region: Region): number {
  let sum = 0;
  for (const ring of region) sum += ringArea(ring);
  return sum / (GRID * GRID);
}

/** The uncut wedge. */
export function sheetRegion(plan: FoldPlan): Region {
  return toRegion([plan.wedge]);
}

/** The region a pair of scissors removes along an open path. */
export function kerfRegion(path: readonly Vec2[]): Region {
  const [ring] = toRegion([path]);
  return inflatePaths([ring!], (KERF / 2) * GRID, JoinType.Miter, EndType.Square, 2);
}

/** A closed outline as a region, whichever way round it was drawn, self-crossings filled. */
export function outlineRegion(rings: readonly (readonly Vec2[])[]): Region {
  const raw = toRegion(rings).map((ring) => (ringArea(ring) < 0 ? ring.toReversed() : ring));
  return union(raw, FillRule.NonZero);
}

/** The part of `a` that lies inside `b`: where a stamp would open a hole in the paper. */
export function overlapRegion(a: Region, b: Region): Region {
  return intersect(a, b, FillRule.NonZero);
}

function mirrorA(region: Region): Region {
  return region.map((ring) => ring.map((p) => ({ x: p.x, y: -p.y })).toReversed());
}

function mirrorB(region: Region, omega: number): Region {
  const c = Math.cos(2 * omega);
  const s = Math.sin(2 * omega);
  return region.map((ring) =>
    ring
      .map((p) => ({ x: Math.round(p.x * c + p.y * s), y: Math.round(p.x * s - p.y * c) }))
      .toReversed(),
  );
}

function offset(region: Region, delta: number): Region {
  if (region.length === 0) return region;
  return inflatePaths(region, delta * GRID, JoinType.Miter, EndType.Polygon, MITER_LIMIT);
}

/**
 * Remove necks and slivers narrower than 2·MIN_NECK. The paper continues
 * across both fold lines, so its mirror images stand in for it there: a thin
 * strip along a fold is twice as wide unfolded and is kept if that is enough.
 */
function removeNecks(plan: FoldPlan, region: Region, wedge: Region): Region {
  const mirrors = offset([...mirrorA(region), ...mirrorB(region, plan.omega)], 2 / GRID);
  const whole = union(region, mirrors, FillRule.NonZero);
  return intersect(offset(offset(whole, -MIN_NECK), MIN_NECK), wedge, FillRule.NonZero);
}

/** Heal gaps narrower than 2·HEAL (the trace of a slit). */
function healSlits(region: Region, wedge: Region): Region {
  return intersect(offset(offset(region, HEAL), -HEAL), wedge, FillRule.NonZero);
}

export interface Piece {
  /** One outer ring and its holes. */
  region: Region;
  /** Area in the wedge, paper units squared. */
  area: number;
  touchesA: boolean;
  touchesB: boolean;
  /** Area of one connected piece of the unfolded sheet that this is part of. */
  unfoldedArea: number;
}

function contactLength(ring: Ring, nx: number, ny: number): number {
  // Length of the ring's edges that lie on the line through O with normal (nx, ny).
  let total = 0;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i]!;
    const q = ring[(i + 1) % ring.length]!;
    if (Math.abs(p.x * nx + p.y * ny) <= ON_EDGE && Math.abs(q.x * nx + q.y * ny) <= ON_EDGE) {
      total += hypot(q.x - p.x, q.y - p.y);
    }
  }
  return total / GRID;
}

/** Split a region into its connected pieces, with what each is joined to. */
export function pieces(plan: FoldPlan, region: Region): Piece[] {
  const tree = new PolyTree64();
  booleanOpWithPolyTree(ClipType.Union, region, null, tree, FillRule.NonZero);
  const out: Piece[] = [];
  const sinB = Math.sin(plan.omega);
  const cosB = Math.cos(plan.omega);
  const visit = (node: PolyPath64): void => {
    for (let i = 0; i < node.count; i++) {
      const outer = node.child(i);
      const rings: Region = [outer.polygon!];
      for (let h = 0; h < outer.count; h++) {
        const hole = outer.child(h);
        rings.push(hole.polygon!);
        visit(hole); // islands inside a hole are pieces of their own
      }
      const a = regionArea(rings);
      if (a < MIN_PIECE_AREA) continue;
      const touchesA = contactLength(rings[0]!, 0, 1) >= MIN_CONTACT;
      const touchesB = contactLength(rings[0]!, -sinB, cosB) >= MIN_CONTACT;
      const copies = touchesA && touchesB ? plan.layers : touchesA || touchesB ? 2 : 1;
      out.push({ region: rings, area: a, touchesA, touchesB, unfoldedArea: a * copies });
    }
  };
  visit(tree as unknown as PolyPath64);
  return out.toSorted((p, q) => q.unfoldedArea - p.unfoldedArea || q.area - p.area);
}

export interface CutOutcome {
  /** The paper after the cut. The same object as the input when nothing changed. */
  paper: Region;
  /** The pieces that fell, largest first, for the falling-scrap animation. */
  fallen: Region[];
  /** False when the cut removed nothing (a slit, or a stroke that missed). */
  changed: boolean;
  /** How many pieces could have been kept; "keep the other piece" needs at least 2. */
  choices: number;
}

export interface CutOptions {
  /** 0 keeps the largest piece (the default), 1 the second largest. */
  keep?: number;
  /** Skip the neck and slit clean-up: for the live preview while a stroke is still being drawn. */
  quick?: boolean;
}

/** Take `removal` away from `paper` and keep one piece. Pure: the inputs are not changed. */
export function applyCut(
  plan: FoldPlan,
  paper: Region,
  removal: Region,
  options: CutOptions = {},
): CutOutcome {
  const nothing: CutOutcome = { paper, fallen: [], changed: false, choices: 1 };
  if (removal.length === 0 || paper.length === 0) return nothing;
  const wedge = sheetRegion(plan);
  let rest = difference(paper, removal, FillRule.NonZero);
  if (!options.quick) rest = removeNecks(plan, rest, wedge);
  const all = pieces(plan, rest);
  if (all.length === 0) return nothing; // a cut may not take the whole sheet
  const keepIndex = Math.min(options.keep ?? 0, all.length - 1);
  const kept = all[keepIndex]!;
  const fallen = all.filter((_, i) => i !== keepIndex).map((p) => p.region);
  let next = kept.region;
  if (!options.quick) next = healSlits(next, wedge);
  const lost = regionArea(paper) - regionArea(next);
  if (fallen.length === 0 && lost < MIN_CHANGE_AREA) return nothing;
  return { paper: next, fallen, changed: true, choices: all.length };
}

/** Replay a list of cuts from the uncut sheet. */
export function replay(
  plan: FoldPlan,
  cuts: readonly { removal: Region; keep?: number }[],
): Region {
  let paper = sheetRegion(plan);
  for (const cut of cuts)
    paper = applyCut(plan, paper, cut.removal, cut.keep ? { keep: cut.keep } : {}).paper;
  return paper;
}

/**
 * The whole unfolded sheet as one region, for export and for tests. The app
 * never needs it to draw: it draws the wedge 2n times.
 */
export function unfold(plan: FoldPlan, paper: Region): Region {
  const all: Region = [];
  for (let k = 0; k < plan.layers; k++) {
    const odd = k % 2 === 1;
    const turn = (odd ? k + 1 : k) * plan.omega;
    const c = Math.cos(turn);
    const s = Math.sin(turn);
    for (const ring of paper) {
      const moved = ring.map((p) => {
        const y = odd ? -p.y : p.y;
        return { x: Math.round(p.x * c - y * s), y: Math.round(p.x * s + y * c) };
      });
      all.push(odd ? moved.toReversed() : moved);
    }
  }
  // Close the one-grid-unit seams that rounding leaves between neighbours.
  return offset(offset(union(all, FillRule.NonZero), 3 / GRID), -3 / GRID);
}

// ------------------------------------------------------------ point queries

/** True when the point (paper units) is on the paper. */
export function containsPoint(region: Region, p: Vec2): boolean {
  const x = p[0] * GRID;
  const y = p[1] * GRID;
  let inside = false;
  for (const ring of region) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[i]!;
      const b = ring[j]!;
      if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x)
        inside = !inside;
    }
  }
  return inside;
}

/** Distance (paper units) from a point to the paper's outline, holes included. */
export function distanceToOutline(region: Region, p: Vec2): number {
  const x = p[0] * GRID;
  const y = p[1] * GRID;
  let best = Infinity;
  for (const ring of region) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[j]!;
      const b = ring[i]!;
      const vx = b.x - a.x;
      const vy = b.y - a.y;
      const l2 = vx * vx + vy * vy;
      const t = l2 === 0 ? 0 : Math.min(1, Math.max(0, ((x - a.x) * vx + (y - a.y) * vy) / l2));
      best = Math.min(best, hypot(x - a.x - vx * t, y - a.y - vy * t));
    }
  }
  return best / GRID;
}

/** Distance along a ray (unit direction) to the paper's outline, or null if it is further than `reach`. */
export function rayToOutline(region: Region, from: Vec2, dir: Vec2, reach: number): number | null {
  const ox = from[0] * GRID;
  const oy = from[1] * GRID;
  let best = Infinity;
  for (const ring of region) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[j]!;
      const b = ring[i]!;
      const ex = b.x - a.x;
      const ey = b.y - a.y;
      const den = dir[0] * ey - dir[1] * ex;
      if (Math.abs(den) < 1e-12) continue;
      const t = ((a.x - ox) * ey - (a.y - oy) * ex) / den;
      const u = ((a.x - ox) * dir[1] - (a.y - oy) * dir[0]) / den;
      if (t >= 0 && u >= 0 && u <= 1) best = Math.min(best, t);
    }
  }
  best /= GRID;
  return best <= reach ? best : null;
}

/** The paper shrunk by `inset` all round: where a hole may sit and still leave a bridge of that width. */
export function insetRegion(region: Region, inset: number): Region {
  return offset(region, -inset);
}

export type Joined = 'whole' | 'pairs' | 'loose';

/**
 * Whether the unfolded sheet is one piece. Paper that has let go of one fold
 * line unfolds into n separate pieces ('pairs'); of both, into 2n ('loose').
 */
export function joined(plan: FoldPlan, paper: Region): Joined {
  const [piece] = pieces(plan, paper);
  if (!piece) return 'loose';
  return piece.touchesA && piece.touchesB
    ? 'whole'
    : piece.touchesA || piece.touchesB
      ? 'pairs'
      : 'loose';
}
