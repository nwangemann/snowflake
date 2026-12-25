import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CutSource, FlakeDocument } from '../core/document.ts';
import { commit, historyFromDocument, newHistory, undo } from '../core/history.ts';
import { documentId } from '../core/naming.ts';
import type { ShelfFlake } from './db.ts';
import { shelved, useStore, type Discarded, type Mode } from './store.ts';

/** The database, in memory: what was written under each id, and whether storage refuses. */
const disk = vi.hoisted(() => {
  const flakes = new Map<string, unknown>();
  const state = {
    flakes,
    refuses: false,
    writes: 0,
    write(flake: { id: string }): void {
      state.writes += 1;
      flakes.set(flake.id, structuredClone(flake));
    },
  };
  return state;
});

vi.mock('./db.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./db.ts')>();
  const { keeping } = await import('./shelf.ts');
  const read = (id: string) => actual.toFlake(disk.flakes.get(id));
  return {
    ...actual,
    loadWork: async () => ({ is: 'none' }),
    saveWork: async () => true,
    loadFlakes: async () =>
      disk.refuses
        ? null
        : [...disk.flakes.values()]
            .map(actual.toFlake)
            .filter((flake) => flake !== null)
            .toSorted((a, b) => b.createdAt - a.createdAt),
    keepFlake: async (flake: ShelfFlake, replaces: string | null) => {
      if (disk.refuses) return null;
      const { put, outcome } = keeping(read(flake.id), flake);
      if (outcome === 'added' && replaces !== null) disk.flakes.delete(replaces);
      if (put) disk.write(put);
      return outcome;
    },
    restoreFlake: async (flake: ShelfFlake) => {
      if (!disk.refuses) disk.write(flake);
      return !disk.refuses;
    },
    removeFlake: async (id: string) => {
      if (!disk.refuses) disk.flakes.delete(id);
      return !disk.refuses;
    },
    removeIfWork: async () => false,
    removeFolded: async (id: string) => {
      if (!disk.refuses && read(id)?.folded) disk.flakes.delete(id);
      return !disk.refuses;
    },
  };
});

const s = () => useStore.getState();
const doc = () => s().history.doc;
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

/** A document with one cut, told apart by where the cut is. */
const cutAt = (x: number): FlakeDocument => commit(newHistory(6), snip(x)).doc;

const withCut = (flake: FlakeDocument, x: number): FlakeDocument =>
  commit(historyFromDocument(flake), snip(x)).doc;

/** Opens a saved flake from the menu and chooses Keep cutting. */
async function keepCutting(flake: FlakeDocument): Promise<void> {
  await s().openFlake(idOf(flake));
  expect(s().mode).toBe('present');
  s().keepCutting();
  s().foldedBack();
  expect(doc()).toEqual(flake);
}

/** Leaves a cut pending, as a stamp dropped and not yet confirmed is: `settle` commits it, once. */
function pend(x: number): void {
  s().setSettle(() => {
    s().setSettle(() => {});
    s().commitCut(snip(x));
  });
}

/** The page loaded again: nothing in memory but what was saved. */
async function reload(table: FlakeDocument): Promise<void> {
  await shelved();
  useStore.setState(useStore.getInitialState(), true);
  useStore.setState({ history: historyFromDocument(table), restored: true });
  await s().refreshShelf();
}

const record = (flake: FlakeDocument) => s().shelf?.find((f) => f.id === idOf(flake));

/** Every paper the offer still holds. */
function onOffer(): FlakeDocument[] {
  const held: FlakeDocument[] = [];
  for (let d: Discarded | null = s().discarded; d; d = d.earlier) held.push(d.before.doc);
  return held;
}

/** Where a replaced paper can be found: on the table, on offer or among the saved ones. */
function reachable(paper: FlakeDocument): boolean {
  const id = idOf(paper);
  return idOf(doc()) === id || onOffer().some((d) => idOf(d) === id) || record(paper) !== undefined;
}

