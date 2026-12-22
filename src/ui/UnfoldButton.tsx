import { useEffect, useRef } from 'react';
import { useStore } from '../state/store.ts';
import { KEYS } from './constants.ts';
import { letterKey, tip } from './tips.ts';

/**
 * The one filled amber button, top right: it unfolds the paper. When the flake folds back, focus
 * returns here (unless something else on the page has taken it meanwhile).
 */
export function UnfoldButton() {
  const unfold = useStore((s) => s.unfold);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(
    () =>
      useStore.subscribe((state, prev) => {
        if (state.mode !== 'cutting' || prev.mode !== 'folding') return;
        const active = document.activeElement;
        const free = !active || active === document.body || active.closest('.card, .card-reopen');
        // The controls lose `inert` in the same render; focus once that has been applied.
        if (free) requestAnimationFrame(() => button.current?.focus({ preventScroll: true }));
      }),
    [],
  );
  return (
    <button
      ref={button}
      type="button"
      className="unfold-button"
      {...tip('Unfold', letterKey(KEYS.unfold))}
      onClick={unfold}
    >
      Unfold
    </button>
  );
}
