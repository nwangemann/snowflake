// Skipping the reveal (S7.1): any press (pointer, mouse, touch or pen) or key while the reveal
// plays jumps it to the Present state. The event that skips goes nowhere else, and neither does
// the click or key-up that finishes it, so a tap cannot fall through onto the card that the skip
// brings up. Modifier keys on their own (Shift, Control, Alt, Meta) do not skip.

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

/** Listens on the window, ahead of every other handler; returns a function that stops. */
export function attachSkipInput(port: SkipPort): () => void {
  /** The event type still to swallow after a skip ('click' or 'keyup'), and until when. */
  let swallow: { type: string; until: number } | null = null;

  const onPointerDown = (event: PointerEvent): void => {
    if (!port.enabled()) return;
    stop(event);
    swallow = { type: 'click', until: event.timeStamp + INPUT.skipSwallowMs };
    port.skip();
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (MODIFIERS.has(event.key) || event.repeat || !port.enabled()) return;
    stop(event);
    swallow = { type: 'keyup', until: event.timeStamp + INPUT.skipSwallowMs };
    port.skip();
  };

  const onFinish = (event: Event): void => {
    if (!swallow || event.type !== swallow.type) return;
    const live = event.timeStamp <= swallow.until;
    swallow = null;
    if (live) stop(event);
  };

  const options = { capture: true } as const;
  window.addEventListener('pointerdown', onPointerDown, options);
  window.addEventListener('keydown', onKeyDown, options);
  window.addEventListener('click', onFinish, options);
  window.addEventListener('keyup', onFinish, options);
  return () => {
    window.removeEventListener('pointerdown', onPointerDown, options);
    window.removeEventListener('keydown', onKeyDown, options);
    window.removeEventListener('click', onFinish, options);
    window.removeEventListener('keyup', onFinish, options);
  };
}
