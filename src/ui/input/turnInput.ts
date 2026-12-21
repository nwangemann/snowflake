// Turning the open flake (S7.2) on the overlay: one pointer drags it round, two pinch it
// nearer or further, the wheel zooms, and a double tap or double click sends it home.
// Active only while `enabled()` says the flake is open and at rest for looking at.

import { PRESENT } from '../../scene/layout.ts';
import { INPUT } from './constants.ts';

/** What the handler asks of the stage. */
export interface TurnPort {
  enabled: () => boolean;
  drag: (dx: number, dy: number, t: number) => void;
  release: (t: number) => void;
  zoom: (factor: number) => void;
  reset: () => void;
}

interface Point {
  x: number;
  y: number;
}

/** Attaches the handler to the overlay; returns a function that removes it. */
export function attachTurnInput(el: Element, port: TurnPort): () => void {
  const pointers = new Map<number, Point>();
  let moved = 0;
  let downT = 0;
  let lastTap: { x: number; y: number; t: number } | null = null;

  const spread = (): number => {
    const [a, b] = [...pointers.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };

  const onDown = (event: PointerEvent): void => {
    if (!port.enabled() || pointers.size >= 2) return;
    if (pointers.size === 0) {
      moved = 0;
      downT = event.timeStamp;
    }
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    el.setPointerCapture(event.pointerId);
  };

  const onMove = (event: PointerEvent): void => {
    const p = pointers.get(event.pointerId);
    if (!p) return;
    const dx = event.clientX - p.x;
    const dy = event.clientY - p.y;
    if (pointers.size === 2) {
      const before = spread();
      p.x = event.clientX;
      p.y = event.clientY;
      const after = spread();
      if (before > 0 && after > 0) port.zoom(after / before);
      return;
    }
    moved += Math.hypot(dx, dy);
    p.x = event.clientX;
    p.y = event.clientY;
    if (moved >= INPUT.strokeSlop) port.drag(dx, dy, event.timeStamp);
  };

  const onUp = (event: PointerEvent): void => {
    if (!pointers.delete(event.pointerId)) return;
    if (el.hasPointerCapture(event.pointerId)) el.releasePointerCapture(event.pointerId);
    if (pointers.size > 0) return;
    if (moved >= INPUT.strokeSlop) {
      port.release(event.timeStamp);
      return;
    }
    // A press that went nowhere is a tap; two close together send the flake home.
    if (event.type !== 'pointerup' || event.timeStamp - downT > INPUT.tapMaxMs) return;
    const double =
      lastTap !== null &&
      event.timeStamp - lastTap.t <= INPUT.doubleTapMs &&
      Math.hypot(event.clientX - lastTap.x, event.clientY - lastTap.y) <= INPUT.doubleTapDistance;
    if (double) {
      lastTap = null;
      port.reset();
    } else lastTap = { x: event.clientX, y: event.clientY, t: event.timeStamp };
  };

  const onWheel = (event: WheelEvent): void => {
    if (!port.enabled()) return;
    event.preventDefault();
    const lines = event.deltaMode === 1 ? INPUT.wheelLinePx : 1;
    port.zoom(Math.exp(-event.deltaY * lines * PRESENT.wheelExponent));
  };

  el.addEventListener('pointerdown', onDown as EventListener);
  el.addEventListener('pointermove', onMove as EventListener);
  el.addEventListener('pointerup', onUp as EventListener);
  el.addEventListener('pointercancel', onUp as EventListener);
  el.addEventListener('wheel', onWheel as EventListener, { passive: false });
  return () => {
    el.removeEventListener('pointerdown', onDown as EventListener);
    el.removeEventListener('pointermove', onMove as EventListener);
    el.removeEventListener('pointerup', onUp as EventListener);
    el.removeEventListener('pointercancel', onUp as EventListener);
    el.removeEventListener('wheel', onWheel as EventListener);
  };
}
