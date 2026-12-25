import { useEffect } from 'react';
import { useStore } from '../state/store.ts';
import { SAVE_NEWS } from './constants.ts';
import { useSaveNews } from './saveNews.ts';

/**
 * The message in the cutting view that the paper is not being kept, while there is time to do
 * something about it, or that it is again. It waits while the menu lies over it. That a flake was
 * not saved is for its card alone.
 */
export function SaveNotice() {
  const cutting = useStore((s) => s.mode === 'cutting' && s.origin === 'work');
  const stale = useStore((s) => s.mode === 'cutting' && s.saveNews?.what === 'flake');
  const covered = useStore((s) => s.menuOpen);
  const clear = useStore((s) => s.clearSaveNews);
  useEffect(() => {
    if (stale) clear();
  }, [stale, clear]);
  const news = useSaveNews(cutting && !stale && !covered);
  if (!news) return null;
  return (
    <div className="toast link-notice save-notice">
      <span>{SAVE_NEWS[news]}</span>
    </div>
  );
}
