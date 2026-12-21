import { useEffect } from 'react';
import { SCISSORS } from './tools/constants.ts';
import type { Notice } from './tools/scissors.ts';
import { useStore } from '../state/store.ts';

/**
 * The little messages near the paper: the hint after a stroke that cut nothing, and the
 * "Keep the other piece" chip after a cut that left a choice. They sit in the dock at the foot of
 * the free area, not over the paper. Each goes after its time, and the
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
  return (
    <button
      type="button"
      className="notice chip"
      onClick={() => {
        keepOther();
        onDone();
      }}
    >
      {SCISSORS.keepChip.text}
    </button>
  );
}
