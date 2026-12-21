import { useEffect } from 'react';
import { useStore } from '../state/store.ts';
import { TOAST } from './constants.ts';

/**
 * The message after "Start a new one": it offers Undo for a few seconds, and goes sooner when
 * the new sheet is cut on or replaced, since the old one can then no longer be put back.
 */
export function Toast() {
  const discarded = useStore((s) => s.discarded);
  const history = useStore((s) => s.history);
  const undoNew = useStore((s) => s.undoNew);
  const dismissNew = useStore((s) => s.dismissNew);
  const live = discarded !== null && discarded.after === history;
  useEffect(() => {
    if (!discarded) return;
    const timer = setTimeout(dismissNew, TOAST.undoNewMs);
    return () => clearTimeout(timer);
  }, [discarded, dismissNew]);
  useEffect(() => {
    if (discarded && !live) dismissNew();
  }, [discarded, live, dismissNew]);
  if (!discarded || !live) return null;
  return (
    <div className="toast" role="status">
      <span>Started a new one.</span>
      <button type="button" className="toast-action" onClick={undoNew}>
        Undo
      </button>
    </div>
  );
}
