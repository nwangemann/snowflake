import { beforeEach, describe, expect, it, vi } from 'vitest';
import stored100 from '../../e2e/stored/first-release.json?raw';
import stored110 from '../../e2e/stored/1.1.0.json?raw';
import { validateDocument, type CutSource, type FlakeDocument } from '../core/document.ts';
import { documentId } from '../core/naming.ts';
import { readCopy, writeCopy, type Held, type OpenedCopy } from './copyFile.ts';
import { memoryDb, type MemoryDb } from './db.fixtures.ts';
import {
  numberFlakes,
  keepAside,
  keepFlake,
  loadFlakes,
  loadHighest,
  mergeCopy,
  removeFlake,
  removeFolded,
  removeIfWork,
  restoreFlake,
  savePictures,
  saveWork,
  setWorkAside,
  toFlake,
  type ShelfFlake,
} from './db.ts';

// Merging a copy into the database, on a small one in memory that can refuse any request and close
// the page at any step.

const SAVED_AT = 1_800_000_000_000;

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
/** A cut only a later release can read. */
const later = { tool: 'laser', power: 9 };

const record = (cuts: CutSource[], createdAt: number, more: object = {}) => ({
  id: idOf(...cuts),
  doc: doc(...cuts),
  name: 'Old name',
  number: 7,
  createdAt,
  thumb: null,
  ...more,
});
const folded = (cuts: CutSource[], redo: unknown[] = [], more: object = {}) =>
  record(cuts, 50, { folded: true, redo, ...more });

/** A copy, read from the file another device wrote. */
const copyOf = (held: Partial<Held>): OpenedCopy => {
  const read = readCopy(
    writeCopy({ flakes: [], table: undefined, aside: [], highest: 0, ...held }, SAVED_AT)!,
  );
  if (read.is !== 'copy') throw new Error(read.is);
  return read;
};

let db: MemoryDb;
const put = (...flakes: ({ id: string } & Record<string, unknown>)[]) =>
  flakes.forEach((flake) => db.stores.flakes.set(flake.id, structuredClone(flake)));
const stored = (...cuts: CutSource[]) =>
  db.stores.flakes.get(idOf(...cuts)) as (ShelfFlake & Record<string, unknown>) | undefined;
const everything = () => structuredClone({ ...db.stores });

beforeEach(() => {
  db = memoryDb();
  vi.stubGlobal('indexedDB', db.indexedDB);
});

/** What a device holds in this test, and a copy that touches every kind of it. */
function fill(): OpenedCopy {
  put(
    record([a], 10, { ordinal: 1, thumb: new Uint8Array([1, 2, 3]).buffer, extra: 'kept' }),
    folded([b], [later], { draft: 'tab', extra: 'kept' }),
    folded([c], [later, a], { thumb: new Uint8Array([4]).buffer }),
    { id: 'damaged', doc: { version: 99 }, ordinal: 2 },
  );
  db.stores.work.set('current', { doc: doc(a, b), redo: cutsOf(c) });
  db.stores.work.set('highest', 2);
  db.stores.work.set('rescue', { doc: { version: 99 } });
  return copyOf({
    flakes: [
      record([a], 99, { ordinal: 5 }),
      folded([b], [c]),
      record([c], 20, { ordinal: 1 }),
      record([a, c], 30, { ordinal: 2 }),
      record([b, c], 40, { variantOf: 2 }),
    ],
    table: { doc: doc(c, a), redo: [] },
    highest: 6,
  });
}

