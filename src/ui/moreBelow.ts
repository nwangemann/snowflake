// Says on a scrolling element whether it holds more below what shows: `data-more` is on it while
// it does, and the style sheet fades its lower edge then.

/** A part of a pixel left over from rounding is not more to see. */
const SLACK_PX = 1;

/** Follows the element's scrolling, its size and its children's. Returns the stop function. */
export function attachMoreBelow(el: HTMLElement): () => void {
  const read = (): void => {
    const more = el.scrollHeight - el.clientHeight - el.scrollTop > SLACK_PX;
    el.toggleAttribute('data-more', more);
  };
  const sizes = new ResizeObserver(read);
  const watch = (): void => {
    sizes.disconnect();
    sizes.observe(el);
    for (const child of el.children) sizes.observe(child);
  };
  const children = new MutationObserver(watch);
  children.observe(el, { childList: true });
  watch();
  el.addEventListener('scroll', read, { passive: true });
  return () => {
    sizes.disconnect();
    children.disconnect();
    el.removeEventListener('scroll', read);
  };
}
