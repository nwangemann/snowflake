// Whether what the visitor makes is being kept, so that they can be told when it is not. A single
// refusal says little: a save is tried again, and a page leaves a note of what the database has not
// taken (`unsaved.ts`). So this does not listen for failures, of which there are many kinds, one
// being no answer at all. It looks at what matters: whether something the visitor made has been
// nowhere on the device for `NOT_KEPT.looks` looks in a row, while nothing else was stored either.
//
// It looks once a `NOT_KEPT.everyMs` instead of waiting once for the whole time: a page that was
// frozen or busy wakes to one look, not to the end of the wait.

import { NOT_KEPT } from './constants.ts';

export interface KeepWatch {
  /** Something is waiting to be stored. */
  waiting: () => void;
  /** Something has been stored. */
  stored: () => void;
  stop: () => void;
}

/**
 * `isKept` is false while something the visitor made is nowhere on the device. `lastTry` is one more
 * way to keep it, tried before `lost` is called: true when that worked. `lost` is called once, and
 * not again before `again`, which is called when everything is kept after all.
 */
export function keepWatch(on: {
  isKept: () => boolean;
  lastTry: () => boolean;
  lost: () => void;
  again: () => void;
}): KeepWatch {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let looks = 0;
  let said = false;
  const stop = () => {
    clearTimeout(timer);
    timer = undefined;
    looks = 0;
  };
  const waiting = () => {
    if (!said) timer ??= setTimeout(look, NOT_KEPT.everyMs);
  };
  const look = () => {
    timer = undefined;
    looks = on.isKept() ? 0 : looks + 1;
    if (looks === 0) return;
    if (looks < NOT_KEPT.looks) {
      waiting();
      return;
    }
    looks = 0;
    if (on.lastTry()) return;
    said = true;
    on.lost();
  };
  return {
    waiting,
    stored: () => {
      looks = 0;
      if (!on.isKept()) return;
      stop();
      if (said) on.again();
      said = false;
    },
    stop,
  };
}
