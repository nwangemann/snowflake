// The calm map: where on the paper a new cut would sit furthest from what is already there.
//
// A fixed set of sample points is spread evenly over the wedge, once per order. A point counts
// when it is on the paper. The paper's outline is split into the starting sheet's own edges (the
// two fold edges and the rim, which for a round or pointed sheet is `sheetRim`) and cut edges
// (everything else). A point's room is its distance to the nearest outline of any kind, which is
// also the largest disc a cut centred there may fill; near the most recent cuts the room is
// scaled down, so the next cut goes somewhere else. The target of a cut is drawn at random from
// the calmest points, weighted by room squared.
//
// Everything here is a pure function of the plan, the paper and the numbers passed in; the
// numbers live in the table of the algorithm that uses the map (`SURPRISE.calm`).

import { EPS } from './constants.ts';
import type { CutSource } from './document.ts';
import { GRID, type Region } from './paper.ts';
import { sheetRim, type StartingShape } from './shapes.ts';
import type { FoldPlan, SymmetryOrder, Vec2 } from './symmetry.ts';

/** The numbers the map is tuned by. */
export interface CalmNumbers {
  /** About how many sample points the wedge gets. */
  readonly points: number;
  /** An outline segment this close to a fold edge or the rim is the sheet's own edge. */
  readonly onSheet: number;
  /** The share of the on-paper points, calmest first, a target is drawn from. */
  readonly calmShare: number;
  /** Room is scaled by this at a recent cut's centre, rising to 1 at `recentReach` away. */
  readonly recentFloor: number;
  readonly recentReach: number;
}

/** What an outline segment is: a bit each, so several kinds can be asked for at once. */
export const EDGE = { cut: 1, foldA: 2, foldB: 4, rim: 8 } as const;
/** The starting sheet's own edges, and every edge. */
export const SHEET_EDGES = EDGE.foldA | EDGE.foldB | EDGE.rim;
export const ALL_EDGES = SHEET_EDGES | EDGE.cut;

/** The paper's outline as loose segments, each marked with its kind. */
export interface Outline {
  /** Four numbers a segment: ax, ay, bx, by, in paper units. */
  readonly segments: Float64Array;
  /** One `EDGE` bit a segment. */
  readonly kinds: Uint8Array;
  readonly count: number;
}

export interface CalmMap {
  readonly outline: Outline;
  /** The sample points: x, y pairs. */
  readonly points: Float64Array;
  /** 1 where the point is on the paper. */
  readonly on: Uint8Array;
  /** Distance to the nearest outline of any kind (0 off the paper). */
  readonly edge: Float64Array;
  /** Distance to the nearest cut edge; Infinity when the paper has none. */
  readonly cut: Float64Array;
  /** The room: `edge` scaled down near the recent cuts. */
  readonly room: Float64Array;
  /** The centres of the recent cuts the room was scaled by. */
  readonly recent: readonly Vec2[];
}

const samples = new Map<string, Float64Array>();

/**
 * The sample points of an order's wedge: a triangular lattice with one row on the bisector, so
 * the points are mirror-symmetric about it. Made once per order and count, then shared.
 */
