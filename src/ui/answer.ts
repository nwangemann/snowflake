// What a change to the sheet sounds and feels like. Every cut, Undo, Redo and Unfold goes through
// here, whether it came from a button, a key, a finger tap or a tool, so each is answered once and
// alike: a voice and, on a device that vibrates, a light tick (`sound.ts`; one switch turns both
// off), and a line for a screen reader (`spoken.ts`). A change that leaves the sheet as it was is not answered.

import { useStore } from '../state/store.ts';
import { SPOKEN } from './constants.ts';
import { sound } from './sound.ts';
import { speak } from './spoken.ts';

/** Runs `change`; if it changed the sheet, answers with `voice`, a tick and a spoken line. */
export function answered(voice: 'snip' | 'undo' | 'redo', change: () => void): void {
  const before = useStore.getState().history;
  change();
  if (useStore.getState().history === before) return;
  sound[voice]();
  sound.tick();
  speak(SPOKEN[voice]);
}

/**
 * Undo or Redo. `repeat` is true for every step after the first of a held button or key: a voice
 * and a tick several times a second would be a rattle, so a hold is answered once, at its start.
 * False when a hold must stop here: the step brought back the paper that a new sheet or a saved flake
 * replaced, and that paper's own cuts take another press; or there was no step to take, as when
 * Undo has reached the sheet's starting shape.
 */
export function step(action: 'undo' | 'redo', repeat = false): boolean {
  const before = useStore.getState().history;
  const run = useStore.getState()[action];
  if (repeat) run();
  else answered(action, run);
  const after = useStore.getState().history;
  return after !== before && after.papers[0] === before.papers[0];
}

/** Unfold: a tick only, since the reveal has its own sounds. */
export function unfold(): void {
  useStore.getState().unfold();
  if (useStore.getState().mode === 'revealing') sound.tick();
}
