// Hold to repeat, for a button whose action can be done again and again (Undo, Redo). A tap or a
// key press does it once, on the click as any button. Held, it repeats until the press ends or the
// action says there is nothing left, and the click that ends such a hold does nothing more.
//
// What a press is, and every way it ends (a release anywhere, a cancelled touch, the window losing
// focus, the context menu, Cmd), is `press.ts`'s business: this follows its two events.

import { HOLD } from './constants.ts';
import { PRESS_END, PRESS_START } from './press.ts';

export interface HoldActions {
  /** False when there is nothing to do as the press starts: it then never repeats. */
  enabled: () => boolean;
  /**
   * Does the action once; false when a hold should stop here. `again` is true for every step of a
   * press but its first.
   */
  step: (again: boolean) => boolean;
  /** A hold starts (true) or stops (false) repeating. */
  repeating: (on: boolean) => void;
}

/** Runs `step` for the button's clicks and holds; returns a function that stops. */
export function attachHoldRepeat(button: HTMLElement, actions: HoldActions): () => void {
  let wait: ReturnType<typeof setTimeout> | undefined;
  let beat: ReturnType<typeof setInterval> | undefined;
  /** The press under way, or the last one, has repeated: its click is not another step. */
  let repeated = false;
  /** A press is under way, and it has taken a step. */
  let pressing = false;
  let stepped = false;

  const stop = (): void => {
    clearTimeout(wait);
    wait = undefined;
    if (beat === undefined) return;
    clearInterval(beat);
    beat = undefined;
    actions.repeating(false);
  };
  /** One step, and the end of the hold (its wait too) if the action says so. */
  const tick = (): void => {
    const again = pressing && stepped;
    stepped = true;
    if (!actions.step(again)) stop();
  };
  const end = (): void => {
    pressing = false;
    stop();
  };
  const start = (): void => {
    stop();
    repeated = false;
    pressing = true;
    stepped = false;
    if (!actions.enabled()) return;
    wait = setTimeout(() => {
      repeated = true;
      beat = setInterval(tick, HOLD.everyMs);
      actions.repeating(true);
      tick();
    }, HOLD.afterMs);
  };

  const listeners = new AbortController();
  const { signal } = listeners;
  button.addEventListener(PRESS_START, start, { signal });
  button.addEventListener(PRESS_END, end, { signal });
  button.addEventListener(
    'click',
    (event) => {
      // A click with no pointer behind it (`detail` 0) is a key's or an assistive technology's; a
      // key's is dealt with below.
      if (repeated && event.detail > 0) return;
      tick();
    },
    { signal },
  );
  // Enter clicks as it goes down, which is the first step of its hold, and again for each of the keyboard's own repeats.
  button.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Enter' && event.repeat) event.preventDefault();
    },
    { signal },
  );
  // Space clicks as it comes up.
  button.addEventListener(
    'keyup',
    (event) => {
      if (event.key === ' ' && repeated) event.preventDefault();
    },
    { signal },
  );
  // A finger's long press asks for the context menu; here it means the hold.
  button.addEventListener(
    'contextmenu',
    (event) => {
      if (document.documentElement.dataset.touch !== undefined) event.preventDefault();
    },
    { signal },
  );
  return () => {
    listeners.abort();
    stop();
  };
}
