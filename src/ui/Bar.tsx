import { useEffect, useRef } from 'react';
import { hasUserCuts } from '../core/history.ts';
import { motion } from '../design/tokens.ts';
import { selectRedoSteps, selectSurpriseReady, selectUndoSteps, useStore } from '../state/store.ts';
import { step } from './answer.ts';
import { ARROW_HEAD_FROM, SURPRISE, SURPRISE_MISS, TOOLS, TWINKLE } from './constants.ts';
import {
  PatternIcon,
  RedoIcon,
  ScissorsIcon,
  StampIcon,
  SurpriseIcon,
  UndoIcon,
} from './icons.tsx';
import { attachHoldRepeat } from './input/holdRepeat.ts';
import { PRESS_START } from './input/press.ts';
import { HISTORY_KEYS, letterKey, tip } from './tips.ts';
import { attachTwinkle } from './twinkle.ts';

const act = () => useStore.getState();

/** The no-cut answer on a button: a sideways shake, or one dip of its opacity for reduced motion. */
function missFrames(reduced: boolean): Keyframe[] {
  const { distance, times, dip } = SURPRISE_MISS;
  if (reduced) return [{ opacity: 1 }, { opacity: dip }, { opacity: 1 }];
  const steps = times * 2;
  const frames: Keyframe[] = [{ transform: 'translateX(0)', offset: 0 }];
  for (let i = 1; i <= steps; i++) {
    frames.push({
      transform: `translateX(${(i % 2 === 1 ? 1 : -1) * distance}px)`,
      offset: i / (steps + 1),
    });
  }
  frames.push({ transform: 'translateX(0)', offset: 1 });
  return frames;
}

const TOOL_ICONS = { scissors: ScissorsIcon, stamp: StampIcon, pattern: PatternIcon } as const;

const HISTORY = {
  undo: { label: 'Undo', Glyph: UndoIcon, steps: selectUndoSteps },
  redo: { label: 'Redo', Glyph: RedoIcon, steps: selectRedoSteps },
} as const;

/** The glyph's arrow is drawn once along its curve, the head appearing as the line reaches it. */
function sweepArrow(button: HTMLElement): void {
  const timing = { duration: motion.arrowSweepMs, easing: motion.controlEase };
  button
    .querySelector('[data-arrow="curve"]')
    ?.animate({ strokeDasharray: '1', strokeDashoffset: [1, 0] }, timing);
  button
    .querySelector('[data-arrow="head"]')
    ?.animate({ opacity: [0, 0, 1], offset: [0, ARROW_HEAD_FROM, 1] }, timing);
}

/** One glint of amber runs round the star's outline. */
function glint(button: HTMLElement): void {
  button
    .querySelector('[data-glint]')
    ?.animate(
      { strokeDashoffset: [TWINKLE.share, -1], opacity: [0, 1, 1, 0] },
      { duration: motion.twinkleMs, easing: 'ease-in-out' },
    );
}

/**
 * Undo or Redo. A tap takes one step, a hold goes on until it is let go, nothing is left, or Undo
 * has brought back the sheet that New replaced (that sheet's own cuts take another press). The
 * label counts the steps there are once there is more than one.
 */
function HistoryButton({ action }: { action: keyof typeof HISTORY }) {
  const { label, Glyph, steps } = HISTORY[action];
  const count = useStore(steps);
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const button = ref.current;
    if (!button) return;
    const enabled = () => act().mode === 'cutting' && steps(act()) > 0;
    const onPress = () => {
      if (enabled() && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        sweepArrow(button);
      }
    };
    button.addEventListener(PRESS_START, onPress);
    /** True once the hold under way has taken a step. */
    let going = false;
    const stop = attachHoldRepeat(button, {
      enabled,
      step: () => {
        if (!enabled()) return false;
        const sheet = act().history.papers[0];
        step(action, going);
        going = act().stepping;
        return act().history.papers[0] === sheet && enabled();
      },
      repeating: (on) => {
        going = false;
        act().setStepping(on);
      },
    });
    return () => {
      button.removeEventListener(PRESS_START, onPress);
      stop();
    };
  }, [action, steps]);
  return (
    <button
      ref={ref}
      type="button"
      className="control"
      aria-label={label}
      aria-description={count > 1 ? `${count} steps` : undefined}
      aria-disabled={count === 0}
      {...tip(label, HISTORY_KEYS[action])}
    >
      <Glyph />
      <span className="label" aria-hidden="true">
        {label}
        {count > 1 && <span className="step-count">{count}</span>}
      </span>
    </button>
  );
}

/**
 * The tools and Undo / Redo. A bottom bar on a phone, a left rail on a wide screen or a phone on
 * its side (the style sheet moves it; Undo and Redo then sit at the top left beside the menu).
 * A control with nothing to do dims to 40% but stays focusable, and says so with `aria-disabled`.
 * Surprise with nothing more to cut looks the same (`data-resting`), but a tap still shakes it, so
 * it is not called disabled: its description says why.
 */
export function Bar() {
  const tool = useStore((s) => s.tool);
  // A Surprise tap that cut nothing shakes its button; a tap while it shakes starts it again.
  const misses = useStore((s) => s.surpriseMisses);
  const held = useStore(selectSurpriseReady);
  const surprise = useRef<HTMLButtonElement>(null);
  useEffect(
    () =>
      attachTwinkle({
        ready: () => {
          const { mode, history } = act();
          return mode === 'cutting' && hasUserCuts(history) && !selectSurpriseReady(act());
        },
        play: () => surprise.current && glint(surprise.current),
        watch: (changed) =>
          useStore.subscribe((s, before) => s.history !== before.history && changed()),
      }),
    [],
  );
  useEffect(() => {
    if (misses === 0) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const shake = surprise.current?.animate(missFrames(reduced), {
      duration: SURPRISE_MISS.ms,
      easing: 'linear',
    });
    return () => shake?.cancel();
  }, [misses]);
  return (
    <nav className="bar" aria-label="Tools">
      <div className="tools">
        {TOOLS.map(({ id, label, key, ready }) => {
          const Glyph = TOOL_ICONS[id];
          return (
            <button
              key={id}
              type="button"
              className="control tool"
              aria-label={label}
              aria-pressed={tool === id}
              aria-disabled={!ready}
              {...tip(label, letterKey(key))}
              onClick={() => ready && act().setTool(id)}
            >
              <Glyph />
              <span className="label" aria-hidden="true">
                {label}
              </span>
            </button>
          );
        })}
        <button
          ref={surprise}
          type="button"
          className="control tool"
          aria-label={SURPRISE.label}
          aria-description={held ? SURPRISE.held : undefined}
          data-resting={held || undefined}
          {...tip(SURPRISE.label, letterKey(SURPRISE.key))}
          onClick={() => SURPRISE.ready && act().surprise()}
        >
          <SurpriseIcon />
          <span className="label" aria-hidden="true">
            {SURPRISE.label}
          </span>
        </button>
      </div>
      <div className="history">
        <HistoryButton action="undo" />
        <HistoryButton action="redo" />
      </div>
    </nav>
  );
}
