import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CutSource, FlakeDocument } from '../core/document.ts';
import { commit, newHistory } from '../core/history.ts';
import { documentId } from '../core/naming.ts';
import { AUTOSAVE_MS, NEW_SHEET_KEY, SHOWN_KEY } from './constants.ts';
import { memoryDb, memoryLocks, memoryStorage, type MemoryDb } from './db.fixtures.ts';
import type { ShelfFlake } from './db.ts';

// The fault page offers a new sheet when the page has failed twice in a row with a paper. The page
// that is loaded then sets that paper aside, wherever it is stored, and loses nothing.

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
const paperOf = (...xs: number[]) => ({
  doc: xs.reduce((h, x) => commit(h, snip(x)), newHistory(6)).doc,
  redo: [] as CutSource[],
});

const saved = { ...paperOf(0.3), redo: [snip(0.8)] };
/** The same paper with one more cut, and another paper. */
const longer = paperOf(0.3, 0.5);
const other = paperOf(0.6);
/** Work of another version, which this release cannot read. */
const strange = { doc: { version: 7, n: 6, cuts: ['?'] }, redo: [] };
const mine = paperOf(0.2);

let db: MemoryDb;
let local: Map<string, string>;
let session: Map<string, string>;
let app: typeof import('./store.ts');
let close: () => void;

const s = () => app.useStore.getState();
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const work = (key: string) => db.stores.work.get(key);
const rescued = () =>
  ['rescue', 'rescue-2', 'rescue-3'].map(work).filter((value) => value !== undefined);
const shelf = () => [...db.stores.flakes.values()] as ShelfFlake[];
const ask = () => session.set(NEW_SHEET_KEY, '1');
/** What a page that failed left of the paper it had not saved. */
const note = (paper: { doc: FlakeDocument; redo: CutSource[] }, bases: FlakeDocument[] = []) =>
  local.set(
    'snowflake.unsaved.x',
    JSON.stringify({
      tab: 'x',
      at: 1,
      table: { ...paper, saves: true, bases: bases.map(documentId), over: false, from: [] },
      aside: [],
    }),
  );
/** True while the paper is somewhere a visit, or a later release, can find it. */
const isStored = (paper: object): boolean =>
  [
    ...db.stores.work.values(),
    ...[...local.values()].map((text) => (JSON.parse(text) as { table: unknown }).table),
  ].some((value) => {
    const { doc, redo } = (value ?? {}) as Record<string, unknown>;
    return JSON.stringify({ doc, redo }) === JSON.stringify(paper);
  });

async function open(): Promise<void> {
  close();
  db.reopen();
  vi.stubGlobal('navigator', memoryLocks().tab().navigator);
  vi.resetModules();
  app = await import('./store.ts');
  close = app.connectAutosave();
  await wait(50);
}

beforeEach(() => {
  vi.useFakeTimers();
  db = memoryDb();
  local = new Map();
  session = new Map();
  close = () => {};
  db.stores.work.set('current', saved);
  vi.stubGlobal('indexedDB', db.indexedDB);
  vi.stubGlobal('localStorage', memoryStorage(local));
  vi.stubGlobal('sessionStorage', memoryStorage(session));
  vi.stubGlobal('BroadcastChannel', undefined);
  vi.stubGlobal('document', { visibilityState: 'visible' });
  vi.stubGlobal(
    'window',
    Object.assign(new EventTarget(), {
      location: { hash: '', pathname: '/', search: '' },
      history: {},
    }),
  );
});

afterEach(async () => {
  await wait(LONG_MS);
  close();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('a new sheet asked for on the fault page', () => {
  it('sets the saved paper aside as it was, once, and the new sheet is saved', async () => {
    ask();
    await open();
    await wait(LONG_MS);
    expect(s().history.doc).toEqual(newHistory(6).doc);
    expect([work('current'), rescued()]).toEqual([undefined, [saved]]);
    s().commitCut(snip(0.2));
    await wait(LONG_MS);
    await open();
    expect(s().history.doc).toEqual(mine.doc);
    expect([work('current'), rescued(), shelf()]).toEqual([mine, [saved], []]);
  });

  it('takes a free key and writes over none', async () => {
    db.stores.work.set('rescue', strange);
    ask();
    await open();
    expect(rescued()).toEqual([strange, saved]);
  });

  it('leaves everything as it was when no key is free', async () => {
    for (const key of ['rescue', 'rescue-2', 'rescue-3']) db.stores.work.set(key, strange);
    ask();
    await open();
    await wait(LONG_MS);
    expect(s().history.doc).toEqual(saved.doc);
    expect([work('current'), rescued()]).toEqual([saved, [strange, strange, strange]]);
  });

  it('leaves everything as it was when storage refuses', async () => {
    db.refuses = (kind) => kind === 'put';
    ask();
    await open();
    expect(s().history.doc).toEqual(saved.doc);
    expect([work('current'), rescued()]).toEqual([saved, []]);
  });

  it('loses nothing where a full browser carries out half of what it refused', async () => {
    db.leaks = true;
    db.refuses = (kind, _, key) => kind === 'put' && key.startsWith('rescue');
    ask();
    await open();
    expect([work('current'), rescued()]).toEqual([saved, []]);
    db.stores.work.set('current', strange);
    await open();
    s().commitCut(snip(0.2));
    await wait(LONG_MS);
    expect([work('current'), rescued()]).toEqual([strange, []]);
  });

  it('is not opened without being asked for', async () => {
    await open();
    expect(s().history.doc).toEqual(saved.doc);
    expect(rescued()).toEqual([]);
  });

  it('sets aside the paper that only a note holds, with the cuts the work does not have', async () => {
    note(longer, [saved.doc]);
    ask();
    await open();
    await wait(LONG_MS);
    expect(s().history.doc).toEqual(newHistory(6).doc);
    expect([work('current'), rescued(), local.size, shelf()]).toEqual([undefined, [longer], 0, []]);
  });

  it.each([
    ['another paper', saved],
    ['work that cannot be read', strange],
  ])('sets aside the paper of a note and %s under it', async (_, under) => {
    db.stores.work.set('current', under);
    note(other, [saved.doc]);
    ask();
    await open();
    await wait(LONG_MS);
    expect(s().history.doc).toEqual(newHistory(6).doc);
    expect([work('current'), rescued(), local.size]).toEqual([undefined, [other, under], 0]);
  });

  it('does not find the paper again in what this tab showed', async () => {
    session.set(SHOWN_KEY, JSON.stringify(saved));
    ask();
    await open();
    await wait(LONG_MS);
    expect([shelf(), rescued(), session.size]).toEqual([[], [saved], 0]);
  });

  it('keeps another paper that this tab showed among the saved ones', async () => {
    session.set(SHOWN_KEY, JSON.stringify(other));
    ask();
    await open();
    await wait(LONG_MS);
    expect(shelf().map(({ doc }) => doc)).toEqual([other.doc]);
    expect(rescued()).toEqual([saved]);
  });

  it('loses nothing when the page is closed at any moment', async () => {
    let steps = Infinity;
    for (let at = 0; at <= steps; at++) {
      db.stores.work = new Map<string, unknown>([['current', saved]]);
      db.stores.flakes = new Map();
      note(other, [saved.doc]);
      ask();
      close();
      const opening = open();
      db.closesAt = at;
      await opening;
      await wait(AUTOSAVE_MS + LONG_MS);
      expect([isStored(saved), isStored(other)], `closed at step ${at}`).toEqual([true, true]);
      if (db.steps < db.closesAt) steps = at;
    }
    expect(steps).toBeGreaterThan(5);
  });
});
