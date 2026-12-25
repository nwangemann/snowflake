import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CutSource, FlakeDocument } from '../core/document.ts';
import { commit, historyFromDocument, newHistory } from '../core/history.ts';
import { documentId } from '../core/naming.ts';
import { AUTOSAVE_MS } from './constants.ts';
import { memoryDb, memoryLocks, type MemoryDb, type MemoryLocks } from './db.fixtures.ts';
import type { ShelfFlake } from './db.ts';
import type { AppState } from './store.ts';

// The page open in several tabs at once, on one storage and one set of locks. Every tab loads the
// store's module afresh, as a page does.

/** Longer than every wait there is. */
const LONG_MS = 60_000;
/** Long enough for a save, too short for a tab to take another to be there. */
const SAVED_MS = AUTOSAVE_MS + 50;

const snip = (x: number): CutSource => ({
  tool: 'scissors',
  closed: false,
  points: [
    [x, -0.05],
    [x + 0.05, 0.08],
    [x + 0.08, -0.05],
  ],
  keep: 0,
});
const paperOf = (...xs: number[]): FlakeDocument =>
  xs.reduce((h, x) => commit(h, snip(x)), newHistory(6)).doc;
const id = documentId;

/** What an earlier visit left on the table. */
const saved = { doc: paperOf(0.3), redo: [] as CutSource[] };
/** A folded paper it left among the saved ones. */
const other = { doc: paperOf(0.5), redo: paperOf(0.7).cuts };
const foldedRecord = (paper: { doc: FlakeDocument; redo: CutSource[] }) => ({
  id: id(paper.doc),
  ...paper,
  name: '',
  number: 0,
  createdAt: 5,
  thumb: null,
  folded: true,
});

let db: MemoryDb;
let locks: MemoryLocks;
let tabs: Tab[];

const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const shelf = () => [...db.stores.flakes.values()] as ShelfFlake[];
const table = () => (db.stores.work.get('current') as { doc: FlakeDocument } | undefined)?.doc;
/** In how many places storage holds this paper. */
const places = (doc: FlakeDocument) =>
  Number(table() !== undefined && id(table()!) === id(doc)) +
  shelf().filter((flake) => flake.id === id(doc)).length;

interface Tab {
  app: typeof import('./store.ts');
  s: () => AppState;
  cut: (x: number) => FlakeDocument;
  menu: () => Promise<string[]>;
  hide: () => void;
  /** Back from the browser's cache of pages. */
  show: () => void;
  close: () => Promise<void>;
  crash: () => void;
}

/** True when the first paper is the second, or was cut further from it. */
const extendsOrIs = (doc: FlakeDocument | undefined, { n, cuts }: FlakeDocument) =>
  doc?.n === n && JSON.stringify(doc.cuts.slice(0, cuts.length)) === JSON.stringify(cuts);

/** True when storage holds this paper, or one that was cut further from it. */
const goesOn = (doc: FlakeDocument) =>
  [table(), ...shelf().map((flake) => flake.doc)].some((kept) => extendsOrIs(kept, doc));

async function openTab({ hash = '', withLocks = true } = {}): Promise<Tab> {
  const page = new EventTarget();
  vi.stubGlobal(
    'window',
    Object.assign(page, { location: { hash, pathname: '/', search: '' }, history: {} }),
  );
  const { navigator, crash } = locks.tab();
  vi.stubGlobal('navigator', withLocks ? navigator : {});
  vi.resetModules();
  const app = await import('./store.ts');
  const stop = app.connectAutosave();
  const s = () => app.useStore.getState();
  const tab: Tab = {
    app,
    s,
    cut: (x: number) => {
      s().commitCut(snip(x));
      return s().history.doc;
    },
    menu: async () => {
      await s().refreshShelf();
      return (s().shelf ?? []).map((flake) => flake.id);
    },
    hide: () => void page.dispatchEvent(new Event('pagehide')),
    show: () => {
      // It asks for the lock again, as itself.
      vi.stubGlobal('navigator', withLocks ? navigator : {});
      page.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
    },
    close: async () => {
      page.dispatchEvent(new Event('pagehide'));
      await wait(20);
      stop();
      crash();
    },
    crash: () => {
      stop();
      crash();
    },
  };
  tabs.push(tab);
  await wait(50);
  return tab;
}
/** Everything closed and one tab opened: its table and its menu together show every paper once. */
async function nextVisit() {
  for (const tab of tabs) await tab.close();
  await wait(LONG_MS);
  const tab = await openTab();
  const { doc } = tab.s().history;
  const seen = [...(doc.cuts.length > 0 ? [id(doc)] : []), ...(await tab.menu())];
  expect(new Set(seen).size).toBe(seen.length);
  return seen.toSorted();
}
const ids = (...docs: FlakeDocument[]) => docs.map(id).toSorted();

