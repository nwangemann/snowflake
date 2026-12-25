import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CutSource, FlakeDocument } from '../core/document.ts';
import { commit, historyFromDocument, newHistory } from '../core/history.ts';
import { documentId } from '../core/naming.ts';
import type { ShelfFlake } from './db.ts';
import { countOf, openShelf, shelved, useStore } from './store.ts';

/** The database, in memory: the records, the highest number given, and every write counted. */
const disk = vi.hoisted(() => {
  const flakes = new Map<string, unknown>();
  const state = {
    flakes,
    highest: 0,
    writes: 0,
    write<T extends { id: string }>(flake: T): void {
      state.writes += 1;
      flakes.set(flake.id, structuredClone(flake));
    },
  };
  return state;
});

vi.mock('./db.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./db.ts')>();
  const { numbering, saving } = await import('./shelf.ts');
  const read = (id: string | null) => (id === null ? null : actual.toFlake(disk.flakes.get(id)));
  const all = () => [...disk.flakes.values()].map(actual.toFlake).filter((flake) => flake !== null);
  return {
    ...actual,
    loadWork: async () => ({ is: 'none' }),
    saveWork: async () => true,
    loadFlakes: async () => all().toSorted((a, b) => b.createdAt - a.createdAt),
    loadHighest: async () => disk.highest,
    numberFlakes: async () => {
      const { given, highest } = numbering(all(), disk.highest);
      for (const flake of all())
        if (given.has(flake.id)) disk.write({ ...flake, ordinal: given.get(flake.id) });
      if (highest !== disk.highest) disk.writes += 1;
      disk.highest = highest;
      return highest;
    },
    keepFlake: async (flake: ShelfFlake, replaces: string | null) => {
      const { put, outcome, highest } = saving(read(flake.id), flake, read(replaces), disk.highest);
      if (outcome === 'added' && replaces !== null) disk.flakes.delete(replaces);
      if (put) disk.write(put);
      disk.highest = highest;
      return outcome;
    },
    restoreFlake: async (flake: ShelfFlake) => {
      disk.write(flake);
      return true;
    },
    removeFlake: async (id: string) => disk.flakes.delete(id) || true,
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

/**
 * A paper with one cut, never the same twice: the store remembers the flakes unfolded since it was
 * loaded, and no test's flake may carry on from another's.
 */
let place = 0.2;
const fresh = (n: 6 | 12 = 6): FlakeDocument => {
  place += 0.004;
  return commit(newHistory(n), snip(place)).doc;
};

const withCut = (flake: FlakeDocument, x: number): FlakeDocument =>
  commit(historyFromDocument(flake), snip(x)).doc;

const record = (flake: FlakeDocument) => s().shelf?.find((f) => f.id === idOf(flake));

/** The number the card shows for this flake. */
const shown = (flake: FlakeDocument) => countOf(flake, s().shelf ?? [], s().highest);

/** The paper is cut, unfolded and saved, and folded back. */
async function unfolded(flake: FlakeDocument): Promise<void> {
  useStore.setState({ history: historyFromDocument(flake), mode: 'cutting', origin: 'work' });
  await s().keepOnShelf(flake, null);
}

/** Opens a saved flake from the menu and deletes it. */
async function remove(flake: FlakeDocument): Promise<void> {
  await s().openFlake(idOf(flake));
  expect(s().mode).toBe('present');
  expect(await s().deleteFlake()).toBe(true);
  s().foldedBack();
}

/** An order of the open flake `source`, kept from the dial. */
async function keptFromDial(source: FlakeDocument): Promise<FlakeDocument> {
  const order = fresh(12);
  useStore.setState({
    history: historyFromDocument(source),
    variant: historyFromDocument(order),
    mode: 'present',
    origin: 'work',
  });
  await s().keepBeside(order, null);
  useStore.setState({ variant: null, mode: 'cutting' });
  return order;
}

let a: FlakeDocument;
let b: FlakeDocument;
let c: FlakeDocument;

beforeEach(async () => {
  await shelved();
  disk.flakes.clear();
  disk.highest = 0;
  disk.writes = 0;
  useStore.setState(useStore.getInitialState(), true);
  useStore.setState({ restored: true });
  await openShelf();
  [a, b, c] = [fresh(), fresh(), fresh()];
  for (const flake of [a, b, c]) await unfolded(flake);
});

describe('the number of a snowflake', () => {
  it('is given in the order they were unfolded, and shown the same before and after the save', async () => {
    expect([a, b, c].map((flake) => record(flake)?.ordinal)).toEqual([1, 2, 3]);
    const next = fresh();
    expect(shown(next)).toBe(4);
    await unfolded(next);
    expect(record(next)?.ordinal).toBe(4);
    expect(shown(next)).toBe(4);
  });

  it('leaves a gap when another one is deleted', async () => {
    await remove(b);
    expect([shown(a), shown(c)]).toEqual([1, 3]);
    const next = fresh();
    expect(shown(next)).toBe(4);
    await unfolded(next);
    expect(record(next)?.ordinal).toBe(4);
    expect([record(a)?.ordinal, record(c)?.ordinal]).toEqual([1, 3]);
  });

  it('is not given again when the newest one is deleted', async () => {
    await remove(c);
    s().dismissDelete();
    expect(s().highest).toBe(3);
    const next = fresh();
    expect(shown(next)).toBe(4);
    await unfolded(next);
    expect(record(next)?.ordinal).toBe(4);
  });

  it('comes back with a delete that is undone', async () => {
    await remove(b);
    expect(record(b)).toBeUndefined();
    await s().undoDelete();
    expect(record(b)?.ordinal).toBe(2);
    expect(shown(b)).toBe(2);
    expect(s().highest).toBe(3);
  });

  it('stays with a flake that is cut further and unfolded again', async () => {
    // It was first unfolded some time ago: the date stays with it too.
    (disk.flakes.get(idOf(a)) as ShelfFlake).createdAt = 1000;
    await s().refreshShelf();
    const further = withCut(a, 0.75);
    expect(shown(further)).toBe(1);
    await unfolded(further);
    expect(record(a)).toBeUndefined();
    expect(record(further)?.ordinal).toBe(1);
    expect(record(further)?.createdAt).toBe(1000);
    expect(s().highest).toBe(3);
    expect(shown(fresh())).toBe(4);
  });
});

describe('records saved before numbers were kept', () => {
  beforeEach(() => {
    disk.flakes.clear();
    disk.highest = 0;
    const old = (flake: FlakeDocument, createdAt: number, more: object = {}) =>
      disk.flakes.set(idOf(flake), {
        id: idOf(flake),
        doc: flake,
        name: '',
        number: 0,
        createdAt,
        thumb: null,
        ...more,
      });
    old(a, 50);
    old(b, 10);
    old(c, 30);
    old(fresh(), 20, { folded: true, redo: [] });
    disk.writes = 0;
  });

  it('get theirs once, in the order they were made', async () => {
    await openShelf();
    expect([b, c, a].map((flake) => record(flake)?.ordinal)).toEqual([1, 2, 3]);
    expect(s().shelf?.filter((flake) => flake.ordinal === undefined)).toHaveLength(1);
    expect(s().highest).toBe(3);
    expect(shown(fresh())).toBe(4);
  });

  it('are left alone by every later start', async () => {
    await openShelf();
    const writes = disk.writes;
    const before = structuredClone([...disk.flakes.values()]);
    await openShelf();
    expect(disk.writes).toBe(writes);
    expect([...disk.flakes.values()]).toEqual(before);
    expect(s().highest).toBe(3);
  });
});

describe('an order kept from the dial', () => {
  it('takes no number of its own and shows the number of the flake it came from', async () => {
    const order = await keptFromDial(b);
    expect(record(order)).toBeDefined();
    expect(record(order)?.ordinal).toBeUndefined();
    expect(record(order)?.variantOf).toBe(2);
    expect(shown(order)).toBe(2);
    expect(s().highest).toBe(3);
  });

  it('does not make the next new flake skip a number', async () => {
    await keptFromDial(c);
    const next = fresh();
    expect(shown(next)).toBe(4);
    await unfolded(next);
    expect(record(next)?.ordinal).toBe(4);
  });

  it('is not numbered by a later start', async () => {
    const order = await keptFromDial(a);
    await openShelf();
    expect(record(order)?.ordinal).toBeUndefined();
    expect(s().highest).toBe(3);
  });

  it('shows no number when the flake it came from is not known', async () => {
    const order = fresh(12);
    disk.write({ ...(disk.flakes.get(idOf(a)) as ShelfFlake), id: idOf(order), doc: order });
    const kept = disk.flakes.get(idOf(order)) as ShelfFlake;
    delete kept.ordinal;
    kept.variantOf = null;
    await s().refreshShelf();
    expect(record(order)?.variantOf).toBeNull();
    expect(shown(order)).toBeNull();
  });
});

describe('a paper put away folded', () => {
  it('has no number until it is unfolded', async () => {
    const paper = fresh();
    useStore.setState({ history: historyFromDocument(paper) });
    s().startNew(8);
    await shelved();
    expect(record(paper)?.folded).toBe(true);
    expect(record(paper)?.ordinal).toBeUndefined();
    expect(s().highest).toBe(3);
    await openShelf();
    expect(record(paper)?.ordinal).toBeUndefined();
    expect(shown(paper)).toBe(4);
    await unfolded(paper);
    expect(record(paper)?.folded).toBeUndefined();
    expect(record(paper)?.ordinal).toBe(4);
    expect(s().highest).toBe(4);
  });
});
