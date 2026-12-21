import { useEffect } from 'react';
import { SCISSORS } from './tools/constants.ts';
import type { Notice } from './tools/scissors.ts';
import { useStore } from '../state/store.ts';

/**
 * The little messages over the paper: the hint after a stroke that cut nothing, and the
 * "Keep the other piece" chip near a cut that left a choice. Each goes after its time, and the
 * chip also goes as soon as the document changes by any other means.
 */
export function Notices({ notice, onDone }: { notice: Notice | null; onDone: () => void }) {
  const history = useStore((s) => s.history);
  const keepOther = useStore((s) => s.keepOther);
  const stale = notice?.kind === 'keep' && notice.history !== history;
  useEffect(() => {
    if (!notice) return;
    const ms = notice.kind === 'hint' ? SCISSORS.hint.ms : SCISSORS.keepChip.ms;
    const timer = setTimeout(onDone, ms);
    return () => clearTimeout(timer);
  }, [notice, onDone]);
  if (!notice || stale) return null;
  if (notice.kind === 'hint') {
    return (
      <p className="notice hint" role="status">
        {notice.text}
      </p>
    );
  }
  const { x, y } = notice.at;
  const above = y > SCISSORS.keepChip.flipBelow;
  return (
    <button
      type="button"
      className="notice chip"
      style={{
        left: `clamp(${SCISSORS.keepChip.margin}px, calc(${x}px - 5.5rem), calc(100% - 11rem - ${SCISSORS.keepChip.margin}px))`,
        top: above ? y - SCISSORS.keepChip.rise : y + SCISSORS.keepChip.rise / 2,
      }}
      onClick={() => {
        keepOther();
        onDone();
      }}
    >
      {SCISSORS.keepChip.text}
    </button>
  );
}
