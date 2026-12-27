import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CutSource, FlakeDocument } from '../core/document.ts';
import { commit, newHistory } from '../core/history.ts';
import { documentId } from '../core/naming.ts';
import { AUTOSAVE_MS, INTRO_SEEN_KEY, UNFOLDED_KEY } from './constants.ts';
import {
  memoryChannels,
  memoryDb,
  memoryLocks,
  memoryStorage,
  type MemoryDb,
  type MemoryLocks,
} from './db.fixtures.ts';
import type { ShelfFlake } from './db.ts';
import type { AppState } from './store.ts';

// The browser drops the whole database under open pages, as Chromium can on a full device: what they
// know comes back. What a visitor deleted or cleared never does.

/** Longer than every wait there is. */
const LONG_MS = 120_000;
const SOON_MS = AUTOSAVE_MS + 100;
const RANDOM_TIMEOUT_MS = 60_000;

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
const flake = (x: number, ordinal: number) => ({
  id: documentId(paperOf(x)),
  doc: paperOf(x),
  name: '',
  number: 0,
  createdAt: ordinal,
  thumb: new Uint8Array([ordinal, 2, 3]).buffer,
  ordinal,
});
const three = [flake(0.2, 1), flake(0.3, 2), flake(0.4, 3)];
const [one, two, last] = three as [ShelfFlake, ShelfFlake, ShelfFlake];
const onTable = { doc: paperOf(0.6), redo: [] as CutSource[] };

let db: MemoryDb;
let locks: MemoryLocks;
let local: Map<string, string>;
let tabs: Tab[];

const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const stored = () => ([...db.stores.flakes.values()] as ShelfFlake[]).toSorted(byDate);
const byDate = (a: ShelfFlake, b: ShelfFlake) => a.createdAt - b.createdAt;
const ids = () => stored().map(({ id }) => id);
const highest = () => db.stores.work.get('highest');
const table = () => db.stores.work.get('current');
/** The browser drops the database; what is under way ends first. */
const drop = () => {
  db.stores.flakes = new Map();
  db.stores.work = new Map();
};

interface Tab {
  s: () => AppState;
  page: EventTarget;
  menu: () => Promise<void>;
  /** Unfolds this paper, as the card's save does. */
  unfold: (doc: FlakeDocument) => Promise<boolean>;
  remove: (of: ShelfFlake) => Promise<boolean>;
  close: () => Promise<void>;
}

async function openTab(): Promise<Tab> {
  const page = Object.assign(new EventTarget(), {
    location: { hash: '', pathname: '/', search: '' },
    history: {},
  });
  const { navigator, crash } = locks.tab();
  vi.stubGlobal('navigator', navigator);
  vi.stubGlobal('sessionStorage', memoryStorage(new Map()));
  vi.stubGlobal('window', page);
  vi.resetModules();
  const app = await import('./store.ts');
  const stop = app.connectAutosave();
  const s = () => app.useStore.getState();
  const tab: Tab = {
    s,
    page,
    menu: () => s().refreshShelf(),
    unfold: (doc) => s().keepOnShelf(doc, null),
    remove: async (of) => {
      app.useStore.setState({ opened: of, mode: 'present', origin: 'shelf', own: s().history });
      const done = await s().deleteFlake();
      app.useStore.setState({ opened: null, mode: 'cutting', origin: 'work', own: null });
      return done;
    },
    close: async () => {
      vi.stubGlobal('window', page);
      page.dispatchEvent(new Event('pagehide'));
      await wait(20);
      stop();
      crash();
      tabs = tabs.filter((other) => other !== tab);
    },
  };
  tabs.push(tab);
  await wait(50);
  return tab;
}

/** What another page's write to localStorage is in this tab. */
const heardOf = (tab: Tab, key: string | null, oldValue: string | null, newValue: string | null) =>
  tab.page.dispatchEvent(Object.assign(new Event('storage'), { key, oldValue, newValue }));

beforeEach(() => {
  vi.useFakeTimers();
  db = memoryDb();
  locks = memoryLocks();
  tabs = [];
  for (const record of three) db.stores.flakes.set(record.id, record);
  db.stores.work.set('highest', 3);
  db.stores.work.set('current', onTable);
  local = new Map([
    [INTRO_SEEN_KEY, '1'],
    [UNFOLDED_KEY, '1'],
  ]);
  vi.stubGlobal('indexedDB', db.indexedDB);
  vi.stubGlobal('BroadcastChannel', memoryChannels());
  vi.stubGlobal('localStorage', memoryStorage(local));
  vi.stubGlobal('document', { visibilityState: 'visible' });
});

