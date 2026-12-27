import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { encode } from '../core/codec.ts';
import type { CutSource, FlakeDocument } from '../core/document.ts';
import { commit, newHistory } from '../core/history.ts';
import { AUTOSAVE_MS } from './constants.ts';
import {
  memoryChannels,
  memoryDb,
  memoryLocks,
  memoryStorage,
  type MemoryDb,
} from './db.fixtures.ts';
import type { ShelfFlake } from './db.ts';

/** Seventy visits, the page loaded afresh for each: 4 s on a quiet machine, 5 on a very busy one. */
const VISITS_TIMEOUT_MS = 30_000;

// A snowflake opened from a link: it is shown again for as long as its link is in the address, and
// never costs, hides or doubles anything of the visitor's own.

const LONG_MS = 60_000;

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

const mine = { doc: paperOf(0.3), redo: [] as CutSource[] };
const gift = paperOf(0.45);
const second = paperOf(0.55, 0.7);
const linkTo = async (doc: FlakeDocument) => `#f=${await encode(doc)}`;

let db: MemoryDb;
let locks: ReturnType<typeof memoryLocks>;
let local: Map<string, string>;
let page: EventTarget;
let location: { hash: string; pathname: string; search: string; reload: () => void };
/** How often the page asked to be loaded again, and whether it says that it is an installed app. */
let reloads = 0;
let standalone = false;
let app: typeof import('./store.ts');
let close = () => {};
let crash = () => {};

const s = () => app.useStore.getState();
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const current = () => (db.stores.work.get('current') as typeof mine | undefined)?.doc;
const records = () => [...db.stores.flakes.values()] as ShelfFlake[];

/** Loads the page at the address as it is, in this tab. */
async function load(): Promise<void> {
  close();
  crash();
  page = new EventTarget();
  const tab = locks.tab();
  ({ crash } = tab);
  const navigator = { ...tab.navigator, standalone };
  const matchMedia = (query: string) => ({ matches: standalone && query.includes('standalone') });
  vi.stubGlobal('navigator', navigator);
  const history = {
    state: null,
    replaceState: (_: unknown, _title: string, url: string) => {
      location.hash = url.includes('#') ? url.slice(url.indexOf('#')) : '';
    },
  };
  vi.stubGlobal('window', Object.assign(page, { location, history, navigator, matchMedia }));
  vi.resetModules();
  app = await import('./store.ts');
  close = app.connectAutosave();
}
/** The same, until everything has been read. */
async function open(hash = location.hash): Promise<void> {
  location.hash = hash;
  await load();
  await vi.waitFor(() => expect(s().restored).toBe(true));
}
/** The address changes under the page, by hand or by Back and Forward. */
async function goTo(hash: string): Promise<void> {
  const before = reloads;
  location.hash = hash;
  page.dispatchEvent(new Event('hashchange'));
  // Links are read by the platform's own streams, which the faked clock does not drive.
  await vi.waitFor(() => expect(reloads).toBe(before + 1));
  page.dispatchEvent(new Event('pagehide'));
  await open();
}
const revealed = () => app.useStore.setState({ mode: 'present' });

beforeEach(() => {
  vi.useFakeTimers();
  db = memoryDb();
  db.stores.work.set('current', mine);
  locks = memoryLocks();
  local = new Map();
  reloads = 0;
  standalone = false;
  location = { hash: '', pathname: '/', search: '', reload: () => (reloads += 1) };
  vi.stubGlobal('indexedDB', db.indexedDB);
  vi.stubGlobal('localStorage', memoryStorage(local));
  vi.stubGlobal('document', { visibilityState: 'hidden' });
  vi.stubGlobal('BroadcastChannel', memoryChannels());
});

