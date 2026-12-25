// The calm map: where on the paper a new cut would sit furthest from what is already there.
//
// A fixed set of sample points is spread evenly over the wedge, once per order. A point counts
// when it is on the paper. The paper's outline is split into the starting sheet's own edges (the
// two fold edges and the rim, which for a round or pointed sheet is `sheetRim`) and cut edges
// (everything else). A point's room is its distance to the nearest outline of any kind, which is
// also the largest disc a cut centered there may fill; near the most recent cuts the room is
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
import { hypot } from './geom/vec.ts';

/** The numbers the map is tuned by. */
export interface CalmNumbers {
  /** About how many sample points the wedge gets. */
  readonly points: number;
  /** An outline segment this close to a fold edge or the rim is the sheet's own edge. */
  readonly onSheet: number;
  /** The share of the on-paper points, calmest first, a target is drawn from. */
  readonly calmShare: number;
  /** Room is scaled by this at a recent cut's center, rising to 1 at `recentReach` away. */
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
  /** The centers of the recent cuts the room was scaled by. */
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
    reach = Math.max(reach, hypot(p[0], p[1]));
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
    return Math.abs(hypot(x, y) - rim(angle)) < onSheet;
  };
  let count = 0;
  for (const ring of paper) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const ax = ring[j]!.x / GRID;
      const ay = ring[j]!.y / GRID;
      const bx = ring[i]!.x / GRID;
      const by = ring[i]!.y / GRID;
      if (hypot(bx - ax, by - ay) < EPS) continue;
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

/** How much a recent cut centered at `centre` scales the room at (x, y): `floor` there, 1 far off. */
function recency(x: number, y: number, recent: readonly Vec2[], numbers: CalmNumbers): number {
  let factor = 1;
  for (const c of recent) {
    const near = Math.min(1, hypot(x - c[0], y - c[1]) / numbers.recentReach);
    factor *= numbers.recentFloor + (1 - numbers.recentFloor) * near;
  }
  return factor;
}

/**
 * The calm map of a paper. `shape` is what the sheet started as (its rim is not a cut edge);
 * `recent` holds the centers of the latest cuts, whose surroundings count as less calm.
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
 * `among`, when given, says which points may be drawn at all.
 */
