import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CutSource, FlakeDocument } from '../core/document.ts';
import { commit, historyFromDocument, newHistory } from '../core/history.ts';
import { documentId } from '../core/naming.ts';
import { AUTOSAVE_MS, RELOAD_MS } from './constants.ts';
import {
  memoryChannels,
  memoryDb,
  memoryLocks,
  memoryStorage,
  type MemoryDb,
  type MemoryLocks,
} from './db.fixtures.ts';
import type { OpenedCopy } from './copyFile.ts';
import type { ShelfFlake } from './db.ts';
import type { AppState } from './store.ts';

/** Many visits in several tabs: about 1 s on a quiet machine, 4 to 5 on a very busy one. */
const VISITS_TIMEOUT_MS = 20_000;

// The page open in several tabs at once, on one storage and one set of locks. Every tab loads the
// store's module afresh, as a page does.

/** Longer than every wait there is. */
const LONG_MS = 60_000;
/** Long enough for a save, too short for a tab to take another to be there. */
const SAVED_MS = AUTOSAVE_MS + 50;
/** Long enough for a tab that waited to save once the other has gone. */
const TURN_MS = RELOAD_MS + SAVED_MS;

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

/** What makes a record an unfolded one of this paper. */
const flakeOf = (doc: FlakeDocument) => ({
  id: id(doc),
  doc,
  folded: undefined,
  redo: undefined,
});
const lastCut = (x: number) => JSON.stringify(paperOf(x).cuts[0]);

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
  /** Goes as `close` does, with nothing that it writes to the database from then on landing. */
  cutOff: () => Promise<void>;
  /** Loads the page again: the old one goes, and the new one comes `ms` later. */
  reload: (ms?: number, how?: 'close' | 'cutOff') => Promise<Tab>;
}

/** True when the first paper is the second, or was cut further from it. */
const extendsOrIs = (doc: FlakeDocument | undefined, { n, cuts }: FlakeDocument) =>
  doc?.n === n && JSON.stringify(doc.cuts.slice(0, cuts.length)) === JSON.stringify(cuts);

/** True when storage holds this paper, or one that was cut further from it. */
const goesOn = (doc: FlakeDocument) =>
  [table(), ...shelf().map((flake) => flake.doc)].some((kept) => extendsOrIs(kept, doc));

/** What a tab keeps to itself, over its pages. */
const memorySession = () => {
  const kept = new Map<string, string>();
  return {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
    removeItem: (key: string) => void kept.delete(key),
  };
};

