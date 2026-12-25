// Skipping the reveal (S7.1): any press (pointer, mouse, touch or pen) or key while the reveal
// plays jumps it to the Present state. The event that skips goes nowhere else, and neither does
// the click, the repeats or the key-up that finish it, however long it is held, so a press cannot
// fall through onto the card that the skip brings up. Modifier keys on their own (Shift, Control,
// Alt, Meta) do not skip, and a key with Meta or Control held is the browser's: it goes past.

import { INPUT } from './constants.ts';

export interface SkipPort {
  /** True while the reveal plays and may be skipped. */
  enabled: () => boolean;
  skip: () => void;
}

const MODIFIERS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'AltGraph', 'CapsLock', 'Fn']);

/** The event goes no further: no other handler sees it, and the browser does not act on it. */
const stop = (event: Event): void => {
  event.preventDefault();
  event.stopImmediatePropagation();
};

/** The press or key that skipped, whose end is still to be swallowed. */
type Skipped =
  /** `until`: once the pointer has lifted, how long its click may take to come. */
  { pointer: number; until: number | null } | { key: string };

/** Listens on the window, ahead of every other handler; returns a function that stops. */
export function attachSkipInput(port: SkipPort): () => void {
  let skipped: Skipped | null = null;

  const onPointerDown = (event: PointerEvent): void => {
    if (!port.enabled()) {
      // A press after the one that skipped is a press of its own.
      if (event.isPrimary) skipped = null;
      return;
    }
    stop(event);
    skipped = { pointer: event.pointerId, until: null };
    port.skip();
  };

  const onPointerEnd = (event: PointerEvent): void => {
    if (!skipped || !('pointer' in skipped) || skipped.pointer !== event.pointerId) return;
    if (event.type === 'pointercancel') skipped = null;
    else skipped.until = event.timeStamp + INPUT.skipSwallowMs;
  };

  const onClick = (event: MouseEvent): void => {
    if (!skipped || !('pointer' in skipped)) return;
    const { until } = skipped;
    skipped = null;
    if (until === null || event.timeStamp <= until) stop(event);
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    // The key that skipped is still held: its repeats press nothing either.
    if (event.repeat && skipped && 'key' in skipped && skipped.key === event.code) {
      stop(event);
      return;
    }
    if (!event.repeat) skipped = null;
    if (MODIFIERS.has(event.key) || event.metaKey || event.ctrlKey) return;
    if (event.repeat || !port.enabled()) return;
    stop(event);
    skipped = { key: event.code };
    port.skip();
  };

  const onKeyUp = (event: KeyboardEvent): void => {
    if (!skipped || !('key' in skipped) || skipped.key !== event.code) return;
    skipped = null;
    stop(event);
  };

  const options = { capture: true } as const;
  window.addEventListener('pointerdown', onPointerDown, options);
  window.addEventListener('pointerup', onPointerEnd, options);
  window.addEventListener('pointercancel', onPointerEnd, options);
  window.addEventListener('click', onClick, options);
  window.addEventListener('keydown', onKeyDown, options);
  window.addEventListener('keyup', onKeyUp, options);
  return () => {
    window.removeEventListener('pointerdown', onPointerDown, options);
    window.removeEventListener('pointerup', onPointerEnd, options);
    window.removeEventListener('pointercancel', onPointerEnd, options);
    window.removeEventListener('click', onClick, options);
    window.removeEventListener('keydown', onKeyDown, options);
    window.removeEventListener('keyup', onKeyUp, options);
  };
}
