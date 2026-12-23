// Focus the page moves after a press with a pointer. Some browsers show the keyboard's focus ring
// on anything a script focuses, so a button would look chosen after a tap. Focus given here wears
// `data-quiet`, which the style sheet reads as "no ring", until a key is pressed or it moves on.

/** Focuses `element` without its ring; the ring comes with the first key. */
export function focusQuietly(element: HTMLElement): void {
  const loud = () => {
    delete element.dataset.quiet;
    element.removeEventListener('blur', loud);
    removeEventListener('keydown', loud, true);
  };
  element.dataset.quiet = '';
  element.focus({ preventScroll: true });
  element.addEventListener('blur', loud);
  addEventListener('keydown', loud, true);
}