export function samplePoints(plan: FoldPlan, count: number): Float64Array {
  const key = `${plan.n satisfies SymmetryOrder}:${count}`;
  const cached = samples.get(key);
  if (cached) return cached;
  const w = plan.wedge;
  let area = 0;
  let reach = 0;
  for (let i = 0; i < w.length; i++) {
    const p = w[i]!;
    const q = w[(i + 1) % w.length]!;
    area += (p[0] * q[1] - q[0] * p[1]) / 2;
    reach = Math.max(reach, Math.hypot(p[0], p[1]));
  }
  const rowGap = Math.sqrt(3) / 2;
  const step = Math.sqrt(area / (count * rowGap));
  const ux = Math.cos(plan.omega / 2);
  const uy = Math.sin(plan.omega / 2);
  const inside = (x: number, y: number): boolean => {
    for (let i = 0; i < w.length; i++) {
      const p = w[i]!;
      const q = w[(i + 1) % w.length]!;
      if ((q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (x - p[0]) <= EPS) return false;
    }
    return true;
  };
  const out: number[] = [];
  const rows = Math.ceil(reach / (step * rowGap));
  const columns = Math.ceil(reach / step) + 1;
  for (let j = -rows; j <= rows; j++) {
    const across = j * step * rowGap;
    const shift = j % 2 === 0 ? 0 : step / 2;
    for (let i = 0; i <= columns; i++) {
      const along = i * step + shift;
      const x = along * ux - across * uy;
      const y = along * uy + across * ux;
      if (inside(x, y)) out.push(x, y);
    }
  }
  const made = Float64Array.from(out);
  samples.set(key, made);
  return made;
}

/** The paper's outline, each segment marked as a fold edge, the sheet's rim or a cut edge. */
export function paperOutline(
  plan: FoldPlan,
  paper: Region,
  shape: StartingShape,
  onSheet: number,
): Outline {
  let total = 0;
  for (const ring of paper) total += ring.length;
  const segments = new Float64Array(total * 4);
  const kinds = new Uint8Array(total);
  const cb = Math.cos(plan.omega);
  const sb = Math.sin(plan.omega);
  const rim = sheetRim(plan, shape);
  const onRim = (x: number, y: number): boolean => {
    const angle = Math.min(plan.omega, Math.max(0, Math.atan2(y, x)));
    return Math.abs(Math.hypot(x, y) - rim(angle)) < onSheet;
  };
  let count = 0;
  for (const ring of paper) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const ax = ring[j]!.x / GRID;
      const ay = ring[j]!.y / GRID;
      const bx = ring[i]!.x / GRID;
      const by = ring[i]!.y / GRID;
      if (Math.hypot(bx - ax, by - ay) < EPS) continue;
      let kind: number = EDGE.cut;
      if (Math.abs(ay) < onSheet && Math.abs(by) < onSheet) kind = EDGE.foldA;
      else if (Math.abs(cb * ay - sb * ax) < onSheet && Math.abs(cb * by - sb * bx) < onSheet)
        kind = EDGE.foldB;
      else if (onRim(ax, ay) && onRim(bx, by) && onRim((ax + bx) / 2, (ay + by) / 2))
        kind = EDGE.rim;
      segments.set([ax, ay, bx, by], count * 4);
      kinds[count++] = kind;
    }
  }
  return { segments, kinds, count };
}

/** The point of the outline's segments of the kinds in `mask` nearest to `p`, or null if none. */
export function nearestOn(
  outline: Outline,
  p: Vec2,
  mask: number,
): { at: Vec2; distance: number; kind: number } | null {
  const { segments: s, kinds, count } = outline;
  let best = Infinity;
  let at: Vec2 | null = null;
  let kind = 0;
  for (let k = 0; k < count; k++) {
    if (!(kinds[k]! & mask)) continue;
    const ax = s[k * 4]!;
    const ay = s[k * 4 + 1]!;
    const vx = s[k * 4 + 2]! - ax;
    const vy = s[k * 4 + 3]! - ay;
    const t = Math.min(1, Math.max(0, ((p[0] - ax) * vx + (p[1] - ay) * vy) / (vx * vx + vy * vy)));
    const dx = p[0] - ax - vx * t;
    const dy = p[1] - ay - vy * t;
    const d = dx * dx + dy * dy;
    if (d < best) {
      best = d;
      at = [ax + vx * t, ay + vy * t];
      kind = kinds[k]!;
    }
  }
  return at ? { at, distance: Math.sqrt(best), kind } : null;
}

/** The distance from `p` to the nearest segment of the kinds in `mask`; Infinity if none. */
export function clearance(outline: Outline, p: Vec2, mask: number): number {
  return nearestOn(outline, p, mask)?.distance ?? Infinity;
}

