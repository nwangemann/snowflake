import { CARD } from './constants.ts';

/** `down` puts the card away by its top; `up` brings it back by the small handle it leaves. */
export type SwipeWay = 'down' | 'up';

/** Whether a drag of `travel` pixels its own way, released at `speed` px/ms that way, does its work. */
export function swipeCounts(travel: number, speed: number): boolean {
  return travel >= CARD.swipePx || (travel > CARD.slopPx && speed >= CARD.swipeFlingPxPerMs);
}

const swallow = (click: Event): void => {
  click.stopPropagation();
  click.preventDefault();
};

export interface SwipeHandlers {
  /** What is dragged follows the finger: `travel` is how far it has gone its way, never below 0. */
  move: (travel: number) => void;
  /** The drag ended: `counts` says whether it went far or fast enough. */
  end: (counts: boolean) => void;
}

/**
 * Lets `grip` be dragged one way with one pointer (finger, mouse or pen). A press that travels
 * less than `CARD.slopPx` stays a tap, so the grip, or a button inside it, still gets its click; a
 * drag swallows the click that follows it. Returns a function that detaches the listeners.
 */
export function attachSwipe(grip: HTMLElement, way: SwipeWay, handlers: SwipeHandlers): () => void {
  const sign = way === 'down' ? 1 : -1;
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
    // A mouse leaves the small handle within a few pixels. The card's top waits for a drag: a
    // capture there would take the click from the buttons in it.
    if (way === 'up') grip.setPointerCapture(event.pointerId);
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
    handlers.move(Math.max(0, sign * dy));
  };
  const up = (event: PointerEvent) => {
    if (event.pointerId !== id) return;
    id = null;
    if (!dragging) return;
    const travel = Math.max(0, sign * (event.clientY - startY));
    const first = samples[0]!;
    const dt = event.timeStamp - first.t;
    const speed = dt > 0 ? (sign * (event.clientY - first.y)) / dt : 0;
    handlers.end(event.type === 'pointerup' && swipeCounts(travel, speed));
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
