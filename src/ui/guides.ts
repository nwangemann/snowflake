// What the paper has let go of, worked out from the history: `joined` says whether the cut sheet
// still unfolds into one piece, and the largest piece says which fold lines it still touches.

import { currentPaper, hasUserCuts, type History } from '../core/history.ts';
import { sheetLines, sheetMarks, startingShape } from '../core/shapes.ts';
import { pieces } from '../core/paper.ts';
import { useStore } from '../state/store.ts';
import type { GuideOverlay } from './tools/guideOverlay.ts';

export interface Looseness {
  /** How many separate pieces the flake unfolds into: 1 when whole. */
  count: number;
  looseA: boolean;
  looseB: boolean;
}

const cache = new WeakMap<History, Looseness>();

/** The pieces the flake of this history unfolds into (memoized per history). */
export function loosenessOf(h: History): Looseness {
  let out = cache.get(h);
  if (!out) {
    const [piece] = pieces(h.plan, currentPaper(h));
    const looseA = !piece || !piece.touchesA;
    const looseB = !piece || !piece.touchesB;
    out = {
      count: looseA && looseB ? 2 * h.plan.n : looseA || looseB ? h.plan.n : 1,
      looseA,
      looseB,
    };
    cache.set(h, out);
  }
  return out;
}

/** Keeps the overlay's guides in step with the store; returns the stop function. */
export function connectGuides(overlay: GuideOverlay): () => void {
  const show = () => {
    const { history, mode, introSeen } = useStore.getState();
    const cutting = mode === 'cutting';
    const { looseA, looseB } = loosenessOf(history);
    const shape = startingShape(history.doc);
    overlay.set({
      plan: history.plan,
      looseA: cutting && looseA,
      looseB: cutting && looseB,
      marks: sheetMarks(history.plan, shape),
      sheet: sheetLines(history.plan, shape),
      labels: cutting && !introSeen && !hasUserCuts(history),
    });
  };
  show();
  return useStore.subscribe((s, p) => {
    if (s.history !== p.history || s.mode !== p.mode || s.introSeen !== p.introSeen) show();
  });
}
