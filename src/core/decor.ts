// Decorations, the first stage: the paper's true edges and the contour that runs at a depth
// inside them. A decoration is worked out from these; nothing here cuts anything yet.
//
// A fold edge is not an edge of the snowflake. The true edges are found from what is not paper:
// the wedge's surroundings less the paper are the voids, and each void is the outside (it reaches
// past the sheet) or a window (it unfolds into a hole). A void meets only its own mirror images
// across a fold, so the split made in the wedge holds for the whole flake.
//
// The contour at a depth is the edge of the voids grown by that depth, with round corners. The
// voids are laid beside their mirror images first, so the contour crosses a fold as it would on
// the open flake and the fold lines never appear in it. Near the centre every wedge is close to
// every other, so the part of the voids within reach of the centre is laid in all the other
// wedges too.
//
// Everything is a pure function of the plan, the paper and the numbers in `DECOR`.
//
// `DECOR` IS A FILE FORMAT. A saved flake stores what a decoration was asked to be, never its
// holes: they are worked out again from the paper by these numbers every time it is opened. A
// changed number here moves the contours, and with them every decoration on every saved flake
// and link. Do not edit a number once flakes have been shared; add a new one beside it.

import {
  ClipType,
  Clipper64,
  EndType,
  FillRule,
  JoinType,
  PolyTree64,
  type PolyPath64,
  booleanOpWithPolyTree,
  inflatePaths,
  intersect,
} from 'clipper2-ts';
import { hypot } from './geom/vec.ts';
import {
  GRID,
  MIN_PIECE_AREA,
  ON_EDGE,
  regionArea,
  type GridPoint,
  type Region,
  type Ring,
} from './paper.ts';
import { flatSymmetry, type FoldPlan, type Vec2 } from './symmetry.ts';

/** The numbers the true edges and their contours are worked out by. */
export interface DecorNumbers {
  /** How far a round corner of a contour may stray from a true arc. */
  readonly arc: number;
  /** How far from the centre the wedge's surroundings are taken: beyond any sheet. */
  readonly reach: number;
  /** The centre's reach is widened by this share, so nothing at its edge is missed. */
  readonly centreSlack: number;
  /** Sides of the many-sided disc the voids near the centre are gathered with. */
  readonly centreSides: number;
  /** A stretch of contour shorter than this is dropped. */
  readonly shortest: number;
}

export const DECOR: DecorNumbers = {
  arc: 0.0004,
  reach: 1.5,
  centreSlack: 0.05,
  centreSides: 24,
  shortest: 0.002,
};

/** Which true edges a decoration follows. */
export type Where = 'rim' | 'windows' | 'all';

/** What is not paper in and around the wedge, split by what it unfolds into. */
export interface TrueEdges {
  readonly plan: FoldPlan;
  /** The void that reaches past the sheet: its edge is the flake's outer outline. */
  readonly outside: Region;
  /** The voids that unfold into holes. */
  readonly windows: Region;
}

/** One stretch of a contour inside the wedge. */
export interface Contour {
  /** In paper units. A closed contour does not repeat its first point. */
  readonly points: Vec2[];
  /** True when it closes on itself inside the wedge; otherwise it runs from edge to edge. */
  readonly closed: boolean;
  readonly length: number;
}

const TAU = Math.PI * 2;

const onGrid = (x: number, y: number): GridPoint => ({ x: Math.round(x), y: Math.round(y) });

/** The wedge's surroundings: its sector out to `reach`, kept just clear of both fold lines. */
function sector(plan: FoldPlan, reach: number): Ring {
  // Paper that touches a fold line may stop a few grid units short of it. Standing clear by the
  // same margin keeps that from reading as a void along the fold.
  const clear = ON_EDGE;
  const far = reach * GRID;
  const half = plan.omega / 2;
  const tip = clear / Math.sin(half);
  const cb = Math.cos(plan.omega);
  const sb = Math.sin(plan.omega);
  return [
    onGrid(tip * Math.cos(half), tip * Math.sin(half)),
    onGrid(far, clear),
    onGrid(far * cb + clear * sb, far * sb - clear * cb),
  ];
}

