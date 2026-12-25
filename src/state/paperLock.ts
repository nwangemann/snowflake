// One tab at a time saves the paper on the table. The tab that does holds a Web Lock for as long as
// it is open; the others wait in line, and the browser hands the lock on when that tab closes,
// crashes or is discarded. A browser without Web Locks lets every tab save.
//
// A page kept for Back and Forward must not hold the lock, or many browsers would not keep it: it
// lets go as it is hidden (`letGo`) and asks again when it is shown.
//
// Loading the page again lets the lock go too, and a tab in line would take the paper over for good.
// So a tab that knew of the other one waits `RELOAD_MS` with the lock before it says it has it
// (`granted`). A page that finds the mark of its own earlier one (`leaving`) gets in line and tells
// the others; a tab still in that wait then goes to the back of the line. The mark is only a
// request: whoever has the lock has it alone.

import { OTHER_TAB_MS, PAPER_LOCK, RELOAD_MS, SAVED_HERE_KEY } from './constants.ts';

export interface PaperLock {
  /** Gets in line, unless this tab is in line already or holds the lock. */
  ask: () => void;
  /** Leaves the line, or hands the lock on. */
  letGo: () => void;
  /** The page is about to go away: a page loaded in its place may have the lock back. */
  leaving: () => void;
  holds: () => boolean;
  /** True once another tab is known to hold it, until this one does. */
  elsewhere: () => boolean;
}

interface Turn {
  /** True once this tab may save. */
  holds: boolean;
  elsewhere: boolean;
  /** Gives up a request that is still waiting. */
  given: AbortController;
  /** Hands the lock on; null until this tab has it. */
  done: (() => void) | null;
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

/** Takes the mark an earlier page of this tab left; true when there was one. */
function wasSavingHere(): boolean {
  try {
    const was = sessionStorage.getItem(SAVED_HERE_KEY) !== null;
    sessionStorage.removeItem(SAVED_HERE_KEY);
    return was;
  } catch {
    return false;
  }
}

/**
 * `granted` is called each time this tab may save, at once where there are no locks, and `soon` as
 * the wait of `RELOAD_MS` before that begins. `elsewhere` is called when it is still in line after
 * `OTHER_TAB_MS` and another tab does hold the lock: a reload waits a moment for the page it
 * replaces, which is not another tab.
 */
export function paperLock(on: {
  granted: () => void;
  soon: () => void;
  elsewhere: () => void;
}): PaperLock {
  const locks = lockManager();
  let turn: Turn | null = null;
  let channel: BroadcastChannel | null = null;
  /** When another tab last said that its page is back. */
  let backAt = -Infinity;

  const hold = (mine: Turn) => {
    if (turn !== mine || mine.holds) return;
    clearTimeout(mine.timer);
    mine.holds = true;
    mine.elsewhere = false;
    on.granted();
  };

  const wait = (mine: Turn) => {
    mine.timer = setTimeout(async () => {
      let taken = true;
      try {
        // A page that was busy may have the lock without having heard of it yet: this answer
        // comes after that one.
        const { held } = await locks!.query();
        taken = held?.some(({ name }) => name === PAPER_LOCK) ?? true;
      } catch {
        // No answer: the wait itself says that another tab has it.
      }
      if (turn !== mine || mine.done || mine.holds) return;
      if (!taken) {
        wait(mine);
        return;
      }
      mine.elsewhere = true;
      on.elsewhere();
    }, OTHER_TAB_MS);
  };

  const getInLine = (elsewhere: boolean) => {
    const mine: Turn = { holds: false, elsewhere, given: new AbortController(), done: null };
    turn = mine;
    if (!locks) {
      hold(mine);
      return;
    }
    if (!elsewhere) wait(mine);
    const held = async () => {
      if (turn !== mine) return;
      const released = new Promise<void>((resolve) => (mine.done = resolve));
      if (!mine.elsewhere) hold(mine);
      else if (Date.now() - backAt < RELOAD_MS) toTheBack(mine);
      else {
        mine.timer = setTimeout(() => hold(mine), RELOAD_MS);
        on.soon();
      }
      await released;
    };
    // A browser that refuses locks saves as one that has none.
    const refused = () => hold(mine);
    try {
      locks.request(PAPER_LOCK, { signal: mine.given.signal }, held).catch(refused);
    } catch {
      refused();
    }
  };

  /** Gives way, before anything was saved, to the page that has come back. */
  const toTheBack = (mine: Turn) => {
    clearTimeout(mine.timer);
    // Once for each page that comes back, so two tabs never give way to each other for long.
    backAt = -Infinity;
    getInLine(true);
    mine.done?.();
  };

  const listen = () => {
    try {
      channel = new BroadcastChannel(PAPER_LOCK);
      channel.addEventListener('message', () => {
        backAt = Date.now();
        if (turn?.done && !turn.holds) toTheBack(turn);
      });
    } catch {
      // Without it a page loaded again waits in line like any other.
    }
  };

  /** Tells the others that this page is back, once it is in line: one that gives way sooner is first again. */
  const sayBack = async (manager: LockManager) => {
    try {
      // Answered after the request made just before it has been taken in.
      await manager.query();
    } catch {
      // Said all the same: at worst the other goes first.
    }
    // A channel has no target origin: it reaches this site's own pages only.
    // oxlint-disable-next-line unicorn/require-post-message-target-origin
    channel?.postMessage('back');
  };

  return {
    ask: () => {
      if (turn) return;
      const back = wasSavingHere();
      getInLine(false);
      if (!locks) return;
      listen();
      if (back) void sayBack(locks);
    },
    letGo: () => {
      const mine = turn;
      if (!mine || !locks) return;
      turn = null;
      channel?.close();
      channel = null;
      clearTimeout(mine.timer);
      if (mine.done) mine.done();
      else mine.given.abort();
    },
    leaving: () => {
      if (!turn?.holds || !locks) return;
      try {
        sessionStorage.setItem(SAVED_HERE_KEY, '1');
      } catch {
        // Then the page that comes back waits in line like any other.
      }
    },
    holds: () => turn?.holds ?? false,
    elsewhere: () => turn?.elsewhere ?? false,
  };
}
