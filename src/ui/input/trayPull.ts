// A row that scrolls sideways and whose icons are pulled out of it, up to the paper. Safari on a phone
// takes any drag with some width in it for a scroll of the row and cancels the pull, however steep it
// is. So the first move decides: mostly up or down is a pull, and the row is held still for the rest
// of that touch; mostly sideways is left to the browser to scroll.

/** Holds `row` still under a finger that pulls up or down. Returns the way to stop. */
export function holdRowForPull(row: HTMLElement): () => void {
  let from: { x: number; y: number } | null = null;
  let pulls: boolean | null = null;
  const onStart = (event: TouchEvent): void => {
    const touch = event.touches[0];
    from = touch ? { x: touch.clientX, y: touch.clientY } : null;
    pulls = null;
  };
  const onMove = (event: TouchEvent): void => {
    const touch = event.touches[0];
    if (!from || !touch) return;
    pulls ??= Math.abs(touch.clientY - from.y) > Math.abs(touch.clientX - from.x);
    if (pulls && event.cancelable) event.preventDefault();
  };
  row.addEventListener('touchstart', onStart, { passive: true });
  row.addEventListener('touchmove', onMove, { passive: false });
  return () => {
    row.removeEventListener('touchstart', onStart);
    row.removeEventListener('touchmove', onMove);
  };
}