describe('mergeCopy', () => {
  it('brings all of it into an empty device', async () => {
    const copy = copyOf({
      flakes: [record([a], 10, { ordinal: 3 }), folded([b], cutsOf(c))],
      table: { doc: doc(c), redo: [] },
      highest: 4,
    });
    expect(await mergeCopy(copy)).toMatchObject({ came: 3, here: 0, refused: 0 });
    expect(await loadHighest()).toBe(4);
    expect(db.stores.work.has('current')).toBe(false);
    expect((await loadFlakes())!.map(({ id }) => id)).toEqual([idOf(c), idOf(b), idOf(a)]);
    expect(stored(a)).toMatchObject({ ordinal: 3, createdAt: 10 });
    expect(stored(c)).toMatchObject({ folded: true, createdAt: SAVED_AT });
  });

  it('leaves what is here byte for byte, but for what the rule names', async () => {
    const copy = fill();
    const before = everything();
    const merged = await mergeCopy(copy);
    expect(merged).toMatchObject({ refused: 0, highest: 8 });
    // Same id: left alone, unknown fields and all.
    expect(stored(a)).toEqual(before.flakes.get(idOf(a)));
    expect(db.stores.flakes.get('damaged')).toEqual(before.flakes.get('damaged'));
    expect(db.stores.work.get('current')).toEqual(before.work.get('current'));
    expect(db.stores.work.get('rescue')).toEqual(before.work.get('rescue'));
    // A draft is no tab's any more, and keeps the undone cuts only a later release can read.
    const { draft: _, ...settled } = before.flakes.get(idOf(b)) as Record<string, unknown>;
    expect(stored(b)).toEqual(settled);
    // Folded here and unfolded there: a snowflake now, with every undone cut it had here.
    expect(stored(c)).toMatchObject({ createdAt: 20, redo: [later, a], thumb: null });
    expect(stored(c)).not.toHaveProperty('folded');
    // The undone cut that is not here leads to a paper the copy has. The numbers 1 and 2 are taken.
    expect(stored(b, c)).toMatchObject({ variantOf: 8 });
    expect(stored(c)!.ordinal).toBe(7);
    expect(stored(a, c)!.ordinal).toBe(8);
    expect(stored(c, a)).toMatchObject({ folded: true, createdAt: SAVED_AT });
    expect(await loadHighest()).toBe(8);
  });

  it('changes nothing when the same file is opened again, in this tab or in two at once', async () => {
    const copy = fill();
    await mergeCopy(copy);
    const after = everything();
    expect(await mergeCopy(copy)).toMatchObject({ came: 0, add: [], unfold: [], settle: [] });
    expect(everything()).toEqual(after);

    db.stores.flakes.clear();
    db.stores.work.clear();
    const [first, second] = await Promise.all([mergeCopy(fill()), mergeCopy(copy)]);
    expect([first!.came > 0, second!.came]).toEqual([true, 0]);
    expect(everything()).toEqual(after);
  });

  it('is all or nothing, whichever request storage refuses', async () => {
    const copy = fill();
    const before = everything();
    let refusals = 0;
    for (let at = 0; ; at += 1) {
      let asked = -1;
      db.refuses = () => (asked += 1) === at;
      const done = await mergeCopy(copy);
      if (done) break;
      refusals += 1;
      expect(everything()).toEqual(before);
    }
    // Opening, three reads, and a write for each record and the highest number.
    expect(refusals).toBeGreaterThan(8);
    db.refuses = () => false;
    expect(await mergeCopy(copy)).toMatchObject({ came: 0 });
  });

  it('leaves nothing where a browser goes on with what it was asked before it undid it all', async () => {
    const copy = fill();
    const before = everything();
    db.leaks = true;
    let writes = 0;
    db.refuses = (kind) => kind === 'put' && (writes += 1) === 2;
    expect(await mergeCopy(copy)).toBe(null);
    expect(everything()).toEqual(before);
  });

  it('is all or nothing, wherever the page closes', async () => {
    const copy = fill();
    const before = everything();
    for (let at = 0; ; at += 1) {
      db.reopen();
      db.closesAt = at;
      const ended = await Promise.race([
        mergeCopy(copy).then(() => true),
        new Promise((resolve) => setTimeout(() => resolve(false), 5)),
      ]);
      if (ended) break;
      expect(everything()).toEqual(before);
    }
    expect(everything()).not.toEqual(before);
  });

  it('gives a number that a deleted snowflake would come back with to no other', async () => {
    const deleted = toFlake(record([b], 5, { ordinal: 3 }))!;
    await mergeCopy(copyOf({ flakes: [record([a], 10, { ordinal: 3 })], highest: 3 }), deleted);
    expect(stored(a)!.ordinal).toBe(4);
  });

  it('merges a copy of what a release left into another device and loses nothing', async () => {
    for (const text of [stored100, stored110]) {
      const { work, flakes } = JSON.parse(text) as {
        work: Record<string, unknown>;
        flakes: ShelfFlake[];
      };
      const copy = copyOf({ flakes, table: work.current, highest: work.highest });
      fill();
      const mine = everything();
      await mergeCopy(copy);
      for (const id of mine.flakes.keys()) expect(db.stores.flakes.has(id)).toBe(true);
      const ordinals = [...db.stores.flakes.values()].flatMap(
        (flake) => (flake as ShelfFlake).ordinal ?? [],
      );
      expect(new Set(ordinals).size).toBe(ordinals.length);
      for (const { id, doc: document, folded: isFolded } of copy.flakes) {
        const now = toFlake(db.stores.flakes.get(id))!;
        expect(now.doc).toEqual(document);
        if (!isFolded) expect(now.folded).toBeUndefined();
      }
      db.stores.flakes.clear();
      db.stores.work.clear();
    }
  });
});

