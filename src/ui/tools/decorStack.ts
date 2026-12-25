// Stacking (S18.5): a second border goes inside the first by itself. A border asked at a depth
// where the sheet already wears one is moved in, to the first depth of its range at which its
// row stands clear of every border already there.
//
// How far a style's row reaches to either side of its depth is measured, not known: the style is
// worked out once on an uncut six-point sheet, whose rim is one straight line across the wedge,
// and its holes are measured from that line. What the sheet wears is read from its document.

import { decorate, DECOR_STYLE, type DecorSpec, type Place } from '../../core/decor.ts';
import { depthSteps, QUANT, type CutSource } from '../../core/document.ts';
import type { History } from '../../core/history.ts';
import { sheetRegion, toRings } from '../../core/paper.ts';
import { userCuts } from '../../core/shapes.ts';
import { foldPlan } from '../../core/symmetry.ts';
import { DECORATE } from './constants.ts';

/** The cuts made on the sheet after its starting shape. */
export const ownCuts = (h: History): readonly CutSource[] =>
  h.doc.cuts.slice(h.doc.cuts.length - userCuts(h.doc));

/** How far a row's holes reach from its depth: toward the edge, and away from it. */
interface Reach {
  out: number;
  in: number;
}

const reaches = new Map<string, Reach>();

/** The reach of a border's row at an amount; worked out once for each. */
function reachOf(spec: DecorSpec): Reach {
  const key = `${spec.style} ${spec.amount} ${spec.stamp ?? ''}`;
  const known = reaches.get(key);
  if (known) return known;
  const plan = foldPlan(6);
  const depth = DECOR_STYLE[spec.style].depth[2];
  const { removal } = decorate(plan, sheetRegion(plan), {
    style: spec.style,
    where: 'rim',
    amount: spec.amount,
    depth,
    ...(spec.stamp !== undefined ? { stamp: spec.stamp } : {}),
  });
  // The rim of the uncut wedge runs from its second corner to its last.
  const a = plan.wedge[1]!;
  const b = plan.wedge[plan.wedge.length - 1]!;
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  let least = Infinity;
  let most = -Infinity;
  for (const ring of toRings(removal)) {
    for (const [x, y] of ring) {
      const off = Math.abs((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])) / length;
      least = Math.min(least, off);
      most = Math.max(most, off);
    }
  }
  const reach: Reach =
    removal.length === 0
      ? { out: DECORATE.stack.unknown, in: DECORATE.stack.unknown }
      : { out: Math.max(0, depth - least), in: Math.max(0, most - depth) };
  reaches.set(key, reach);
  return reach;
}

/** True when a border at one place stands along an edge a border at the other follows too. */
const meets = (a: Place, b: Place): boolean => a === b || a === 'all' || b === 'all';

/**
 * The depth a border is asked at, in steps of the document's length grid: the depth of `spec`,
 * or the first one farther in at which its row stands clear of the borders in `cuts`. A style
 * that is no border, and a border with no such depth in its range, keep the depth they have.
 */
export function steppedDepth(cuts: readonly CutSource[], spec: DecorSpec): number {
  const [least, greatest] = depthSteps(spec.style);
  const asked = Math.min(greatest, Math.max(least, Math.round(spec.depth * QUANT.length)));
  if (DECOR_STYLE[spec.style].shelf !== 'borders') return asked;
  const bands: { from: number; to: number }[] = [];
  for (const cut of cuts) {
    if (cut.tool !== 'decor' || DECOR_STYLE[cut.spec.style].shelf !== 'borders') continue;
    if (!meets(cut.spec.where, spec.where)) continue;
    const worn = reachOf(cut.spec);
    bands.push({ from: cut.spec.depth - worn.out, to: cut.spec.depth + worn.in });
  }
  if (bands.length === 0) return asked;
  bands.sort((p, q) => p.from - q.from);
  const own = reachOf(spec);
  const { gap } = DECORATE.stack;
  let depth = asked / QUANT.length;
  for (const band of bands) {
    if (depth + own.in + gap <= band.from) break;
    if (depth - own.out - gap < band.to) depth = band.to + gap + own.out;
  }
  const steps = Math.ceil(depth * QUANT.length - DECORATE.stack.slack);
  return steps > greatest ? asked : Math.max(asked, steps);
}
