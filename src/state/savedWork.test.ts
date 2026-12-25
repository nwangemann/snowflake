import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CutSource, FlakeDocument } from '../core/document.ts';
import { commit, historyFromDocument, newHistory } from '../core/history.ts';
import { documentId } from '../core/naming.ts';
import { AUTOSAVE_MS } from './constants.ts';
import { memoryDb, type MemoryDb } from './db.fixtures.ts';
import { connectAutosave, shelved, useStore } from './store.ts';

/** A 12-point document stands for one that passes its check and cannot be replayed. */
const BROKEN_ORDER = 12;

vi.mock('./replay.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./replay.ts')>();
  return {
    ...actual,
    historyInSlices: async (...args: Parameters<typeof actual.historyInSlices>) => {
      if (args[0].n === BROKEN_ORDER) throw new Error('cannot be replayed');
      return actual.historyInSlices(...args);
    },
  };
});

/** Longer than every wait between two tries. */
const LONG_MS = 60_000;

const s = () => useStore.getState();

const snip = (x: number): CutSource => ({
  tool: 'scissors',
  closed: false,
  points: [
    [x, -0.05],
    [x + 0.1, 0.1],
    [x + 0.15, -0.05],
  ],
  keep: 0,
});

const cutAt = (x: number, n: 6 | 12 = 6): FlakeDocument => commit(newHistory(n), snip(x)).doc;

/** What an earlier visit left as the paper on the table. */
const saved = { doc: cutAt(0.3), redo: cutAt(0.6).cuts };
/** A record that fails its check: from a release with another version. */
const strange = { doc: { version: 7, n: 6, cuts: ['?'] }, redo: [] };
/** A record that passes its check and throws while it is replayed. */
const broken = { doc: cutAt(0.4, BROKEN_ORDER), redo: [] };
/** The paper with the one cut made in these tests. */
const mine = { doc: cutAt(0.2), redo: [] };

let db: MemoryDb;
let page: EventTarget;
let close: () => void;

const stored = (key: string) => db.stores.work.get(key);
const rescued = () => ['rescue', 'rescue-2', 'rescue-3', 'rescue-4'].map(stored);
const shelf = () => [...db.stores.flakes.values()] as { doc: FlakeDocument; redo?: CutSource[] }[];

const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

/** Opens the page on what is stored, as a new visit. */
async function openPage(): Promise<void> {
  close();
  db.reopen();
  useStore.setState(useStore.getInitialState(), true);
  close = connectAutosave();
  await wait(50);
}

const cut = (x = 0.2) => s().commitCut(snip(x));

/** Reading `current` fails until this is called. */
function readFails(): () => void {
  db.refuses = (kind, store, key) => kind === 'get' && store === 'work' && key === 'current';
  return () => (db.refuses = () => false);
}

beforeEach(() => {
  vi.useFakeTimers();
  db = memoryDb();
  page = new EventTarget();
  close = () => {};
  vi.stubGlobal('indexedDB', db.indexedDB);
  vi.stubGlobal(
    'window',
    Object.assign(page, { location: { hash: '', pathname: '/', search: '' }, history: {} }),
  );
});