beforeEach(() => {
  vi.useFakeTimers();
  db = memoryDb();
  locks = memoryLocks();
  tabs = [];
  db.stores.work.set('current', saved);
  vi.stubGlobal('indexedDB', db.indexedDB);
});

afterEach(async () => {
  for (const tab of tabs) tab.crash();
  await wait(LONG_MS);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('a second tab', () => {
  let first: Tab;
  let second: Tab;
  beforeEach(async () => {
    first = await openTab();
    second = await openTab();
  });

  it('says once that the paper is open in another tab, and the first says nothing', async () => {
    expect(second.s().otherTab).toBe(false);
    await wait(LONG_MS);
    expect([first.s().otherTab, second.s().otherTab]).toEqual([false, true]);
    second.s().clearOtherTab();
    second.hide();
    second.show();
    await wait(LONG_MS);
    expect(second.s().otherTab).toBe(false);
  });

  it('cuts without touching the saved work; its paper is in the menu of the first', async () => {
    await wait(LONG_MS);
    const mine = first.cut(0.8);
    const theirs = second.cut(0.6);
    await wait(LONG_MS);
    expect(id(table()!)).toBe(id(mine));
    expect(await first.menu()).toEqual([id(theirs)]);
    expect(await second.menu()).toEqual([]);
    expect(await nextVisit()).toEqual(ids(mine, theirs));
  });

  it('keeps one record however often it cuts, without the paper before each cut', async () => {
    await wait(LONG_MS);
    for (const x of [0.5, 0.6, 0.7]) {
      second.cut(x);
      await wait(SAVED_MS);
    }
    expect(shelf()).toMatchObject([{ doc: second.s().history.doc, folded: true }]);
  });

  it('keeps a cut made before it knew of the other tab, also when it closes at once', async () => {
    const theirs = second.cut(0.6);
    await second.close();
    await wait(50);
    expect(await nextVisit()).toEqual(ids(saved.doc, theirs));
  });

  it('saves its paper once the first has closed, the paper of the first put away', async () => {
    await wait(LONG_MS);
    const mine = first.cut(0.8);
    const theirs = second.cut(0.6);
    await first.close();
    await wait(SAVED_MS);
    expect(id(table()!)).toBe(id(theirs));
    expect(shelf()).toMatchObject([{ doc: mine, folded: true }]);
    const further = second.cut(0.7);
    await wait(SAVED_MS);
    expect(id(table()!)).toBe(id(further));
    expect(await nextVisit()).toEqual(ids(mine, further));
  });

  it('does the same when the first crashes, and when it is loaded again', async () => {
    await wait(LONG_MS);
    const mine = first.cut(0.8);
    const theirs = second.cut(0.6);
    await wait(SAVED_MS);
    first.crash();
    const again = await openTab();
    await wait(LONG_MS);
    expect(again.s().otherTab).toBe(true);
    expect(id(table()!)).toBe(id(theirs));
    expect(await nextVisit()).toEqual(ids(mine, theirs));
  });

  it('puts the paper it began from among the saved ones, when the first left it as it was', async () => {
    await wait(LONG_MS);
    const theirs = second.cut(0.6);
    await first.close();
    await wait(50);
    expect(await nextVisit()).toEqual(ids(saved.doc, theirs));
  });

  it('not cut until the first had closed: goes on from the same paper, or keeps the newer one', async () => {
    await wait(LONG_MS);
    await first.close();
    await wait(50);
    const theirs = second.cut(0.6);
    await wait(SAVED_MS);
    expect(shelf()).toEqual([]);
    expect(id(table()!)).toBe(id(theirs));

    const third = await openTab();
    await wait(LONG_MS);
    const newer = second.cut(0.8);
    await second.close();
    await wait(LONG_MS);
    expect(id(table()!)).toBe(id(newer));
    const last = third.cut(0.7);
    await wait(SAVED_MS);
    expect(await nextVisit()).toEqual(ids(newer, last));
  });

  it('writes nothing over the saved work with a fresh sheet', async () => {
    await wait(LONG_MS);
    const mine = first.cut(0.8);
    second.s().startNew(8);
    await first.close();
    await wait(LONG_MS);
    expect(id(table()!)).toBe(id(mine));
    expect(await nextVisit()).toEqual(ids(mine, saved.doc));
  });

  it('puts its paper away and brings it back, and nothing is lost or doubled', async () => {
    await wait(LONG_MS);
    const theirs = second.cut(0.6);
    await wait(SAVED_MS);
    second.s().startNew(8);
    expect(second.s().shelf?.map((flake) => flake.id)).toEqual([id(theirs)]);
    await wait(LONG_MS);
    second.s().undoNew();
    await wait(LONG_MS);
    expect(await second.menu()).toEqual([]);
    expect(places(theirs)).toBe(1);
    expect(await nextVisit()).toEqual(ids(saved.doc, theirs));
  });

  it('keeps an unfolded flake, cut further, beside the paper it became', async () => {
    await wait(LONG_MS);
    const flake = second.cut(0.6);
    await wait(SAVED_MS);
    await second.s().keepOnShelf(flake, null);
    const further = second.cut(0.7);
    await wait(SAVED_MS);
    expect(shelf().map(({ doc, folded }) => [id(doc), folded])).toEqual([
      [id(flake), undefined],
      [id(further), true],
    ]);
  });
});

describe('the same saved snowflakes changed in two tabs', () => {
  let first: Tab;
  let second: Tab;
  beforeEach(async () => {
    db.stores.flakes.set(id(other.doc), foldedRecord(other));
    first = await openTab();
    second = await openTab();
    await wait(LONG_MS);
  });

  it('a folded paper taken up in both and cut in both', async () => {
    await second.s().openFlake(id(other.doc));
    await wait(SAVED_MS);
    expect(places(other.doc)).toBe(1);
    await first.s().openFlake(id(other.doc));
    await wait(SAVED_MS);
    expect(places(other.doc)).toBe(1);
    const theirs = second.cut(0.6);
    const mine = first.cut(0.8);
    await wait(SAVED_MS);
    // The paper on the table was put away in both.
    expect(await nextVisit()).toEqual(ids(saved.doc, mine, theirs));
  });

  it('a paper on the table whose record the other tab has deleted is still put away', async () => {
    second.s().startNew(8);
    await wait(LONG_MS);
    expect(await first.menu()).toContain(id(saved.doc));
    await second.s().deleteFolded(id(saved.doc));
    first.s().startNew(5);
    first.cut(0.6);
    await wait(LONG_MS);
    expect(places(saved.doc)).toBe(1);
  });

  it('Undo of a delete leaves the flake the paper has become in the other tab', async () => {
    await first.menu();
    await first.s().deleteFolded(id(other.doc));
    await second.s().keepOnShelf(other.doc, null);
    await first.s().undoDelete();
    expect(first.s().deleted).toBeNull();
    expect(shelf()).toHaveLength(1);
    expect(shelf()[0]).toMatchObject({ ordinal: 1 });
    expect(shelf()[0]?.folded).toBeUndefined();
  });

  it('every flake gets a number of its own, and is called by it before it is saved', async () => {
    await first.s().keepOnShelf(first.cut(0.8), null);
    const theirs = second.cut(0.6);
    second.s().unfold();
    await wait(50);
    expect(second.app.countOf(theirs, second.s().shelf!, second.s().highest)).toBe(2);
    await second.s().keepOnShelf(theirs, null);
    const numbers = shelf().map(({ ordinal }) => ordinal);
    expect(numbers.toSorted()).toEqual([1, 2, undefined]);
  });
});

describe('three tabs', () => {
  it('take their turn one after another, and no paper is lost', async () => {
    const all = [await openTab(), await openTab(), await openTab()];
    await wait(LONG_MS);
    expect(all.map((tab) => tab.s().otherTab)).toEqual([false, true, true]);
    const papers = all.map((tab, i) => tab.cut(0.5 + i / 10));
    await wait(SAVED_MS);
    for (const [i, tab] of all.entries()) {
      expect(id(table()!)).toBe(id(papers[i]!));
      for (const paper of papers) expect(places(paper)).toBe(1);
      await tab.close();
      await wait(LONG_MS);
    }
    expect(await nextVisit()).toEqual(ids(...papers));
  });
});

describe('one tab', () => {
  it('loaded again and again puts nothing away and says nothing', async () => {
    for (const x of [0.5, 0.6, 0.7]) {
      const tab = await openTab();
      tab.cut(x);
      await wait(SAVED_MS);
      // The new page asks before the old one has gone.
      const [again] = await Promise.all([openTab(), tab.close()]);
      expect(id(again.s().history.doc)).toBe(id(tab.s().history.doc));
      await wait(LONG_MS);
      expect(again.s().otherTab).toBe(false);
      again.crash();
    }
    expect(shelf()).toEqual([]);
    expect(table()?.cuts).toHaveLength(4);
  });

  it('back from the cache of pages goes on from its own paper', async () => {
    const tab = await openTab();
    tab.cut(0.5);
    await wait(SAVED_MS);
    tab.hide();
    await wait(LONG_MS);
    tab.show();
    tab.cut(0.6);
    await wait(LONG_MS);
    expect(tab.s().otherTab).toBe(false);
    expect(shelf()).toEqual([]);
    expect(id(table()!)).toBe(id(tab.s().history.doc));
  });

  it('opens and cuts with no write but that of the cut', async () => {
    const put = vi.fn<(key: string) => void>();
    db.refuses = (kind, _store, key) => {
      if (kind === 'put' || kind === 'delete') put(key);
      return false;
    };
    const tab = await openTab();
    await wait(LONG_MS);
    expect(put).not.toHaveBeenCalled();
    tab.cut(0.5);
    await wait(LONG_MS);
    expect(put.mock.calls).toEqual([['current']]);
  });

  it('lets another tab save while it is in the cache of pages', async () => {
    const first = await openTab();
    const mine = first.cut(0.5);
    first.hide();
    await wait(50);
    const second = await openTab();
    const theirs = second.cut(0.6);
    await wait(LONG_MS);
    expect(second.s().otherTab).toBe(false);
    expect(id(table()!)).toBe(id(theirs));
    first.show();
    const further = first.cut(0.8);
    await wait(LONG_MS);
    expect(first.s().otherTab).toBe(true);
    expect(id(table()!)).toBe(id(theirs));
    expect(await nextVisit()).toEqual(ids(theirs, further));
    expect(mine.cuts).toHaveLength(2);
  });
});

describe('Make your own in a second tab', () => {
  const gift = historyFromDocument(paperOf(0.45));

  it.each([true, false])('writes no stale copy of the paper (locks: %s)', async (withLocks) => {
    const second = await openTab({ withLocks });
    second.app.useStore.setState({
      history: gift,
      origin: 'shared',
      mode: 'present',
      own: second.s().history,
    });
    // It is no longer in line for the lock, as a tab that opened with the link never was.
    second.hide();
    second.show();
    const first = await openTab({ withLocks });
    const newer = first.cut(0.8);
    await wait(SAVED_MS);
    second.s().makeYourOwn();
    second.s().foldedBack();
    await wait(LONG_MS);
    expect(id(table()!)).toBe(id(newer));
  });

  it('writes no empty sheet over the paper cut meanwhile', async () => {
    db.stores.work.clear();
    const second = await openTab({ withLocks: false });
    second.app.useStore.setState({ history: gift, origin: 'shared', mode: 'present', own: null });
    const first = await openTab({ withLocks: false });
    const newer = first.cut(0.8);
    await wait(SAVED_MS);
    second.s().makeYourOwn();
    second.s().foldedBack();
    await wait(LONG_MS);
    expect(id(table()!)).toBe(id(newer));
  });
});

it('a tab that shows a shared flake does not keep another from saving', async () => {
  const gift = await openTab({ hash: '#f=x' });
  gift.app.useStore.setState({ origin: 'shared' });
  gift.hide();
  gift.show();
  const tab = await openTab();
  await wait(LONG_MS);
  expect(tab.s().otherTab).toBe(false);
});

it('without locks every tab saves, as the last to cut', async () => {
  const first = await openTab({ withLocks: false });
  const second = await openTab({ withLocks: false });
  first.cut(0.5);
  await wait(LONG_MS);
  const theirs = second.cut(0.6);
  await wait(LONG_MS);
  expect(id(table()!)).toBe(id(theirs));
  expect(second.s().otherTab).toBe(false);
});

it('a browser that closes at any moment of the handover loses no paper', async () => {
  let steps = Infinity;
  for (let at = 0; at <= steps; at++) {
    db = memoryDb();
    locks = memoryLocks();
    tabs = [];
    vi.stubGlobal('indexedDB', db.indexedDB);
    db.stores.work.set('current', saved);
    const first = await openTab();
    const second = await openTab();
    await wait(LONG_MS);
    const mine = first.cut(0.8);
    const theirs = second.cut(0.6);
    await wait(SAVED_MS);
    db.closesAt = db.steps + at;
    first.crash();
    await wait(LONG_MS);
    if (db.steps < db.closesAt) steps = at;
    second.crash();
    for (const paper of [mine, theirs]) expect(places(paper), `closed at ${at}`).toBeGreaterThan(0);
    db.reopen();
    expect(await nextVisit(), `closed at ${at}`).toEqual(ids(mine, theirs));
  }
  expect(steps).toBeGreaterThan(3);
});

/** How many mixes are tried. */
const SEEDS = 12;

/** A small generator of the same numbers every time. */
function dice(seed: number): (sides: number) => number {
  let state = seed;
  return (sides) => {
    state = (state * 48271) % 2147483647;
    return state % sides;
  };
}

it('any mix of cuts, new sheets, papers taken up, and tabs coming and going', async () => {
  for (let seed = 1; seed <= SEEDS; seed++) {
    const roll = dice(seed * 7919);
    db = memoryDb();
    locks = memoryLocks();
    tabs = [];
    vi.stubGlobal('indexedDB', db.indexedDB);
    /** Papers that left a table and were not taken up since. */
    const away = new Map<string, string>();
    /** Papers that left a table and may have been cut further in another tab that had them too. */
    const goingOn: FlakeDocument[] = [];
    /** Tabs whose paper was cut there. */
    const cutIn = new Set<Tab>();
    let open = [await openTab()];
    const story: string[] = [];
    const leaves = (tab: Tab) => {
      const { doc } = tab.s().history;
      if (doc.cuts.length === 0) return;
      const shared = open.some((one) => one !== tab && extendsOrIs(one.s().history.doc, doc));
      if (shared) goingOn.push(doc);
      else away.set(id(doc), `${story.length}`);
    };
    for (let turn = 0; turn < 25; turn++) {
      const tab = open[roll(open.length)]!;
      const what = roll(12);
      story.push(`${tabs.indexOf(tab)}:${what}`);
      if (what < 5) {
        const was = id(tab.s().history.doc);
        const taken = tab.s().takenUp.some((flake) => flake.id === was);
        tab.cut(0.2 + roll(60) / 100);
        if (id(tab.s().history.doc) === was) continue;
        cutIn.add(tab);
        // Taken up here, it goes on as the paper it has become, wherever else it was put away.
        if (taken) away.delete(was);
        // The same cuts made again are the same paper.
        away.delete(id(tab.s().history.doc));
      } else if (what === 5) {
        leaves(tab);
        tab.s().startNew(6);
        cutIn.delete(tab);
      } else if (what === 6 || what === 7) {
        const menu = await tab.menu();
        const picked = menu[roll(Math.max(1, menu.length))];
        if (picked !== undefined && picked !== id(tab.s().history.doc)) {
          leaves(tab);
          await tab.s().openFlake(picked);
          away.delete(picked);
          cutIn.add(tab);
        }
      } else if (what === 8 && open.length < 3) open.push(await openTab());
      else if (what === 9 && open.length > 1) {
        await wait(SAVED_MS);
        if (cutIn.has(tab)) goingOn.push(tab.s().history.doc);
        if (roll(2) === 0) await tab.close();
        else tab.crash();
        open = open.filter((one) => one !== tab);
        cutIn.delete(tab);
      } else if (what === 10) {
        tab.hide();
        await wait(roll(3000));
        tab.show();
      }
      await wait([0, 10, AUTOSAVE_MS, 3000][roll(4)]!);
      if (roll(3) > 0) continue;
      await wait(LONG_MS);
      const tale = `seed ${seed}: ${story.join(' ')}`;
      for (const paper of away.keys())
        expect(
          shelf().some((flake) => flake.id === paper) || id(table()!) === paper,
          `${tale}, put away at ${away.get(paper)}`,
        ).toBe(true);
      for (const doc of [...goingOn, ...[...cutIn].map((one) => one.s().history.doc)])
        expect(goesOn(doc), tale).toBe(true);
    }
    await nextVisit();
  }
});