afterEach(async () => {
  await wait(LONG_MS);
  close();
  crash();
  close = () => {};
  crash = () => {};
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('a shared snowflake', () => {
  it('is shown again by every reload until Make your own, and then the own paper is', async () => {
    const link = await linkTo(gift);
    await open(link);
    for (let i = 0; i < 3; i += 1) {
      expect(s()).toMatchObject({ origin: 'shared', mode: 'revealing' });
      expect(s().history.doc).toEqual(gift);
      expect(s().own?.doc).toEqual(mine.doc);
      expect(location.hash).toBe(link);
      await wait(AUTOSAVE_MS * 2);
      await open();
    }
    revealed();
    s().makeYourOwn();
    // At once, before it has folded back.
    expect(location.hash).toBe('');
    await open();
    expect(s()).toMatchObject({ origin: 'work', mode: 'cutting' });
    expect(s().history.doc).toEqual(mine.doc);
    await wait(LONG_MS);
    expect(current()).toEqual(mine.doc);
    expect(records()).toEqual([]);
  });

  it('keeps its link while Make your own does nothing yet', async () => {
    const link = await linkTo(gift);
    await open(link);
    revealed();
    app.useStore.setState({ ready: false });
    s().makeYourOwn();
    expect(location.hash).toBe(link);
  });

  it('gives way to a second link, and is back with Back', async () => {
    const [first, other] = [await linkTo(gift), await linkTo(second)];
    await open(first);
    await goTo(other);
    expect(s().history.doc).toEqual(second);
    expect(location.hash).toBe(other);
    await goTo(first);
    expect(s().history.doc).toEqual(gift);
    expect(s().own?.doc).toEqual(mine.doc);
    expect(current()).toEqual(mine.doc);
  });

  it('leaves alone a second link that is put there as Make your own is pressed', async () => {
    const other = await linkTo(second);
    await open(await linkTo(gift));
    revealed();
    location.hash = other;
    s().makeYourOwn();
    expect(location.hash).toBe(other);
  });

  it.each(['', '#', '#top'])(
    'gives way to the own paper when its link leaves the address (%j)',
    async (hash) => {
      await open(await linkTo(gift));
      await goTo(hash);
      expect(s()).toMatchObject({ origin: 'work', mode: 'cutting' });
      expect(s().history.doc).toEqual(mine.doc);
    },
  );

  it('is not loaded again for its own link, nor the own paper for an address without one', async () => {
    const link = await linkTo(gift);
    await open(link);
    page.dispatchEvent(new Event('hashchange'));
    revealed();
    s().makeYourOwn();
    page.dispatchEvent(new Event('hashchange'));
    s().foldedBack();
    page.dispatchEvent(new Event('hashchange'));
    await wait(LONG_MS);
    expect(reloads).toBe(0);
  });

  it('gives way to the own paper and a message when a link that does not open is put over it', async () => {
    await open(await linkTo(gift));
    await goTo('#f=zNOT-A-FLAKE');
    expect(s()).toMatchObject({ origin: 'work', mode: 'cutting', linkProblem: 'bad' });
    expect(s().history.doc).toEqual(mine.doc);
    expect(location.hash).toBe('');
  });

  it(
    'costs a paper cut just before it nothing, however often it is loaded and wherever it ends',
    { timeout: VISITS_TIMEOUT_MS },
    async () => {
      const link = await linkTo(gift);
      for (let steps = 0; steps < 14; steps += 1) {
        db.stores.work.set('current', mine);
        db.stores.flakes.clear();
        local.clear();
        await open('');
        s().commitCut(snip(0.7));
        page.dispatchEvent(new Event('pagehide'));
        for (const more of [0, steps, steps]) {
          db.closesAt = db.steps + more;
          await wait(100);
          close();
          crash();
          db.reopen();
          await open(link);
          expect(s().origin).toBe('shared');
        }
        revealed();
        s().makeYourOwn();
        db.closesAt = db.steps + steps;
        s().foldedBack();
        await wait(AUTOSAVE_MS + 50);
        page.dispatchEvent(new Event('pagehide'));
        close();
        crash();
        db.reopen();
        await open();
        await wait(LONG_MS);
        expect(s().history.doc, `${steps} steps`).toEqual(paperOf(0.3, 0.7));
        expect(current(), `${steps} steps`).toEqual(paperOf(0.3, 0.7));
        expect(records(), `${steps} steps`).toEqual([]);
        expect([...local.keys()].filter((key) => key.includes('unsaved'))).toEqual([]);
      }
    },
  );

  it('in a second tab, loaded again and again, neither saves nor doubles the paper of the first', async () => {
    const link = await linkTo(gift);
    await open('');
    const first = { s: app.useStore.getState, close, crash };
    close = () => {};
    crash = () => {};
    for (const x of [0.5, 0.6, 0.7]) {
      first.s().commitCut(snip(x));
      await open(link);
      await wait(AUTOSAVE_MS * 2);
    }
    await wait(LONG_MS);
    expect(first.s().otherTab).toBe(false);
    expect(current()).toEqual(paperOf(0.3, 0.5, 0.6, 0.7));
    expect(records()).toEqual([]);
    first.close();
    first.crash();
  });
});

describe('a page that runs as an installed app', () => {
  beforeEach(() => (standalone = true));

  it('shows the snowflake of a link opened in it, and keeps the own paper', async () => {
    const link = await linkTo(gift);
    for (let i = 0; i < 2; i += 1) {
      await open(link);
      expect(s()).toMatchObject({ origin: 'shared', mode: 'revealing' });
      expect(s().history.doc).toEqual(gift);
      expect(s().own?.doc).toEqual(mine.doc);
      expect(location.hash).toBe(link);
      await wait(AUTOSAVE_MS * 2);
    }
    expect(current()).toEqual(mine.doc);
    expect(records()).toEqual([]);
  });

  it('shows the snowflake of a link that is opened over the own paper, and the paper after it', async () => {
    await open('');
    s().commitCut(snip(0.7));
    await goTo(await linkTo(gift));
    expect(s()).toMatchObject({ origin: 'shared', mode: 'revealing' });
    expect(s().own?.doc).toEqual(paperOf(0.3, 0.7));
    revealed();
    s().makeYourOwn();
    await open();
    expect(s()).toMatchObject({ origin: 'work', mode: 'cutting' });
    expect(s().history.doc).toEqual(paperOf(0.3, 0.7));
  });

  it('shows the own paper at the address its icon opens, which holds no link', async () => {
    await open('');
    expect(s()).toMatchObject({ origin: 'work', mode: 'cutting', linkProblem: null });
    expect(s().history.doc).toEqual(mine.doc);
  });
});
