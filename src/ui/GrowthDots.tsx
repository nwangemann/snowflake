import { useEffect, useRef, type KeyboardEvent, type PointerEvent } from 'react';
import { useStore } from '../state/store.ts';
import { STEPS } from './constants.ts';
import { cutAt, dotCuts, dotOf } from './growth.ts';

/**
 * How it grew: the card's row of dots, one for each of the visitor's cuts (`cuts` of them). It is
 * one slider. A finger on it, the mouse resting on it (`STEPS.restMs`) or an arrow key shows the open
 * flake as it was after the nearest dot's cut; lifting the finger, the mouse leaving, Escape or
 * focus moving on shows it finished again. `step` is the cut on show, null when the flake shows finished. The
 * store is asked at most once a frame, for the last thing wanted, so a quick scrub builds one
 * flake a frame.
 */
export function GrowthDots({ cuts, step }: { cuts: number; step: number | null }) {
  const showStep = useStore((s) => s.showStep);
  const track = useRef<HTMLDivElement>(null);
  const wanted = useRef<{ cut: number | null; frame: number } | null>(null);
  /** Where the mouse came to a stop on the row, and the wait for it to have rested there. */
  const resting = useRef<{ x: number; y: number; timer: ReturnType<typeof setTimeout> } | null>(
    null,
  );
  /** The mouse has rested on the row, or pressed it: the steps follow it until it leaves. */
  const following = useRef(false);
  const of = dotCuts(cuts, STEPS.maxDots);
  const value = step ?? cuts;
  const marked = dotOf(value, of);

  const ask = (cut: number | null) => {
    if (wanted.current) {
      wanted.current.cut = cut;
      return;
    }
    const frame = requestAnimationFrame(() => {
      const last = wanted.current;
      wanted.current = null;
      if (last) showStep(last.cut);
    });
    wanted.current = { cut, frame };
  };
  const stir = () => {
    if (resting.current) clearTimeout(resting.current.timer);
    resting.current = null;
  };
  const letGo = () => {
    stir();
    following.current = false;
    ask(null);
  };
  useEffect(() => {
    const held = wanted;
    const waiting = resting;
    return () => {
      if (held.current) cancelAnimationFrame(held.current.frame);
      held.current = null;
      if (waiting.current) clearTimeout(waiting.current.timer);
      waiting.current = null;
    };
  }, [wanted, resting]);

  const point = (clientX: number) => {
    // The dots keep to the start of the row: their own extent is what a place is measured along.
    const first = track.current?.firstElementChild?.getBoundingClientRect();
    const last = track.current?.lastElementChild?.getBoundingClientRect();
    if (!first || !last || last.right <= first.left) return;
    ask(cutAt((clientX - first.left) / (last.right - first.left), of));
  };
  /** A finger and a pressed mouse are followed at once; a mouse passing over, once it has rested. */
  const hover = (event: PointerEvent<HTMLDivElement>) => {
    const { clientX: x, clientY: y } = event;
    if (event.pointerType !== 'mouse' || event.buttons !== 0 || following.current) {
      point(x);
      return;
    }
    const at = resting.current;
    if (at && Math.hypot(x - at.x, y - at.y) <= STEPS.restSlopPx) return;
    stir();
    const rested = () => {
      following.current = true;
      point(x);
    };
    resting.current = { x, y, timer: setTimeout(rested, STEPS.restMs) };
  };
  const key = (event: KeyboardEvent<HTMLDivElement>) => {
    const to =
      event.key === 'ArrowLeft' || event.key === 'ArrowDown'
        ? value - 1
        : event.key === 'ArrowRight' || event.key === 'ArrowUp'
          ? value + 1
          : event.key === 'Home'
            ? 1
            : event.key === 'End' || event.key === 'Escape'
              ? cuts
              : null;
    if (to === null) return;
    event.preventDefault();
    ask(Math.max(1, Math.min(cuts, to)));
  };

  return (
    <div
      className="card-steps"
      role="slider"
      tabIndex={0}
      aria-label={STEPS.label}
      aria-orientation="horizontal"
      aria-valuemin={1}
      aria-valuemax={cuts}
      aria-valuenow={value}
      aria-valuetext={step === null ? STEPS.finished(cuts) : STEPS.after(value, cuts)}
      data-held={step !== null}
      onPointerDown={(event) => {
        // A finger that slides off the row still scrubs until it lifts.
        event.currentTarget.setPointerCapture(event.pointerId);
        stir();
        following.current = true;
        point(event.clientX);
      }}
      onPointerMove={hover}
      onPointerUp={(event) => {
        if (event.pointerType !== 'mouse') letGo();
      }}
      onPointerCancel={letGo}
      onPointerLeave={(event) => {
        // A mouse that only passed over lets go of nothing: a step shown by a key stays.
        if (event.pointerType !== 'mouse' || following.current) letGo();
        else stir();
      }}
      onBlur={letGo}
      onKeyDown={key}
    >
      <span className="card-steps-caption" aria-hidden="true">
        {step === null ? STEPS.label : STEPS.caption(step, cuts)}
      </span>
      <div ref={track} className="card-steps-track" aria-hidden="true">
        {of.map((cut, i) => (
          <span key={cut} className="card-step" data-made={cut <= value} data-on={i === marked} />
        ))}
      </div>
    </div>
  );
}
