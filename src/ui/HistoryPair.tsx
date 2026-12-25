import { useEffect, useRef } from 'react';
import { motion } from '../design/tokens.ts';
import { selectRedoSteps, selectUndoSteps, useStore } from '../state/store.ts';
import { step } from './answer.ts';
import { ARROW_HEAD_FROM, HISTORY_LABEL } from './constants.ts';
import { RedoIcon, UndoIcon } from './icons.tsx';
import { attachHoldRepeat } from './input/holdRepeat.ts';
import { PRESS_START } from './input/press.ts';
import { reducedMotion } from './reducedMotion.ts';
import { HISTORY_KEYS, tip } from './tips.ts';
import { useWide } from './useWide.ts';

const act = () => useStore.getState();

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
      if (enabled() && !reducedMotion()) sweepArrow(button);
    };
    button.addEventListener(PRESS_START, onPress);
    const stop = attachHoldRepeat(button, {
      enabled,
      step: (again) => enabled() && step(action, again) && enabled(),
      repeating: (on) => act().setStepping(on),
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
 * Undo and Redo. They stand beside the menu on a wide screen and at the end of the tool bar on a
 * phone, and Tab meets them where the eye does: each of the two places holds a pair, and only the
 * one the layout uses draws it.
 */
export function HistoryPair({ at }: { at: 'menu' | 'bar' }) {
  if (useWide() !== (at === 'menu')) return null;
  return (
    <div className="history" role="group" aria-label={HISTORY_LABEL}>
      <HistoryButton action="undo" />
      <HistoryButton action="redo" />
    </div>
  );
}
