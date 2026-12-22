// When Unfold's halo breathes: once after the first cut on a sheet, to say it can be opened, and
// once each time Surprise answers that the sheet is ready. Never under reduced motion.

import { hasUserCuts } from '../core/history.ts';
import type { Region } from '../core/paper.ts';
import { selectSurpriseReady, useStore } from '../state/store.ts';
import { reducedMotion } from './reducedMotion.ts';

/** Calls `play` at each breath; returns a function that stops. */
export function attachBreath(play: () => void): () => void {
  /** The sheet (its uncut paper) whose first cut has been answered: undone and cut again, it is not. */
  let opened: Region | null = null;
  return useStore.subscribe((state, prev) => {
    if (state.mode !== 'cutting' || prev.mode !== 'cutting') return;
    const sheet = state.history.papers[0]!;
    // Work that is restored or brought back is another sheet with its cuts already on it.
    const firstCut =
      sheet !== opened &&
      sheet === prev.history.papers[0] &&
      hasUserCuts(state.history) &&
      !hasUserCuts(prev.history);
    if (firstCut) opened = sheet;
    // Bringing back a sheet that was ready is not a new answer, so the answer must be new too.
    const ready = selectSurpriseReady(state) && state.surpriseHeld !== prev.surpriseHeld;
    if (!firstCut && !ready) return;
    if (!reducedMotion()) play();
  });
}
