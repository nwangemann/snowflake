import { useEffect, useRef } from 'react';
import { halo } from '../design/tokens.ts';
import { useStore } from '../state/store.ts';
import { unfold } from './answer.ts';
import { attachBreath } from './breath.ts';
import { KEYS } from './constants.ts';
import { letterKey, tip } from './tips.ts';

/** The halo swells and goes once. A breath still going is left to end. */
function breathe(el: HTMLElement): void {
  if (el.getAnimations().length > 0) return;
  el.animate({ opacity: [0, 1, 0] }, { duration: halo.breathMs, easing: halo.ease });
}

/**
 * The one filled amber button, top right: it unfolds the paper. When the flake folds back, focus
 * returns here (unless something else on the page has taken it meanwhile).
 */
export function UnfoldButton() {
  const button = useRef<HTMLButtonElement>(null);
  const glow = useRef<HTMLSpanElement>(null);
  useEffect(() => attachBreath(() => glow.current && breathe(glow.current)), []);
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
      <span ref={glow} className="halo" aria-hidden="true" />
      Unfold
    </button>
  );
}
