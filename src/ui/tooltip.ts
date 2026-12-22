// The tooltip: a control's name and key in a small pill beside it. It shows once the mouse has
// rested on the control, or at once when Tab brings focus to it, and never for a touch. A press,
// any key and Escape take it away, and it stays away until the mouse has left the control. The
// mouse may move onto the pill without losing it.
//
// Controls carry the text (`tip` in tips.ts) and their container says which side the pill goes on
// (`--tip-side` in the style sheet), so nothing here knows the layout. Where the browser has
// popovers the pill is one, which puts it over an open dialog.

import { TOOLTIP } from './constants.ts';

const MODIFIERS = ['Shift', 'Control', 'Alt', 'Meta'];

const tippedAt = (target: EventTarget | null): HTMLElement | null =>
  target instanceof Element ? target.closest<HTMLElement>('[data-tip]') : null;

const clamp = (v: number, low: number, high: number): number => Math.max(low, Math.min(v, high));

/** Puts the pill beside the control, kept inside the screen. */
function place(pill: HTMLElement, control: HTMLElement): void {
  const { gap, edge } = TOOLTIP;
  const at = control.getBoundingClientRect();
  const { width, height } = pill.getBoundingClientRect();
  const side = getComputedStyle(control).getPropertyValue('--tip-side').trim();
  const right = side === 'right';
  const x = right ? at.right + gap : at.left + (at.width - width) / 2;
  const y = right
    ? at.top + (at.height - height) / 2
    : side === 'above'
      ? at.top - gap - height
      : at.bottom + gap;
  pill.style.left = `${clamp(x, edge, window.innerWidth - edge - width)}px`;
  pill.style.top = `${clamp(y, edge, window.innerHeight - edge - height)}px`;
}

/** Listens on the window; returns a function that stops. */
export function attachTooltips(pill: HTMLElement): () => void {
  const [name, key] = pill.children;
  /** The control whose tooltip shows or is waited for, and what asked for it. */
  let control: HTMLElement | null = null;
  let by: 'mouse' | 'focus' = 'mouse';
  /** A control that has been pressed under the mouse: no tooltip until the mouse leaves it. */
  let pressed: HTMLElement | null = null;
  let tabbed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const isOpen = (): boolean => pill.dataset.open !== undefined;
  const hide = (): void => {
    clearTimeout(timer);
    control = null;
    if (!isOpen()) return;
    delete pill.dataset.open;
    if ('hidePopover' in pill) pill.hidePopover();
  };
  const show = (): void => {
    if (!control?.isConnected || control.closest('[inert]')) {
      hide();
      return;
    }
    name!.textContent = control.dataset.tip ?? '';
    key!.textContent = control.dataset.tipKey ?? '';
    // Shown afresh, it is over a dialog opened since.
    if ('hidePopover' in pill && isOpen()) pill.hidePopover();
    pill.dataset.open = '';
    if ('showPopover' in pill) pill.showPopover();
    place(pill, control);
  };

  const listeners = new AbortController();
  const options = { capture: true, passive: true, signal: listeners.signal } as const;
  window.addEventListener(
    'pointerover',
    (event) => {
      if (event.pointerType !== 'mouse') return;
      const over = tippedAt(event.target);
      if (pressed && over !== pressed) pressed = null;
      const onPill = event.target instanceof Node && pill.contains(event.target);
      if (onPill || (over && over === control)) {
        // Back on it before it went; one still waited for keeps its own time.
        if (isOpen()) clearTimeout(timer);
        return;
      }
      if (over && over !== pressed && event.buttons === 0) {
        const wait = isOpen() ? 0 : TOOLTIP.afterMs;
        clearTimeout(timer);
        control = over;
        by = 'mouse';
        if (wait === 0) show();
        else timer = setTimeout(show, wait);
      } else if (by === 'mouse' && control) {
        clearTimeout(timer);
        if (isOpen()) timer = setTimeout(hide, TOOLTIP.graceMs);
        else control = null;
      }
    },
    options,
  );
  window.addEventListener(
    'pointerdown',
    (event) => {
      tabbed = false;
      pressed = event.pointerType === 'mouse' ? tippedAt(event.target) : null;
      hide();
    },
    options,
  );
  window.addEventListener(
    'keydown',
    (event) => {
      if (MODIFIERS.includes(event.key)) return;
      tabbed = event.key === 'Tab';
      if (by === 'mouse') pressed = control ?? pressed;
      hide();
    },
    options,
  );
  window.addEventListener(
    'focusin',
    (event) => {
      const focused = tippedAt(event.target);
      if (!tabbed || !focused || !(event.target as Element).matches(':focus-visible')) return;
      clearTimeout(timer);
      control = focused;
      by = 'focus';
      show();
    },
    options,
  );
  window.addEventListener('focusout', () => by === 'focus' && hide(), options);
  window.addEventListener('blur', (event) => event.target === window && hide(), options);
  window.addEventListener('resize', hide, options);
  window.addEventListener('scroll', hide, options);
  document.documentElement.addEventListener('pointerleave', () => by === 'mouse' && hide(), {
    signal: listeners.signal,
  });
  return () => {
    listeners.abort();
    hide();
  };
}
