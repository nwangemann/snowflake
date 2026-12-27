import { useEffect } from 'react';
import { useStore } from '../state/store.ts';
import { LINK_PROBLEM, TOAST } from './constants.ts';

/**
 * The message when a shared link could not be opened (malformed, too heavy to replay in time, or
 * made by a newer release), or the saved paper could not because a newer release made it: the app
 * has opened normally underneath, and the message goes by itself after a few seconds of the
 * cutting view, where it is seen.
 */
export function LinkNotice() {
  const problem = useStore((s) => s.linkProblem);
  const isSeen = useStore((s) => s.mode === 'cutting');
  const clear = useStore((s) => s.clearLinkProblem);
  useEffect(() => {
    if (!problem || !isSeen) return;
    const timer = setTimeout(clear, problem === 'work' ? TOAST.workMs : TOAST.linkMs);
    return () => clearTimeout(timer);
  }, [problem, isSeen, clear]);
  if (!problem) return null;
  return (
    <div className="toast link-notice">
      <span>{LINK_PROBLEM[problem]}</span>
    </div>
  );
}
