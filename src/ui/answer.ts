// What a change to the sheet sounds and feels like. Every cut, Undo, Redo and Unfold goes through
// here, whether it came from a button, a key, a finger tap or a tool, so each is answered once and
// alike: a voice and, on a device that vibrates, a light tick (`sound.ts`; one switch turns both
// off). A change that leaves the sheet as it was is not answered.

import { useStore } from '../state/store.ts';
import { sound } from './sound.ts';

/** Runs `change`; if it changed the sheet, answers with `voice` and a tick. */
export function answered(voice: 'snip' | 'undo' | 'redo', change: () => void): void {
  const before = useStore.getState().history;
  change();
  if (useStore.getState().history === before) return;
  sound[voice]();
  sound.tick();
}

/**
 * Undo or Redo. `repeat` is true for every step after the first of a held button or key: a voice
 * and a tick several times a second would be a rattle, so a hold is answered once, at its start.
 * False when a hold must stop here: the step brought back the paper that a new sheet or a saved flake
 * replaced, and that paper's own cuts take another press.
 */
export function step(action: 'undo' | 'redo', repeat = false): boolean {
  const sheet = useStore.getState().history.papers[0];
  const run = useStore.getState()[action];
  if (repeat) run();
  else answered(action, run);
  return useStore.getState().history.papers[0] === sheet;
}

/** Unfold: a tick only, since the reveal has its own sounds. */
export function unfold(): void {
  useStore.getState().unfold();
  if (useStore.getState().mode === 'revealing') sound.tick();
}
