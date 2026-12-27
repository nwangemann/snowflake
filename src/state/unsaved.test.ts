import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CutSource, FlakeDocument } from '../core/document.ts';
import { commit, newHistory } from '../core/history.ts';
import { documentId } from '../core/naming.ts';
import { AUTOSAVE_MS, RELOAD_MS, START_WAIT_MS } from './constants.ts';
import {
  memoryChannels,
  memoryDb,
  memoryLocks,
  memoryStorage,
  type MemoryDb,
} from './db.fixtures.ts';
import type { ShelfFlake } from './db.ts';

// A page that goes away before the database has its last change. In these tests the page is closed
// at every step the database takes after that, the first of them being none at all.

const LONG_MS = 60_000;
/** More steps than any save takes. */
const STEPS = 14;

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

const saved = { doc: paperOf(0.3), redo: [] as CutSource[] };
const folded = (doc: FlakeDocument): ShelfFlake => ({
  id: id(doc),
  doc,
  name: '',
  number: 0,
  createdAt: 5,
  thumb: null,
  folded: true,
  redo: [],
});
/** A folded paper among the saved ones. */
const other = folded(paperOf(0.5));

let db: MemoryDb;
let locks: ReturnType<typeof memoryLocks>;
let local: Map<string, string>;
let page: EventTarget;
let app: typeof import('./store.ts');
let close: () => void;
let crash: () => void;

const s = () => app.useStore.getState();
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const cut = (x: number) => s().commitCut(snip(x));
const current = () => db.stores.work.get('current') as typeof saved | undefined;
const records = () => [...db.stores.flakes.values()] as ShelfFlake[];
const notes = () => [...local.keys()].filter((key) => key.startsWith('snowflake.unsaved.'));
const ids = (...docs: FlakeDocument[]) => docs.map(id).toSorted();
const menu = async () => {
  await s().refreshShelf();
  return (s().shelf ?? []).map((flake) => flake.id).toSorted();
};

/** Loads a page on what is stored. The one before is left as it is, unless it was closed. */
async function load(hash = ''): Promise<void> {
  page = new EventTarget();
  const tab = locks.tab();
  ({ crash } = tab);
  vi.stubGlobal('navigator', tab.navigator);
  vi.stubGlobal(
    'window',
    Object.assign(page, {
      location: { hash, pathname: '/', search: '' },
      history: { replaceState: () => {} },
    }),
  );
  vi.resetModules();
  app = await import('./store.ts');
  close = app.connectAutosave();
}
async function open(): Promise<void> {
  await load();
  await wait(50);
}

/** The page goes, and `steps` more steps of its database are taken. */
async function leave(steps: number, event = 'pagehide'): Promise<void> {
  page.dispatchEvent(new Event(event));
  db.closesAt = db.steps + steps;
  await wait(100);
  close();
  crash();
  db.reopen();
}

beforeEach(() => {
  vi.useFakeTimers();
  db = memoryDb();
  locks = memoryLocks();
  local = new Map();
  close = () => {};
  crash = () => {};
  vi.stubGlobal('indexedDB', db.indexedDB);
  vi.stubGlobal('localStorage', memoryStorage(local));
  vi.stubGlobal('document', { visibilityState: 'hidden' });
  vi.stubGlobal('BroadcastChannel', memoryChannels());
});