describe('numberFlakes', () => {
  it('leaves nothing where a browser goes on with what it was asked before it undid it all', async () => {
    put(record([a], 1), record([b], 2), record([c], 3));
    const before = everything();
    db.leaks = true;
    let writes = 0;
    db.refuses = (kind) => kind === 'put' && (writes += 1) === 2;
    expect(await numberFlakes()).toBe(null);
    expect(everything()).toEqual(before);
    db.refuses = () => false;
    expect(await numberFlakes()).toBe(3);
    expect([stored(a)!.ordinal, stored(b)!.ordinal, stored(c)!.ordinal]).toEqual([1, 2, 3]);
  });
});

describe('a record that is changed after a copy came in', () => {
  const picture = new Uint8Array([9]).buffer;

  it('gets its picture without losing undone cuts only a later release can read', async () => {
    put(folded([a], [later]), record([b], 1, { ordinal: 1, extra: 1 }), record([c], 2));
    const ids = await savePictures([
      { id: idOf(a), folded: true, thumb: picture },
      { id: idOf(b), folded: false, thumb: picture },
      // Unfolded since it was drawn, and gone since.
      { id: idOf(c), folded: true, thumb: picture },
      { id: 'gone', folded: true, thumb: picture },
    ]);
    expect(ids).toEqual([idOf(a), idOf(b)]);
    expect(stored(a)).toEqual({ ...folded([a], [later]), thumb: picture });
    expect(stored(b)).toEqual({ ...record([b], 1, { ordinal: 1, extra: 1 }), thumb: picture });
    expect(stored(c)!.thumb).toBe(null);
  });

  it('keeps them too when it is kept again, unfolded, or taken from a tab', async () => {
    const draft = folded([a], [later], { draft: 'tab' });
    const settled = folded([a], [later]);
    put(draft);
    await keepFlake(toFlake(folded([a]))!, null);
    expect(stored(a)).toEqual(settled);
    put(draft);
    await keepAside(toFlake(folded([a]))!, [], 'another');
    expect(stored(a)).toEqual(settled);
    await keepFlake(toFlake(record([a], 60))!, null);
    expect(stored(a)).toMatchObject({ createdAt: 60, ordinal: 1, redo: [later] });
    expect(stored(a)).not.toHaveProperty('folded');
  });

  it('is not written over by Undo of a Delete: what was deleted goes beside it', async () => {
    const deleted = toFlake(folded([a], cutsOf(b)))!;
    put({ ...deleted });
    await removeFolded(deleted.id);
    await mergeCopy(copyOf({ flakes: [folded([a], cutsOf(c))] }), deleted);
    expect(await restoreFlake(deleted)).toBe(true);
    // What is saved by now stays; the undone cuts of the other are a paper of their own.
    expect(stored(a)!.redo).toEqual(cutsOf(c));
    expect(stored(a, b)).toMatchObject({ folded: true, redo: [] });
  });
});

describe('a record with undone cuts only a later release can read', () => {
  const unread = folded([a], [later]);

  it('stays when its paper is saved as the work, or cut further', async () => {
    for (const work of [doc(a), doc(a, b)]) {
      put(unread);
      expect(await saveWork({ doc: work, redo: [] }, { takenUp: [{ id: unread.id }] })).toBe(true);
      expect(stored(a)).toEqual(unread);
      await removeIfWork(unread.id);
      expect(stored(a)).toEqual(unread);
    }
  });

  it('stays when its paper goes among the saved ones, cut further', async () => {
    put(unread);
    await keepAside(toFlake(folded([a, b]))!, [{ id: unread.id }], 'tab');
    expect(stored(a)).toEqual(unread);
    expect(stored(a, b)).toMatchObject({ folded: true, draft: 'tab' });
  });

  it('keeps its number when it is a snowflake, and the one cut further gets the next', async () => {
    const flake = record([a], 1, { ordinal: 1, redo: [later] });
    put(flake);
    db.stores.work.set('highest', 1);
    await keepFlake(toFlake(record([a, b], 2))!, flake.id);
    expect(stored(a)).toEqual(flake);
    expect(stored(a, b)).toMatchObject({ ordinal: 2 });
  });
});