let first: FlakeDocument;
let second: FlakeDocument;
let work: FlakeDocument;

beforeEach(async () => {
  disk.flakes.clear();
  disk.refuses = false;
  disk.writes = 0;
  first = cutAt(0.3);
  second = cutAt(0.5);
  work = withCut(cutAt(0.2), 0.7);
  for (const [i, d] of [first, second].entries())
    disk.flakes.set(idOf(d), {
      id: idOf(d),
      doc: d,
      name: '',
      number: 0,
      createdAt: i,
      thumb: null,
    });
  useStore.setState(useStore.getInitialState(), true);
  useStore.setState({ history: historyFromDocument(work), restored: true });
  await s().refreshShelf();
  expect(s().shelf).toHaveLength(2);
});

/** Each chain of replacements, returning the papers with cuts that it replaced. */
const chains: [string, () => Promise<FlakeDocument[]>][] = [
  [
    'a new sheet',
    async () => {
      s().startNew(8);
      return [work];
    },
  ],
  [
    'Keep cutting',
    async () => {
      await keepCutting(first);
      return [work];
    },
  ],
  [
    'Keep cutting, then a new sheet',
    async () => {
      await keepCutting(first);
      s().startNew(8);
      return [work, first];
    },
  ],
  [
    'a new sheet, then Keep cutting',
    async () => {
      s().startNew(8);
      await keepCutting(first);
      return [work];
    },
  ],
  [
    'Keep cutting twice',
    async () => {
      await keepCutting(first);
      await keepCutting(second);
      return [work, first];
    },
  ],
  [
    'three in a row',
    async () => {
      await keepCutting(first);
      s().startNew(8);
      await keepCutting(second);
      return [work, first];
    },
  ],
  [
    'several new sheets with nothing cut on them',
    async () => {
      await keepCutting(first);
      s().startNew(8);
      s().startNew(12);
      s().startNew(4, 'pointed');
      return [work, first];
    },
  ],
  [
    'new sheets with a cut on each',
    async () => {
      s().startNew(8);
      s().commitCut(snip(0.4));
      const eight = doc();
      s().startNew(12, 'round');
      s().commitCut(snip(0.4));
      const twelve = doc();
      s().startNew(4);
      return [work, eight, twelve];
    },
  ],
  [
    'a new sheet with a cut still pending',
    async () => {
      pend(0.6);
      s().startNew(8);
      return [withCut(work, 0.6)];
    },
  ],
  [
    'a new sheet, then Undo, then another',
    async () => {
      s().startNew(8);
      s().undoNew();
      expect(doc()).toEqual(work);
      s().startNew(12);
      return [work];
    },
  ],
];

/** What can happen next, after which the offer is gone. */
const endings: [string, () => Promise<void>][] = [
  ['the offer has run out', async () => s().dismissNew()],
  [
    'the paper on the table is cut',
    async () => {
      s().commitCut(snip(0.45));
      // The message lets the offer go at the first change to the paper.
      s().dismissNew();
    },
  ],
  ['the page is loaded again', async () => reload(doc())],
];

describe.each(chains)('after %s', (_, chain) => {
  it.each(endings)('every replaced paper with cuts can be found once %s', async (__, ending) => {
    const replaced = await chain();
    for (const paper of replaced) expect(reachable(paper)).toBe(true);
    await ending();
    await shelved();
    expect(s().discarded).toBeNull();
    for (const paper of replaced) expect(reachable(paper)).toBe(true);
    // A saved flake stays a flake, and the paper on the table is not among the folded ones.
    expect(record(first)).toMatchObject({ createdAt: 0 });
    expect(record(first)?.folded).toBeUndefined();
    expect(record(second)?.folded).toBeUndefined();
    expect(record(doc())?.folded).toBeUndefined();
    // Whatever is neither a flake nor on the table was put away folded, once.
    const put = replaced.filter(
      (p) => idOf(p) !== idOf(doc()) && idOf(p) !== idOf(first) && idOf(p) !== idOf(second),
    );
    for (const paper of put) expect(record(paper)?.folded).toBe(true);
    expect(s().shelf).toHaveLength(2 + put.length);
    expect(disk.flakes.size).toBe(2 + put.length);
  });
});