/** The paper's true edges, as the voids they bound. Worked out once per paper. */
export function trueEdges(plan: FoldPlan, paper: Region, numbers: DecorNumbers = DECOR): TrueEdges {
  const tree = new PolyTree64();
  booleanOpWithPolyTree(
    ClipType.Difference,
    [sector(plan, numbers.reach)],
    paper,
    tree,
    FillRule.NonZero,
  );
  const beyond = (((1 + numbers.reach) / 2) * GRID) ** 2;
  const outside: Region = [];
  const windows: Region = [];
  const visit = (node: PolyPath64): void => {
    for (let i = 0; i < node.count; i++) {
      const outer = node.child(i);
      const rings: Region = [outer.polygon!];
      for (let h = 0; h < outer.count; h++) {
        const hole = outer.child(h);
        rings.push(hole.polygon!);
        visit(hole);
      }
      if (regionArea(rings) < MIN_PIECE_AREA) continue;
      const past = rings[0]!.some((p) => p.x * p.x + p.y * p.y > beyond);
      (past ? outside : windows).push(...rings);
    }
  };
  visit(tree as unknown as PolyPath64);
  return { plan, outside, windows };
}

/** A region as it lies in wedge k of the open sheet. */
function copyTo(plan: FoldPlan, region: Region, k: number): Region {
  const [a, b, c, d] = flatSymmetry(plan, k);
  const odd = k % 2 === 1;
  return region.map((ring) => {
    const moved = ring.map((p) => ({
      x: Math.round(a * p.x + c * p.y),
      y: Math.round(b * p.x + d * p.y),
    }));
    // A mirror image runs the other way round: turn it back, for the non-zero fill.
    return odd ? moved.toReversed() : moved;
  });
}

/** True when some edge of the region comes within `radius` (grid units) of the centre. */
function nearCentre(region: Region, radius: number): boolean {
  const r2 = radius * radius;
  for (const ring of region) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const p = ring[j]!;
      const q = ring[i]!;
      const vx = q.x - p.x;
      const vy = q.y - p.y;
      const l2 = vx * vx + vy * vy;
      const t = l2 > 0 ? Math.min(1, Math.max(0, -(p.x * vx + p.y * vy) / l2)) : 0;
      const x = p.x + vx * t;
      const y = p.y + vy * t;
      if (x * x + y * y < r2) return true;
    }
  }
  return false;
}

/**
 * The voids as they stand around the wedge on the open flake, as far as anything within `depth`
 * of the wedge can tell: the wedge's own, its two mirror images, and for the other wedges the
 * part near enough to the centre to matter.
 */
function around(plan: FoldPlan, voids: Region, depth: number, numbers: DecorNumbers): Region {
  const out: Region = [
    ...voids,
    ...copyTo(plan, voids, 1),
    ...copyTo(plan, voids, plan.layers - 1),
  ];
  // A point of a wedge two or more away is no nearer than its distance from the centre times
  // sin ω, so only what lies inside depth / sin ω of the centre can reach this wedge.
  const radius = (depth / Math.sin(plan.omega)) * (1 + numbers.centreSlack) * GRID;
  if (plan.layers > 3 && nearCentre(voids, radius)) {
    const sides = numbers.centreSides;
    const corner = radius / Math.cos(Math.PI / sides);
    const disc: Ring = Array.from({ length: sides }, (_, i) => ({
      x: Math.round(corner * Math.cos((i / sides) * TAU)),
      y: Math.round(corner * Math.sin((i / sides) * TAU)),
    }));
    const core = intersect(voids, [disc], FillRule.NonZero);
    for (let k = 2; k <= plan.layers - 2; k++) out.push(...copyTo(plan, core, k));
  }
  return out;
}

