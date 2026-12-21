import { useSyncExternalStore } from 'react';
import { sound } from './sound.ts';

/** Reads the mute choice as React state. */
export const useMuted = (): boolean => useSyncExternalStore(sound.subscribe, sound.muted);