describe('a paper that is replaced', () => {
  it('is saved at that moment, before anything else happens', async () => {
    s().startNew(8);
    expect(record(work)?.folded).toBe(true);
    await shelved();
    expect(record(work)).toMatchObject({ folded: true, doc: work, redo: [], thumb: null });
  });

  it('is not saved without a cut of the visitor’s own', async () => {
    for (const shape of ['plain', 'round', 'pointed'] as const) {
      s().setHistory(newHistory(6, shape));
      s().startNew(8);
    }
    s().setHistory(undo(historyFromDocument(cutAt(0.2))));
    s().startNew(8);
    await shelved();
    expect(s().shelf).toHaveLength(2);
    expect(disk.writes).toBe(0);
  });

  it('is not marked folded when it is a saved flake', async () => {
    s().setHistory(historyFromDocument(first));
    s().startNew(8);
    await shelved();
    expect(s().shelf).toHaveLength(2);
    expect(record(first)?.folded).toBeUndefined();
    expect(disk.writes).toBe(0);
  });

  it('is saved once, however often it is replaced and brought back', async () => {
    s().startNew(8);
    await shelved();
    const put = record(work);
    for (let i = 0; i < 3; i += 1) {
      s().undoNew();
      expect(record(work)).toBeUndefined();
      s().startNew(12);
      expect(record(work)?.folded).toBe(true);
    }
    await shelved();
    expect(s().shelf).toHaveLength(3);
    expect(record(work)).toEqual({ ...put, createdAt: expect.any(Number) });
    expect(disk.flakes.size).toBe(3);
  });

  it('leaves the saved snowflakes when Undo brings it back', async () => {
    s().startNew(8);
    await shelved();
    s().undoNew();
    await shelved();
    expect(doc()).toEqual(work);
    expect(record(work)).toBeUndefined();
    expect(s().shelf).toHaveLength(2);
    // Storage lets go of the record only as it saves the paper as the work, which nothing here does.
    expect(disk.flakes.size).toBe(3);
  });

  it('changes nothing that is saved when storage refuses every write', async () => {
    const before = s().shelf;
    disk.refuses = true;
    s().startNew(8);
    expect(s().discarded?.before.doc).toEqual(work);
    await shelved();
    disk.refuses = false;
    await s().refreshShelf();
    expect(s().shelf).toEqual(before);
    s().undoNew();
    expect(doc()).toEqual(work);
    await shelved();
    expect(s().shelf).toEqual(before);
  });

  it('is not written when this browser keeps nothing', async () => {
    useStore.setState({ shelf: null });
    s().startNew(8);
    expect(s().discarded?.before.doc).toEqual(work);
    await shelved();
    expect(disk.writes).toBe(0);
  });
});