/** The voids grown by `depth` all round, with round corners. */
function grown(plan: FoldPlan, voids: Region, depth: number, numbers: DecorNumbers): Region {
  return inflatePaths(
    around(plan, voids, depth, numbers),
    depth * GRID,
    JoinType.Round,
    EndType.Polygon,
    2,
    numbers.arc * GRID,
  );
}

const voidsOf = (edges: TrueEdges, where: Where): Region =>
  where === 'rim'
    ? edges.outside
    : where === 'windows'
      ? edges.windows
      : [...edges.outside, ...edges.windows];

/** True when two grid points are the same point: whole numbers, so compared exactly. */
const same = (p: GridPoint, q: GridPoint): boolean => p.x - q.x === 0 && p.y - q.y === 0;

/** Join stretches that share an end: a ring cut at its own first point comes back as two. */
function stitch(parts: Ring[]): Ring[] {
  const lines = parts.map((p) => p.slice());
  for (let a = 0; a < lines.length; a++) {
    let joinedOne = true;
    while (joinedOne) {
      joinedOne = false;
      const line = lines[a]!;
      if (line.length > 2 && same(line[0]!, line[line.length - 1]!)) break; // already a ring
      for (let b = a + 1; b < lines.length; b++) {
        const other = lines[b]!;
        const tail = line[line.length - 1]!;
        const head = line[0]!;
        if (same(tail, other[0]!)) line.push(...other.slice(1));
        else if (same(tail, other[other.length - 1]!)) line.push(...other.toReversed().slice(1));
        else if (same(head, other[other.length - 1]!)) line.unshift(...other.slice(0, -1));
        else if (same(head, other[0]!)) line.unshift(...other.toReversed().slice(0, -1));
        else continue;
        lines.splice(b, 1);
        joinedOne = true;
        break;
      }
    }
  }
  return lines;
}

/** The wedge as far out as its surroundings go: what lies between the two fold lines. */
function fan(plan: FoldPlan, reach: number): Ring {
  const far = reach * GRID;
  return [
    { x: 0, y: 0 },
    onGrid(far, 0),
    onGrid(far * Math.cos(plan.omega), far * Math.sin(plan.omega)),
  ];
}

/**
 * The contours at `depth` inside the true edges named by `where`, cut off at the two fold lines
 * and nowhere else. A contour is where the paper is `depth` from those edges and takes no notice
 * of what lies under it: a rim contour runs on over a window that stands nearer the rim than the
 * depth, and a window's contour runs on past the rim. So every stretch closes on itself inside
 * the wedge or runs from fold to fold, and on the open flake every contour is a closed ring.
 * Whether paper lies under a point of it is for the caller to ask.
 *
 * The stretches come in the clipper's order and direction, and a closed one starts wherever the
 * clipper began it.
 */
export function contours(
  edges: TrueEdges,
  where: Where,
  depth: number,
  numbers: DecorNumbers = DECOR,
): Contour[] {
  const voids = voidsOf(edges, where);
  if (voids.length === 0) return [];
  const { plan } = edges;
  const clipper = new Clipper64();
  clipper.addOpenSubject(grown(plan, voids, depth, numbers).map((ring) => [...ring, ring[0]!]));
  clipper.addClip([fan(plan, numbers.reach)]);
  const closed: Region = [];
  const open: Region = [];
  clipper.execute(ClipType.Intersection, FillRule.NonZero, closed, open);
  const out: Contour[] = [];
  for (const line of stitch(open)) {
    const ring = line.length > 2 && same(line[0]!, line[line.length - 1]!);
    const points = (ring ? line.slice(0, -1) : line).map((p): Vec2 => [p.x / GRID, p.y / GRID]);
    let length = 0;
    for (let i = 1; i < line.length; i++)
      length += hypot(line[i]!.x - line[i - 1]!.x, line[i]!.y - line[i - 1]!.y);
    length /= GRID;
    if (length < numbers.shortest) continue;
    out.push({ points, closed: ring, length });
  }
  return out;
}