afterEach(async () => {
  await wait(LONG_MS);
  close();
  crash();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

interface Order {
  /** What the visitor does. */
  act: () => void | Promise<void>;
  table: { doc: FlakeDocument; redo?: CutSource[] };
  menu?: FlakeDocument[];
}

const sheet = newHistory(6).doc;
const orders: Record<string, Order> = {
  'a cut': { act: () => cut(0.7), table: { doc: paperOf(0.3, 0.7) }, menu: [other.doc] },
  'a cut, its save begun, and another cut': {
    act: async () => {
      cut(0.7);
      await wait(AUTOSAVE_MS);
      cut(0.6);
    },
    table: { doc: paperOf(0.3, 0.7, 0.6) },
    menu: [other.doc],
  },
  'a cut that is saved, and undone': {
    act: async () => {
      cut(0.7);
      await wait(LONG_MS);
      s().undo();
    },
    table: { doc: saved.doc, redo: paperOf(0.7).cuts },
    menu: [other.doc],
  },
  'a new sheet': {
    act: () => s().startNew(8),
    table: { doc: newHistory(8).doc },
    menu: [other.doc, saved.doc],
  },
  'a cut, and a new sheet': {
    act: () => {
      cut(0.7);
      s().startNew(6);
    },
    table: { doc: sheet },
    menu: [other.doc, paperOf(0.3, 0.7)],
  },
  'a new sheet with a cut': {
    act: () => {
      s().startNew(6);
      cut(0.6);
    },
    table: { doc: paperOf(0.6) },
    menu: [other.doc, saved.doc],
  },
  'a new sheet, taken back': {
    act: () => {
      s().startNew(6);
      s().undoNew();
    },
    table: { doc: saved.doc },
    menu: [other.doc],
  },
  'a folded paper taken up': {
    act: () => s().openFlake(other.id),
    table: { doc: other.doc },
    menu: [saved.doc],
  },
  'a folded paper taken up and cut': {
    act: async () => {
      await s().openFlake(other.id);
      cut(0.7);
    },
    table: { doc: paperOf(0.5, 0.7) },
    menu: [saved.doc],
  },
  'a paper put away by a new sheet, and deleted': {
    act: async () => {
      s().startNew(8);
      await s().deleteFolded(id(saved.doc));
    },
    table: { doc: newHistory(8).doc },
    menu: [other.doc],
  },
  'a deleted paper brought back': {
    act: async () => {
      await s().deleteFolded(other.id);
      void s().undoDelete();
    },
    table: { doc: saved.doc },
    menu: [other.doc],
  },
  nothing: { act: () => {}, table: { doc: saved.doc }, menu: [other.doc] },
};

describe.each(Object.entries(orders))('left straight after %s', (_, order) => {
  it.each(['pagehide', 'visibilitychange'])('is all there (%s)', async (event) => {
    for (let steps = 0; steps <= STEPS; steps++) {
      db = memoryDb();
      locks = memoryLocks();
      local.clear();
      vi.stubGlobal('indexedDB', db.indexedDB);
      db.stores.work.set('current', saved);
      db.stores.flakes.set(other.id, other);
      await open();
      await order.act();
      await leave(steps, event);
      const said = `after ${steps} steps`;
      await open();
      expect(s().history.doc, said).toEqual(order.table.doc);
      expect(s().history.redo, said).toEqual(order.table.redo ?? []);
      await wait(LONG_MS);
      expect(await menu(), said).toEqual(ids(...(order.menu ?? [])));
      expect(current()?.doc, said).toEqual(order.table.doc);
      expect(
        records()
          .map((flake) => flake.id)
          .toSorted(),
        said,
      ).toEqual(await menu());
      expect(notes(), said).toEqual([]);
      close();
      crash();
    }
  });
});

describe('a note', () => {
  beforeEach(() => {
    db.stores.work.set('current', saved);
  });

  it('is not left by a page that has nothing to save, nor once the save is made', async () => {
    await open();
    page.dispatchEvent(new Event('pagehide'));
    expect(notes()).toEqual([]);
    cut(0.7);
    page.dispatchEvent(new Event('visibilitychange'));
    expect(notes()).toHaveLength(1);
    await wait(100);
    expect(notes()).toEqual([]);
    expect(current()?.doc).toEqual(paperOf(0.3, 0.7));
  });

  it('lasts over pages that go before they have saved it', async () => {
    await open();
    cut(0.7);
    await leave(0);
    for (const x of [0.6, 0.5]) {
      await open();
      cut(x);
      await leave(0);
      expect(notes()).toHaveLength(1);
    }
    await open();
    await leave(0);
    await open();
    await wait(LONG_MS);
    expect(current()?.doc).toEqual(paperOf(0.3, 0.7, 0.6, 0.5));
    expect(records()).toEqual([]);
  });

  it('of a paper that has been cut further since is let go', async () => {
    await open();
    cut(0.7);
    await leave(0);
    db.stores.work.set('current', { doc: paperOf(0.3, 0.7, 0.6), redo: [] });
    await open();
    await wait(LONG_MS);
    expect(s().history.doc).toEqual(paperOf(0.3, 0.7, 0.6));
    expect([records(), notes()]).toEqual([[], []]);
  });

  it('goes among the saved ones when another paper has been saved since', async () => {
    await open();
    cut(0.7);
    await leave(0);
    db.stores.work.set('current', { doc: paperOf(0.6), redo: [] });
    await open();
    await wait(LONG_MS);
    expect(s().history.doc).toEqual(paperOf(0.6));
    expect(current()?.doc).toEqual(paperOf(0.6));
    expect(await menu()).toEqual(ids(paperOf(0.3, 0.7)));
    expect(notes()).toEqual([]);
  });

  it('stays while storage refuses what is in it', async () => {
    await open();
    cut(0.7);
    s().startNew(6);
    cut(0.6);
    await leave(0);
    db.refuses = (kind) => kind === 'put';
    await open();
    await wait(LONG_MS);
    expect(s().history.doc).toEqual(paperOf(0.6));
    await leave(0);
    db.refuses = () => false;
    await open();
    await wait(LONG_MS);
    expect(current()?.doc).toEqual(paperOf(0.6));
    expect(await menu()).toEqual(ids(paperOf(0.3, 0.7)));
    expect(notes()).toEqual([]);
  });

  it('that cannot be read is left alone', async () => {
    local.set('snowflake.unsaved.x', '{"tab":"x","at":1,"table":{"doc":{"version":9}},"aside":[]}');
    await open();
    await wait(LONG_MS);
    expect(notes()).toEqual(['snowflake.unsaved.x']);
    expect(s().history.doc).toEqual(saved.doc);
  });

  it('of work that could not be read has that work copied before it is saved over', async () => {
    db.stores.work.set('current', { doc: { version: 7 }, redo: [] });
    await open();
    cut(0.7);
    await leave(0);
    await open();
    expect(s().history.doc).toEqual(paperOf(0.7));
    await wait(LONG_MS);
    expect(db.stores.work.get('rescue')).toEqual({ doc: { version: 7 }, redo: [] });
    expect(current()?.doc).toEqual(paperOf(0.7));
  });

  it('of a page that could not read the work leaves the work on the table', async () => {
    db.refuses = (kind, store) => kind === 'get' && store === 'work';
    await open();
    cut(0.7);
    await leave(0);
    db.refuses = () => false;
    await open();
    await wait(LONG_MS);
    expect(s().history.doc).toEqual(saved.doc);
    expect(await menu()).toEqual(ids(paperOf(0.7)));
  });

  it('does not go over work that was read well when a second read of it fails', async () => {
    db.refuses = (kind, store) => kind === 'get' && store === 'work';
    await open();
    cut(0.7);
    await leave(0);
    // The page before is still there, so this one reads the work again as it gets the lock.
    db.refuses = (_, store) => store === 'flakes';
    await open();
    const before = { close, crash };
    await open();
    expect(s().history.doc).toEqual(saved.doc);
    db.refuses = (_, store) => store === 'flakes' || store === 'work';
    before.close();
    before.crash();
    await wait(50);
    expect(s().history.doc).toEqual(saved.doc);
    db.refuses = () => false;
    cut(0.6);
    await wait(LONG_MS);
    expect(current()?.doc).toEqual(paperOf(0.3, 0.6));
    expect(await menu()).toEqual(ids(paperOf(0.7)));
    expect(notes()).toEqual([]);
  });

  it('shows on the table when the work cannot be read, and is saved once it can', async () => {
    await open();
    cut(0.7);
    await leave(0);
    db.refuses = (kind, store) => kind === 'get' && store === 'work';
    await open();
    expect(s().history.doc).toEqual(paperOf(0.3, 0.7));
    db.refuses = () => false;
    await wait(LONG_MS);
    expect(current()?.doc).toEqual(paperOf(0.3, 0.7));
    expect([records(), notes()]).toEqual([[], []]);
  });

  it('waits while a shared flake is on show, and is saved after Make your own', async () => {
    await open();
    cut(0.7);
    await leave(0);
    const { encode } = await import('../core/codec.ts');
    const link = await encode(paperOf(0.45));
    await load(`#f=${link}`);
    await vi.waitFor(() => expect(s().restored).toBe(true));
    expect(s().origin).toBe('shared');
    await wait(LONG_MS);
    expect(current()).toEqual(saved);
    expect(notes()).toHaveLength(1);
    app.useStore.setState({ mode: 'present' });
    s().makeYourOwn();
    s().foldedBack();
    expect(s().history.doc).toEqual(paperOf(0.3, 0.7));
    await wait(LONG_MS);
    expect(current()?.doc).toEqual(paperOf(0.3, 0.7));
    expect(notes()).toEqual([]);
  });

  it('of the tab that saves is taken in by the one in line before it saves', async () => {
    await open();
    const first = { page, close, crash };
    await open();
    cut(0.6);
    await wait(LONG_MS);
    const second = { s, close, crash };
    // The first tab's note, and nothing else of what it did.
    local.set(
      'snowflake.unsaved.first',
      JSON.stringify({
        tab: 'first',
        at: 1,
        table: {
          doc: paperOf(0.3, 0.7),
          redo: [],
          saves: true,
          bases: [id(saved.doc)],
          over: false,
          from: [],
        },
        aside: [],
      }),
    );
    first.close();
    first.crash();
    await wait(LONG_MS);
    expect(second.s().history.doc).toEqual(paperOf(0.3, 0.6));
    expect(current()?.doc).toEqual(paperOf(0.3, 0.6));
    expect(await menu()).toEqual(ids(paperOf(0.3, 0.7)));
    expect(notes()).toEqual([]);
  });

  it.each([0, 1, 2, 4, 6, 8])(
    'left as the next page is opening already is taken in there (%s steps later)',
    async (steps) => {
      await open();
      cut(0.7);
      const first = { page, close, crash };
      await load();
      const stopAt = db.steps + steps;
      while (db.steps < stopAt) await wait(0);
      first.page.dispatchEvent(new Event('pagehide'));
      first.close();
      first.crash();
      await wait(1000);
      expect(s().history.doc).toEqual(paperOf(0.3, 0.7));
      await wait(LONG_MS);
      expect(current()?.doc).toEqual(paperOf(0.3, 0.7));
      expect([records(), notes()]).toEqual([[], []]);
    },
  );

  it('of a page that is still there never costs the paper it went over', async () => {
    db.stores.flakes.set(other.id, other);
    await open();
    await s().openFlake(other.id);
    const { useStore } = app;
    const first = { s: () => useStore.getState(), close, crash };
    // This tab opens with the paper just taken up; the first then goes back to the one it left.
    await open();
    expect(s().history.doc).toEqual(other.doc);
    first.s().undoNew();
    expect(first.s().history.doc).toEqual(saved.doc);
    await wait(LONG_MS);
    first.close();
    first.crash();
    await wait(LONG_MS);
    expect(current()?.doc).toEqual(other.doc);
    expect(await menu()).toContain(id(saved.doc));
  });

  it('is not taken away when its page has written another since', async () => {
    const { forgetFound, leaveNote, readNotes } = await import('./unsaved.ts');
    const note = { tab: 'first', at: 1, table: null, aside: [] };
    leaveNote(note);
    const [found] = readNotes([]);
    leaveNote({ ...note, aside: [other] });
    forgetFound(found!);
    expect(notes()).toHaveLength(1);
    forgetFound(readNotes([])[0]!);
    expect(notes()).toEqual([]);
  });

  it('of a tab in line goes among the saved ones, not on the table', async () => {
    await open();
    const first = { close, crash };
    await open();
    await wait(LONG_MS);
    cut(0.6);
    await leave(0);
    first.close();
    first.crash();
    await open();
    await wait(LONG_MS + RELOAD_MS);
    expect(s().history.doc).toEqual(saved.doc);
    expect(await menu()).toEqual(ids(paperOf(0.3, 0.6)));
  });
});

/** The database opens only once this is called. */
function slowDatabase(): () => void {
  let answers = false;
  const waiting: (() => void)[] = [];
  const slowly = () => {
    const request = new EventTarget() as EventTarget & { result: unknown };
    const start = () => {
      const real = db.indexedDB.open() as typeof request;
      real.addEventListener('success', () => {
        request.result = real.result;
        request.dispatchEvent(new Event('success'));
      });
    };
    if (answers) start();
    else waiting.push(start);
    return request;
  };
  vi.stubGlobal('indexedDB', { open: slowly });
  return () => {
    answers = true;
    for (const start of waiting) start();
  };
}

describe('while the page starts', () => {
  it('nothing is cut, started or unfolded before the saved work is back', async () => {
    db.stores.work.set('current', saved);
    const answer = slowDatabase();
    await load();
    await wait(START_WAIT_MS - 500);
    cut(0.7);
    s().startNew(8);
    s().unfold();
    expect(s()).toMatchObject({ mode: 'cutting', ready: false, history: app.BLANK });
    answer();
    await wait(50);
    expect(s().ready).toBe(true);
    expect(s().history.doc).toEqual(saved.doc);
    cut(0.7);
    await wait(LONG_MS);
    expect(current()?.doc).toEqual(paperOf(0.3, 0.7));
    expect(records()).toEqual([]);
  });

  it('a first cut is saved when nothing was there', async () => {
    const answer = slowDatabase();
    await load();
    await wait(START_WAIT_MS + 100);
    cut(0.7);
    await wait(1000);
    answer();
    await wait(LONG_MS);
    expect(current()?.doc).toEqual(paperOf(0.7));
    expect(s().discarded).toBeNull();
  });

  it('work that comes late takes a sheet nobody has touched', async () => {
    db.stores.work.set('current', saved);
    const answer = slowDatabase();
    await load();
    await wait(START_WAIT_MS * 2);
    expect(s().ready).toBe(true);
    answer();
    await wait(50);
    expect(s().history.doc).toEqual(saved.doc);
    await wait(LONG_MS);
    expect([current(), records()]).toEqual([saved, []]);
  });

  it('work that comes late is put away when the sheet was cut, and can be had back', async () => {
    db.stores.work.set('current', saved);
    const answer = slowDatabase();
    await load();
    await wait(START_WAIT_MS + 100);
    cut(0.7);
    await wait(1000);
    answer();
    await wait(1000);
    expect(s().history.doc).toEqual(paperOf(0.7));
    expect(current()?.doc).toEqual(paperOf(0.7));
    expect(await menu()).toEqual(ids(saved.doc));
    expect(s().discarded).toMatchObject({ by: 'late', before: { doc: saved.doc } });
    // The toast's Undo changes the two over.
    s().undoNew();
    await wait(LONG_MS);
    expect(current()?.doc).toEqual(saved.doc);
    expect(await menu()).toEqual(ids(paperOf(0.7)));
  });

  it('the Undo button is for the last cut, not for the paper that was put away', async () => {
    db.stores.work.set('current', saved);
    const answer = slowDatabase();
    await load();
    await wait(START_WAIT_MS + 100);
    cut(0.7);
    answer();
    await wait(1000);
    s().undo();
    expect(s().history.doc).toEqual(sheet);
    await wait(LONG_MS);
    expect(await menu()).toEqual(ids(saved.doc));
  });

  it('loses neither paper whenever the page goes, with late work and a sheet cut meanwhile', async () => {
    for (let steps = 0; steps <= 30; steps++) {
      db = memoryDb();
      locks = memoryLocks();
      local.clear();
      db.stores.work.set('current', saved);
      const answer = slowDatabase();
      await load();
      await wait(START_WAIT_MS + 100);
      cut(0.7);
      await wait(1000);
      db.closesAt = steps;
      answer();
      await wait(1000);
      page.dispatchEvent(new Event('pagehide'));
      await wait(50);
      close();
      crash();
      db.reopen();
      vi.stubGlobal('indexedDB', db.indexedDB);
      await open();
      await wait(LONG_MS);
      const all = [...(await menu()), id(s().history.doc)].toSorted();
      expect(all, `after ${steps} steps`).toEqual(ids(saved.doc, paperOf(0.7)));
      close();
      crash();
    }
  });

  it('work whose read failed takes the sheet when it is read at last', async () => {
    db.stores.work.set('current', saved);
    db.refuses = (kind, store) => kind === 'get' && store === 'work';
    await open();
    expect(s()).toMatchObject({ ready: true, history: app.BLANK });
    db.refuses = () => false;
    await wait(LONG_MS);
    expect(s().history.doc).toEqual(saved.doc);
    expect([current(), records()]).toEqual([saved, []]);
  });
});

it('a deleted paper brought back while its paper is on the table is there only', async () => {
  db.stores.flakes.set(other.id, other);
  await open();
  await s().openFlake(other.id);
  s().startNew(6);
  await s().deleteFolded(other.id);
  s().undoNew();
  await s().undoDelete();
  expect(s().history.doc).toEqual(other.doc);
  expect(s().shelf).toEqual([]);
  await wait(LONG_MS);
  expect(await menu()).toEqual([]);
  expect(current()?.doc).toEqual(other.doc);
});

const full = () => {
  throw new Error('full');
};

const leaveNote = (doc: FlakeDocument, more: object = {}, aside: ShelfFlake[] = []) => {
  const table = { doc, redo: [], saves: true, over: false, from: [], gone: [], bases: [] };
  const note = { tab: 'x', at: 9, table: { ...table, ...more }, aside };
  local.set('snowflake.unsaved.x', JSON.stringify(note));
};

describe('the note of a page that has gone', () => {
  it('goes over no saved work that nothing else holds', async () => {
    db.stores.work.set('current', saved);
    leaveNote(paperOf(0.6), { bases: [id(saved.doc)] });
    await open();
    await wait(LONG_MS);
    expect(current()?.doc).toEqual(paperOf(0.6));
    expect(await menu()).toEqual(ids(saved.doc));
  });

  it('nor does one that comes to a page that was waiting for it', async () => {
    db.stores.work.set('current', saved);
    await open();
    const first = { close, crash };
    await open();
    db.stores.work.set('current', { doc: paperOf(0.6), redo: [] });
    leaveNote(paperOf(0.7), { bases: [id(paperOf(0.6))] });
    first.close();
    first.crash();
    await wait(LONG_MS);
    expect(current()?.doc).toEqual(paperOf(0.7));
    expect(await menu()).toEqual(ids(paperOf(0.6)));
  });

  it('is on the table, but not over that work, while storage will not put it away', async () => {
    db.stores.work.set('current', saved);
    leaveNote(paperOf(0.6), { bases: [id(saved.doc)] });
    db.refuses = (kind, store) => kind === 'put' && store === 'flakes';
    await open();
    await wait(LONG_MS);
    expect(s().history.doc).toEqual(paperOf(0.6));
    expect(current()?.doc).toEqual(saved.doc);
  });

  it('stays while neither the database nor another note takes what it put aside', async () => {
    db.stores.work.set('current', saved);
    leaveNote(saved.doc, {}, [other]);
    const text = local.get('snowflake.unsaved.x');
    vi.stubGlobal(
      'localStorage',
      new Proxy(memoryStorage(local), {
        get: (target, key) => (key === 'setItem' ? full : Reflect.get(target, key)),
      }),
    );
    db.refuses = (kind, store) => kind === 'put' && store === 'flakes';
    await open();
    await wait(LONG_MS);
    cut(0.7);
    await wait(LONG_MS);
    expect(local.get('snowflake.unsaved.x')).toBe(text);
  });
});