describe('undone cuts, when a paper is saved that is there already', () => {
  const kept = (redo: CutSource[]) => toFlake(folded([a], redo))!;

  it.each([
    ['a folded paper', folded([a])],
    ['a snowflake', record([a], 1, { ordinal: 1 })],
  ])('go into the record where %s is there without any', async (_, there) => {
    put(there);
    expect(await keepFlake(kept(cutsOf(b, c)), null)).toBe('known');
    expect(stored(a)).toEqual({ ...there, redo: cutsOf(b, c) });
    expect(db.stores.flakes.size).toBe(1);
    // One that has more keeps them.
    await keepFlake(kept(cutsOf(c)), null);
    expect(stored(a)!.redo).toEqual(cutsOf(b, c));
  });

  it('go beside it where it has others, or some only a later release can read', async () => {
    for (const redo of [cutsOf(c), [later]]) {
      db.stores.flakes.clear();
      put(folded([a], redo));
      await keepFlake(kept(cutsOf(b)), null);
      expect(stored(a)!.redo).toEqual(redo);
      expect(stored(a, b)).toMatchObject({ folded: true });
    }
  });

  it('are kept from a tab in line too, whose own draft it may write over', async () => {
    put(folded([a]));
    await keepAside(kept(cutsOf(b)), [], 'tab');
    expect(stored(a)).toEqual(folded([a], cutsOf(b)));
    put(folded([a], cutsOf(b), { draft: 'tab' }));
    await keepAside(kept(cutsOf(c)), [], 'tab');
    expect(stored(a)).toEqual(folded([a], cutsOf(c), { draft: 'tab' }));
  });

  it('outlive the record when a tab that never saw them takes it away', async () => {
    const seen = { id: idOf(a), redo: [] };
    const further = { doc: doc(a, c), redo: [] };
    put(folded([a], cutsOf(b)));
    await saveWork(further, { takenUp: [seen] });
    expect([stored(a), stored(a, b)?.folded]).toEqual([undefined, true]);

    db.stores.flakes.clear();
    put(folded([a], cutsOf(b)));
    await keepAside(toFlake(folded([a, c]))!, [seen], 'tab');
    expect([stored(a), stored(a, b)?.folded]).toEqual([undefined, true]);

    db.stores.flakes.clear();
    put(folded([a], cutsOf(b)));
    db.stores.work.set('current', { doc: doc(a), redo: cutsOf(c) });
    expect(await removeIfWork(idOf(a))).toBe(true);
    expect([stored(a), stored(a, b)?.folded]).toEqual([undefined, true]);
  });

  it('go with the record when the tab knew them, or the paper has them', async () => {
    const further = { doc: doc(a, c), redo: [] };
    put(folded([a], cutsOf(b)));
    await saveWork(further, { takenUp: [{ id: idOf(a), redo: cutsOf(b) }] });
    expect(db.stores.flakes.size).toBe(0);
    put(folded([a], cutsOf(c)));
    await saveWork(further, { takenUp: [{ id: idOf(a), redo: [] }] });
    expect(db.stores.flakes.size).toBe(0);
  });

  it('that another tab saved are in what a Delete hands over for Undo', async () => {
    put(folded([a], cutsOf(b)), record([c], 1, { ordinal: 1, redo: cutsOf(a) }));
    expect((await removeFolded(idOf(a)))?.was?.redo).toEqual(cutsOf(b));
    expect((await removeFlake(idOf(c)))?.was?.redo).toEqual(cutsOf(a));
    expect(db.stores.flakes.size).toBe(0);
  });
});

const deletedOne = () => toFlake(record([a], 10, { ordinal: 2, redo: cutsOf(b) }))!;

describe('a snowflake that is brought back', () => {
  it('has its number again', async () => {
    db.stores.work.set('highest', 5);
    await restoreFlake(deletedOne());
    expect(stored(a)).toMatchObject({ ordinal: 2, createdAt: 10 });
    expect(await loadHighest()).toBe(5);
  });

  it('gets the next one when a copy in another tab gave its own away', async () => {
    db.stores.work.set('highest', 2);
    await mergeCopy(copyOf({ flakes: [record([c], 5, { ordinal: 2 })], highest: 2 }));
    await restoreFlake(deletedOne());
    expect([stored(c)!.ordinal, stored(a)!.ordinal, await loadHighest()]).toEqual([2, 3, 3]);
  });

  it('changes neither number nor date of the same one that came in meanwhile', async () => {
    put(record([a], 99, { ordinal: 7 }));
    await restoreFlake(deletedOne());
    expect(stored(a)).toMatchObject({ ordinal: 7, createdAt: 99, redo: cutsOf(b) });
  });

  it('has its own number when it comes in from a copy here, whatever the copy says', async () => {
    db.stores.work.set('highest', 2);
    await mergeCopy(copyOf({ flakes: [record([a], 5, { ordinal: 1 })], highest: 9 }), deletedOne());
    expect(stored(a)!.ordinal).toBe(2);
  });

  it('is unfolded again over its folded paper, and a folded one leaves a snowflake be', async () => {
    put(folded([a], cutsOf(c)));
    await restoreFlake(deletedOne());
    expect(stored(a)).toMatchObject({ ordinal: 2, redo: cutsOf(c) });
    expect(stored(a)).not.toHaveProperty('folded');
    expect(stored(a, b)).toMatchObject({ folded: true });
    await restoreFlake(toFlake(folded([a], cutsOf(b, c)))!);
    expect(stored(a)).toMatchObject({ ordinal: 2, redo: cutsOf(b, c) });
    expect(stored(a)).not.toHaveProperty('folded');
  });
});

