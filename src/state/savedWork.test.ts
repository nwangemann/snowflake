import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { toBase64url } from '../core/codec.ts';
import type { CutSource, FlakeDocument } from '../core/document.ts';
import { commit, historyFromDocument, newHistory } from '../core/history.ts';
import { documentId } from '../core/naming.ts';
import { AUTOSAVE_MS } from './constants.ts';
import { memoryDb, memoryLocks, type MemoryDb } from './db.fixtures.ts';

/** The page closed at each step in turn: about 1 s on a quiet machine, 4 to 5 on a very busy one. */
const VISITS_TIMEOUT_MS = 20_000;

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

/** The store's module as the page on show loaded it: every visit loads it afresh. */
let app: typeof import('./store.ts');
const s = () => app.useStore.getState();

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
/** Good work of a newer release: only its version is unknown here. */
const newer = { doc: { ...cutAt(0.3), version: 2 }, redo: cutAt(0.6).cuts };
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
  vi.stubGlobal('navigator', memoryLocks().tab().navigator);
  vi.resetModules();
  app = await import('./store.ts');
  close = app.connectAutosave();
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
  vi.stubGlobal('BroadcastChannel', undefined);
  vi.stubGlobal(
    'window',
    Object.assign(page, { location: { hash: '', pathname: '/', search: '' }, history: {} }),
  );
});

