import { useEffect } from 'react';
import { SURPRISE_READY } from './constants.ts';
import { SCISSORS } from './tools/constants.ts';
import type { Notice } from './tools/scissors.ts';
import { useStore } from '../state/store.ts';

const NOTICE_MS = {
  hint: SCISSORS.hint.ms,
  ready: SURPRISE_READY.ms,
  keep: SCISSORS.keepChip.ms,
} as const;

/**
 * The little messages near the paper: the hint after a stroke that cut nothing, the line that
 * says Surprise has nothing more to cut, and the "Keep the other piece" chip after a cut that
 * left a choice. They sit in the dock at the foot of the free area, not over the paper. Each goes
 * after its time; the chip and the ready line also go as soon as the document changes.
 */
export function Notices({ notice, onDone }: { notice: Notice | null; onDone: () => void }) {
  const history = useStore((s) => s.history);
  const keepOther = useStore((s) => s.keepOther);
  const stale = notice !== null && notice.kind !== 'hint' && notice.history !== history;
  useEffect(() => {
    if (!notice) return;
    const ms = NOTICE_MS[notice.kind];
    const timer = setTimeout(onDone, ms);
    return () => clearTimeout(timer);
  }, [notice, onDone]);
  if (!notice || stale) return null;
  if (notice.kind !== 'keep') {
    return (
      <p className={`notice ${notice.kind}`} role="status">
        {notice.kind === 'hint' ? notice.text : SURPRISE_READY.text}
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
