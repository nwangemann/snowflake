// A set of decorations as the tool and the card ask for it: its borders moved in past any the sheet
// already wears, as a single border's is, and which sets there is no room for on a sheet.

import {
  DECOR_SET_IDS,
  dress,
  dressing,
  isDressed,
  type DecorSetId,
  type Dressed,
} from '../../core/decorSets.ts';
import { currentPaper, type History } from '../../core/history.ts';
import type { Region } from '../../core/paper.ts';
import { DECORATE } from './constants.ts';
import { steppedDepth } from './decorStack.ts';

/** The set worked out on `h`, at `amount` or its usual one. Nothing is committed. */
export const dressed = (h: History, set: DecorSetId, amount?: number): Dressed =>
  dress(h, set, { depthOf: steppedDepth, ...(amount === undefined ? {} : { amount }) });

const crowdedOn = new WeakMap<Region, ReadonlySet<DecorSetId>>();

/**
 * Finds the sets of which too little would be left on `h` and hands them to `done`, a little
 * later, or at once when they are known for this paper. One part of one set is worked out a turn,
 * so a busy paper holds no frame for all of them. The answer is a call to stop.
 */
export function crowdedSets(h: History, done: (sets: ReadonlySet<DecorSetId>) => void): () => void {
  const paper = currentPaper(h);
  const known = crowdedOn.get(paper);
  if (known) {
    done(known);
    return () => {};
  }
  const crowded = new Set<DecorSetId>();
  const left = [...DECOR_SET_IDS];
  let set = left.shift();
  let parts = set && dressing(h, set, { depthOf: steppedDepth });
  const next = (): void => {
    const made = parts?.next();
    if (set && made && (made.done || isDressed(made.value))) {
      if (made.done) crowded.add(set);
      set = left.shift();
      parts = set && dressing(h, set, { depthOf: steppedDepth });
    }
    if (set) {
      timer = setTimeout(next, 0);
      return;
    }
    crowdedOn.set(paper, crowded);
    done(crowded);
  };
  let timer = setTimeout(next, DECORATE.suggest.waitMs);
  return () => clearTimeout(timer);
}