export function pickTarget(
  map: CalmMap,
  random: () => number,
  numbers: CalmNumbers,
  among?: (x: number, y: number) => boolean,
): { index: number; at: Vec2 } | null {
  const live: number[] = [];
  for (let k = 0; k < map.on.length; k++) {
    if (!map.on[k] || map.room[k]! <= EPS) continue;
    if (among && !among(map.points[k * 2]!, map.points[k * 2 + 1]!)) continue;
    live.push(k);
  }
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

/**
 * The `count` on-paper points with the most room round them, most first: their distance to the
 * outline as it is, whatever was cut near by last.
 */
export function mostRoom(map: CalmMap, count: number): { index: number; at: Vec2 }[] {
  const live: number[] = [];
  for (let k = 0; k < map.on.length; k++) if (map.on[k] && map.edge[k]! > EPS) live.push(k);
  return live
    .toSorted((a, b) => map.edge[b]! - map.edge[a]!)
    .slice(0, count)
    .map((index) => ({ index, at: [map.points[index * 2]!, map.points[index * 2 + 1]!] }));
}

/**
 * The middle of a cut as it was made: where its recency is centered. A decoration goes all round
 * the sheet and has no middle: null.
 */
export function cutCentre(source: CutSource): Vec2 | null {
  if (source.tool === 'decor') return null;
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

// ------------------------------------------------------------ measures of a paper

/** The length of the outline that lies on the sheet's own rim. */
export function rimLength(outline: Outline): number {
  const { segments: s, kinds, count } = outline;
  let total = 0;
  for (let k = 0; k < count; k++) {
    if (kinds[k]! & EDGE.rim)
      total += hypot(s[k * 4 + 2]! - s[k * 4]!, s[k * 4 + 3]! - s[k * 4 + 1]!);
  }
  return total;
}

/** The farthest point of the outline from the center. */
export function outlineReach(outline: Outline): number {
  const { segments: s, count } = outline;
  let far = 0;
  for (let k = 0; k < count * 4; k += 2) far = Math.max(far, s[k]! ** 2 + s[k + 1]! ** 2);
  return Math.sqrt(far);
}

/** The stretches of one fold line the outline lies along, as ranges of radius, nearest first. */
function foldRuns(outline: Outline, fold: number, gap: number): [number, number][] {
  const { segments: s, kinds, count } = outline;
  const parts: [number, number][] = [];
  for (let k = 0; k < count; k++) {
    if (!(kinds[k]! & fold)) continue;
    const a = hypot(s[k * 4]!, s[k * 4 + 1]!);
    const b = hypot(s[k * 4 + 2]!, s[k * 4 + 3]!);
    parts.push([Math.min(a, b), Math.max(a, b)]);
  }
  parts.sort((p, q) => p[0] - q[0]);
  // Segments closer than `gap` end to end are one run.
  const runs: [number, number][] = [];
  for (const part of parts) {
    const last = runs[runs.length - 1];
    if (last && part[0] <= last[1] + gap) last[1] = Math.max(last[1], part[1]);
    else runs.push([part[0], part[1]]);
  }
  return runs;
}

/**
 * The shortest stretch of paper that crosses a fold line: the least length of an unbroken run of
 * the outline along fold edge A or along fold edge B (segments closer than `gap` end to end are
 * one run). Unfolded, such a stretch is a bridge of that width between the paper and its mirror
 * image. Infinity when the paper touches no fold edge.
 */
export function shortestFoldRun(outline: Outline, gap: number): number {
  let shortest = Infinity;
  for (const fold of [EDGE.foldA, EDGE.foldB]) {
    for (const [from, to] of foldRuns(outline, fold, gap)) shortest = Math.min(shortest, to - from);
  }
  return shortest;
}

/**
 * The narrowest neck of paper between the paper's outline and a fold line it lies along. Paper
 * beside a fold edge is met by its own mirror image there, so where the outline comes to within
 * `d` of the fold and the paper widens again on both sides (to `rise` times `d` at least, before
 * the outline meets the fold), the unfolded flake has a neck 2`d` wide: the tongue of paper in a
 * crescent's hollow, held between one horn and that horn's reflection. A cut that simply runs
 * into the fold has no neck: it ends there. Necks of `within` or wider are not looked for (the
 * answer is then Infinity), and an outline point within `touch` of the fold is on it.
 */
export function narrowestFoldNeck(
  plan: FoldPlan,
  paper: Region,
  outline: Outline,
  touch: number,
  within: number,
  rise: number,
): number {
  let narrowest = Infinity;
  const folds = [
    { kind: EDGE.foldA, ux: 1, uy: 0 },
    { kind: EDGE.foldB, ux: Math.cos(plan.omega), uy: Math.sin(plan.omega) },
  ];
  for (const { kind, ux, uy } of folds) {
    const runs = foldRuns(outline, kind, touch);
    if (runs.length === 0) continue;
    for (const ring of paper) {
      const n = ring.length;
      const off = new Float64Array(n);
      for (let i = 0; i < n; i++) off[i] = Math.abs(ring[i]!.y * ux - ring[i]!.x * uy) / GRID;
      // True when, walking the ring from `i`, the paper widens before the outline meets the fold.
      const widens = (i: number, step: number): boolean => {
        for (let k = 1; k < n; k++) {
          const d = off[(i + step * k + n * k) % n]!;
          if (d <= touch) return false;
          if (d >= off[i]! * rise) return true;
        }
        return false;
      };
      for (let i = 0; i < n; i++) {
        const d = off[i]!;
        if (d <= touch || d * 2 >= Math.min(within, narrowest)) continue;
        const along = (ring[i]!.x * ux + ring[i]!.y * uy) / GRID;
        if (!runs.some(([from, to]) => along >= from && along <= to)) continue;
        if (widens(i, 1) && widens(i, -1)) narrowest = d * 2;
      }
    }
  }
  return narrowest;
}

/**
 * How the cut edges are spread over the wedge by distance from the center: their length in each
 * of `bands` equal bands of the way from the center to the sheet's rim (`rim` gives the rim's
 * distance along a ray), each segment walked in pieces no longer than `step`.
 */
export function cutSpread(
  outline: Outline,
  rim: (angle: number) => number,
  omega: number,
  bands: number,
  step: number,
): number[] {
  const { segments: s, kinds, count } = outline;
  const lengths = Array.from({ length: bands }, () => 0);
  for (let k = 0; k < count; k++) {
    if (!(kinds[k]! & EDGE.cut)) continue;
    const ax = s[k * 4]!;
    const ay = s[k * 4 + 1]!;
    const vx = s[k * 4 + 2]! - ax;
    const vy = s[k * 4 + 3]! - ay;
    const length = hypot(vx, vy);
    const pieces = Math.max(1, Math.ceil(length / step));
    for (let i = 0; i < pieces; i++) {
      const t = (i + 0.5) / pieces;
      const x = ax + vx * t;
      const y = ay + vy * t;
      lengths[bandOf(x, y, rim, omega, bands)]! += length / pieces;
    }
  }
  return lengths;
}

/** The band a point is in: which of `bands` equal parts of the way from the center to the rim. */
export function bandOf(
  x: number,
  y: number,
  rim: (angle: number) => number,
  omega: number,
  bands: number,
): number {
  const angle = Math.min(omega, Math.max(0, Math.atan2(y, x)));
  const share = hypot(x, y) / rim(angle);
  return Math.min(bands - 1, Math.max(0, Math.floor(share * bands)));
}

/** The squared distance from the point (px, py) to the segment a-b. */
function toSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const vx = bx - ax;
  const vy = by - ay;
  const l2 = vx * vx + vy * vy;
  const t = l2 < EPS * EPS ? 0 : Math.min(1, Math.max(0, ((px - ax) * vx + (py - ay) * vy) / l2));
  const dx = px - ax - vx * t;
  const dy = py - ay - vy * t;
  return dx * dx + dy * dy;
}

/** Which side of the line p-q the point r is on: positive to its left. */
const side = (px: number, py: number, qx: number, qy: number, rx: number, ry: number): number =>
  (qx - px) * (ry - py) - (qy - py) * (rx - px);

/** The squared distance between the segments a-b and c-d: 0 when they cross. */
function betweenSegments(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number,
): number {
  const c = side(ax, ay, bx, by, cx, cy);
  const d = side(ax, ay, bx, by, dx, dy);
  const a = side(cx, cy, dx, dy, ax, ay);
  const b = side(cx, cy, dx, dy, bx, by);
  if (c > 0 !== d > 0 && a > 0 !== b > 0) return 0;
  return Math.min(
    toSegment(ax, ay, cx, cy, dx, dy),
    toSegment(bx, by, cx, cy, dx, dy),
    toSegment(cx, cy, ax, ay, bx, by),
    toSegment(dx, dy, ax, ay, bx, by),
  );
}

/**
 * The narrowest bridge of paper a removal would leave beside it: the least distance from the
 * removal's rings to an outline segment the removal neither touches (within `touch`: the cut runs
 * into that edge, so no paper lies between) nor swallows. A stretch of the sheet's own edge that
 * carries on from one the removal runs into is no bridge either. Paper beside a fold edge is met
 * by its own mirror image there, so a fold edge counts at twice its distance. Bridges wider than
 * `within` are not looked for: the answer is then Infinity.
 */
export function bridgeBeside(
  outline: Outline,
  removal: readonly (readonly Vec2[])[],
  touch: number,
  within: number,
): number {
  const { segments: s, kinds, count } = outline;
  // Each ring's box, grown by the widest bridge looked for.
  const boxes = removal.map((ring) => {
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const p of ring) {
      x0 = Math.min(x0, p[0]);
      y0 = Math.min(y0, p[1]);
      x1 = Math.max(x1, p[0]);
      y1 = Math.max(y1, p[1]);
    }
    return [x0 - within, y0 - within, x1 + within, y1 + within] as const;
  });
  const reach = within * within;
  const touching = touch * touch;
  // How near the removal comes to each segment (squared), looked for only within the box.
  const nearest = new Float64Array(count).fill(Infinity);
  for (let k = 0; k < count; k++) {
    const ax = s[k * 4]!;
    const ay = s[k * 4 + 1]!;
    const bx = s[k * 4 + 2]!;
    const by = s[k * 4 + 3]!;
    let near = Infinity;
    for (let r = 0; r < removal.length && near >= touching; r++) {
      const box = boxes[r]!;
      if (Math.max(ax, bx) < box[0] || Math.max(ay, by) < box[1]) continue;
      if (Math.min(ax, bx) > box[2] || Math.min(ay, by) > box[3]) continue;
      const ring = removal[r]!;
      for (let i = 0, j = ring.length - 1; i < ring.length && near >= touching; j = i++) {
        const p = ring[j]!;
        const q = ring[i]!;
        near = Math.min(near, betweenSegments(ax, ay, bx, by, p[0], p[1], q[0], q[1]));
      }
    }
    nearest[k] = near;
  }
  // The ends of the sheet's own edges the removal runs into. A stretch of the same edge that
  // starts at one of them carries that edge on (a round rim is a run of short chords): the cut
  // comes out through the edge there, and what lies between is a corner, not a bridge.
  const ends: number[] = [];
  for (let k = 0; k < count; k++) {
    if (nearest[k]! < touching && kinds[k]! & SHEET_EDGES)
      ends.push(kinds[k]!, s[k * 4]!, s[k * 4 + 1]!, kinds[k]!, s[k * 4 + 2]!, s[k * 4 + 3]!);
  }
  const carriesOn = (kind: number, x: number, y: number): boolean => {
    for (let e = 0; e < ends.length; e += 3) {
      if (ends[e] === kind && (ends[e + 1]! - x) ** 2 + (ends[e + 2]! - y) ** 2 < touching)
        return true;
    }
    return false;
  };
  let narrowest = Infinity;
  for (let k = 0; k < count; k++) {
    const ax = s[k * 4]!;
    const ay = s[k * 4 + 1]!;
    const bx = s[k * 4 + 2]!;
    const by = s[k * 4 + 3]!;
    const kind = kinds[k]!;
    const fold = (kind & (EDGE.foldA | EDGE.foldB)) !== 0;
    // A fold edge counts double, so only half the distance is looked for there.
    const limit = fold ? reach / 4 : reach;
    const near = nearest[k]!;
    if (near < touching || near > limit) continue;
    if (kind & SHEET_EDGES && (carriesOn(kind, ax, ay) || carriesOn(kind, bx, by))) continue;
    // Clear of every ring: it is beside the removal, or wholly inside it and gone with it.
    const mx = (ax + bx) / 2;
    const my = (ay + by) / 2;
    let inside = false;
    for (const ring of removal) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const p = ring[i]!;
        const q = ring[j]!;
        if (p[1] > my !== q[1] > my && mx < ((q[0] - p[0]) * (my - p[1])) / (q[1] - p[1]) + p[0])
          inside = !inside;
      }
    }
    if (inside) continue;
    narrowest = Math.min(narrowest, Math.sqrt(near) * (fold ? 2 : 1));
  }
  return narrowest;
}

