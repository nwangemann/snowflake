import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CutSource, FlakeDocument } from '../core/document.ts';
import { commit, newHistory, type History } from '../core/history.ts';
import { documentId } from '../core/naming.ts';
import type { ShelfFlake } from './db.ts';
import { countOf, openShelf, selectKeptMark, selectUndoSteps, shelved, useStore } from './store.ts';

/** The database, in memory; `refuses` makes every save of a flake fail. */
const disk = vi.hoisted(() => ({ flakes: new Map<string, unknown>(), highest: 0, refuses: false }));

vi.mock('./db.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./db.ts')>();
  const { saving } = await import('./shelf.ts');
  const read = (id: string | null) => (id === null ? null : actual.toFlake(disk.flakes.get(id)));
  const all = () => [...disk.flakes.values()].map(actual.toFlake).filter((flake) => flake !== null);
  return {
    ...actual,
    loadWork: async () => ({ is: 'none' }),
    saveWork: async () => true,
    loadFlakes: async () => all().toSorted((a, b) => b.createdAt - a.createdAt),
    loadHighest: async () => disk.highest,
    numberFlakes: async () => disk.highest,
    keepFlake: async (flake: ShelfFlake, replaces: string | null) => {
      if (disk.refuses) return null;
      const { put, outcome, highest } = saving(read(flake.id), flake, read(replaces), disk.highest);
      if (outcome === 'added' && replaces !== null) disk.flakes.delete(replaces);
      if (put) disk.flakes.set(put.id, structuredClone(put));
      disk.highest = highest;
      return outcome;
    },
    removeIfWork: async () => false,
    removeFolded: async (id: string) => {
      if (read(id)?.folded) disk.flakes.delete(id);
      return true;
    },
  };
});

const s = () => useStore.getState();
const idOf = documentId;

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

/** No test's flake may carry on from another's: each is cut somewhere else. */
let place = 0.2;

/** A six-point paper with two cuts, unfolded, saved and still open: the card is up. */
async function open(): Promise<History> {
  place += 0.004;
  const paper = commit(commit(newHistory(6), snip(place)), snip(place + 0.3));
  useStore.setState({ history: paper, mode: 'present', origin: 'work' });
  await s().keepOnShelf(paper.doc, null);
  return paper;
}

/** The dial is turned to `n` and that order is on show. */
async function dialed(n: 8 | 12): Promise<History> {
  await s().showOrder(n);
  const { variant } = s();
  if (!variant) throw new Error(`no order at ${n} points`);
  expect(variant.doc.n).toBe(n);
  return variant;
}

/** Save this one, as the card does it: the save is started, then the order becomes the paper. */
function saveThisOne(order: History): Promise<boolean> {
  const mark = selectKeptMark(s());
  // The picture takes a moment, so the write comes after the order has become the paper.
  const saved = Promise.resolve().then(() => s().keepBeside(order.doc, null, mark));
  s().keepAsPaper();
  return saved;
}

const record = (flake: FlakeDocument) => s().shelf?.find((f) => f.id === idOf(flake));

/** The number the card shows for this flake. */
const shown = (flake: FlakeDocument) => countOf(flake, s().shelf ?? [], s().highest);

beforeEach(async () => {
  await shelved();
  disk.flakes.clear();
  disk.highest = 0;
  disk.refuses = false;
  useStore.setState(useStore.getInitialState(), true);
  useStore.setState({ restored: true });
  await openShelf();
});

