import { CARD } from './constants.ts';

/** Whether a downward drag of `dy` pixels, released at `speed` px/ms (down positive), hides the card. */
export function swipeHides(dy: number, speed: number): boolean {
  return dy >= CARD.swipeClosePx || (dy > CARD.slopPx && speed >= CARD.swipeFlingPxPerMs);
}

const swallow = (click: Event): void => {
  click.stopPropagation();
  click.preventDefault();
};

export interface SwipeHandlers {
  /** The card follows the finger: `dy` is the downward travel so far, never below 0. */
  move: (dy: number) => void;
  /** The drag ended: `hide` says whether it went far or fast enough. */
  end: (hide: boolean) => void;
}

/**
 * Lets `grip` drag its card down with one pointer (finger, mouse or pen). A press that travels
 * less than `CARD.slopPx` stays a tap, so a button inside the grip still gets its click; a drag
 * swallows the click that follows it. Returns a function that detaches the listeners.
 */
export function attachSwipe(grip: HTMLElement, handlers: SwipeHandlers): () => void {
  let id: number | null = null;
  let startY = 0;
  let dragging = false;
  let samples: { y: number; t: number }[] = [];

  const down = (event: PointerEvent) => {
    if (id !== null || (event.pointerType === 'mouse' && event.button !== 0)) return;
    id = event.pointerId;
    startY = event.clientY;
    dragging = false;
    samples = [{ y: event.clientY, t: event.timeStamp }];
  };
  const move = (event: PointerEvent) => {
    if (event.pointerId !== id) return;
    const dy = event.clientY - startY;
    if (!dragging && Math.abs(dy) >= CARD.slopPx) {
      dragging = true;
      grip.setPointerCapture(event.pointerId);
    }
    if (!dragging) return;
    samples.push({ y: event.clientY, t: event.timeStamp });
    while (samples.length > 2 && event.timeStamp - samples[0]!.t > CARD.velocityWindowMs)
      samples.shift();
    handlers.move(Math.max(0, dy));
  };
  const up = (event: PointerEvent) => {
    if (event.pointerId !== id) return;
    id = null;
    if (!dragging) return;
    const dy = Math.max(0, event.clientY - startY);
    const first = samples[0]!;
    const dt = event.timeStamp - first.t;
    const speed = dt > 0 ? (event.clientY - first.y) / dt : 0;
    handlers.end(event.type === 'pointerup' && swipeHides(dy, speed));
    // The click a drag ends with must not press the handle under it.
    grip.addEventListener('click', swallow, { capture: true, once: true });
    setTimeout(() => grip.removeEventListener('click', swallow, { capture: true }), 0);
  };

  grip.addEventListener('pointerdown', down);
  grip.addEventListener('pointermove', move);
  grip.addEventListener('pointerup', up);
  grip.addEventListener('pointercancel', up);
  return () => {
    grip.removeEventListener('pointerdown', down);
    grip.removeEventListener('pointermove', move);
    grip.removeEventListener('pointerup', up);
    grip.removeEventListener('pointercancel', up);
  };
}
