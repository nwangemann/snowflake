// One pointer handler for the overlay: the active tool gets one finger, mouse or
// pen as a tap or a stroke; two fingers pinch and pan the view; the wheel zooms at the
// cursor; Space-drag and middle-drag pan; a double tap or `0` fits the paper (at the home
// view, where there is nothing to fit, the second tap goes to the tool).
// A finger that lands while another is on the check or the cross of what is pending does nothing.
// The tool armed when the first pointer lands keeps the whole gesture, until every pointer
// has lifted or the gesture is abandoned (the tool was left or canceled).
// It reads and writes the view through `ViewPort`, so it knows nothing of three.js.

import { isHome, panBy, zoomAt, type View, type ViewFrame } from '../../scene/view.ts';
import { ZOOM } from '../../scene/layout.ts';
import { INPUT } from './constants.ts';
import { isTextField } from './textField.ts';

/** What the handler needs from the stage. */
export interface ViewPort {
  getFrame: () => ViewFrame | null;
  getView: () => View | null;
  setView: (view: View) => void;
  /** False while the paper is not in the cutting view (a reveal is playing or open). */
  enabled: () => boolean;
}

/** A point in CSS pixels from the overlay's top-left corner. */
export interface ScreenPoint {
  x: number;
  y: number;
  /** Milliseconds, the event's time stamp. */
  t: number;
}

/** What the active tool receives. All optional: with none, taps and strokes do nothing. */
export interface ToolInput {
  tap?: (point: ScreenPoint) => void;
  strokeStart?: (point: ScreenPoint) => void;
  strokeMove?: (points: ScreenPoint[]) => void;
  strokeEnd?: (point: ScreenPoint) => void;
  /** A stroke in progress is dropped (a second finger landed, or the pointer was lost). */
  strokeCancel?: () => void;
  /** True while the tool has something in hand (a pending stamp): two fingers and the zoom keys go to it, not the view. */
  holding?: () => boolean;
  /** Two fingers moved while `holding`: the pair as it was and as it is now. */
  pinch?: (from: FingerPair, to: FingerPair) => void;
}

/** No tool: taps and strokes do nothing. */
export const NO_INPUT: ToolInput = Object.freeze({});

/** The attached handler. */
export interface InputHandle {
  /** The rest of the gesture in progress goes to no tool (the view still pans and pinches). */
  abandon: () => void;
  /** Removes the handler. */
  dispose: () => void;
}

/** Two finger positions, in CSS pixels from the overlay's top-left corner. */
export type FingerPair = readonly [{ x: number; y: number }, { x: number; y: number }];

/** What a tap of several fingers does: two fingers undo, three redo. */
export interface MultiTap {
  undo?: () => void;
  redo?: () => void;
}

/** Fingers that went down together and may yet lift together as a tap. */
interface Candidate {
  /** When the first finger landed. */
  t0: number;
  fingers: number;
  /** False once a finger has moved too far or the time is up. */
  live: boolean;
}

interface Tracked {
  x: number;
  y: number;
  downX: number;
  downY: number;
  downT: number;
  /** Path length traveled since the press. */
  travel: number;
  button: number;
  pointerType: string;
}

type Gesture =
  | { kind: 'none' }
  | { kind: 'press'; id: number } // down, not yet a stroke
  | { kind: 'stroke'; id: number }
  | { kind: 'pan'; id: number }
  | { kind: 'pinch'; ids: [number, number] };

const onContext = (event: Event): void => event.preventDefault();

/** A finger that moves on the overlay is the tool's, never the start of a scroll of the page. */
const onTouchMove = (event: Event): void => {
  if (event.cancelable) event.preventDefault();
};

const track = (p: ScreenPoint, event: PointerEvent): Tracked => ({
  x: p.x,
  y: p.y,
  downX: p.x,
  downY: p.y,
  downT: p.t,
  travel: 0,
  button: event.button,
  pointerType: event.pointerType,
});

/**
 * Attaches the handler to the overlay. `tool` gives the armed tool: it is read when the first
 * pointer lands and kept for the gesture, and read afresh for the zoom keys.
 */
