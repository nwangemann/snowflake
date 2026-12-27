import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CutSource, FlakeDocument } from '../core/document.ts';
import { commit, newHistory } from '../core/history.ts';
import { AUTOSAVE_MS, NOT_KEPT } from './constants.ts';
import { memoryDb, memoryLocks, memoryStorage, type MemoryDb } from './db.fixtures.ts';

// What is said when nothing keeps what the visitor made, and that it is said only then.

/** Longer than every wait between two tries. */
const LONG_MS = 60_000;
/** The visitor is to know by then. */
const TOLD_MS = AUTOSAVE_MS + NOT_KEPT.everyMs * (NOT_KEPT.looks + 1);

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
const paperOf = (...xs: number[]): FlakeDocument =>
  xs.reduce((h, x) => commit(h, snip(x)), newHistory(6)).doc;

let app: typeof import('./store.ts');
let db: MemoryDb;
let close: () => void;
/** What localStorage holds; it takes nothing while `noNotes`. */
let local: Map<string, string>;
let noNotes: boolean;

const s = () => app.useStore.getState();
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const cut = (x = 0.2) => s().commitCut(snip(x));
const news = () => s().saveNews?.what ?? null;
const table = () => (db.stores.work.get('current') as { doc: FlakeDocument } | undefined)?.doc;
const shelf = () => [...db.stores.flakes.values()] as { doc: FlakeDocument }[];

async function openPage(): Promise<void> {
  close();
  db.reopen();
  vi.stubGlobal('navigator', memoryLocks().tab().navigator);
  vi.resetModules();
  app = await import('./store.ts');
  close = app.connectAutosave();
  await wait(50);
}

beforeEach(() => {
  vi.useFakeTimers();
  db = memoryDb();
  local = new Map();
  noNotes = true;
  close = () => {};
  vi.stubGlobal('indexedDB', db.indexedDB);
  vi.stubGlobal('BroadcastChannel', undefined);
  const kept = memoryStorage(local);
  vi.stubGlobal(
    'localStorage',
    new Proxy(kept, {
      get: (target, key) =>
        key === 'setItem' && noNotes
          ? () => {
              throw new Error('full');
            }
          : Reflect.get(target, key),
    }),
  );
  vi.stubGlobal(
    'window',
    Object.assign(new EventTarget(), {
      location: { hash: '', pathname: '/', search: '' },
      history: {},
    }),
  );
});

