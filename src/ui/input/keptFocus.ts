// The keyboard's focus when the control that has it goes. A browser gives it to the page itself, and
// the next Tab may start from the top; here it goes to a control near where it was.

/** The chosen tool's button, for whatever has nothing nearer. */
export const chosenTool = (): HTMLElement | null =>
  document.querySelector('.tools [aria-pressed="true"]');

/**
 * Watches `box`: a control in it that is removed while a key user has the focus on it gives it to
 * `next`. Returns a function that stops.
 */
export function keepFocus(box: Element, next: () => HTMLElement | null): () => void {
  let held: Element | null = null;
  // Some browsers say a removed button was left, others do not: it is held until the focus lands
  // somewhere else, or a press puts it nowhere.
  const onFocus = ({ target }: FocusEvent): void => {
    held =
      target instanceof Element && box.contains(target) && target.matches(':focus-visible')
        ? target
        : null;
  };
  const onPress = (): void => {
    held = null;
  };
  const gone = new MutationObserver(() => {
    if (!held || held.isConnected) return;
    held = null;
    if (document.activeElement === document.body) next()?.focus();
  });
  document.addEventListener('focusin', onFocus);
  document.addEventListener('pointerdown', onPress, true);
  gone.observe(box, { childList: true, subtree: true });
  return () => {
    document.removeEventListener('focusin', onFocus);
    document.removeEventListener('pointerdown', onPress, true);
    gone.disconnect();
  };
}
