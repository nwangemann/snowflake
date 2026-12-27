import { beforeEach, describe, expect, it, vi } from 'vitest';
import { validateDocument, type CutSource, type FlakeDocument } from '../core/document.ts';
import { documentId } from '../core/naming.ts';
import { openCopyAway, makeCopyAway } from './copyAway.ts';
import { readCopy, type OpenedCopy } from './copyFile.ts';
import { makeCopy, withNotStored, type MadeCopy, type NotStored } from './copyJob.ts';
import { memoryDb, memoryStorage, type MemoryDb } from './db.fixtures.ts';
import { toFlake } from './db.ts';
import { useStore } from './store.ts';

// Making a copy of what the database holds and of what it does not have yet, and opening it on the
// page, as where no worker starts: Node has none.

const AT = 1_800_000_000_000;

const snip = (x: number): CutSource => ({
  tool: 'scissors',
  closed: false,
  points: [
    [x, -0.05],
    [x + 0.125, 0.125],
    [x + 0.25, -0.05],
  ],
  keep: 0,
});
const [a, b, c] = [snip(0.125), snip(0.25), snip(0.375)] as const;
const doc = (...cuts: CutSource[]): FlakeDocument =>
  validateDocument({ version: 1, n: 6, cuts }) as FlakeDocument;
const idOf = (...cuts: CutSource[]) => documentId(doc(...cuts));
const cutsOf = (...cuts: CutSource[]) => doc(...cuts).cuts;
const work = (cuts: CutSource[], redo: CutSource[] = []) => ({ doc: doc(...cuts), redo });
const record = (cuts: CutSource[], more: object = {}) => ({
  id: idOf(...cuts),
  doc: doc(...cuts),
  name: '',
  number: 7,
  createdAt: 10,
  thumb: null,
  ...more,
});
/** Undone cuts only a later release can read. */
const later = [{ tool: 'laser', power: 9 }];

const nothing: NotStored = { table: null, papers: [], flakes: [] };
const held = { flakes: [], table: undefined, aside: [], highest: 0 };

let db: MemoryDb;
beforeEach(() => {
  db = memoryDb();
  vi.stubGlobal('indexedDB', db.indexedDB);
  vi.stubGlobal('localStorage', memoryStorage(new Map()));
});

async function read(made: MadeCopy): Promise<OpenedCopy> {
  if (made.is !== 'made') throw new Error(made.is);
  const copy = readCopy(await made.file.text());
  if (copy.is !== 'copy') throw new Error(copy.is);
  return copy;
}

describe('what storage may not have', () => {
  it('takes the place of the stored paper when it was cut further from it', () => {
    for (const table of [work([a, b]), work([a], cutsOf(c))]) {
      const all = withNotStored({ ...held, table: work([a]) }, { ...nothing, table });
      expect(all).toMatchObject({ table, aside: [] });
    }
  });

  it('goes beside the stored paper when that is another', () => {
    const all = withNotStored({ ...held, table: work([a]) }, { ...nothing, table: work([b]) });
    expect(all).toMatchObject({ table: work([a]), aside: [work([b])] });
  });

  it('never takes the place of work that cannot be read', () => {
    const stored = { doc: { version: 99 }, redo: [] };
    const all = withNotStored({ ...held, table: stored }, { ...nothing, table: work([b]) });
    expect(all).toMatchObject({ table: stored, aside: [work([b])] });
  });

  it('leaves the stored paper where the table has nothing on it', () => {
    const all = withNotStored({ ...held, table: work([a]) }, { ...nothing, table: work([]) });
    expect(all).toMatchObject({ table: work([a]), aside: [] });
  });

  it('is in the file with what is stored, each paper once', async () => {
    db.stores.flakes.set(idOf(a), record([a], { ordinal: 1 }));
    db.stores.work.set('current', work([b]));
    db.stores.work.set('rescue-2', work([a, c]));
    db.stores.work.set('highest', 4);
    const waiting = toFlake(record([c], { folded: true, redo: [] }))!;
    const copy = await read(
      await makeCopy(
        { table: work([b, a]), papers: [work([b, a]), work([a, c])], flakes: [waiting, waiting] },
        AT,
      ),
    );
    expect(copy.flakes.map(({ id }) => id).toSorted()).toEqual(
      [idOf(a), idOf(c), idOf(a, c)].toSorted(),
    );
    expect(copy).toMatchObject({ table: work([b, a]), highest: 4, savedAt: AT, unread: 0 });
  });
});

