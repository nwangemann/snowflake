// The parts of the app that load late are fetched when the page is idle, so the first load does
// not carry them and the first press still seldom waits.

import { LATE_LOAD } from './constants.ts';

/** Calls `run` once the page is idle; the answer is a call to give that up. */
export function whenIdle(run: () => void): () => void {
  if (typeof window.requestIdleCallback === 'function') {
    const id = window.requestIdleCallback(run, { timeout: LATE_LOAD.idleTimeoutMs });
    return () => window.cancelIdleCallback(id);
  }
  const id = window.setTimeout(run, LATE_LOAD.fallbackMs);
  return () => window.clearTimeout(id);
}
