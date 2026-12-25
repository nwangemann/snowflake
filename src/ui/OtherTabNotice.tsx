import { useEffect, useState } from 'react';
import { useStore } from '../state/store.ts';
import { OTHER_TAB_LINE, TOAST } from './constants.ts';

/**
 * The message in a tab that does not save the paper, because another tab does. It is about the
 * visitor's own paper, so it waits for the cutting view, and for the page to be looked at: a tab
 * opened behind another would say it to nobody.
 */
export function OtherTabNotice() {
  const due = useStore((s) => s.otherTab && s.origin === 'work' && s.mode === 'cutting');
  const clear = useStore((s) => s.clearOtherTab);
  const [visible, setVisible] = useState(() => document.visibilityState === 'visible');
  useEffect(() => {
    const look = () => setVisible(document.visibilityState === 'visible');
    document.addEventListener('visibilitychange', look);
    return () => document.removeEventListener('visibilitychange', look);
  }, []);
  useEffect(() => {
    if (!due || !visible) return;
    const timer = setTimeout(clear, TOAST.otherTabMs);
    return () => clearTimeout(timer);
  }, [due, visible, clear]);
  if (!due || !visible) return null;
  return (
    <div className="toast link-notice" role="status">
      <span>{OTHER_TAB_LINE}</span>
    </div>
  );
}
