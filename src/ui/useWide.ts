import { useSyncExternalStore } from 'react';
import { WIDE } from './constants.ts';

const query = window.matchMedia(WIDE);
const watch = (changed: () => void): (() => void) => {
  query.addEventListener('change', changed);
  return () => query.removeEventListener('change', changed);
};
const wide = (): boolean => query.matches;

/** True where the controls stand round the paper: a wide screen, or a phone on its side. */
export const useWide = (): boolean => useSyncExternalStore(watch, wide);
