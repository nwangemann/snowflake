import { useState } from 'react';
import { hasUserCuts } from '../core/history.ts';
import { useStore } from '../state/store.ts';
import { ARRIVAL } from './constants.ts';

const APP_NAME = 'Snowflake';

/** A first visit's opening words are on show: nothing has been cut on this device yet. */
const useIntro = (): boolean => useStore((s) => !s.introSeen && !hasUserCuts(s.history));

/** What the page is, beside the paper on a first visit. It fades at the first cut. */
export function Arrival() {
  const intro = useIntro();
  const [first] = useState(intro);
  if (!first) return null;
  return (
    <div className="arrival" data-gone={!intro}>
      <h1>{APP_NAME}</h1>
      <p>{ARRIVAL.line}</p>
    </div>
  );
}

/** The same words for a screen reader, once they are not on the screen. */
export function ArrivalSpoken() {
  if (useIntro()) return null;
  return (
    <div className="visually-hidden">
      <h1>{APP_NAME}</h1>
      <p>{ARRIVAL.line}</p>
    </div>
  );
}
