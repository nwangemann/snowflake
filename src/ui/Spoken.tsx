import { useEffect, useSyncExternalStore } from 'react';
import { nameOf } from '../core/naming.ts';
import { selectNamed, useStore } from '../state/store.ts';
import { SPOKEN } from './constants.ts';
import { onSpoken, speak, spokenLine } from './spoken.ts';

/**
 * The live region for what is done to the paper. It stands outside the cutting controls, which are
 * inert while the snowflake is open, and is there from the start: a region that arrives with its
 * text can go unread. Each line is a new element, so the same words twice are read twice.
 */
export function Spoken() {
  const { id, text } = useSyncExternalStore(onSpoken, spokenLine);
  useEffect(
    () =>
      useStore.subscribe((state, prev) => {
        if (state.mode === 'present' && prev.mode !== 'present')
          speak(SPOKEN.unfolded(nameOf(selectNamed(state).doc).name));
      }),
    [],
  );
  return (
    <div className="visually-hidden" role="status">
      {text && <span key={id}>{text}</span>}
    </div>
  );
}
