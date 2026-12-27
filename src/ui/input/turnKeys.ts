// The open flake by keys: the arrows turn it the way a drag would, `+` and `-` bring it nearer or
// further, `0` sends it home. An arrow turns it for as long as it is held, and by one small step at
// the least, so a tap turns it that far and stops. Let go after a longer hold it coasts on as a
// thrown flake does, unless `coasts` says no (reduced motion). A key that belongs to the control in
// focus stays with it: typing, and an arrow on a slider, on a control that has used it already, or
// on a part of the page that it would scroll.

import { PRESENT, ZOOM } from '../../scene/layout.ts';
import { INPUT, TURN_KEYS } from './constants.ts';
import { isTextField, takesArrows } from './textField.ts';
import type { TurnPort } from './turnInput.ts';

export interface TurnKeysPort extends TurnPort {
  /** Whether the flake may go on turning once the key is up. */
  coasts: () => boolean;
}

const WAYS: Readonly<Record<string, readonly [x: number, y: number]>> = {
  ArrowRight: [1, 0],
  ArrowLeft: [-1, 0],
  ArrowDown: [0, 1],
  ArrowUp: [0, -1],
};

/** An arrow that turns the flake: `owed` is what is left of its first step, in drag pixels. */
interface Turning {
  way: readonly [x: number, y: number];
  owed: number;
  since: number;
  down: boolean;
}

/** A release at this time is too long after the last move to be a throw. */
const AT_REST = Number.POSITIVE_INFINITY;

/**
 * True where the element in focus is itself a part of the page, not a control in one, that scrolls
 * along the way of the arrow. Firefox stops Tab at those.
 */
const scrolls = (target: EventTarget | null, [x]: Turning['way']): boolean => {
  if (!(target instanceof HTMLElement)) return false;
  const { overflowX, overflowY } = getComputedStyle(target);
  const [over, overflow] =
    x === 0
      ? [target.scrollHeight - target.clientHeight, overflowY]
      : [target.scrollWidth - target.clientWidth, overflowX];
  return over > 0 && ['auto', 'scroll'].includes(overflow);
};

/** Listens on the window; returns a function that stops. */
export function attachTurnKeys(port: TurnKeysPort): () => void {
  const turning = new Map<string, Turning>();
  let request = 0;
  let last = 0;

  const forget = (): void => {
    turning.clear();
    cancelAnimationFrame(request);
    request = 0;
  };

  /** Every key at once, for when a key up may never come; the flake rests where it is. */
  const letGo = (): void => {
    if (turning.size === 0) return;
    forget();
    if (port.enabled()) port.release(AT_REST);
  };

  const frame = (now: number): void => {
    request = 0;
    if (!port.enabled()) {
      forget();
      return;
    }
    const px = TURN_KEYS.pxPerSecond * Math.min(Math.max(now - last, 0) / 1000, PRESENT.maxStep);
    last = now;
    let dx = 0;
    let dy = 0;
    for (const [key, turn] of turning) {
      const by = turn.down ? px : Math.min(px, turn.owed);
      dx += turn.way[0] * by;
      dy += turn.way[1] * by;
      turn.owed = Math.max(0, turn.owed - by);
      if (!turn.down && turn.owed === 0) turning.delete(key);
    }
    port.drag(dx, dy, now);
    if (turning.size > 0) request = requestAnimationFrame(frame);
    else port.release(AT_REST);
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.metaKey || event.ctrlKey || event.altKey) {
      // macOS sends no key up for a key that Cmd joins.
      letGo();
      return;
    }
    const { key, target } = event;
    if (event.defaultPrevented || isTextField(target) || !port.enabled()) return;
    const way = WAYS[key];
    if (way) {
      const held = turning.get(key);
      if (!held?.down && (event.repeat || event.shiftKey)) return;
      if (!held?.down && (takesArrows(target) || scrolls(target, way))) return;
      event.preventDefault();
      if (held?.down) return;
      const owed = (held?.owed ?? 0) + TURN_KEYS.stepPx;
      turning.set(key, { way, owed, since: event.timeStamp, down: true });
      if (request !== 0) return;
      last = event.timeStamp;
      request = requestAnimationFrame(frame);
      return;
    }
    const nearer = key === '+' || key === '=' ? 1 : key === '-' ? -1 : 0;
    if (nearer !== 0) port.zoom(ZOOM.keyStep ** nearer);
    else if (key === '0') port.reset();
    else return;
    event.preventDefault();
  };

  const onKeyUp = (event: KeyboardEvent): void => {
    const turn = turning.get(event.key);
    if (!turn?.down) return;
    turn.down = false;
    // The rest of the first step is still to come.
    if (turn.owed > 0) return;
    turning.delete(event.key);
    if (turning.size > 0) return;
    forget();
    if (!port.enabled()) return;
    const thrown = event.timeStamp - turn.since > INPUT.tapMaxMs && port.coasts();
    port.release(thrown ? event.timeStamp : AT_REST);
  };

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', letGo);
  return () => {
    forget();
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('blur', letGo);
  };
}
