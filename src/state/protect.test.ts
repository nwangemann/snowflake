import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CutSource, FlakeDocument } from '../core/document.ts';
import { commit, newHistory } from '../core/history.ts';
import { documentId } from '../core/naming.ts';
import type { ShelfFlake } from './db.ts';

/** The database, in memory. */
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

const flake = (x: number): FlakeDocument => commit(newHistory(6), snip(x)).doc;

/** The store and the database module, loaded afresh: as a page that has just opened. */
async function page() {
  vi.resetModules();
  const { useStore, shelved } = await import('./store.ts');
  useStore.setState({ restored: true });
  return { s: () => useStore.getState(), shelved };
}

/** What the browser is asked, in order. */
let asked: string[];

/** A browser whose storage answers `persisted()` and `persist()` in these ways. */
function browser(persisted: () => Promise<boolean>, persist: () => Promise<boolean>): void {
  vi.stubGlobal('navigator', {
    storage: {
      persisted: () => {
        asked.push('persisted');
        return persisted();
      },
      persist: () => {
        asked.push('persist');
        return persist();
      },
    },
  });
}

/** Long enough for everything a save set going to have run. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  disk.flakes.clear();
  disk.highest = 0;
  disk.refuses = false;
  asked = [];
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('asking the browser to keep what is saved', () => {
  it('happens once, when the first snowflake is saved, and not again for the second', async () => {
    browser(
      async () => false,
      async () => true,
    );
    const { s } = await page();
    expect(asked).toEqual([]);
    await s().keepOnShelf(flake(0.2), null);
    await settled();
    expect(asked).toEqual(['persisted', 'persist']);
    await s().keepOnShelf(flake(0.4), null);
    await settled();
    expect(asked).toEqual(['persisted', 'persist']);
    expect(s().shelf).toHaveLength(2);
  });

  it('is not done when the browser already keeps it', async () => {
    browser(
      async () => true,
      async () => true,
    );
    const { s } = await page();
    await s().keepOnShelf(flake(0.2), null);
    await settled();
    expect(asked).toEqual(['persisted']);
  });

  it('is not done for a snowflake that was saved already', async () => {
    browser(
      async () => false,
      async () => true,
    );
    const doc = flake(0.2);
    disk.flakes.set(documentId(doc), {
      id: documentId(doc),
      doc,
      name: '',
      number: 0,
      createdAt: 1,
      thumb: null,
      ordinal: 1,
    });
    disk.highest = 1;
    const { s } = await page();
    await s().keepOnShelf(doc, null);
    await settled();
    expect(asked).toEqual([]);
  });

  it('is not done for a folded paper that a new sheet put away', async () => {
    browser(
      async () => false,
      async () => true,
    );
    const { s, shelved } = await page();
    s().commitCut(snip(0.2));
    s().startNew();
    await shelved();
    await settled();
    expect(s().shelf?.map((f) => f.folded)).toEqual([true]);
    expect(asked).toEqual([]);
  });

  it('is not done when the snowflake could not be saved', async () => {
    browser(
      async () => false,
      async () => true,
    );
    disk.refuses = true;
    const { s } = await page();
    await s().keepOnShelf(flake(0.2), null);
    await settled();
    expect(asked).toEqual([]);
  });

  it.each([
    ['refuses', async (): Promise<boolean> => false],
    ['fails', (): Promise<boolean> => Promise.reject(new Error('no'))],
    [
      'throws',
      (): Promise<boolean> => {
        throw new Error('no');
      },
    ],
  ] as const)('changes nothing when the browser %s', async (_, persist) => {
    browser(async () => false, persist);
    const { s } = await page();
    const doc = flake(0.2);
    await s().keepOnShelf(doc, null);
    await settled();
    expect(asked).toEqual(['persisted', 'persist']);
    expect(s().shelf?.map((f) => f.id)).toEqual([documentId(doc)]);
    expect(s().highest).toBe(1);
  });

  it('does not hold the save up while the browser has not answered', async () => {
    // A browser may put the question to the visitor and wait for as long as they take.
    browser(
      async () => false,
      () => new Promise<boolean>(() => {}),
    );
    const { s } = await page();
    const doc = flake(0.2);
    const saved = s()
      .keepOnShelf(doc, null)
      .then(() => 'saved');
    expect(
      await Promise.race([
        saved,
        settled()
          .then(settled)
          .then(() => 'waiting'),
      ]),
    ).toBe('saved');
    expect(asked).toEqual(['persisted', 'persist']);
    expect(s().shelf?.map((f) => f.id)).toEqual([documentId(doc)]);
  });

  it('is not done again on a later visit when the question was left with the visitor', async () => {
    const kept = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => void kept.set(key, value),
      removeItem: (key: string) => void kept.delete(key),
    });
    browser(
      async () => false,
      () => new Promise<boolean>(() => {}),
    );
    const first = await page();
    await first.s().keepOnShelf(flake(0.2), null);
    await settled();
    expect(asked).toEqual(['persisted', 'persist']);
    const second = await page();
    await second.s().keepOnShelf(flake(0.4), null);
    await settled();
    expect(asked).toEqual(['persisted', 'persist']);
  });

  it('is done again on a later visit when the browser answered by itself', async () => {
    const kept = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => void kept.set(key, value),
      removeItem: (key: string) => void kept.delete(key),
    });
    browser(
      async () => false,
      async () => false,
    );
    const first = await page();
    await first.s().keepOnShelf(flake(0.2), null);
    await settled();
    const second = await page();
    await second.s().keepOnShelf(flake(0.4), null);
    await settled();
    expect(asked).toEqual(['persisted', 'persist', 'persisted', 'persist']);
    expect(kept.size).toBe(0);
  });

  it('changes nothing when the browser cannot say whether it keeps it', async () => {
    browser(
      () => Promise.reject(new Error('no')),
      async () => true,
    );
    const { s } = await page();
    await s().keepOnShelf(flake(0.2), null);
    await settled();
    expect(asked).toEqual(['persisted']);
    expect(s().shelf).toHaveLength(1);
  });

  it.each([
    ['no storage manager', {}],
    ['a storage manager that cannot be asked', { storage: {} }],
  ])('changes nothing in a browser with %s', async (_, navigator) => {
    vi.stubGlobal('navigator', navigator);
    const { s } = await page();
    const doc = flake(0.2);
    await s().keepOnShelf(doc, null);
    await settled();
    expect(s().shelf?.map((f) => f.id)).toEqual([documentId(doc)]);
  });

  it('changes nothing where there is no browser at all', async () => {
    vi.stubGlobal('navigator', undefined);
    const { s } = await page();
    await s().keepOnShelf(flake(0.2), null);
    await settled();
    expect(s().shelf).toHaveLength(1);
  });
});