afterEach(async () => {
  await wait(LONG_MS);
  close();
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
  ['a newer release made', newer],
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

/** A link to an uncut sheet, of this version. */
const linkOf = (version: number) => `#f=r${toBase64url(Uint8Array.from([version, 6, 0]))}`;

describe('a page from before the release that made what is stored', () => {
  /** A saved snowflake of a newer release, the fifth of the visitor's. */
  const later = {
    id: 'later',
    doc: newer.doc,
    name: 'Later Flake',
    number: 7,
    createdAt: 9,
    thumb: null,
    ordinal: 5,
  };

  it('leaves the saved snowflakes it cannot read as they are, and their numbers', async () => {
    db.stores.work.set('current', newer);
    db.stores.work.set('highest', 5);
    db.stores.flakes.set(later.id, later);
    await openPage();
    expect(s().shelf).toEqual([]);
    cut();
    await wait(AUTOSAVE_MS + 50);
    await s().keepOnShelf(s().history.doc, null);
    s().startNew(8);
    await wait(LONG_MS);
    expect(s().shelf).toMatchObject([{ id: documentId(mine.doc), ordinal: 6 }]);
    expect(db.stores.flakes.get(later.id)).toEqual(later);
    expect(rescued()[0]).toEqual(newer);
  });

  it.each([
    ['its version', newer],
    ['a tool', { doc: { ...mine.doc, cuts: [{ tool: 'fold', keep: 0 }] }, redo: [] }],
    [
      'an undone stamp',
      { doc: mine.doc, redo: [{ tool: 'stamp', placement: { stamp: 'comet' }, keep: 0 }] },
    ],
    [
      'a decoration',
      {
        doc: { ...mine.doc, cuts: [{ tool: 'decor', spec: { style: 'aurora' }, keep: 0 }] },
        redo: [],
      },
    ],
  ])('says so of the saved paper when it does not know %s', async (_what, record) => {
    db.stores.work.set('current', record);
    await openPage();
    expect(s()).toMatchObject({ linkProblem: 'work', mode: 'cutting', origin: 'work' });
    expect(s().history.doc.cuts).toEqual([]);
    expect(stored('current')).toEqual(record);
  });

  it('says nothing of a saved paper that is only damaged', async () => {
    db.stores.work.set('current', { doc: { ...mine.doc, n: 7 }, redo: [] });
    await openPage();
    expect(s().linkProblem).toBeNull();
  });

  it('says so of a link, and leaves it in the address for the page to be loaded again', async () => {
    const replaceState = vi.fn();
    const location = { hash: linkOf(2), pathname: '/', search: '' };
    vi.stubGlobal('window', Object.assign(page, { location, history: { replaceState } }));
    db.stores.work.set('current', saved);
    await openPage();
    expect(s()).toMatchObject({ linkProblem: 'newer', mode: 'cutting', origin: 'work' });
    expect(s().history.doc).toEqual(saved.doc);
    page.dispatchEvent(new Event('hashchange'));
    await wait(50);
    expect(replaceState).not.toHaveBeenCalled();
    // the visitor's own work is saved as ever
    cut(0.8);
    await wait(AUTOSAVE_MS + 50);
    expect(stored('current')).toEqual({ doc: s().history.doc, redo: [] });
    // a damaged link leaves the address
    location.hash = linkOf(0);
    await openPage();
    expect(s().linkProblem).toBe('bad');
    expect(replaceState).toHaveBeenCalledTimes(1);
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
    app.useStore.setState({ history: historyFromDocument(saved.doc, saved.redo) });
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
    app.useStore.setState({ history: gift, origin: 'shared', mode: 'present', own: null });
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

/** A paper put away folded on an earlier visit, as it is stored. */
const folded = (paper: { doc: FlakeDocument; redo: CutSource[] }, createdAt = 5) => ({
  id: documentId(paper.doc),
  ...paper,
  name: '',
  number: 0,
  createdAt,
  thumb: null,
  folded: true,
});
/** The paper that is taken up from among the saved ones. */
const other = { doc: cutAt(0.45), redo: cutAt(0.7).cuts };
const otherId = documentId(other.doc);
const inMenu = (id: string) => s().shelf?.filter((flake) => flake.id === id).length;
/** Where storage holds this paper: `current`, and its records. */
const places = (paper: { doc: FlakeDocument }) =>
  [stored('current') as { doc?: FlakeDocument } | undefined, ...shelf()].filter(
    (value) => JSON.stringify(value?.doc) === JSON.stringify(paper.doc),
  ).length;

/** The ways a save to `current` is held, each with what lets it through again. */
const holds: [string, unknown, () => () => void][] = [
  ['a read that fails', saved, readFails],
  [
    'a copy that is refused',
    strange,
    () => {
      db.refuses = (kind, _store, key) => kind === 'put' && key.startsWith('rescue');
      return () => (db.refuses = () => false);
    },
  ],
  [
    'three copies there already',
    strange,
    () => {
      for (const key of ['rescue', 'rescue-2', 'rescue-3']) db.stores.work.set(key, 'x');
      return () => void db.stores.work.delete('rescue');
    },
  ],
];

describe.each(holds)('a folded paper taken up while the save is held by %s', (_, record, hold) => {
  let release: () => void;

  beforeEach(async () => {
    db.stores.work.set('current', record);
    db.stores.flakes.set(otherId, folded(other));
    release = hold();
    await openPage();
    await s().openFlake(otherId);
    expect(s().history.doc).toEqual(other.doc);
  });

  it('stays saved, is not in the menu meanwhile, and is there on the next visit', async () => {
    await wait(LONG_MS);
    expect(shelf()).toMatchObject([other]);
    expect(stored('current')).toEqual(record);
    expect(inMenu(otherId)).toBe(0);
    await s().refreshShelf();
    expect(inMenu(otherId)).toBe(0);
    release();
    await openPage();
    expect(inMenu(otherId)).toBe(1);
    await s().openFlake(otherId);
    expect(s().history.redo).toEqual(other.redo);
  });

  it('is saved as the paper once that can be, and only then leaves the saved ones', async () => {
    await wait(AUTOSAVE_MS + 50);
    expect(places(other)).toBe(1);
    release();
    await wait(LONG_MS);
    expect(stored('current')).toEqual(other);
    expect(places(other)).toBe(1);
    expect(isKept(record as object)).toBe(true);
  });

  it('is in the menu again after Undo, and still saved', async () => {
    s().commitCut(snip(0.2));
    s().undo();
    app.useStore.setState({ history: historyFromDocument(other.doc, other.redo) });
    s().startNew(8);
    s().commitCut(snip(0.25));
    const next = s().history.doc;
    await wait(LONG_MS);
    expect(inMenu(otherId)).toBe(1);
    await s().openFlake(otherId);
    await wait(LONG_MS);
    expect(inMenu(otherId)).toBe(0);
    expect(inMenu(documentId(next))).toBe(1);
    s().undoNew();
    await wait(LONG_MS);
    expect(s().history.doc).toEqual(next);
    expect(inMenu(otherId)).toBe(1);
    expect(inMenu(documentId(next))).toBe(0);
    expect(places(other)).toBe(1);
    expect(places({ doc: next })).toBe(1);
  });

  it('is still saved after New and its Undo', async () => {
    s().startNew(8);
    await wait(LONG_MS);
    expect(inMenu(otherId)).toBe(1);
    s().undoNew();
    await wait(LONG_MS);
    expect(s().history.doc).toEqual(other.doc);
    expect(inMenu(otherId)).toBe(0);
    expect(places(other)).toBe(1);
  });

  it('is still saved when it was cut further, and beside that paper once it is replaced', async () => {
    s().commitCut(snip(0.2));
    const further = s().history.doc;
    await wait(LONG_MS);
    expect(shelf()).toMatchObject([other]);
    s().startNew(8);
    await wait(LONG_MS);
    expect(places(other)).toBe(1);
    expect(places({ doc: further })).toBe(1);
    expect(inMenu(otherId)).toBe(1);
  });

  it('is still saved, with its undone cuts, when it is unfolded', async () => {
    await s().keepOnShelf(other.doc, null);
    await wait(LONG_MS);
    expect(shelf()).toHaveLength(1);
    expect(shelf()[0]).not.toHaveProperty('folded');
    expect(inMenu(otherId)).toBe(1);
    release();
    await openPage();
    expect(s().shelf?.[0]).toMatchObject(other);
    expect(s().shelf?.[0]?.folded).toBeUndefined();
  });
});

describe('a folded paper taken up when saving works', () => {
  beforeEach(async () => {
    db.stores.work.set('current', saved);
    db.stores.flakes.set(otherId, folded(other));
    await openPage();
  });

  it('is in one place after the usual wait, and the paper it displaced in one', async () => {
    await s().openFlake(otherId);
    expect(inMenu(otherId)).toBe(0);
    await wait(AUTOSAVE_MS + 50);
    expect(stored('current')).toEqual(other);
    expect([places(other), places(saved)]).toEqual([1, 1]);
    expect([inMenu(otherId), inMenu(documentId(saved.doc))]).toEqual([0, 1]);
    s().undoNew();
    await wait(AUTOSAVE_MS + 50);
    expect(stored('current')).toEqual(saved);
    expect([places(other), places(saved)]).toEqual([1, 1]);
    expect([inMenu(otherId), inMenu(documentId(saved.doc))]).toEqual([1, 0]);
  });

  it('is in one place when it is taken up and put back while saves are on their way', async () => {
    for (const ms of [0, 1, AUTOSAVE_MS - 1, AUTOSAVE_MS, AUTOSAVE_MS + 1]) {
      await s().openFlake(otherId);
      await wait(ms);
      expect(places(other)).toBeGreaterThan(0);
      s().undoNew();
      expect(inMenu(otherId)).toBe(1);
      await wait(LONG_MS);
      expect([places(other), places(saved)]).toEqual([1, 1]);
      expect(stored('current')).toEqual(saved);
      expect([inMenu(otherId), inMenu(documentId(saved.doc))]).toEqual([1, 0]);
    }
  });

  it('is saved as the paper even when its record cannot be taken away', async () => {
    db.refuses = (kind, store) => kind === 'delete' && store === 'flakes';
    await s().openFlake(otherId);
    await wait(LONG_MS);
    expect(stored('current')).toEqual(other);
    expect(places(other)).toBe(2);
    expect(inMenu(otherId)).toBe(0);
    db.refuses = () => false;
    await openPage();
    expect(inMenu(otherId)).toBe(0);
    expect(places(other)).toBe(1);
  });

  it('asks nothing more of storage for a cut than one write', async () => {
    const before = db.steps;
    cut(0.8);
    await wait(AUTOSAVE_MS + 50);
    // The opening, the write and its completion.
    expect(db.steps - before).toBe(3);
  });
});

describe('a visit that finds a paper on the table and folded among the saved ones', () => {
  beforeEach(() => {
    db.stores.work.set('current', other);
    db.stores.flakes.set(otherId, folded(other));
  });

  it('shows it once and keeps it once', async () => {
    await openPage();
    expect(s().history.doc).toEqual(other.doc);
    expect(inMenu(otherId)).toBe(0);
    expect(stored('current')).toEqual(other);
    expect(places(other)).toBe(1);
  });

  it('shows it once when storage will not take the record away', async () => {
    db.refuses = (kind) => kind === 'delete';
    await openPage();
    expect(inMenu(otherId)).toBe(0);
    await s().refreshShelf();
    expect(inMenu(otherId)).toBe(0);
    expect(places(other)).toBe(2);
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

  it.each([
    ['that was saved', saved, false],
    ['that cannot be read', strange, false],
    ['that was not read at first', saved, true],
  ])(
    'loses no folded paper taken up in place of work %s',
    { timeout: VISITS_TIMEOUT_MS },
    async (_, record, failsFirst) => {
      for (const undone of [false, true]) {
        let steps = Infinity;
        for (let at = 0; at <= steps; at++) {
          db.stores.work = new Map([['current', record]]);
          db.stores.flakes = new Map([[otherId, folded(other)]]);
          const answers = failsFirst ? readFails() : () => {};
          await openPage();
          answers();
          db.closesAt = db.steps + at;
          void s().openFlake(otherId);
          await wait(AUTOSAVE_MS + 50);
          if (undone) s().undoNew();
          await wait(LONG_MS);
          const when = `closed at step ${at}, undone ${undone}`;
          expect(isKept(other), when).toBe(true);
          expect(isKept(record), when).toBe(true);
          if (db.steps < db.closesAt) steps = at;
          await openPage();
          expect(
            (inMenu(otherId) ?? 0) + Number(documentId(s().history.doc) === otherId),
            when,
          ).toBe(1);
        }
        expect(steps).toBeGreaterThan(3);
      }
    },
  );
});

/** Storage has no room for a record with a picture from here on. */
function refusePictures(): void {
  db.refuses = (kind, store, _key, value) =>
    kind === 'put' && store === 'flakes' && (value as { thumb: unknown }).thumb !== null;
}

describe('a picture that storage refuses', () => {
  const withPicture = { ...folded(other), thumb: new Uint8Array([1, 2, 3]).buffer };
  const { folded: _folded, redo: _redo, ...flake } = { ...withPicture, ordinal: 3 };

  it('does not cost a folded paper that was taken up and replaced unchanged', async () => {
    db.stores.work.set('current', saved);
    db.stores.flakes.set(otherId, withPicture);
    await openPage();
    await s().openFlake(otherId);
    await wait(LONG_MS);
    expect(shelf()).toMatchObject([saved]);
    refusePictures();
    s().startNew();
    await wait(LONG_MS);
    expect(places(other)).toBe(1);
    expect(places(saved)).toBe(1);
    expect(inMenu(otherId)).toBe(1);
  });

  it('does not keep a deleted snowflake from being brought back', async () => {
    db.stores.flakes.set(otherId, flake);
    await openPage();
    await s().openFlake(otherId);
    await s().deleteFlake();
    expect(shelf()).toEqual([]);
    refusePictures();
    await s().undoDelete();
    expect(shelf()).toEqual([{ ...flake, name: expect.any(String), thumb: null }]);
    expect(s().deleted).toBeNull();
  });

  it('does not keep a new snowflake from being saved', async () => {
    await openPage();
    cut(0.45);
    refusePictures();
    await s().keepOnShelf(s().history.doc, withPicture.thumb);
    expect(shelf()).toMatchObject([{ id: otherId, ordinal: 1, thumb: null }]);
  });
});

/** Storage refuses every Blob from here on, as a browser does one whose record has gone. */
function refuseBlobs(): void {
  db.refuses = (kind, store, _key, value) =>
    kind === 'put' && store === 'flakes' && (value as { thumb: unknown }).thumb instanceof Blob;
}

/** The stored pictures, bytes as a list of numbers. */
const pictures = (): unknown[] =>
  [...db.stores.flakes.values()].map((value) => {
    const { thumb } = value as { thumb: unknown };
    return thumb instanceof ArrayBuffer ? [...new Uint8Array(thumb)] : thumb;
  });

describe('a picture that an earlier version stored as a Blob', () => {
  const PNG = [137, 80, 78, 71];
  const withBlob = { ...folded(other), thumb: new Blob([new Uint8Array(PNG)]) };
  const { folded: _folded, redo: _redo, ...flake } = { ...withBlob, ordinal: 3 };

  it('comes back as bytes with a deleted snowflake', async () => {
    db.stores.flakes.set(otherId, flake);
    await openPage();
    refuseBlobs();
    await s().openFlake(otherId);
    await s().deleteFlake();
    await s().undoDelete();
    expect(shelf()).toMatchObject([{ id: otherId, ordinal: 3 }]);
    expect(pictures()).toEqual([PNG]);
  });

  it.each([
    ['deleted it', undefined],
    ['deleted it and brought it back', { ...flake, thumb: new Uint8Array(PNG).buffer }],
  ])('comes back with a snowflake that was open while another tab %s', async (_, left) => {
    db.stores.flakes.set(otherId, flake);
    await openPage();
    await s().openFlake(otherId);
    // The record the Blob was read from has gone: the browser reads the Blob no more.
    const read = vi.spyOn(Blob.prototype, 'arrayBuffer').mockRejectedValue(new Error('gone'));
    refuseBlobs();
    db.stores.flakes.delete(otherId);
    if (left) db.stores.flakes.set(otherId, left);
    await s().deleteFlake();
    await s().undoDelete();
    read.mockRestore();
    expect(shelf()).toMatchObject([{ id: otherId, ordinal: 3 }]);
    expect(pictures()).toEqual([PNG]);
  });

  it('is read while its snowflake opens, and no other opens meanwhile', async () => {
    const third = cutAt(0.7);
    db.stores.flakes.set(otherId, flake);
    db.stores.flakes.set(documentId(third), { ...flake, id: documentId(third), doc: third });
    await openPage();
    const bytes = new Uint8Array(PNG).buffer;
    const read = vi
      .spyOn(Blob.prototype, 'arrayBuffer')
      .mockReturnValue(new Promise((resolve) => setTimeout(resolve, 200, bytes)));
    const opening = s().openFlake(otherId);
    await wait(50);
    expect(s().mode).toBe('opening');
    await s().openFlake(documentId(third));
    await wait(200);
    await opening;
    read.mockRestore();
    expect(s()).toMatchObject({ mode: 'present', opened: { id: otherId, thumb: bytes } });
  });

  it('comes back as bytes with a folded paper that was taken up and replaced', async () => {
    db.stores.work.set('current', saved);
    db.stores.flakes.set(otherId, withBlob);
    await openPage();
    refuseBlobs();
    await s().openFlake(otherId);
    await wait(LONG_MS);
    s().startNew();
    await wait(LONG_MS);
    expect(places(other)).toBe(1);
    expect(pictures()).toEqual([null, PNG]);
  });

  it('stays as it is while only its number is written', async () => {
    const { ordinal: _ordinal, ...unnumbered } = flake;
    db.stores.flakes.set(otherId, unnumbered);
    await openPage();
    await app.openShelf();
    expect(shelf()).toMatchObject([{ id: otherId, ordinal: 1 }]);
    expect(pictures()).toEqual([expect.any(Blob)]);
  });
});
