// The warp: the same cuts folded to another order. Every stored source is
// bent in polar coordinates about the sheet's centre O. A point's angle is
// multiplied by ω′/ω (the new wedge angle over the old one), so what lay on
// fold edge A or B still lies on it, and what lay a third of the way across
// the wedge still does. Its distance from O is kept as a share of the
// distance to the sheet's rim in its direction: the rim is not a circle (the
// wedge's far corner on edge B is at cos ω from O), and with the bare distance
// kept a cut across the rim would fall short of it on a narrower wedge, and a
// hole near the rim would break through it on a wider one. So the old sheet
// maps exactly onto the new one, rim onto rim. The rim is the sheet's own
// (`sheetRim` in `shapes.ts`): a round sheet's is its disc's edge and a
// pointed one's the slanted side of its star, each at both orders, so a notch
// in a disc's edge is still a notch in the edge of the other order's disc.
//
// - Scissors: a segment longer than `WARP.maxSegment` is divided first, so a
//   straight line bends smoothly instead of cutting the corner; then every
//   point is warped. A closed path's closing segment is divided too.
// - Stamps keep their shape and stretch. The centre is warped and the
//   rotation gains θc·(ω′/ω − 1), θc being the centre's angle, so a stamp
//   keeps its bearing to the ray from O through it.
// - Patterns: each patch's centre is warped; the motif, the density and the
//   lattice's angle stay.
// - Sizes: on a narrower wedge a stamp and a patch shrink by ω′/ω, down to
//   the format's smallest, so they take the same share of the wedge's width
//   and a stamp that sat inside the paper does not cut the wedge across. On
//   a wider wedge they keep their size.
//
// A point whose angle lies outside [−ω, 2ω] is turned onto the nearer end of
// that range before it is warped: past it, the multiplied angle could wrap
// round the centre. A point outside the wedge (a stroke's end carried over an
// edge) takes the rim distance of its mirror image inside.
//
// A starting shape (the first cut of a sheet that began round or pointed, see
// `shapes.ts`) is not bent: the new order's own outline of that shape takes
// its place, so a round sheet stays a disc and a pointed one a true star, and
// the result is still read as a sheet of that shape. Every later cut is bent
// between those two outlines' rims.
//
// The warped document is an ordinary document; replaying it shows what it
// makes. Holes in a pattern keep their spacing, so a shrunk patch holds fewer.

import {
  NO_LIMITS,
  QUANT,
  quantise,
  validateDocument,
  type CutSource,
  type DocumentLimits,
  type FlakeDocument,
} from './document.ts';
import { FORMAT_LIMITS } from './formatLimits.ts';
import { sheetRim, shapeSource, startingShape, type StartingShape } from './shapes.ts';
import { foldPlan, type SymmetryOrder, type Vec2 } from './symmetry.ts';
import { hypot } from './geom/vec.ts';

export const WARP = {
  /** A scissors segment longer than this (paper units) is divided before it is bent. */
  maxSegment: 0.02,
} as const;

/** The smallest stamp and patch a document may hold, in paper units. */
const LEAST = {
  stamp: FORMAT_LIMITS.stampSize[0] / QUANT.length,
  patch: FORMAT_LIMITS.patchSize[0] / QUANT.length,
} as const;

/** Maps a point of the old wedge's plane to the new one's; also gives the angle it was read at. */
interface Bend {
  point: (p: Vec2) => Vec2;
  /** The point's angle about O, clamped to [−ω, 2ω]. */
  angle: (x: number, y: number) => number;
  /** ω′/ω. */
  ratio: number;
  /** What a stamp's or a patch's size is multiplied by: ω′/ω on a narrower wedge, else 1. */
  shrink: number;
}

function bend(from: SymmetryOrder, to: SymmetryOrder, shape: StartingShape): Bend {
  const old = foldPlan(from);
  const next = foldPlan(to);
  const oldRim = sheetRim(old, shape);
  const newRim = sheetRim(next, shape);
  const omega = old.omega;
  const ratio = next.omega / omega;
  const angle = (x: number, y: number): number =>
    Math.min(2 * omega, Math.max(-omega, Math.atan2(y, x)));
  /** The angle mirrored into the wedge, [0, ω]. */
  const inside = (t: number): number => (t < 0 ? -t : t > omega ? 2 * omega - t : t);
  return {
    ratio,
    shrink: Math.min(1, ratio),
    angle,
    point: ([x, y]) => {
      const t = angle(x, y);
      const within = inside(t);
      const r = (hypot(x, y) * newRim(within * ratio)) / oldRim(within);
      return [r * Math.cos(t * ratio), r * Math.sin(t * ratio)];
    },
  };
}

/** The path with every segment longer than `WARP.maxSegment` divided into equal parts. */
function subdivide(points: readonly Vec2[], closed: boolean): Vec2[] {
  const out: Vec2[] = [];
  const last = closed ? points.length : points.length - 1;
  for (let i = 0; i < last; i++) {
    const a = points[i]!;
    const b = points[(i + 1) % points.length]!;
    const parts = Math.max(1, Math.ceil(hypot(b[0] - a[0], b[1] - a[1]) / WARP.maxSegment));
    for (let k = 0; k < parts; k++) {
      const t = k / parts;
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  if (!closed) out.push(points[points.length - 1]!);
  return out;
}

function warpSource(source: CutSource, b: Bend): CutSource {
  switch (source.tool) {
    case 'scissors':
      return { ...source, points: subdivide(source.points, source.closed).map(b.point) };
    case 'stamp': {
      const p = source.placement;
      const [x, y] = b.point([p.x, p.y]);
      const rotation = p.rotation + b.angle(p.x, p.y) * (b.ratio - 1);
      const size = Math.max(LEAST.stamp, p.size * b.shrink);
      return { ...source, placement: { ...p, x, y, size, rotation } };
    }
    case 'pattern':
      return {
        ...source,
        spec: {
          ...source.spec,
          patches: source.spec.patches.map((patch) => {
            const [x, y] = b.point([patch.x, patch.y]);
            return { ...patch, x, y, size: Math.max(LEAST.patch, patch.size * b.shrink) };
          }),
        },
      };
    case 'decor':
      // What was asked for goes through as it is and is worked out again on the new paper; only
      // the patches it is kept to move, as a pattern's do.
      return {
        ...source,
        spec: {
          ...source.spec,
          patches: (source.spec.patches ?? []).map((patch) => {
            const [x, y] = b.point([patch.x, patch.y]);
            return { ...patch, x, y, size: Math.max(LEAST.patch, patch.size * b.shrink) };
          }),
        },
      };
  }
}

/**
 * The document's cuts warped onto order `n`, quantised and checked: a document
 * ready to replay, or null when the result is not a valid document within
 * `limits` (a divided stroke can hold more points than a limit allows).
 * Warping to the document's own order returns its cuts unchanged.
 */
export function warpDocument(
  doc: FlakeDocument,
  n: SymmetryOrder,
  limits: DocumentLimits = NO_LIMITS,
): FlakeDocument | null {
  if (n === doc.n) return validateDocument({ version: 1, n, cuts: doc.cuts }, limits);
  const shape = startingShape(doc);
  const b = bend(doc.n, n, shape);
  const outline = shapeSource(n, shape);
  const cuts = doc.cuts.map((source, i) =>
    i === 0 && outline ? outline : quantise(warpSource(source, b)),
  );
  return validateDocument({ version: 1, n, cuts }, limits);
}
