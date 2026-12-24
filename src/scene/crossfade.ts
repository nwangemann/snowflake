// A cross-fade for a canvas that is about to change at once: a copy of what it shows now is laid
// over it and fades out over `ms`, then goes, so the new picture fades in underneath. Works for
// a 2D canvas, and for a WebGL one straight after it has rendered.
//
// A canvas has at most one copy over it. A fade that starts while another runs takes over its
// copy: what the two show together at that moment is drawn into it, so nothing jumps, and it
// fades from there. That fade runs at an even pace: picked up again every frame, as under a quick
// scrub, an eased one would never get past its slow start and the picture would hang behind.

interface Overlay {
  copy: HTMLCanvasElement;
  timer: ReturnType<typeof setTimeout>;
}

const overlays = new WeakMap<HTMLCanvasElement, Overlay>();

/** How long after its fade a copy is taken away. */
const SPARE_MS = 60;

/** The copy already over `canvas`, holding what the two show together now; null when there is none to use. */
function takeOver(canvas: HTMLCanvasElement): HTMLCanvasElement | null {
  const running = overlays.get(canvas);
  if (!running) return null;
  clearTimeout(running.timer);
  const { copy } = running;
  const ctx = copy.getContext('2d');
  if (!ctx || copy.width !== canvas.width || copy.height !== canvas.height) {
    copy.remove();
    return null;
  }
  // The copy at the strength it has faded to, over the canvas.
  ctx.globalCompositeOperation = 'destination-in';
  ctx.globalAlpha = Number(getComputedStyle(copy).opacity);
  ctx.fillRect(0, 0, copy.width, copy.height);
  ctx.globalCompositeOperation = 'destination-over';
  ctx.globalAlpha = 1;
  ctx.drawImage(canvas, 0, 0);
  return copy;
}

function layOver(canvas: HTMLCanvasElement): HTMLCanvasElement {
  const copy = document.createElement('canvas');
  copy.width = canvas.width;
  copy.height = canvas.height;
  copy.className = canvas.className;
  copy.setAttribute('aria-hidden', 'true');
  copy.style.pointerEvents = 'none';
  copy.getContext('2d')?.drawImage(canvas, 0, 0);
  canvas.parentElement?.insertBefore(copy, canvas.nextSibling);
  return copy;
}

export function fadeFrom(canvas: HTMLCanvasElement, ms: number): void {
  if (!canvas.parentElement || ms <= 0) return;
  const taken = takeOver(canvas);
  const copy = taken ?? layOver(canvas);
  copy.style.transition = 'none';
  copy.style.opacity = '1';
  void copy.offsetWidth;
  copy.style.transition = `opacity ${ms}ms ${taken ? 'linear' : 'ease-in-out'}`;
  copy.style.opacity = '0';
  const timer = setTimeout(() => {
    copy.remove();
    overlays.delete(canvas);
  }, ms + SPARE_MS);
  overlays.set(canvas, { copy, timer });
}
