// When Surprise's star twinkles: once, after a quiet spell on a sheet that has cuts. A quiet spell
// ends at any press, key or wheel and at any change to the sheet, and the next one starts there.
// Never under reduced motion, nor while a panel is open or the page is hidden.

import { TWINKLE } from './constants.ts';

export interface TwinkleDeps {
  /** True when the sheet has cuts and Surprise could still add one. */
  ready: () => boolean;
  play: () => void;
  /** Calls back whenever the sheet changes; returns a function that stops. */
  watch: (changed: () => void) => () => void;
}

/** Listens on the window; returns a function that stops. */
export function attachTwinkle({ ready, play, watch }: TwinkleDeps): () => void {
  let last = -Infinity;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const twinkle = (): void => {
    if (
      !ready() ||
      document.hidden ||
      document.querySelector('dialog[open]') ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    )
      return;
    last = performance.now();
    play();
  };
  const quiet = (): void => {
    clearTimeout(timer);
    timer = setTimeout(
      twinkle,
      Math.max(TWINKLE.idleMs, last + TWINKLE.everyMs - performance.now()),
    );
  };

  const listeners = new AbortController();
  const options = { capture: true, passive: true, signal: listeners.signal } as const;
  for (const name of ['pointerdown', 'pointerup', 'keydown', 'wheel'] as const) {
    window.addEventListener(name, quiet, options);
  }
  // A drag goes on for as long as it moves.
  window.addEventListener('pointermove', (event) => event.buttons !== 0 && quiet(), options);
  document.addEventListener('visibilitychange', quiet, options);
  const stop = watch(quiet);
  quiet();
  return () => {
    clearTimeout(timer);
    listeners.abort();
    stop();
  };
}