describe('a folded paper that is tapped', () => {
  let cut: FlakeDocument;
  let other: FlakeDocument;
  const modes: Mode[] = [];

  beforeEach(async () => {
    // Three cuts with the last undone, put away by a new sheet, which then gets a cut.
    s().setHistory(undo(commit(historyFromDocument(work), snip(0.45))));
    cut = doc();
    s().startNew(8);
    s().commitCut(snip(0.4));
    other = doc();
    await shelved();
    s().dismissNew();
    modes.length = 0;
    useStore.subscribe((state) => modes.push(state.mode));
  });

  it('comes back to be cut, with its cuts and its undone cuts, and is never shown open', async () => {
    await s().openFlake(idOf(cut));
    expect(s().mode).toBe('cutting');
    expect(s().origin).toBe('work');
    expect(modes).not.toContain('present');
    expect(modes).not.toContain('revealing');
    expect(doc()).toEqual(cut);
    expect(s().history.redo).toHaveLength(1);
    s().redo();
    expect(doc()).toEqual(withCut(work, 0.45));
  });

  it('leaves the saved snowflakes, and the paper it displaced is put away', async () => {
    await s().openFlake(idOf(cut));
    await shelved();
    expect(record(cut)).toBeUndefined();
    expect(record(other)?.folded).toBe(true);
    expect(s().shelf).toHaveLength(3);
    expect(s().discarded).toMatchObject({ by: 'shelf' });
    expect(s().discarded?.after).toBe(s().history);
  });

  it('goes back where it was at Undo, with the paper it displaced on the table', async () => {
    const before = s().shelf;
    await s().openFlake(idOf(cut));
    await shelved();
    s().undoNew();
    expect(doc()).toEqual(other);
    await shelved();
    expect(s().shelf).toEqual(before);
    expect(s().discarded).toBeNull();
  });

  it('is found after a reload when it was displaced again', async () => {
    await s().openFlake(idOf(cut));
    await reload(doc());
    expect(doc()).toEqual(cut);
    expect(record(other)?.folded).toBe(true);
    await s().openFlake(idOf(other));
    expect(doc()).toEqual(other);
    await shelved();
    expect(record(cut)?.folded).toBe(true);
    expect(record(other)).toBeUndefined();
  });

  it('keeps a cut that was still pending on the paper it displaces', async () => {
    pend(0.6);
    await s().openFlake(idOf(cut));
    await shelved();
    expect(doc()).toEqual(cut);
    expect(record(withCut(other, 0.6))?.folded).toBe(true);
    s().undoNew();
    expect(doc()).toEqual(withCut(other, 0.6));
  });

  it('does nothing while a flake is open', async () => {
    await s().openFlake(idOf(first));
    expect(s().mode).toBe('present');
    await s().openFlake(idOf(cut));
    expect(s().mode).toBe('present');
    expect(doc()).toEqual(first);
    expect(record(cut)?.folded).toBe(true);
  });
});

describe('a folded paper that is unfolded', () => {
  it('becomes a flake in the place of its folded record', async () => {
    // A record left behind by another tab: the paper is on the table and still marked folded.
    disk.flakes.set(idOf(work), {
      id: idOf(work),
      doc: work,
      name: '',
      number: 0,
      createdAt: 5,
      thumb: null,
      folded: true,
      redo: [],
    });
    await s().refreshShelf();
    await s().keepOnShelf(work, null);
    expect(record(work)).toBeDefined();
    expect(record(work)?.folded).toBeUndefined();
    expect(record(work)?.createdAt).toBeGreaterThan(5);
    expect(s().shelf).toHaveLength(3);
  });
});

describe('a folded paper that is deleted', () => {
  it('offers no Undo when it was unfolded meanwhile, so the flake is never written over', async () => {
    s().startNew(8);
    await shelved();
    expect(record(work)?.folded).toBe(true);
    // Another tab took the paper back and unfolded it: storage holds the flake, not the paper.
    const { folded: _, redo: __, ...flake } = record(work)!;
    disk.write(flake);
    expect(await s().deleteFolded(idOf(work))).toBe(true);
    expect(s().deleted).toBeNull();
    await s().undoDelete();
    expect(record(work)).toBeDefined();
    expect(record(work)?.folded).toBeUndefined();
  });

  it('can be brought back when it was really taken away', async () => {
    s().startNew(8);
    await shelved();
    expect(await s().deleteFolded(idOf(work))).toBe(true);
    expect(record(work)).toBeUndefined();
    expect(s().deleted?.id).toBe(idOf(work));
    await s().undoDelete();
    expect(record(work)?.folded).toBe(true);
  });
});
