import { useEffect, useRef, type KeyboardEvent, type PointerEvent } from 'react';
import { useStore } from '../state/store.ts';
import { STEPS } from './constants.ts';
import { cutAt, dotCuts, dotOf } from './growth.ts';

/**
 * How it grew: the card's row of dots, one for each of the visitor's cuts (`cuts` of them). It is
 * one slider. A finger on it, the pointer over it or an arrow key shows the open flake as it was
 * after the nearest dot's cut; lifting the finger, the pointer leaving, Escape or focus moving on
 * shows it finished again. `step` is the cut on show, null when the flake shows finished. The
 * store is asked at most once a frame, for the last thing wanted, so a quick scrub builds one
 * flake a frame.
 */
export function GrowthDots({ cuts, step }: { cuts: number; step: number | null }) {
  const showStep = useStore((s) => s.showStep);
  const track = useRef<HTMLDivElement>(null);
  const wanted = useRef<{ cut: number | null; frame: number } | null>(null);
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
  const letGo = () => ask(null);
  useEffect(() => {
    const held = wanted;
    return () => {
      if (held.current) cancelAnimationFrame(held.current.frame);
      held.current = null;
    };
  }, [wanted]);

  const point = (event: PointerEvent<HTMLDivElement>) => {
    // The dots keep to the start of the row: their own extent is what a place is measured along.
    const first = track.current?.firstElementChild?.getBoundingClientRect();
    const last = track.current?.lastElementChild?.getBoundingClientRect();
    if (!first || !last || last.right <= first.left) return;
    ask(cutAt((event.clientX - first.left) / (last.right - first.left), of));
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
      aria-valuetext={STEPS.after(value, cuts)}
      data-held={step !== null}
      onPointerDown={(event) => {
        // A finger that slides off the row still scrubs until it lifts.
        event.currentTarget.setPointerCapture(event.pointerId);
        point(event);
      }}
      onPointerMove={point}
      onPointerUp={(event) => {
        if (event.pointerType !== 'mouse') letGo();
      }}
      onPointerCancel={letGo}
      onPointerLeave={letGo}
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