const paperWith = (cuts: CutSource[], redo: CutSource[] = []) => toFlake(folded(cuts, redo))!;

describe('a record that goes while others are kept', () => {
  it('is not what an undone cut counts as kept in', async () => {
    put(record([a], 1, { ordinal: 1, redo: cutsOf(c) }), folded([a, b], [], { draft: 'tab' }));
    await keepAside(paperWith([a], cutsOf(b)), [{ id: idOf(a, b), redo: [] }], 'tab');
    expect(stored(a)).toMatchObject({ ordinal: 1, redo: cutsOf(c) });
    expect(stored(a, b)).toMatchObject({ folded: true, redo: [] });
    expect(stored(a, b)).not.toHaveProperty('draft');
  });

  it('nor is the draft of another tab, which that tab may write over', async () => {
    put(folded([a], cutsOf(c)), folded([a, b], [], { draft: 'other' }));
    await keepFlake(paperWith([a], cutsOf(b)), null);
    expect(stored(a, b)).toMatchObject({ folded: true });
    expect(stored(a, b)).not.toHaveProperty('draft');
  });

  it('nor is one of several that go together', async () => {
    // The first has an undone cut that another tab saved; the second, which holds it, goes too.
    put(folded([a], cutsOf(b)), folded([a, b], [], { draft: 'tab' }));
    const taken = [
      { id: idOf(a), redo: [] },
      { id: idOf(a, b), redo: [] },
    ];
    await saveWork({ doc: doc(a, c), redo: [] }, { takenUp: taken, draft: 'tab' });
    expect([stored(a), stored(a, b)?.folded]).toEqual([undefined, true]);
    expect(stored(a, b)).not.toHaveProperty('draft');
  });

  it('leaves two different undone cuts of one further paper both kept', async () => {
    put(folded([a], cutsOf(b, c)));
    // What is left of each is the paper [a, c], with undone cuts of its own.
    await keepFlake(paperWith([a], cutsOf(a, c)), null);
    await keepFlake(paperWith([a], cutsOf(snip(0.5), c)), null);
    const back = [...db.stores.flakes.values()].map((value) => {
      const { doc: kept, redo = [] } = value as ShelfFlake;
      return JSON.stringify([...kept.cuts, ...redo.toReversed()]);
    });
    for (const cuts of [cutsOf(a, c, b), cutsOf(a, c, a), cutsOf(a, c, snip(0.5))])
      expect(back).toContain(JSON.stringify(cuts));
  });

  it('is not taken for a paper whose own record cannot be read, unless that is written', async () => {
    put({ id: idOf(a, b), doc: { version: 99 } }, folded([a], [], { draft: 'tab' }));
    expect(await keepAside(paperWith([a, b]), [{ id: idOf(a), redo: [] }], 'tab')).toBe(true);
    expect(stored(a)).toBeUndefined();
    expect(toFlake(stored(a, b))).toMatchObject({ doc: doc(a, b), draft: 'tab' });
  });

  it('has undone cuts of a later release again after Delete and Undo', async () => {
    put(record([a], 1, { ordinal: 1, redo: [later] }));
    const removed = await removeFlake(idOf(a));
    expect(stored(a)).toBeUndefined();
    await restoreFlake(removed!.was!);
    expect(stored(a)).toMatchObject({ ordinal: 1, redo: [later] });
  });
});

it('sets the saved work aside too when the newer paper lacks its undone cuts', async () => {
  const work = { doc: doc(a), redo: cutsOf(b) };
  for (const [newer, copies] of [
    [{ doc: doc(a), redo: [] }, 2],
    [{ doc: doc(a), redo: cutsOf(b) }, 1],
    [{ doc: doc(a, c), redo: [] }, 1],
  ] as const) {
    db.stores.work.clear();
    db.stores.work.set('current', work);
    const aside = { doc: newer.doc, redo: [...newer.redo] };
    expect(await setWorkAside({ is: 'work', record: work }, aside)).toBe(true);
    expect(db.stores.work.size).toBe(copies);
    expect(db.stores.work.has('current')).toBe(false);
  }
});
