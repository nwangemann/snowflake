// The pressed look of a control. It is there from `pointerdown` until the pointer lifts, for a mouse,
// a pen and a finger alike, and from Space or Enter going down until it comes up. `:active` cannot
// do this: on a touch screen it waits to see whether the finger will scroll, and it stays on for a
// moment after the finger has gone. The style sheet draws `[data-pressed]`.
//
// On a device with both, a touch also leaves `:hover` on the control until the mouse next moves, so
// the root carries `data-touch` from a touch until the mouse is back, and nothing hovers meanwhile.

/** What takes the pressed look; the style sheet's "Control states" section covers the same. */
const PRESSABLE = 'button, .card-more summary';

const pressableAt = (target: EventTarget | null): HTMLElement | null =>
  target instanceof Element ? target.closest<HTMLElement>(PRESSABLE) : null;

/** Listens on the window; returns a function that stops and lets go of anything still held. */
export function attachPress(): () => void {
  /** What each pointer (by id) or key (by name) holds down. */
  const held = new Map<number | string, HTMLElement>();
  const root = document.documentElement;

  const press = (by: number | string, el: HTMLElement | null): void => {
    release(by);
    if (!el) return;
    held.set(by, el);
    el.dataset.pressed = '';
  };
  const release = (by: number | string): void => {
    const el = held.get(by);
    if (!el) return;
    held.delete(by);
    if (![...held.values()].includes(el)) delete el.dataset.pressed;
  };
  const releaseAll = (): void => {
    for (const el of held.values()) delete el.dataset.pressed;
    held.clear();
  };

  const listeners = new AbortController();
  // Capture, so a tool that stops an event on its way up cannot leave a control pressed.
  const options = { capture: true, passive: true, signal: listeners.signal } as const;
  window.addEventListener(
    'pointerdown',
    (event) => {
      if (event.pointerType === 'touch') root.dataset.touch = '';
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
  window.addEventListener(
    'keydown',
    (event) => {
      if ((event.key === ' ' || event.key === 'Enter') && !event.repeat) {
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
