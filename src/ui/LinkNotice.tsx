import { useEffect } from 'react';
import { useStore } from '../state/store.ts';
import { LINK_PROBLEM, TOAST } from './constants.ts';

/**
 * The message when a shared link could not be opened (malformed, too heavy to replay in time, or
 * made by a newer release): the app has opened normally underneath, and the message goes by itself
 * after a few seconds.
 */
export function LinkNotice() {
  const problem = useStore((s) => s.linkProblem);
  const clear = useStore((s) => s.clearLinkProblem);
  useEffect(() => {
    if (!problem) return;
    const timer = setTimeout(clear, TOAST.linkMs);
    return () => clearTimeout(timer);
  }, [problem, clear]);
  if (!problem) return null;
  return (
    <div className="toast link-notice">
      <span>{LINK_PROBLEM[problem]}</span>
    </div>
  );
}
