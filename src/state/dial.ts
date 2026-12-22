// The points dial's rules: the open flake's cuts folded to another order (`warpDocument`), and
// whether that order makes a flake worth showing. An order is not offered when its document
// fails its check or its replay, when the sheet comes apart more than the flake's own does, or
// when next to nothing of the sheet is left.

import { currentPaper, type History } from '../core/history.ts';
import { joined, regionArea, type Joined } from '../core/paper.ts';
import type { SymmetryOrder } from '../core/symmetry.ts';
import { warpDocument } from '../core/warp.ts';
import { DIAL, OPEN_REPLAY } from './constants.ts';
import { historyInSlices } from './replay.ts';

const LOOSENESS: Readonly<Record<Joined, number>> = { whole: 0, pairs: 1, loose: 2 };

/** The share of its uncut sheet a history's paper still has. */
const share = (h: History): number => {
  const sheet = h.papers[0];
  const whole = sheet ? regionArea(sheet) : 0;
  return whole > 0 ? regionArea(currentPaper(h)) / whole : 0;
};

/** True when `made`, another order of `source`, holds together as well and is not nearly empty. */
export function sensible(source: History, made: History): boolean {
  const looser =
    LOOSENESS[joined(made.plan, currentPaper(made))] >
    LOOSENESS[joined(source.plan, currentPaper(source))];
  const least = Math.min(DIAL.minShare, share(source) * DIAL.minOfSource);
  return !looser && share(made) >= least;
}

/**
 * A flake's cuts folded to order `n`, replayed a slice at a time; null when that order cannot be
 * offered. Always made from the flake's own document: a warp does not undo an earlier one.
 */
export async function atOrder(source: History, n: SymmetryOrder): Promise<History | null> {
  const doc = warpDocument(source.doc, n);
  if (!doc) return null;
  try {
    const made = await historyInSlices(doc, [], {
      sliceMs: OPEN_REPLAY.sliceMs,
      abandonMs: Infinity,
    });
    return made && sensible(source, made) ? made : null;
  } catch {
    return null;
  }
}