describe('an order saved from the points dial', () => {
  it('is the paper from then on: Keep cutting folds it, not the paper it was dialed from', async () => {
    const paper = await open();
    const order = await dialed(8);
    expect(s().history).toBe(paper);
    expect(await saveThisOne(order)).toBe(true);
    expect(s().mode).toBe('present');
    expect(s().history).toBe(order);
    expect(s().variant).toBeNull();
    expect(s().orders).toBeNull();
    s().keepCutting();
    s().foldedBack();
    expect(s().mode).toBe('cutting');
    expect(s().history).toBe(order);
    expect(s().history.doc.n).toBe(8);
    expect(s().discarded?.by).toBe('kept');
  });

  it.each([
    ['the message', () => s().undoNew()],
    ['the Undo button and keys', () => s().undo()],
  ] as const)('gives the old paper back with all its cuts by %s', async (_, back) => {
    const paper = await open();
    const order = await dialed(8);
    await saveThisOne(order);
    s().keepCutting();
    s().foldedBack();
    expect(selectUndoSteps(s())).toBe(1);
    back();
    await shelved();
    expect(s().history).toBe(paper);
    expect(s().history.doc.cuts).toHaveLength(2);
    expect(s().discarded).toBeNull();
    // Both were saved unfolded, so neither is put away folded, going or coming back.
    expect(
      s()
        .shelf?.map((f) => [f.id, Boolean(f.folded)])
        .toSorted(),
    ).toEqual(
      [
        [idOf(paper.doc), false],
        [idOf(order.doc), false],
      ].toSorted(),
    );
  });

  it('lets the dial work from the new paper', async () => {
    const paper = await open();
    const order = await dialed(8);
    await saveThisOne(order);
    await s().showOrder(12);
    expect(s().history).toBe(order);
    expect(s().orders?.of).toBe(order);
    expect(s().variant?.doc.n).toBe(12);
    expect(s().variant?.doc.cuts).toHaveLength(order.doc.cuts.length);
    // Its own order shows it as it is; the old paper's order is one more view of it.
    await s().showOrder(8);
    expect(s().variant).toBeNull();
    await s().showOrder(6);
    expect(s().variant?.doc.n).toBe(6);
    expect(s().variant).not.toBe(paper);
    expect(s().history).toBe(order);
  });

  it('loses nothing when storage refuses the save: the order is the paper all the same', async () => {
    const paper = await open();
    const order = await dialed(8);
    disk.refuses = true;
    expect(await saveThisOne(order)).toBe(false);
    expect(s().history).toBe(order);
    expect(record(order.doc)).toBeUndefined();
    expect(disk.flakes.has(idOf(order.doc))).toBe(false);
    s().keepCutting();
    s().foldedBack();
    expect(s().history).toBe(order);
    s().undo();
    expect(s().history).toBe(paper);
  });

  it('has no number of its own and shows that of the flake it came from, before and after the save', async () => {
    const paper = await open();
    expect(shown(paper.doc)).toBe(1);
    const order = await dialed(12);
    const saved = saveThisOne(order);
    expect(shown(order.doc)).toBe(1);
    await saved;
    expect(shown(order.doc)).toBe(1);
    expect(record(order.doc)).toMatchObject({ variantOf: 1 });
    expect(record(order.doc)?.ordinal).toBeUndefined();
    expect(s().highest).toBe(1);
    // The next paper of the visitor's own is the second, not the third.
    expect(shown(commit(newHistory(6), snip(0.9)).doc)).toBe(2);
  });

  it('is marked with the number of its flake though Keep cutting came before the write', async () => {
    await open();
    const order = await dialed(8);
    const saved = saveThisOne(order);
    s().keepCutting();
    s().foldedBack();
    await saved;
    expect(record(order.doc)).toMatchObject({ variantOf: 1 });
    expect(s().highest).toBe(1);
  });

  it('keeps the number of its flake when storage refuses the save', async () => {
    const paper = await open();
    const order = await dialed(8);
    disk.refuses = true;
    expect(await saveThisOne(order)).toBe(false);
    expect(record(order.doc)).toBeUndefined();
    expect(shown(order.doc)).toBe(1);
    expect(shown(paper.doc)).toBe(1);
    // Unfolded again once storage answers, it is saved as the order it is, with no number.
    disk.refuses = false;
    await s().keepOnShelf(order.doc, null);
    expect(record(order.doc)).toMatchObject({ variantOf: 1 });
    expect(record(order.doc)?.ordinal).toBeUndefined();
    expect(s().highest).toBe(1);
    expect(shown(order.doc)).toBe(1);
  });

  it('is not among the saved ones until storage has answered', async () => {
    await open();
    const order = await dialed(8);
    const saved = saveThisOne(order);
    expect(s().history).toBe(order);
    expect(s().shelf).toHaveLength(1);
    expect(record(order.doc)).toBeUndefined();
    await saved;
    expect(s().shelf).toHaveLength(2);
    expect(record(order.doc)).toMatchObject({ variantOf: 1 });
  });

  it('comes back after a new sheet, and the first paper after it', async () => {
    const paper = await open();
    const order = await dialed(8);
    await saveThisOne(order);
    s().newSnowflake();
    s().foldedBack();
    expect(s().discarded?.by).toBe('new');
    s().undo();
    expect(s().history).toBe(order);
    expect(s().discarded?.by).toBe('kept');
    s().undo();
    expect(s().history).toBe(paper);
  });

  it('is not made the paper with no order dialed, or once the flake has been left', async () => {
    const paper = await open();
    s().keepAsPaper();
    expect(s().history).toBe(paper);
    expect(s().discarded).toBeNull();
    const order = await dialed(8);
    useStore.setState({ mode: 'cutting' });
    s().keepAsPaper();
    expect(s().history).toBe(paper);
    expect(s().variant).toBe(order);
    expect(s().discarded).toBeNull();
  });
});