const drop = () => {
  db.stores.flakes = new Map();
  db.stores.work = new Map();
};
/** Opens a copy that storage refuses, `then` coming with the refusal; what is said and stored. */
const refuse = async (then: () => void) => {
  const made = await makeCopy({ ...nothing, table: work([c]) }, AT);
  if (made.is !== 'made') throw new Error(made.is);
  db.refuses = (kind) => {
    if (kind !== 'put') return false;
    db.refuses = () => false;
    // After the refused transaction has been undone.
    setTimeout(then);
    return true;
  };
  // The answer is read only once `then` has come.
  const { mergeCopy } = useStore.getState();
  const slow: typeof mergeCopy = async (copy) => {
    const merged = await mergeCopy(copy);
    await new Promise((resolve) => setTimeout(resolve, 5));
    return merged;
  };
  useStore.setState({ mergeCopy: slow });
  try {
    return await openCopyAway(made.file);
  } finally {
    useStore.setState({ mergeCopy });
  }
};

describe('a copy on the page', () => {
  it('is made, and opened on an empty device', async () => {
    db.stores.flakes.set(idOf(a), record([a], { ordinal: 3 }));
    db.stores.flakes.set(idOf(b), record([b], { folded: true, redo: later }));
    db.stores.work.set('highest', 3);
    const before = structuredClone(db.stores);
    const made = await makeCopyAway(AT);
    expect(db.stores).toEqual(before);
    if (made.is !== 'made') throw new Error(made.is);
    const counts = { unread: 1, lacking: 1, newer: 1, refused: 0 };
    expect(await openCopyAway(made.file)).toEqual({ is: 'merged', came: 0, here: 2, ...counts });
    db.stores.flakes.clear();
    db.stores.work.clear();
    expect(await openCopyAway(made.file)).toEqual({ is: 'merged', came: 2, here: 0, ...counts });
    expect(db.stores.flakes.get(idOf(a))).toMatchObject({ ordinal: 3, doc: doc(a) });
    expect(db.stores.work.get('highest')).toBe(3);
  });

  it('is not made, or not opened, when storage refuses, and nothing changes', async () => {
    db.stores.flakes.set(idOf(a), record([a]));
    const made = await makeCopyAway(AT);
    if (made.is !== 'made') throw new Error(made.is);
    db.stores.flakes.clear();
    db.refuses = (kind) => kind === 'put';
    useStore.setState({ shelf: [], highest: 0 });
    expect(await openCopyAway(made.file)).toEqual({ is: 'refused', unchanged: true });
    expect(db.stores.flakes.size).toBe(0);
    db.refuses = () => true;
    expect(await makeCopyAway(AT)).toEqual({ is: 'failed' });
  });

  describe('says of a refused one that nothing has changed only when it was read back', () => {
    beforeEach(async () => {
      db.stores.flakes.set(idOf(a), record([a], { ordinal: 1 }));
      db.stores.work
        .set('highest', 1)
        .set('current', work([b]))
        .set('rescue', work([b, c]));
      await useStore.getState().refreshShelf();
    });

    it('when all of it is there', async () => {
      expect(await refuse(() => {})).toEqual({ is: 'refused', unchanged: true });
    });

    it.each([
      ['everything', drop],
      ['the snowflakes', () => db.stores.flakes.clear()],
      ['the paper on the table', () => db.stores.work.delete('current')],
      ['a paper put aside', () => db.stores.work.delete('rescue')],
      ['the highest number', () => db.stores.work.delete('highest')],
      ['the answer', () => (db.refuses = () => true)],
    ])('not when %s has gone', async (_, then) => {
      expect(await refuse(then)).toEqual({ is: 'refused', unchanged: false });
    });

    it('not when it had gone before, and puts nothing back', async () => {
      drop();
      expect(await refuse(() => {})).toEqual({ is: 'refused', unchanged: false });
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect([db.stores.flakes.size, db.stores.work.size]).toEqual([0, 0]);
    });
  });

  it('says what a wrong file is', async () => {
    expect(await openCopyAway(new Blob(['{}']))).toEqual({ is: 'broken' });
    const newer = JSON.stringify({ kind: 'snowflake-copy', version: 2 });
    expect(await openCopyAway(new Blob([newer]))).toEqual({ is: 'newer' });
  });
});
