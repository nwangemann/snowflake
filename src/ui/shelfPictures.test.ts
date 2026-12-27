import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DrawnPicture, ShelfFlake } from '../state/db.ts';
import { SHELF } from './constants.ts';
import { pictureQueue, type PictureQueue, type ToDrawer } from './shelfPictures.ts';

/** How long each picture takes, by the name in its document; Infinity for a cut without end. */
let takes: Map<string, number>;
/** The names drawn, in order, and how many workers there were and are. */
let begun: string[];
let started: number;
let running: number;
/** Whether a worker says that it runs. */
let runs: boolean;

class FakeWorker extends EventTarget {
  timer: ReturnType<typeof setTimeout> | undefined;
  constructor() {
    super();
    started += 1;
    running += 1;
    if (runs) this.say({ is: 'ready' }, 1);
  }
  say(data: unknown, ms: number): void {
    if (ms === Infinity) return;
    this.timer = setTimeout(() => this.dispatchEvent(new MessageEvent('message', { data })), ms);
  }
  postMessage({ doc }: ToDrawer): void {
    const name = doc as unknown as string;
    begun.push(name);
    const thumb = name === 'none' ? null : new ArrayBuffer(1);
    this.say({ is: 'drawn', thumb }, takes.get(name) ?? 5);
  }
  terminate(): void {
    running -= 1;
    clearTimeout(this.timer);
  }
}

/** A record whose document is only its name here. */
const flake = (name: string, folded = false) =>
  ({ id: name, doc: name, ...(folded ? { folded } : {}) }) as unknown as ShelfFlake;

let saved: DrawnPicture[][];
let gone: Set<string>;
let queue: PictureQueue;
const names = () => saved.flat().map(({ id }) => id);

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('Worker', FakeWorker);
  takes = new Map();
  begun = [];
  started = 0;
  running = 0;
  runs = true;
  saved = [];
  gone = new Set();
  queue = pictureQueue({
    wanted: ({ id }) => !gone.has(id),
    save: async (pictures) => void saved.push([...pictures]),
  });
});
afterEach(() => {
  queue.stop();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('pictureQueue', () => {
  it('draws one after another in one worker, saves a few at a time, and lets the worker go', async () => {
    const all = Array.from({ length: SHELF.pictureBatch + 2 }, (_, i) => `f${i}`);
    queue.ask(all.map((name) => flake(name, name === 'f1')));
    await vi.advanceTimersByTimeAsync(1000);
    expect(names()).toEqual(all);
    expect(saved.map((batch) => batch.length)).toEqual([SHELF.pictureBatch, 2]);
    expect(saved[0]!.slice(0, 2).map(({ folded }) => folded)).toEqual([false, true]);
    expect([started, running]).toEqual([1, 0]);
    queue.ask([flake('later')]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(names().at(-1)).toBe('later');
  });

  it('passes over one that has gone and one that cannot be drawn', async () => {
    gone.add('b');
    queue.ask(['a', 'b', 'none', 'c'].map((name) => flake(name)));
    await vi.advanceTimersByTimeAsync(1000);
    expect(begun).toEqual(['a', 'none', 'c']);
    expect(names()).toEqual(['a', 'c']);
  });

  it('lets no heavy one keep the others from theirs, and tries it once more at the end', async () => {
    takes.set('heavy', SHELF.drawMs * 2);
    queue.ask(['heavy', 'a', 'b'].map((name) => flake(name)));
    await vi.advanceTimersByTimeAsync(SHELF.drawMs + 100);
    expect(names()).toEqual(['a', 'b']);
    await vi.advanceTimersByTimeAsync(SHELF.heavyMs);
    expect(names()).toEqual(['a', 'b', 'heavy']);
  });

  it('gives up after a few that have no end, and still draws what comes later', async () => {
    const endless = Array.from({ length: SHELF.giveUps + 3 }, (_, i) => `endless${i}`);
    for (const name of endless) takes.set(name, Infinity);
    queue.ask([...endless, 'a'].map((name) => flake(name)));
    await vi.advanceTimersByTimeAsync(endless.length * (SHELF.drawMs + SHELF.heavyMs));
    expect(names()).toEqual(['a']);
    expect(begun).toHaveLength(endless.length + 1 + SHELF.giveUps);
    expect(running).toBe(0);
    queue.ask([flake('b')]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(names()).toEqual(['a', 'b']);
  });

  it('leaves the boxes empty where no worker runs', async () => {
    runs = false;
    queue.ask([flake('a'), flake('b')]);
    await vi.advanceTimersByTimeAsync(SHELF.startMs * 3);
    expect([saved, started, running]).toEqual([[], 1, 0]);
  });

  it('stops with the page, in the middle of a picture', async () => {
    takes.set('a', 100);
    queue.ask([flake('a'), flake('b')]);
    await vi.advanceTimersByTimeAsync(50);
    queue.stop();
    await vi.advanceTimersByTimeAsync(SHELF.heavyMs * 3);
    expect([begun, saved, running]).toEqual([['a'], [], 0]);
  });
});