export function attachInput(
  el: Element,
  port: ViewPort,
  tool: () => ToolInput = () => NO_INPUT,
  taps: () => MultiTap = () => ({}),
): InputHandle {
  const pointers = new Map<number, Tracked>();
  let gesture: Gesture = { kind: 'none' };
  /** The tool that holds the gesture in progress. */
  let latched: ToolInput = NO_INPUT;
  let spaceDown = false;
  let lastTap: { x: number; y: number; t: number } | null = null;
  let candidate: Candidate | null = null;
  /** The fingers on the check or the cross of what is pending, which lie over the overlay. */
  const holding = new Set<number>();

  const onHold = (event: PointerEvent): void => {
    if (event.pointerType !== 'touch') return;
    // The first finger to land is the only one there is.
    if (event.isPrimary) holding.clear();
    if (event.target instanceof Element && event.target.closest(INPUT.holds))
      holding.add(event.pointerId);
    // Neither the overlay nor a stamp's handles, which lie over it, hear of this one.
    else if (holding.size > 0) event.stopPropagation();
  };
  const onLetGo = (event: PointerEvent): void => {
    holding.delete(event.pointerId);
  };

  const local = (event: { clientX: number; clientY: number; timeStamp: number }): ScreenPoint => {
    const rect = el.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top, t: event.timeStamp };
  };

  const apply = (next: (frame: ViewFrame, view: View) => View): void => {
    const frame = port.getFrame();
    const view = port.getView();
    if (frame && view) port.setView(next(frame, view));
  };

  const fit = (): void => apply((frame) => ({ ...frame.home }));

  /** True when the view is already home, where a double tap has nothing to fit. */
  const atHome = (): boolean => {
    const frame = port.getFrame();
    const view = port.getView();
    return !frame || !view || isHome(frame, view);
  };

  const startPinch = (a: number, b: number): void => {
    gesture = { kind: 'pinch', ids: [a, b] };
  };

  const onDown = (event: PointerEvent): void => {
    if (!port.enabled()) return;
    const p = local(event);
    const touchLike = event.pointerType === 'touch';
    if (gesture.kind === 'pinch') {
      // A third finger that lands in time makes a three-finger tap; later ones are ignored.
      if (
        touchLike &&
        candidate?.live &&
        candidate.fingers === 2 &&
        p.t - candidate.t0 <= INPUT.multiTapMs
      ) {
        candidate.fingers = 3;
        pointers.set(event.pointerId, track(p, event));
        el.setPointerCapture(event.pointerId);
      } else if (candidate) candidate.live = false;
      return;
    }
    if (pointers.size >= 1 && touchLike) {
      const first = [...pointers.entries()].find(([, v]) => v.pointerType === 'touch');
      if (first) {
        const [id, t] = first;
        const g = gesture;
        const young = p.t - t.downT < INPUT.pinchCancelMs || t.travel < INPUT.pinchCancelTravel;
        if (g.kind === 'stroke' && !young) return; // the stroke carries on; this finger is ignored
        if (g.kind === 'stroke') latched.strokeCancel?.();
        pointers.set(event.pointerId, track(p, event));
        el.setPointerCapture(event.pointerId);
        candidate = { t0: t.downT, fingers: 2, live: p.t - t.downT <= INPUT.multiTapMs };
        startPinch(id, event.pointerId);
        return;
      }
    }
    if (pointers.size >= 1) return; // a mouse or pen press while another pointer is down
    latched = tool();
    pointers.set(event.pointerId, track(p, event));
    el.setPointerCapture(event.pointerId);
    const panning = event.button === 1 || (spaceDown && event.button === 0);
    gesture = panning
      ? { kind: 'pan', id: event.pointerId }
      : { kind: 'press', id: event.pointerId };
    if (event.button === 1) event.preventDefault();
  };

  const onMove = (event: PointerEvent): void => {
    const t = pointers.get(event.pointerId);
    if (!t) return;
    const g = gesture;
    const events = event.getCoalescedEvents?.() ?? [];
    const samples = (events.length > 0 ? events : [event]).map(local);
    const prev = { x: t.x, y: t.y };
    for (const s of samples) {
      t.travel += Math.hypot(s.x - t.x, s.y - t.y);
      t.x = s.x;
      t.y = s.y;
    }
    if (candidate && t.travel >= INPUT.multiTapTravel) candidate.live = false;
    if (g.kind === 'pinch') {
      if (!g.ids.includes(event.pointerId)) return; // the third finger of a tap only
      const other = pointers.get(g.ids[0] === event.pointerId ? g.ids[1] : g.ids[0]);
      if (!other) return;
      const c0 = { x: (prev.x + other.x) / 2, y: (prev.y + other.y) / 2 };
      const c1 = { x: (t.x + other.x) / 2, y: (t.y + other.y) / 2 };
      const d0 = Math.hypot(prev.x - other.x, prev.y - other.y);
      const d1 = Math.hypot(t.x - other.x, t.y - other.y);
      if (latched.holding?.() && latched.pinch) {
        latched.pinch([prev, other], [{ x: t.x, y: t.y }, other]);
        return;
      }
      apply((frame, view) => {
        const zoomed = d0 > 0 && d1 > 0 ? zoomAt(frame, view, d1 / d0, c0.x, c0.y) : view;
        return panBy(frame, zoomed, c1.x - c0.x, c1.y - c0.y);
      });
      return;
    }
    if (g.kind === 'pan') {
      apply((frame, view) => panBy(frame, view, t.x - prev.x, t.y - prev.y));
      return;
    }
    if (g.kind === 'press' && Math.hypot(t.x - t.downX, t.y - t.downY) >= INPUT.strokeSlop) {
      gesture = { kind: 'stroke', id: event.pointerId };
      latched.strokeStart?.({ x: t.downX, y: t.downY, t: t.downT });
    }
    if (gesture.kind === 'stroke') latched.strokeMove?.(samples);
  };

  const onUp = (event: PointerEvent): void => {
    const t = pointers.get(event.pointerId);
    if (!t) return;
    const g = gesture;
    const p = local(event);
    pointers.delete(event.pointerId);
    if (el.hasPointerCapture(event.pointerId)) el.releasePointerCapture(event.pointerId);
    if (g.kind === 'pinch') {
      if (candidate && p.t - candidate.t0 > INPUT.multiTapMs) candidate.live = false;
      if (g.ids.includes(event.pointerId)) {
        // One finger lifts: the other must lift and land again to do anything.
        gesture = { kind: 'none' };
      }
    } else if (g.kind === 'stroke' && g.id === event.pointerId) {
      latched.strokeEnd?.(p);
      gesture = { kind: 'none' };
    } else if (g.kind === 'press' && g.id === event.pointerId) {
      gesture = { kind: 'none' };
      if (event.type === 'pointerup' && p.t - t.downT <= INPUT.tapMaxMs) onTap(p);
    } else if (g.kind === 'pan' && g.id === event.pointerId) {
      gesture = { kind: 'none' };
    }
    if (pointers.size === 0) {
      gesture = { kind: 'none' };
      if (candidate?.live && event.type === 'pointerup') {
        const { undo, redo } = taps();
        if (candidate.fingers === 2) undo?.();
        else redo?.();
      }
      candidate = null;
      latched = NO_INPUT;
    }
  };

  const onCancel = (event: PointerEvent): void => {
    if (gesture.kind === 'stroke' && gesture.id === event.pointerId) latched.strokeCancel?.();
    onUp(event);
  };

  const onTap = (p: ScreenPoint): void => {
    // At the home view a second tap is the tool's (a stamp placed twice, say): fit would do nothing.
    const double =
      lastTap !== null &&
      !atHome() &&
      p.t - lastTap.t <= INPUT.doubleTapMs &&
      Math.hypot(p.x - lastTap.x, p.y - lastTap.y) <= INPUT.doubleTapDistance;
    if (double) {
      lastTap = null;
      fit();
      return;
    }
    lastTap = p;
    latched.tap?.(p);
  };

  const onWheel = (event: WheelEvent): void => {
    if (!port.enabled()) return;
    event.preventDefault();
    const lines = event.deltaMode === 1 ? INPUT.wheelLinePx : 1;
    const p = local(event);
    const factor = Math.exp(-event.deltaY * lines * ZOOM.wheelExponent);
    apply((frame, view) => zoomAt(frame, view, factor, p.x, p.y));
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (isTextField(event.target) || event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key === ' ') {
      spaceDown = true;
      return;
    }
    if (!port.enabled()) return;
    const zoomKey = event.key === '+' || event.key === '=' ? 1 : event.key === '-' ? -1 : 0;
    if (zoomKey !== 0 && tool().holding?.()) return;
    if (zoomKey !== 0) {
      const factor = ZOOM.keyStep ** zoomKey;
      apply((frame, view) => zoomAt(frame, view, factor, frame.width / 2, frame.height / 2));
    } else if (event.key === '0') {
      fit();
    }
  };
  const onKeyUp = (event: KeyboardEvent): void => {
    if (event.key === ' ') spaceDown = false;
  };

  el.addEventListener('pointerdown', onDown as EventListener);
  el.addEventListener('pointermove', onMove as EventListener);
  el.addEventListener('pointerup', onUp as EventListener);
  el.addEventListener('pointercancel', onCancel as EventListener);
  el.addEventListener('wheel', onWheel as EventListener, { passive: false });
  el.addEventListener('contextmenu', onContext);
  el.addEventListener('touchmove', onTouchMove, { passive: false });
  // Before anything under the finger hears of the press.
  window.addEventListener('pointerdown', onHold, { capture: true });
  window.addEventListener('pointerup', onLetGo, { capture: true });
  window.addEventListener('pointercancel', onLetGo, { capture: true });
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  const dispose = (): void => {
    el.removeEventListener('pointerdown', onDown as EventListener);
    el.removeEventListener('pointermove', onMove as EventListener);
    el.removeEventListener('pointerup', onUp as EventListener);
    el.removeEventListener('pointercancel', onCancel as EventListener);
    el.removeEventListener('wheel', onWheel as EventListener);
    el.removeEventListener('contextmenu', onContext);
    el.removeEventListener('touchmove', onTouchMove);
    window.removeEventListener('pointerdown', onHold, { capture: true });
    window.removeEventListener('pointerup', onLetGo, { capture: true });
    window.removeEventListener('pointercancel', onLetGo, { capture: true });
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
  };
  return {
    abandon: () => {
      latched = NO_INPUT;
    },
    dispose,
  };
}