/**
 * The narrowest bridge of paper a removal leaves inside itself: the least distance between two of
 * its own rings (the holes of one pattern patch). Bridges of `within` or wider are not looked
 * for: the answer is then Infinity, as it is for a removal of one ring.
 */
export function bridgeWithin(removal: readonly (readonly Vec2[])[], within: number): number {
  if (removal.length < 2) return Infinity;
  const boxes = new Float64Array(removal.length * 4);
  for (let r = 0; r < removal.length; r++) {
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const p of removal[r]!) {
      x0 = Math.min(x0, p[0]);
      y0 = Math.min(y0, p[1]);
      x1 = Math.max(x1, p[0]);
      y1 = Math.max(y1, p[1]);
    }
    boxes.set([x0, y0, x1, y1], r * 4);
  }
  let least = within * within;
  let found = false;
  for (let a = 0; a < removal.length; a++) {
    for (let b = a + 1; b < removal.length; b++) {
      const reach = Math.sqrt(least);
      if (boxes[a * 4]! > boxes[b * 4 + 2]! + reach || boxes[b * 4]! > boxes[a * 4 + 2]! + reach)
        continue;
      if (
        boxes[a * 4 + 1]! > boxes[b * 4 + 3]! + reach ||
        boxes[b * 4 + 1]! > boxes[a * 4 + 3]! + reach
      )
        continue;
      const ra = removal[a]!;
      const rb = removal[b]!;
      for (let i = 0, j = ra.length - 1; i < ra.length; j = i++) {
        for (let k = 0, l = rb.length - 1; k < rb.length; l = k++) {
          const d = betweenSegments(
            ra[j]![0],
            ra[j]![1],
            ra[i]![0],
            ra[i]![1],
            rb[l]![0],
            rb[l]![1],
            rb[k]![0],
            rb[k]![1],
          );
          if (d < least) {
            least = d;
            found = true;
          }
        }
      }
    }
  }
  return found ? Math.sqrt(least) : Infinity;
}
