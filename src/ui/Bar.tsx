import { useEffect, useRef } from 'react';
import { hasUserCuts } from '../core/history.ts';
import { motion } from '../design/tokens.ts';
import { selectSurpriseReady, useStore } from '../state/store.ts';
import { SURPRISE, SURPRISE_MISS, TOOLS, TWINKLE } from './constants.ts';
import { DecorateIcon, PatternIcon, ScissorsIcon, StampIcon, SurpriseIcon } from './icons.tsx';
import { HistoryPair } from './HistoryPair.tsx';
import { missFrames } from './missFrames.ts';
import { reducedMotion } from './reducedMotion.ts';
import { letterKey, tip } from './tips.ts';
import { attachTwinkle } from './twinkle.ts';

const act = () => useStore.getState();

const TOOL_ICONS = {
  scissors: ScissorsIcon,
  stamp: StampIcon,
  pattern: PatternIcon,
  decor: DecorateIcon,
} as const;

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
 * The tools and Undo / Redo. A bottom bar on a phone, a left rail on a wide screen or a phone on
 * its side (the style sheet moves it; Undo and Redo are then not in it but beside the menu).
 * A control with nothing to do dims to 40% but stays focusable, and says so with `aria-disabled`.
 * Surprise with nothing more to cut looks the same (`data-resting`), but a tap still shakes it, so
 * it is not called disabled: its description says why. Patterns have no entry of their own: they
 * are part of Decorate, which shows as chosen while they are in use.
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
    const shake = surprise.current?.animate(missFrames(reducedMotion()), {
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
              aria-pressed={tool === id || (id === 'decor' && tool === 'pattern')}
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
          className="control tool surprise"
          aria-label={SURPRISE.label}
          aria-description={held ? SURPRISE.held : undefined}
          data-resting={held || undefined}
          {...tip(SURPRISE.label, letterKey(SURPRISE.key))}
          onClick={() => SURPRISE.ready && act().surprise()}
        >
          <span className="surprise-chip">
            <SurpriseIcon />
          </span>
          <span className="label" aria-hidden="true">
            {SURPRISE.label}
          </span>
        </button>
      </div>
      <HistoryPair at="bar" />
    </nav>
  );
}