/** How much a recent cut centred at `centre` scales the room at (x, y): `floor` there, 1 far off. */
function recency(x: number, y: number, recent: readonly Vec2[], numbers: CalmNumbers): number {
  let factor = 1;
  for (const c of recent) {
    const near = Math.min(1, Math.hypot(x - c[0], y - c[1]) / numbers.recentReach);
    factor *= numbers.recentFloor + (1 - numbers.recentFloor) * near;
  }
  return factor;
}

/**
 * The calm map of a paper. `shape` is what the sheet started as (its rim is not a cut edge);
 * `recent` holds the centres of the latest cuts, whose surroundings count as less calm.
 */
export function calmMap(
  plan: FoldPlan,
  paper: Region,
  shape: StartingShape,
  recent: readonly Vec2[],
  numbers: CalmNumbers,
): CalmMap {
  const outline = paperOutline(plan, paper, shape, numbers.onSheet);
  const points = samplePoints(plan, numbers.points);
  const n = points.length / 2;
  const on = new Uint8Array(n);
  const edge = new Float64Array(n);
  const cut = new Float64Array(n);
  const room = new Float64Array(n);
  const { segments: s, kinds, count } = outline;
  for (let k = 0; k < n; k++) {
    const x = points[k * 2]!;
    const y = points[k * 2 + 1]!;
    let inside = false;
    let all = Infinity;
    let cuts = Infinity;
    for (let i = 0; i < count; i++) {
      const ax = s[i * 4]!;
      const ay = s[i * 4 + 1]!;
      const bx = s[i * 4 + 2]!;
      const by = s[i * 4 + 3]!;
      if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
      const vx = bx - ax;
      const vy = by - ay;
      const t = Math.min(1, Math.max(0, ((x - ax) * vx + (y - ay) * vy) / (vx * vx + vy * vy)));
      const dx = x - ax - vx * t;
      const dy = y - ay - vy * t;
      const d = dx * dx + dy * dy;
      if (d < all) all = d;
      if (d < cuts && kinds[i]! & EDGE.cut) cuts = d;
    }
    cut[k] = Math.sqrt(cuts);
    if (!inside) continue;
    on[k] = 1;
    edge[k] = Math.sqrt(all);
    room[k] = edge[k]! * recency(x, y, recent, numbers);
  }
  return { outline, points, on, edge, cut, room, recent };
}

/** The room at any point of the map's paper: its distance to the outline, scaled by recency. */
export function roomAt(map: CalmMap, p: Vec2, numbers: CalmNumbers): number {
  return clearance(map.outline, p, ALL_EDGES) * recency(p[0], p[1], map.recent, numbers);
}

/**
 * A target for the next cut: one of the calmest points (the `calmShare` of the on-paper points
 * with the most room), drawn with a weight of its room squared. Null when no point has room.
 */
export function pickTarget(
  map: CalmMap,
  random: () => number,
  numbers: CalmNumbers,
): { index: number; at: Vec2 } | null {
  const live: number[] = [];
  for (let k = 0; k < map.on.length; k++) if (map.on[k] && map.room[k]! > EPS) live.push(k);
  if (live.length === 0) return null;
  const calm = live
    .toSorted((a, b) => map.room[b]! - map.room[a]!)
    .slice(0, Math.max(1, Math.ceil(live.length * numbers.calmShare)));
  let total = 0;
  for (const k of calm) total += map.room[k]! ** 2;
  let pick = random() * total;
  let index = calm[calm.length - 1]!;
  for (const k of calm) {
    pick -= map.room[k]! ** 2;
    if (pick <= 0) {
      index = k;
      break;
    }
  }
  return { index, at: [map.points[index * 2]!, map.points[index * 2 + 1]!] };
}

/** The middle of a cut as it was made: where its recency is centred. */
export function cutCentre(source: CutSource): Vec2 {
  if (source.tool === 'stamp') return [source.placement.x, source.placement.y];
  const points: readonly { 0: number; 1: number }[] =
    source.tool === 'scissors' ? source.points : source.spec.patches.map((p): Vec2 => [p.x, p.y]);
  let x = 0;
  let y = 0;
  for (const p of points) {
    x += p[0];
    y += p[1];
  }
  const n = Math.max(1, points.length);
  return [x / n, y / n];
}
