// One tab at a time saves the paper on the table. The tab that does holds a Web Lock for as long as
// it is open; the others wait in line, and the browser hands the lock on when that tab closes,
// crashes or is discarded. A browser without Web Locks lets every tab save.
//
// A page kept for Back and Forward must not hold the lock, or many browsers would not keep it: it
// lets go as it is hidden (`letGo`) and asks again when it is shown.

import { OTHER_TAB_MS, PAPER_LOCK } from './constants.ts';

export interface PaperLock {
  /** Gets in line, unless this tab is in line already or holds the lock. */
  ask: () => void;
  /** Leaves the line, or hands the lock on. */
  letGo: () => void;
  holds: () => boolean;
  /** True once another tab is known to hold it. */
  elsewhere: () => boolean;
}

interface Turn {
  holds: boolean;
  elsewhere: boolean;
  /** Gives up a request that is still waiting. */
  given: AbortController;
  /** Ends the hold. */
  done: () => void;
  timer?: ReturnType<typeof setTimeout>;
}

function lockManager(): LockManager | null {
  try {
    const locks = globalThis.navigator?.locks;
    return typeof locks?.request === 'function' ? locks : null;
  } catch {
    return null;
  }
}

/**
 * `granted` is called each time this tab gets the lock, at once where there are no locks.
 * `elsewhere` is called when it is still waiting after `OTHER_TAB_MS` and another tab does hold it:
 * a reload waits a moment for the page it replaces, which is not another tab.
 */
export function paperLock(on: { granted: () => void; elsewhere: () => void }): PaperLock {
  let turn: Turn | null = null;

  const hold = (mine: Turn) => {
    if (turn !== mine || mine.holds) return;
    clearTimeout(mine.timer);
    mine.holds = true;
    mine.elsewhere = false;
    on.granted();
  };

  const wait = (locks: LockManager, mine: Turn) => {
    mine.timer = setTimeout(async () => {
      let taken = true;
      try {
        // A page that was busy may have the lock without having heard of it yet: this answer
        // comes after that one.
        const { held } = await locks.query();
        taken = held?.some(({ name }) => name === PAPER_LOCK) ?? true;
      } catch {
        // No answer: the wait itself says that another tab has it.
      }
      if (turn !== mine || mine.holds) return;
      if (!taken) {
        wait(locks, mine);
        return;
      }
      mine.elsewhere = true;
      on.elsewhere();
    }, OTHER_TAB_MS);
  };

  return {
    ask: () => {
      if (turn) return;
      const mine: Turn = {
        holds: false,
        elsewhere: false,
        given: new AbortController(),
        done: () => {},
      };
      turn = mine;
      const locks = lockManager();
      if (!locks) {
        hold(mine);
        return;
      }
      wait(locks, mine);
      const held = async () => {
        if (turn !== mine) return;
        const released = new Promise<void>((resolve) => (mine.done = resolve));
        hold(mine);
        await released;
      };
      // A browser that refuses locks saves as one that has none.
      const refused = () => hold(mine);
      try {
        locks.request(PAPER_LOCK, { signal: mine.given.signal }, held).catch(refused);
      } catch {
        refused();
      }
    },
    letGo: () => {
      const mine = turn;
      if (!mine || !lockManager()) return;
      turn = null;
      clearTimeout(mine.timer);
      mine.done();
      if (!mine.holds) mine.given.abort();
    },
    holds: () => turn?.holds ?? false,
    elsewhere: () => turn?.elsewhere ?? false,
  };
}
