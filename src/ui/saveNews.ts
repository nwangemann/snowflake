import { useEffect } from 'react';
import { useStore } from '../state/store.ts';
import { TOAST, type SAVE_NEWS } from './constants.ts';
import { usePageVisible } from './usePageVisible.ts';

/**
 * What there is to say about saving in the view that is `open`, or null. It goes after its time on
 * screen; what was cut short by a change of view is said in the next one.
 */
export function useSaveNews(open: boolean): keyof typeof SAVE_NEWS | null {
  const what = useStore((s) => s.saveNews?.what ?? null);
  const saw = useStore((s) => s.sawSaveNews);
  const clear = useStore((s) => s.clearSaveNews);
  const visible = usePageVisible();
  const due = open && visible ? what : null;
  useEffect(() => {
    if (due === null) return;
    saw();
    const timer = setTimeout(clear, TOAST.saveNewsMs);
    return () => clearTimeout(timer);
  }, [due, saw, clear]);
  return due === 'flake' ? 'card' : due;
}