async function openTab({
  hash = '',
  withLocks = true,
  session = memorySession(),
} = {}): Promise<Tab> {
  const page = new EventTarget();
  Object.assign(page, { location: { hash, pathname: '/', search: '' }, history: {} });
  const { navigator, crash } = locks.tab();
  /** The page in front, as far as the module can tell. */
  const front = () => {
    vi.stubGlobal('navigator', withLocks ? navigator : {});
    vi.stubGlobal('sessionStorage', session);
    vi.stubGlobal('window', page);
  };
  front();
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
    hide: () => {
      front();
      page.dispatchEvent(new Event('pagehide'));
    },
    show: () => {
      // It asks for the lock again, as itself.
      front();
      page.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
    },
    close: async () => {
      front();
      page.dispatchEvent(new Event('pagehide'));
      await wait(20);
      stop();
      crash();
    },
    crash: () => {
      front();
      stop();
      crash();
    },
    cutOff: async () => {
      const { refuses } = db;
      db.refuses = () => true;
      await tab.close();
      db.refuses = refuses;
    },
    reload: async (ms = 300, how = 'close') => {
      await tab[how]();
      await wait(ms);
      return openTab({ session });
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
  vi.stubGlobal('BroadcastChannel', memoryChannels());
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
    await wait(TURN_MS);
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
    await wait(TURN_MS);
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

const act = async (tab: Tab, all: ('cut' | 'undo')[], ms: number) => {
  for (const [i, one] of all.entries()) {
    if (one === 'cut') tab.cut(0.6 + i / 10);
    else tab.s().undo();
    await wait(ms);
  }
};

describe('the paper of a tab that has closed', () => {
  /** What the second tab does with the same paper on its table, before and after the first closes. */
  const ways: [string, ('cut' | 'undo')[], ('cut' | 'undo')[]][] = [
    ['cut, undone to a bare sheet', ['cut', 'undo', 'undo'], []],
    ['cut and undone', ['cut', 'undo'], []],
    ['undone', ['undo'], []],
    ['undone in part once the first has closed', ['cut'], ['undo', 'undo']],
    ['cut twice, undone to a bare sheet', ['cut', 'cut', 'undo', 'undo', 'undo'], []],
  ];
  describe.each(ways)('%s in the second', (_, whileOpen, after) => {
    it.each([
      ['at leisure', LONG_MS, 1000, LONG_MS],
      ['quickly', LONG_MS, 10, LONG_MS],
      ['with the first closed at once', LONG_MS, 10, 0],
      ['before the second knew of the first', 0, 1000, LONG_MS],
      ['quickly, before the second knew of the first', 0, 10, 0],
    ])('is not lost to its next cut: %s', async (__, known, each, close) => {
      const first = await openTab();
      const second = await openTab();
      await wait(known);
      await act(second, whileOpen, each);
      await wait(close);
      await first.close();
      await wait(LONG_MS);
      await act(second, after, 1000);
      expect(places(saved.doc)).toBeGreaterThan(0);
      second.cut(0.8);
      await wait(LONG_MS);
      const last = second.s().history.doc;
      if (last.cuts.length === 1) expect(places(saved.doc)).toBe(1);
      expect(places(last)).toBe(1);
      const seen = await nextVisit();
      expect(seen).toContain(id(last));
      // Kept as itself, or within the paper that went on from it.
      expect(goesOn(saved.doc)).toBe(true);
    });
  });

  it('is in the menu of the second though it was on its table too', async () => {
    const first = await openTab();
    const second = await openTab();
    await wait(LONG_MS);
    await act(second, ['cut', 'undo', 'undo'], 1000);
    await first.close();
    await wait(LONG_MS);
    expect(second.s().shelf?.map((flake) => flake.id)).toEqual([id(saved.doc)]);
  });
});

describe('the draft of a second tab', () => {
  let first: Tab;
  let second: Tab;
  beforeEach(async () => {
    first = await openTab();
    second = await openTab();
    await wait(LONG_MS);
  });

  it('is written over by Undo and another cut, as the saved work is', async () => {
    const undone = second.cut(0.6);
    await wait(SAVED_MS);
    second.s().undo();
    await wait(SAVED_MS);
    const theirs = second.cut(0.7);
    await wait(SAVED_MS);
    expect(places(undone)).toBe(0);
    expect(shelf().map((flake) => flake.id)).toEqual([id(theirs)]);
  });

  it('is no longer its own to write over when a third tab has cut the same paper', async () => {
    const third = await openTab();
    await wait(LONG_MS);
    const theirs = second.cut(0.6);
    await wait(SAVED_MS);
    expect(id(third.cut(0.6))).toBe(id(theirs));
    await wait(SAVED_MS);
    second.s().undo();
    const further = second.cut(0.8);
    await wait(SAVED_MS);
    expect(places(theirs)).toBe(1);
    expect(places(further)).toBe(1);
  });

  it('deleted in the first is stored again as soon as the first has closed', async () => {
    const theirs = second.cut(0.6);
    await wait(SAVED_MS);
    await first.menu();
    await first.s().deleteFolded(id(theirs));
    await wait(SAVED_MS);
    expect(places(theirs)).toBe(0);
    await first.close();
    await wait(100);
    second.crash();
    expect(await nextVisit()).toEqual(ids(saved.doc, theirs));
  });

  it('is a saved paper like the others once any tab has put it away', async () => {
    const theirs = second.cut(0.6);
    await wait(SAVED_MS);
    await first.menu();
    await first.s().openFlake(id(theirs));
    await wait(SAVED_MS);
    first.s().startNew(6);
    await wait(SAVED_MS);
    second.s().undo();
    second.s().undo();
    second.cut(0.8);
    await wait(SAVED_MS);
    expect(places(theirs)).toBe(1);
  });
});

describe('the draft of a second tab taken up in a third', () => {
  it('stays saved when the second has undone it and gets to save', async () => {
    const first = await openTab();
    const second = await openTab();
    const third = await openTab();
    await wait(LONG_MS);
    const theirs = second.cut(0.6);
    await wait(SAVED_MS);
    await third.menu();
    await third.s().openFlake(id(theirs));
    await wait(SAVED_MS);
    second.s().undo();
    second.s().undo();
    await first.close();
    await wait(LONG_MS);
    second.cut(0.8);
    await wait(LONG_MS);
    expect(places(theirs)).toBe(1);
  });
});

it('a bare sheet started in line does not take the place of the paper another tab took up', async () => {
  const first = await openTab();
  const second = await openTab();
  // Put away in line, before the second knows of the first, which takes the paper up and saves it.
  second.s().startNew(6);
  await wait(SAVED_MS);
  first.s().startNew(6);
  await wait(SAVED_MS);
  await first.menu();
  await first.s().openFlake(id(saved.doc));
  await wait(SAVED_MS);
  expect(places(saved.doc)).toBe(1);
  await first.close();
  await wait(LONG_MS);
  expect(places(saved.doc)).toBe(1);
  expect(await nextVisit()).toEqual(ids(saved.doc));
});

describe('the first of several tabs loaded again', () => {
  it.each([2, 3])('has its paper and the saving back, of %i tabs', async (count) => {
    let first = await openTab();
    const others: Tab[] = [];
    while (others.length < count - 1) others.push(await openTab());
    await wait(LONG_MS);
    let mine = first.cut(0.8);
    const theirs = others.map((tab, i) => tab.cut(0.5 + i / 10));
    await wait(SAVED_MS);
    for (const ms of [0, 300, 1500]) {
      first = await first.reload(ms);
      expect(id(first.s().history.doc)).toBe(id(mine));
      mine = first.cut(0.2 + ms / 10000);
      await wait(LONG_MS);
      expect(first.s().otherTab).toBe(false);
      expect(id(table()!)).toBe(id(mine));
      for (const paper of theirs) expect(places(paper)).toBe(1);
    }
    await first.close();
    await wait(TURN_MS);
    expect(id(table()!)).toBe(id(theirs[0]!));
    expect(await nextVisit()).toEqual(ids(mine, ...theirs));
  });

  it('is a second tab when it comes back too late, and nothing is lost', async () => {
    const first = await openTab();
    const second = await openTab();
    await wait(LONG_MS);
    const mine = first.cut(0.8);
    const theirs = second.cut(0.6);
    await wait(SAVED_MS);
    const again = await first.reload(LONG_MS);
    await wait(LONG_MS);
    expect(again.s().otherTab).toBe(true);
    expect(await nextVisit()).toEqual(ids(mine, theirs));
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
    await wait(10);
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

it(
  'a browser that closes at any moment of the handover loses no paper',
  { timeout: VISITS_TIMEOUT_MS },
  async () => {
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
      for (const paper of [mine, theirs])
        expect(places(paper), `closed at ${at}`).toBeGreaterThan(0);
      db.reopen();
      expect(await nextVisit(), `closed at ${at}`).toEqual(ids(mine, theirs));
    }
    expect(steps).toBeGreaterThan(3);
  },
);

it('a paper that is the same in both tabs outlives an undo in the one that saves', async () => {
  const first = await openTab();
  first.cut(0.3);
  await wait(LONG_MS);
  const second = await openTab();
  await wait(LONG_MS);
  second.cut(0.6);
  await wait(LONG_MS);
  second.s().undo();
  await wait(LONG_MS);
  first.s().undo();
  first.cut(0.7);
  await wait(LONG_MS);
  const paper = id(second.s().history.doc);
  expect(shelf().map((flake) => flake.id)).toContain(paper);
});

describe('the paper of an earlier visit, undone and replaced in the tab that saves', () => {
  let first: Tab;
  let second: Tab;
  beforeEach(async () => {
    first = await openTab();
    second = await openTab();
    await wait(LONG_MS);
    first.s().undo();
  });

  it.each([
    ['a new sheet', () => void first.s().startNew(6)],
    ['another cut', () => void first.cut(0.7)],
  ])('is saved when the other tab, still showing it, is loaded again (%s)', async (_, change) => {
    change();
    await wait(LONG_MS);
    const again = await second.reload();
    await wait(LONG_MS);
    expect(await again.menu()).toContain(id(saved.doc));
    expect(places(saved.doc)).toBe(1);
  });

  it('is not saved again when the other tab is closed', async () => {
    first.cut(0.7);
    await wait(LONG_MS);
    await second.close();
    await wait(LONG_MS);
    expect(await nextVisit()).toEqual(ids(first.s().history.doc));
  });
});

it('a paper on the table cannot be deleted from among the saved ones', async () => {
  const tab = await openTab();
  const { doc } = tab.s().history;
  db.stores.flakes.set(id(doc), foldedRecord(saved));
  expect(await tab.menu()).toEqual([id(doc)]);
  await tab.s().deleteFolded(id(doc));
  expect(shelf()).toHaveLength(1);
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

it.each([
  ['any mix of cuts, new sheets, papers taken up, and tabs coming and going', false],
  ['the same mix, with pages that go before their last change is stored', true],
])('%s', { timeout: VISITS_TIMEOUT_MS }, async (_, sudden) => {
  for (let seed = 1; seed <= SEEDS; seed++) {
    const roll = dice(seed * 7919);
    db = memoryDb();
    locks = memoryLocks();
    tabs = [];
    vi.stubGlobal('indexedDB', db.indexedDB);
    vi.stubGlobal('BroadcastChannel', memoryChannels());
    const local = new Map<string, string>();
    vi.stubGlobal('localStorage', memoryStorage(local));
    /** Every paper that is stored, and those in the notes that no page has read yet. */
    const everywhere = (): FlakeDocument[] => {
      const notes = [...local]
        .filter(([key]) => key.startsWith('snowflake.unsaved.'))
        .map(([, text]) => JSON.parse(text) as { table: ShelfFlake | null; aside: ShelfFlake[] });
      const noted = notes.flatMap(({ table: paper, aside }) => [paper, ...aside]);
      return [
        table(),
        ...shelf().map((flake) => flake.doc),
        ...noted.map((one) => one?.doc),
      ].filter((doc) => doc !== undefined);
    };
    /** Papers that left a table and were not taken up since. */
    const away = new Map<string, string>();
    /** Papers that left a table and may have been cut further in another tab that had them too. */
    let goingOn: FlakeDocument[] = [];
    /** Tabs whose paper was cut there. */
    const cutIn = new Set<Tab>();
    let open = [await openTab()];
    const story: string[] = [];
    const look = (when = '') => {
      const tale = `seed ${seed}: ${story.join(' ')}${when}`;
      const there = everywhere();
      for (const paper of away.keys())
        expect(
          there.some((doc) => id(doc) === paper),
          `${tale}, put away at ${away.get(paper)}`,
        ).toBe(true);
      for (const doc of goingOn)
        if (doc.cuts.length > 0)
          expect(
            there.some((one) => extendsOrIs(one, doc)),
            tale,
          ).toBe(true);
    };
    /** With `sudden`, one more change and the page is gone at once; otherwise all is stored first. */
    const lastly = async (tab: Tab): Promise<'close' | 'cutOff'> => {
      if (!sudden) {
        await wait(SAVED_MS);
        return 'close';
      }
      await wait(LONG_MS);
      const change = roll(4);
      if (change === 0) {
        leaves(tab);
        tab.s().startNew(6);
        cutIn.delete(tab);
      }
      if (change < 3) {
        const was = id(tab.s().history.doc);
        const taken = tab.s().takenUp.some((flake) => flake.id === was);
        tab.cut(0.2 + roll(60) / 100);
        if (id(tab.s().history.doc) !== was) {
          cutIn.add(tab);
          if (taken) away.delete(was);
          away.delete(id(tab.s().history.doc));
        }
      }
      return 'cutOff';
    };
    const leaves = (tab: Tab) => {
      const { doc } = tab.s().history;
      if (doc.cuts.length === 0) return;
      const shared = open.some((one) => one !== tab && extendsOrIs(one.s().history.doc, doc));
      if (shared) goingOn.push(doc);
      else away.set(id(doc), `${story.length}`);
    };
    // A paper that was put away and is still the saved work goes on in the tab that opens with it.
    const opens = (tab: Tab) => {
      const { doc } = tab.s().history;
      if (away.delete(id(doc))) goingOn.push(doc);
      return tab;
    };
    for (let turn = 0; turn < 25; turn++) {
      const tab = open[roll(open.length)]!;
      const what = roll(15);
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
      } else if (what === 8 && open.length < 3) open.push(opens(await openTab()));
      else if (what === 9 && open.length > 1) {
        const how = await lastly(tab);
        if (cutIn.has(tab)) goingOn.push(tab.s().history.doc);
        if (sudden || roll(2) === 0) await tab[how]();
        else tab.crash();
        open = open.filter((one) => one !== tab);
        cutIn.delete(tab);
      } else if (what === 10) {
        tab.hide();
        await wait(roll(3000));
        tab.show();
      } else if (what === 12 || what === 13) {
        const was = tab.s().history.doc;
        tab.s().undo();
        const now = tab.s().history.doc;
        // It may have brought back a paper that a new sheet had replaced.
        away.delete(id(now));
        // Undone by the visitor, here: a paper that was going on in this tab may be gone.
        const undone = (doc: FlakeDocument) => extendsOrIs(was, doc) && !extendsOrIs(now, doc);
        goingOn = goingOn.filter((doc) => !undone(doc));
        for (const one of open) if (undone(one.s().history.doc)) cutIn.delete(one);
      } else if (what === 14) {
        const how = await lastly(tab);
        const { doc } = tab.s().history;
        if (cutIn.has(tab)) goingOn.push(doc);
        const again = opens(await tab.reload(roll(3000), how));
        open = open.map((one) => (one === tab ? again : one));
        cutIn.delete(tab);
      }
      await wait([0, 10, AUTOSAVE_MS, 3000][roll(4)]!);
      if (roll(3) > 0) continue;
      await wait(LONG_MS);
      const held = goingOn;
      goingOn = [...held, ...[...cutIn].map((one) => one.s().history.doc)];
      look();
      goingOn = held;
    }
    await nextVisit();
    await wait(LONG_MS);
    look(', next visit');
    expect([...local.keys()].filter((key) => key.startsWith('snowflake.unsaved.'))).toEqual([]);
  }
});

describe('a copy opened with two tabs open', () => {
  const nextToIt = { doc: paperOf(0.2, 0.4), redo: paperOf(0.6).cuts };
  const snowflake = { ...foldedRecord({ doc: paperOf(0.4), redo: [] }), ordinal: 1 };
  const flakes = [
    { ...snowflake, folded: undefined, redo: undefined },
    foldedRecord(other),
  ] as unknown as ShelfFlake[];
  const copy = (more: Partial<OpenedCopy> = {}): OpenedCopy => ({
    is: 'copy',
    flakes,
    partial: [],
    table: nextToIt,
    savedAt: 9,
    highest: 1,
    unread: 0,
    lacking: 0,
    newer: 0,
    ...more,
  });
  let first: Tab;
  let second: Tab;
  beforeEach(async () => {
    first = await openTab();
    second = await openTab();
    await wait(LONG_MS);
  });

  it('comes in beside what both are cutting, and every paper is there at the next visit', async () => {
    const mine = first.cut(0.8);
    const theirs = second.cut(0.6);
    const merged = second.s().mergeCopy(copy());
    second.cut(0.75);
    await wait(LONG_MS);
    expect(await merged).toMatchObject({ came: 3, here: 0, refused: 0 });
    expect(id(table()!)).toBe(id(mine));
    expect(await first.s().mergeCopy(copy())).toMatchObject({ came: 0, here: 3 });
    const last = second.s().history.doc;
    expect(theirs.cuts).toHaveLength(2);
    expect(await nextVisit()).toEqual(ids(mine, last, paperOf(0.4), other.doc, nextToIt.doc));
  });

  it('keeps a paper of the copy that the other tab was cutting and then cuts another way', async () => {
    const theirs = second.cut(0.6);
    await wait(SAVED_MS);
    await first.s().mergeCopy(copy({ flakes: [], table: { doc: theirs, redo: [] } }));
    second.s().undo();
    const another = second.cut(0.7);
    await wait(LONG_MS);
    expect(await nextVisit()).toEqual(ids(saved.doc, theirs, another));
  });

  it.each([
    ['saved', SAVED_MS],
    ['not saved yet', 0],
  ])(
    'keeps a paper of the copy that lies on the table with every cut undone, the Undo %s',
    async (_, ms) => {
      expect(first.s().history.doc).toEqual(saved.doc);
      first.s().undo();
      expect(first.s().history.doc.cuts).toEqual([]);
      await wait(ms);
      const theirs = copy({ flakes: [], table: { doc: saved.doc, redo: [] } });
      expect(await first.s().mergeCopy(theirs)).toMatchObject({ came: 1, here: 0 });
      expect(await first.s().mergeCopy(theirs)).toMatchObject({ came: 0, here: 1 });
      first.s().startNew(8);
      await wait(LONG_MS);
      expect(await nextVisit()).toEqual(ids(saved.doc));
    },
  );

  it('gives a snowflake unfolded in the other tab the number after those that came in', async () => {
    await first.s().mergeCopy(copy({ highest: 4 }));
    const theirs = second.cut(0.6);
    await second.s().keepOnShelf(theirs, null);
    expect(shelf().find((flake) => flake.id === id(theirs))?.ordinal).toBe(5);
  });

  it('says so when storage refuses, and shows nothing that is not saved', async () => {
    db.refuses = (kind, store) => kind === 'put' && store === 'work';
    expect(await first.s().mergeCopy(copy({ highest: 4 }))).toBe(null);
    expect(first.s().shelf).toEqual([]);
    expect(shelf()).toEqual([]);
  });

  it.each([
    ['folded', { flakes: [], table: { doc: paperOf(0.3), redo: [] } }],
    ['unfolded', { flakes: [{ ...snowflake, ...flakeOf(paperOf(0.3)) }], table: null }],
  ])('loses no cut undone after it, when it has the paper %s', async (_, theirs) => {
    for (const tab of [first, second]) {
      const further = tab.cut(tab === first ? 0.8 : 0.6);
      await wait(SAVED_MS);
      await tab.s().mergeCopy(copy(theirs as Partial<OpenedCopy>));
      tab.s().undo();
      await wait(LONG_MS);
      tab.s().startNew(8);
      await wait(LONG_MS);
      const cuts = further.cuts.map((cut) => JSON.stringify(cut));
      const back = shelf().map(({ doc, redo }) =>
        [...doc.cuts, ...(redo ?? []).toReversed()].map((cut) => JSON.stringify(cut)),
      );
      expect(back).toContainEqual(cuts);
    }
  });

  it('gives no number twice when a snowflake deleted in the other tab is brought back', async () => {
    const mine = first.cut(0.8);
    await first.s().keepOnShelf(mine, null);
    first.s().foldedBack();
    first.s().startNew(6);
    await wait(LONG_MS);
    await second.s().refreshShelf();
    await second.s().openFlake(id(mine));
    await second.s().deleteFlake();
    expect(shelf().filter(({ folded }) => !folded)).toEqual([]);
    await first.s().mergeCopy(copy());
    await second.s().undoDelete();
    await wait(LONG_MS);
    const numbers = shelf().flatMap(({ ordinal }) => ordinal ?? []);
    expect(numbers.toSorted()).toEqual([1, 2]);
  });
});

it('keeps the undone cuts of each of two tabs that come to the same paper', async () => {
  const first = await openTab();
  const second = await openTab();
  await wait(LONG_MS);
  first.cut(0.8);
  second.cut(0.6);
  await wait(LONG_MS);
  first.s().undo();
  second.s().undo();
  await wait(LONG_MS);
  await first.close();
  await wait(LONG_MS);
  await second.close();
  await wait(LONG_MS);
  const work = db.stores.work.get('current') as { doc: FlakeDocument; redo: CutSource[] };
  const undone = [work, ...shelf()].flatMap(({ doc, redo }) => [...doc.cuts, ...(redo ?? [])]);
  const has = (x: number) => undone.some((cut) => JSON.stringify(cut) === lastCut(x));
  expect([has(0.8), has(0.6)]).toEqual([true, true]);
});

it('keeps a cut undone in a tab in line on a snowflake that has another undone cut', async () => {
  const paper = paperOf(0.5);
  const flake = { ...foldedRecord({ doc: paper, redo: paperOf(0.7).cuts }), ordinal: 1 };
  db.stores.flakes.set(flake.id, { ...flake, folded: undefined });
  await openTab();
  const second = await openTab();
  await wait(LONG_MS);
  await second.s().openFlake(flake.id);
  second.s().keepCutting();
  second.s().foldedBack();
  const further = second.cut(0.8);
  await wait(LONG_MS);
  second.s().undo();
  await wait(LONG_MS);
  await second.close();
  await wait(LONG_MS);
  const back = shelf().map(({ doc, redo = [] }) => [...doc.cuts, ...redo.toReversed()]);
  expect(back).toContainEqual(further.cuts);
  expect(back).toContainEqual([...paper.cuts, ...paperOf(0.7).cuts]);
});
