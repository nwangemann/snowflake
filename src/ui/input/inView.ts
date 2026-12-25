// A row of tiles that scrolls sideways brings the one the keyboard reaches into view, whole. Some
// browsers leave one that shows a sliver at the row's edge where it is.

const ROWS = '.options, .card-try-tiles';

const onFocus = ({ target }: FocusEvent): void => {
  if (target instanceof Element && target.closest(ROWS) && target.matches(':focus-visible'))
    target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
};

/** Listens on the document; returns a function that stops. */
export function attachInView(): () => void {
  document.addEventListener('focusin', onFocus);
  return () => document.removeEventListener('focusin', onFocus);
}