afterEach(async () => {
  for (const tab of tabs) await tab.close();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('a database that the browser has dropped', () => {
  it('has every snowflake back with number, date and picture, and the paper on the table', async () => {
    const tab = await openTab();
    drop();
    const menu = tab.menu();
    await wait(500);
    expect(tab.s().shelf).toHaveLength(3);
    await wait(SOON_MS + 1000);
    await menu;
    expect(stored().map(({ id, ordinal, createdAt }) => [id, ordinal, createdAt])).toEqual(
      three.map(({ id, ordinal, createdAt }) => [id, ordinal, createdAt]),
    );
    expect(stored().map(({ thumb }) => thumb)).toEqual(three.map(({ thumb }) => thumb));
    expect([highest(), table()]).toEqual([3, onTable]);
    expect(tab.s().shelf).toHaveLength(3);
  });

  it('is noticed by the save of a cut', async () => {
    const tab = await openTab();
    drop();
    tab.s().commitCut(snip(0.8));
    await wait(LONG_MS);
    expect(ids()).toEqual(three.map(({ id }) => id));
    expect(table()).toMatchObject({ doc: paperOf(0.6, 0.8) });
  });

  it('is looked at before another snowflake is written to it', async () => {
    const tab = await openTab();
    drop();
    const kept = tab.unfold(paperOf(0.5));
    await wait(LONG_MS);
    expect(await kept).toBe(true);
    expect(stored()).toHaveLength(4);
    expect(stored().find(({ doc }) => documentId(doc) === documentId(paperOf(0.5)))?.ordinal).toBe(
      4,
    );
  });

  it('has them back though reading fails at first', async () => {
    const tab = await openTab();
    drop();
    db.refuses = () => true;
    void tab.menu();
    await wait(100);
    db.refuses = () => false;
    expect(tab.s().shelf).toBeNull();
    await wait(LONG_MS);
    expect(ids()).toEqual(three.map(({ id }) => id));
    expect(tab.s().shelf).toHaveLength(3);
  });

  it('is written to by nobody until storage takes them back', async () => {
    const tab = await openTab();
    drop();
    db.refuses = (kind, store) => kind === 'put' && store === 'flakes';
    const menu = tab.menu();
    await wait(1500);
    await menu;
    expect(tab.s().shelf).toBeNull();
    db.refuses = (kind, _, __, value) =>
      kind === 'put' && three.some(({ id }) => id === (value as ShelfFlake).id);
    const kept = tab.unfold(paperOf(0.5));
    await wait(3000);
    expect(await kept).toBe(false);
    expect(ids()).toEqual([]);
    db.refuses = () => false;
    await wait(LONG_MS);
    expect(ids()).toEqual(three.map(({ id }) => id));
  });

  it('is filled by a page that is open when a new one finds nothing', async () => {
    await openTab();
    drop();
    const tab = await openTab();
    await wait(LONG_MS);
    expect(ids()).toEqual(three.map(({ id }) => id));
    expect(tab.s().shelf).toHaveLength(3);
  });

  it('has back what each of two pages knows, once', async () => {
    const first = await openTab();
    const second = await openTab();
    await second.unfold(paperOf(0.5));
    drop();
    void first.menu();
    await wait(LONG_MS);
    expect(stored().map(({ ordinal }) => ordinal)).toEqual([1, 2, 3, 4]);
  });

  it('is told of when a copy is refused', async () => {
    const tab = await openTab();
    const refuse = async (act: () => void) => {
      const merged = tab.s().mergeWith(() => {
        act();
        return Promise.resolve(null);
      });
      await wait(3000);
      expect(await merged).toBeNull();
      return tab.s().afterRefusal;
    };
    expect(await refuse(() => {})).toBe('same');
    expect(await refuse(drop)).toBe('back');
    expect(
      await refuse(() => {
        drop();
        db.refuses = (kind) => kind === 'put';
      }),
    ).toBe('lost');
  });

  it('is told of when there were folded papers or only a paper on the table', async () => {
    const folded: Partial<ShelfFlake> = { ...one, folded: true, redo: [] };
    delete folded.ordinal;
    for (const flakes of [[folded], []]) {
      db.stores.flakes = new Map(flakes.map((paper) => [paper.id!, paper]));
      db.stores.work = new Map([['current', onTable]]);
      const tab = await openTab();
      const merged = tab.s().mergeWith(() => {
        drop();
        return Promise.resolve(null);
      });
      await wait(3000);
      await merged;
      expect(tab.s().afterRefusal).toBe('lost');
      await tab.close();
    }
  });
});

/** Everything a page does that looks at the saved ones. */
const goOn = async (tab: Tab) => {
  await wait(LONG_MS);
  void tab.menu();
  await wait(LONG_MS);
};

describe('what a visitor cleared or deleted', () => {
  it.each([0, 300, 900])('stays cleared, the marks going %i ms after the database', async (ms) => {
    const tab = await openTab();
    drop();
    void tab.menu();
    await wait(ms);
    local.clear();
    await goOn(tab);
    expect([ids(), highest()]).toEqual([[], undefined]);
    // Used again: the marks this page had are not set by it once more.
    tab.s().commitCut(snip(0.8));
    await wait(LONG_MS);
    tab.s().unfold();
    await goOn(tab);
    void tab.unfold(paperOf(0.5));
    await goOn(tab);
    expect(stored().map(({ ordinal }) => ordinal)).toEqual([1]);
  });

  it('stays cleared when this page unfolds before it has looked', async () => {
    local.delete(INTRO_SEEN_KEY);
    const tab = await openTab();
    drop();
    local.clear();
    tab.s().unfold();
    await goOn(tab);
    expect([ids(), local.has(UNFOLDED_KEY)]).toEqual([[], false]);
  });

  it('stays cleared when another page has set the marks anew', async () => {
    const tab = await openTab();
    drop();
    local.clear();
    local.set(INTRO_SEEN_KEY, '1').set(UNFOLDED_KEY, '1');
    heardOf(tab, INTRO_SEEN_KEY, null, '1');
    heardOf(tab, UNFOLDED_KEY, null, '1');
    await goOn(tab);
    expect(ids()).toEqual([]);
  });

  it('stays cleared when that was done while the page was kept for Back', async () => {
    const tab = await openTab();
    tab.page.dispatchEvent(new Event('pagehide'));
    await wait(100);
    drop();
    tab.page.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
    await goOn(tab);
    expect(ids()).toEqual([]);
  });

  it('stays deleted when all of it was deleted in another tab, also after a drop', async () => {
    const tab = await openTab();
    const other = await openTab();
    for (const record of three) await other.remove(record);
    await goOn(tab);
    expect([ids(), highest()]).toEqual([[], 3]);
    drop();
    await goOn(tab);
    expect(ids()).toEqual([]);
  });

  it.each([true, false])('stays deleted here or in another tab (%s) after a drop', async (here) => {
    const tab = await openTab();
    const other = await openTab();
    await (here ? tab : other).remove(two);
    drop();
    if (!here) await other.close();
    await goOn(tab);
    expect(ids()).toEqual([one.id, last.id]);
  });

  it.each([0, 500, 1000, 1010, 1040, 1050, 1051, 1052, 1055, 1060])(
    'stays deleted when it is deleted %i ms after the look at a drop began',
    async (ms) => {
      const tab = await openTab();
      const other = await openTab();
      drop();
      void tab.menu();
      await wait(ms);
      void other.remove(two);
      await goOn(tab);
      expect(ids()).toEqual([one.id, last.id]);
    },
  );

  it('is back after Undo, and after a drop that follows', async () => {
    const tab = await openTab();
    await tab.remove(two);
    await tab.s().undoDelete();
    drop();
    await goOn(tab);
    expect(ids()).toEqual(three.map(({ id }) => id));
  });
});

/** Seeded, so a run that fails can be run again. */
function random(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return state / 2_147_483_648;
  };
}

it(
  'loses nothing and brings nothing back, whatever two tabs do and whenever it is dropped',
  async () => {
    for (let seed = 1; seed <= Number(import.meta.env.VITE_SEEDS ?? 40); seed++) {
      for (const tab of tabs) await tab.close();
      drop();
      for (const record of three) db.stores.flakes.set(record.id, record);
      db.stores.work.set('highest', 3);
      const draw = random(seed * 7919);
      const pair = [await openTab(), await openTab()];
      /** What must be there, and what must not. */
      const there = new Map<string, ShelfFlake>(three.map((record) => [record.id, record]));
      const away = new Set<string>();
      const steps: string[] = [];
      for (let step = 0; step < 14; step++) {
        const at = Math.floor(draw() * 2);
        const tab = pair[at]!;
        const what = draw();
        if (what < 0.3) {
          const doc = paperOf(0.1 + step / 20, 0.12 + draw() / 2);
          steps.push(`${at} unfold ${documentId(doc)}`);
          const kept = tab.unfold(doc);
          await wait(LONG_MS);
          if (await kept)
            there.set(
              documentId(doc),
              stored().find((f) => f.id === documentId(doc))!,
            );
        } else if (what < 0.55 && there.size > 0) {
          const record = [...there.values()][Math.floor(draw() * there.size)]!;
          steps.push(`${at} delete ${record.id}`);
          there.delete(record.id);
          away.add(record.id);
          void tab.remove(record);
          await wait(draw() * 1500);
        } else if (what < 0.65) {
          const back = tab.s().deleted;
          steps.push(`${at} undo ${back?.id}`);
          if (back && away.delete(back.id)) there.set(back.id, back);
          void tab.s().undoDelete();
          await wait(LONG_MS);
        } else if (what < 0.85) {
          steps.push('drop');
          drop();
        } else {
          steps.push(`${at} menu`);
          void tab.menu();
          await wait(draw() * 1500);
        }
      }
      for (const tab of pair) void tab.menu();
      await wait(LONG_MS);
      const label = `seed ${seed}: ${steps.join(', ')}`;
      expect(
        ids().filter((id) => away.has(id)),
        label,
      ).toEqual([]);
      expect(
        [...there.keys()].filter((id) => !ids().includes(id)),
        label,
      ).toEqual([]);
      const numbers = stored().map(({ ordinal }) => ordinal);
      expect(new Set(numbers).size, label).toBe(numbers.length);
      // Then the visitor clears the site's data, with a look under way or not.
      if (draw() < 0.5) void pair[0]!.menu();
      drop();
      local.clear();
      for (const tab of pair) void tab.menu();
      await wait(LONG_MS);
      expect(ids(), label).toEqual([]);
      local.set(INTRO_SEEN_KEY, '1').set(UNFOLDED_KEY, '1');
    }
  },
  RANDOM_TIMEOUT_MS,
);
