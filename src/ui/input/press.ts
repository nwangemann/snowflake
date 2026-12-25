// The pressed look of a control. It is there from `pointerdown` until the pointer lifts, for a mouse,
// a pen and a finger alike, and from Space or Enter going down until it comes up. `:active` cannot
// do this: on a touch screen it waits to see whether the finger will scroll, and it stays on for a
// moment after the finger has gone. The style sheet draws `[data-pressed]`.
//
// On a device with both, a touch also leaves `:hover` on the control until the mouse next moves, so
// the root carries `data-touch` from a touch until the mouse is back, and nothing hovers meanwhile.
//
// A control hears its own press as `PRESS_START` and `PRESS_END`, for whatever lasts as long as it.

/** Sent to a control as it is pressed, and once nothing holds it any more. They do not bubble. */
export const PRESS_START = 'pressstart';
export const PRESS_END = 'pressend';

/** What takes the pressed look; the style sheet's "Control states" section covers the same. */
const PRESSABLE = 'button, .card-more summary, .card-steps';

const pressableAt = (target: EventTarget | null): HTMLElement | null =>
  target instanceof Element ? target.closest<HTMLElement>(PRESSABLE) : null;

const letGo = (el: HTMLElement): void => {
  delete el.dataset.pressed;
  el.dispatchEvent(new Event(PRESS_END));
};

/** Listens on the window; returns a function that stops and lets go of anything still held. */
export function attachPress(): () => void {
  /** What each pointer (by id) or key (by name) holds down. */
  const held = new Map<number | string, HTMLElement>();
  const root = document.documentElement;

  const isHeld = (el: HTMLElement): boolean => [...held.values()].includes(el);
  const press = (by: number | string, el: HTMLElement | null): void => {
    release(by);
    if (!el) return;
    const already = isHeld(el);
    held.set(by, el);
    if (already) return;
    el.dataset.pressed = '';
    el.dispatchEvent(new Event(PRESS_START));
  };
  const release = (by: number | string): void => {
    const el = held.get(by);
    if (!el) return;
    held.delete(by);
    if (!isHeld(el)) letGo(el);
  };
  const releaseAll = (): void => {
    const all = new Set(held.values());
    held.clear();
    for (const el of all) letGo(el);
  };

  const listeners = new AbortController();
  // Capture, so a tool that stops an event on its way up cannot leave a control pressed.
  const options = { capture: true, passive: true, signal: listeners.signal } as const;
  window.addEventListener(
    'pointerdown',
    (event) => {
      if (event.pointerType === 'touch') root.dataset.touch = '';
      else delete root.dataset.touch;
      if (event.button === 0) press(event.pointerId, pressableAt(event.target));
    },
    options,
  );
  window.addEventListener(
    'pointerover',
    (event) => {
      if (event.pointerType === 'mouse') delete root.dataset.touch;
    },
    options,
  );
  window.addEventListener('pointerup', (event) => release(event.pointerId), options);
  // The finger turned out to scroll, or the system took the gesture.
  window.addEventListener('pointercancel', (event) => release(event.pointerId), options);
  // Ctrl and a click on a Mac opens the context menu, which may keep the `pointerup`. A finger's long
  // press also asks for the menu, but the finger is still down: its own lift or cancel ends it.
  window.addEventListener(
    'contextmenu',
    () => {
      if (root.dataset.touch === undefined) releaseAll();
    },
    options,
  );
  // macOS sends no `keyup` for a key let go while Cmd is down: a press with Cmd is not shown (it
  // would stay), and Cmd going down lets go of a key pressed before it.
  window.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Meta') {
        release(' ');
        release('Enter');
      }
      if ((event.key === ' ' || event.key === 'Enter') && !event.repeat && !event.metaKey) {
        press(event.key, pressableAt(event.target));
      }
    },
    options,
  );
  window.addEventListener('keyup', (event) => release(event.key), options);
  window.addEventListener(
    'blur',
    (event) => {
      // Only the window's own: capture also hears a control losing focus to the one just pressed.
      if (event.target === window) releaseAll();
    },
    options,
  );
  return () => {
    listeners.abort();
    delete root.dataset.touch;
    releaseAll();
  };
}