afterEach(async () => {
  await wait(LONG_MS);
  close();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const isCurrent = (store: string, key: string) => store === 'work' && key === 'current';
/** Every way in which the paper on the table is not written. */
const faults: [string, (memory: MemoryDb) => void][] = [
  ['storage refuses everything', (memory) => (memory.refuses = () => true)],
  ['storage is full', (memory) => (memory.refuses = (kind) => kind === 'put')],
  [
    'the read fails',
    (memory) => (memory.refuses = (kind, store, key) => kind === 'get' && isCurrent(store, key)),
  ],
  ['the read never answers', (memory) => (memory.indexedDB.open = () => new EventTarget())],
  [
    'there is no room for one more copy of unreadable work',
    (memory) =>
      ['current', 'rescue', 'rescue-2', 'rescue-3'].forEach((key) =>
        memory.stores.work.set(key, { doc: { version: 7 } }),
      ),
  ],
  [
    'storage refuses the copy',
    (memory) => {
      memory.stores.work.set('current', { doc: { version: 7 } });
      memory.refuses = (kind, _, key) => kind === 'put' && key.startsWith('rescue');
    },
  ],
];

describe.each(faults)('when %s', (_, fault) => {
  it('and the note is refused too, it is said once', async () => {
    fault(db);
    await openPage();
    await wait(LONG_MS);
    expect(news()).toBe(null);
    if (!s().ready) await wait(LONG_MS);
    cut();
    await wait(TOLD_MS);
    expect(news()).toBe('paper');
    s().sawSaveNews();
    s().clearSaveNews();
    cut(0.5);
    await wait(LONG_MS);
    expect(news()).toBe(null);
  });

  it('nothing is said while the note holds the paper, and the next visit has it', async () => {
    noNotes = false;
    const answers = db.indexedDB.open;
    fault(db);
    await openPage();
    await wait(LONG_MS);
    cut();
    await wait(LONG_MS);
    expect(news()).toBe(null);
    const { doc } = s().history;
    // A database that hangs does so until the page is loaded again.
    db.indexedDB.open = answers;
    await openPage();
    await wait(LONG_MS);
    expect(s().history.doc).toEqual(doc);
    expect(news()).toBe(null);
  });
});

describe('saving that works again', () => {
  beforeEach(async () => {
    await openPage();
    db.refuses = (kind) => kind === 'put';
    cut();
    await wait(TOLD_MS);
  });

  it('is said to a visitor who was told that it did not', async () => {
    s().sawSaveNews();
    s().clearSaveNews();
    db.refuses = () => false;
    await wait(LONG_MS);
    expect(news()).toBe('again');
    expect(table()).toEqual(s().history.doc);
    expect(s().notKept).toBe(false);
  });

  it('is not said to one who was not', async () => {
    db.refuses = () => false;
    await wait(LONG_MS);
    expect(news()).toBe(null);
    expect(table()).toEqual(s().history.doc);
  });
});

it('says nothing when one save is refused and the next is not', async () => {
  await openPage();
  db.refuses = (kind) => kind === 'put';
  cut();
  await wait(AUTOSAVE_MS + 500);
  db.refuses = () => false;
  await wait(LONG_MS);
  expect(news()).toBe(null);
  expect(table()).toEqual(s().history.doc);
});

it('says nothing when there is nothing to lose', async () => {
  db.refuses = () => true;
  await openPage();
  s().startNew(8);
  await wait(LONG_MS);
  expect(news()).toBe(null);
});

describe('a paper that storage will not put away', () => {
  const paper = paperOf(0.3);
  beforeEach(async () => {
    db.stores.work.set('current', { doc: paper, redo: [] });
    await openPage();
    db.refuses = (kind, store) => kind === 'put' && store === 'flakes';
    s().startNew(6);
  });

  it('keeps its place as the saved work, and the visitor is told', async () => {
    cut(0.6);
    await wait(LONG_MS);
    expect(table()).toEqual(paper);
    expect(news()).toBe('paper');
  });

  it('is put away and the new one saved, once storage takes it', async () => {
    cut(0.6);
    await wait(AUTOSAVE_MS + 100);
    expect(table()).toEqual(paper);
    db.refuses = () => false;
    await wait(LONG_MS);
    expect(shelf()).toMatchObject([{ doc: paper, folded: true }]);
    expect(table()).toEqual(s().history.doc);
    expect(s().shelf).toMatchObject([{ doc: paper }]);
  });

  it('is saved as the work, and nowhere else, when it is brought back and cut further', async () => {
    await wait(LONG_MS);
    s().undoNew();
    cut(0.7);
    await wait(LONG_MS);
    expect(table()).toEqual(s().history.doc);
    db.refuses = () => false;
    await wait(LONG_MS);
    expect(shelf()).toEqual([]);
  });
});

it('a deleted paper whose Undo storage refused is back once storage takes it', async () => {
  await openPage();
  cut();
  const paper = s().history.doc;
  s().startNew(6);
  await wait(LONG_MS);
  await s().deleteFolded(s().shelf![0]!.id);
  db.refuses = (kind) => kind === 'put';
  await s().undoDelete();
  s().dismissDelete();
  expect(shelf()).toEqual([]);
  db.refuses = () => false;
  cut(0.5);
  await wait(LONG_MS);
  expect(shelf()).toMatchObject([{ doc: paper, folded: true }]);
});

/** The next save of the work has just been asked for as a new sheet is taken. */
const newSheetAsItIsSaved = () => {
  let taken = false;
  db.refuses = (kind, store, key) => {
    if (kind === 'put' && isCurrent(store, key) && !taken) {
      taken = true;
      s().startNew(6);
    }
    return kind === 'put' && store === 'flakes';
  };
};

describe('a paper that leaves the table while its own save is under way', () => {
  it('is not let go of when storage refuses it among the saved ones', async () => {
    await openPage();
    cut(0.3);
    const paper = s().history.doc;
    newSheetAsItIsSaved();
    await wait(AUTOSAVE_MS + 20);
    expect([table(), shelf()]).toEqual([paper, []]);
    db.refuses = () => false;
    cut(0.6);
    await wait(LONG_MS);
    expect(shelf()).toMatchObject([{ doc: paper, folded: true }]);
    expect(table()).toEqual(paperOf(0.6));
  });

  it('stays the work while storage goes on refusing it', async () => {
    await openPage();
    cut(0.3);
    const paper = s().history.doc;
    newSheetAsItIsSaved();
    await wait(AUTOSAVE_MS + 20);
    cut(0.6);
    await wait(LONG_MS);
    expect(table()).toEqual(paper);
    expect(news()).toBe('paper');
  });
});

it('one paper put away twice, with different undone cuts, waits with both', async () => {
  await openPage();
  db.refuses = (kind) => kind === 'put';
  for (const x of [0.5, 0.7]) {
    cut(0.3);
    cut(x);
    s().undo();
    s().startNew(6);
  }
  await wait(200);
  db.refuses = () => false;
  cut(0.6);
  await wait(LONG_MS);
  const back = (shelf() as { doc: FlakeDocument; redo: CutSource[] }[]).map(({ doc, redo }) =>
    JSON.stringify([...doc.cuts, ...redo.toReversed()]),
  );
  for (const x of [0.5, 0.7]) expect(back).toContain(JSON.stringify(paperOf(0.3, x).cuts));
});