afterEach(async () => {
  await wait(LONG_MS);
  close();
  await shelved();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('saved work that can be read', () => {
  it('comes back, and is saved over by the next cut with nothing put aside', async () => {
    db.stores.work.set('current', saved);
    await openPage();
    expect(s().history.doc).toEqual(saved.doc);
    cut(0.8);
    await wait(AUTOSAVE_MS + 50);
    expect(stored('current')).toEqual({ doc: s().history.doc, redo: [] });
    expect(rescued()).toEqual([undefined, undefined, undefined, undefined]);
  });

  it('is saved for the first time where nothing was', async () => {
    await openPage();
    cut();
    await wait(AUTOSAVE_MS + 50);
    expect(stored('current')).toEqual(mine);
    expect([...db.stores.work.keys()]).toEqual(['current']);
  });
});

describe.each([
  ['fails its check', strange],
  ['is not a record at all', 'paper'],
  ['passes its check and cannot be replayed', broken],
])('saved work that %s', (_, record) => {
  beforeEach(() => {
    db.stores.work.set('current', record);
  });

  it('is copied before the first save takes its place, once', async () => {
    await openPage();
    expect(s().restored).toBe(true);
    expect(stored('current')).toEqual(record);
    cut();
    await wait(AUTOSAVE_MS + 50);
    expect(rescued()).toEqual([record, undefined, undefined, undefined]);
    expect(stored('current')).toEqual(mine);
    cut(0.7);
    await wait(AUTOSAVE_MS + 50);
    expect(rescued()).toEqual([record, undefined, undefined, undefined]);
    expect(stored('current')).toEqual({ doc: s().history.doc, redo: [] });
  });

  it('goes beside a copy that is there already', async () => {
    db.stores.work.set('rescue', 'older');
    await openPage();
    cut();
    await wait(AUTOSAVE_MS + 50);
    expect(rescued()).toEqual(['older', record, undefined, undefined]);
    expect(stored('current')).toEqual(mine);
  });

  it('stays where it is when three copies are there already', async () => {
    const full = ['a', 'b', 'c'];
    for (const [i, key] of ['rescue', 'rescue-2', 'rescue-3'].entries())
      db.stores.work.set(key, full[i]);
    await openPage();
    cut();
    await wait(LONG_MS);
    expect(rescued()).toEqual([...full, undefined]);
    expect(stored('current')).toEqual(record);
  });

  it('stays where it is while storage refuses the copy, and is copied once it does not', async () => {
    await openPage();
    db.refuses = (kind, _store, key) => kind === 'put' && key.startsWith('rescue');
    cut();
    await wait(LONG_MS);
    expect(stored('current')).toEqual(record);
    expect(rescued()).toEqual([undefined, undefined, undefined, undefined]);
    db.refuses = () => false;
    cut(0.7);
    await wait(AUTOSAVE_MS + 50);
    expect(rescued()[0]).toEqual(record);
    expect(stored('current')).toEqual({ doc: s().history.doc, redo: [] });
  });

  it('leaves no copy when storage refuses the save that follows it', async () => {
    await openPage();
    db.refuses = (kind, _store, key) => kind === 'put' && key === 'current';
    cut();
    await wait(LONG_MS);
    expect(stored('current')).toEqual(record);
    expect(rescued()).toEqual([undefined, undefined, undefined, undefined]);
  });

  it('is copied once when the page is hidden with a save still being written', async () => {
    await openPage();
    cut();
    page.dispatchEvent(new Event('pagehide'));
    cut(0.7);
    page.dispatchEvent(new Event('pagehide'));
    await wait(50);
    expect(rescued()).toEqual([record, undefined, undefined, undefined]);
    expect(stored('current')).toEqual({ doc: s().history.doc, redo: [] });
  });

  it('is copied when the read failed first and answers later', async () => {
    const answers = readFails();
    await openPage();
    cut();
    await wait(AUTOSAVE_MS + 50);
    expect(stored('current')).toEqual(record);
    answers();
    await wait(LONG_MS);
    expect(rescued()).toEqual([record, undefined, undefined, undefined]);
    expect(stored('current')).toEqual(mine);
  });
});

describe('a read that fails', () => {
  beforeEach(() => {
    db.stores.work.set('current', saved);
  });

  it('has nothing written over what may be there, however long it lasts', async () => {
    readFails();
    await openPage();
    expect(s().restored).toBe(true);
    for (const x of [0.2, 0.5, 0.7]) {
      cut(x);
      await wait(LONG_MS);
    }
    page.dispatchEvent(new Event('pagehide'));
    await wait(50);
    expect(stored('current')).toEqual(saved);
    expect(shelf()).toEqual([]);
  });

  it('and answers later without another cut: the paper is among the saved ones, then the new one is saved', async () => {
    const answers = readFails();
    await openPage();
    cut();
    await wait(AUTOSAVE_MS + 50);
    answers();
    await wait(LONG_MS);
    expect(shelf()).toMatchObject([{ ...saved, folded: true }]);
    expect(s().shelf?.map((flake) => flake.id)).toEqual([documentId(saved.doc)]);
    expect(s().history.doc).toEqual(mine.doc);
    expect(stored('current')).toEqual(mine);
    expect(rescued()[0]).toBeUndefined();
  });

  it('and answers with the paper that is on the table by now: no second one is put away', async () => {
    const answers = readFails();
    await openPage();
    answers();
    useStore.setState({ history: historyFromDocument(saved.doc, saved.redo) });
    await wait(LONG_MS);
    expect(shelf()).toEqual([]);
    expect(stored('current')).toEqual(saved);
  });

  it('and answers as the page is hidden', async () => {
    const answers = readFails();
    await openPage();
    cut();
    answers();
    page.dispatchEvent(new Event('pagehide'));
    await wait(50);
    expect(shelf()).toMatchObject([saved]);
    expect(stored('current')).toEqual(mine);
  });

  it('keeps the paper in place while it cannot be put among the saved ones', async () => {
    const answers = readFails();
    await openPage();
    answers();
    db.refuses = (kind, store) => kind === 'put' && store === 'flakes';
    cut();
    await wait(LONG_MS);
    expect(stored('current')).toEqual(saved);
    db.refuses = () => false;
    cut(0.7);
    await wait(AUTOSAVE_MS + 50);
    expect(shelf()).toMatchObject([saved]);
    expect(stored('current')).toEqual({ doc: s().history.doc, redo: [] });
  });

  it('is not saved over by a sheet with nothing on it: the next visit has the paper back', async () => {
    const answers = readFails();
    await openPage();
    answers();
    s().startNew(8);
    await wait(LONG_MS);
    expect(stored('current')).toEqual(saved);
    await openPage();
    expect(s().history.doc).toEqual(saved.doc);
  });

  it('is not saved over by the sheet Make your own brings', async () => {
    const answers = readFails();
    await openPage();
    answers();
    const gift = historyFromDocument(cutAt(0.5));
    useStore.setState({ history: gift, origin: 'shared', mode: 'present', own: null });
    s().makeYourOwn();
    s().foldedBack();
    expect(s().origin).toBe('work');
    await wait(LONG_MS);
    expect(stored('current')).toEqual(saved);
  });

  it('and finds that nothing was saved: the cut is saved', async () => {
    db.stores.work.clear();
    const answers = readFails();
    await openPage();
    cut();
    await wait(AUTOSAVE_MS + 50);
    expect(stored('current')).toBeUndefined();
    answers();
    await wait(LONG_MS);
    expect(stored('current')).toEqual(mine);
  });
});

/** True while the record is somewhere a visit, or a later release, can find it. */
const isKept = (record: object): boolean =>
  [stored('current'), ...rescued(), ...shelf().map(({ doc, redo }) => ({ doc, redo }))].some(
    (value) => JSON.stringify(value) === JSON.stringify(record),
  );

describe('the page closed at any moment', () => {
  it.each([
    ['fails its check', strange, false],
    ['cannot be replayed', broken, false],
    ['was not read at first', saved, true],
  ])('loses no saved work that %s', async (_, record, failsFirst) => {
    let steps = Infinity;
    for (let at = 0; at <= steps; at++) {
      db.stores.work = new Map([['current', record]]);
      db.stores.flakes = new Map();
      const answers = failsFirst ? readFails() : () => {};
      await openPage();
      answers();
      const start = db.steps;
      db.closesAt = start + at;
      cut();
      await wait(LONG_MS);
      expect(isKept(record), `closed at step ${at}`).toBe(true);
      // The new paper is in place whole, or the old one still is.
      expect([record, mine]).toContainEqual(stored('current'));
      if (db.steps < db.closesAt) {
        steps = at;
        expect(stored('current')).toEqual(mine);
      }
    }
    expect(steps).toBeGreaterThan(3);
  });
});
