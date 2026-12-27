// Pictures for saved papers that have none: those that came in from a copy of everything saved, and
// those whose picture there was no room for. They are drawn one after another in a worker, newest first,
// so however many there are and however heavy one is, the page answers as ever. One that takes longer
// than `SHELF.drawMs` is stopped in the middle of a cut and waits until all the others are drawn, so it
// never keeps them from theirs. Then it has `SHELF.heavyMs`, and after `SHELF.giveUps` of those that
// take longer still, the rest keep their empty boxes until the page is loaded again. A paper is as
// good without its picture.

import type { FlakeDocument } from '../core/document.ts';
import type { DrawnPicture, ShelfFlake } from '../state/db.ts';
import { SHELF } from './constants.ts';

/** What the worker is sent: a document, and whether it is drawn folded or open. */
export interface ToDrawer {
  doc: FlakeDocument;
  folded: boolean;
}

/** What it says: that it runs, and then the picture of each document, null when it cannot be drawn. */
export type FromDrawer = { is: 'ready' } | { is: 'drawn'; thumb: ArrayBuffer | null };

/** A worker that runs. */
interface Drawer {
  draw: (paper: ToDrawer, ms: number) => Promise<ArrayBuffer | null | 'given up'>;
  end: () => void;
}

/** Starts the worker; null when it does not run, by `SHELF.startMs` at the latest. */
async function startDrawer(): Promise<Drawer | null> {
  if (typeof Worker === 'undefined') return null;
  let worker: Worker;
  try {
    worker = new Worker(new URL('./shelfPicture.worker.ts', import.meta.url), { type: 'module' });
  } catch {
    return null;
  }
  /** The worker's next word; null when it fails, or says nothing for `ms`. */
  const hear = (ms: number): Promise<FromDrawer | null> =>
    new Promise((resolve) => {
      const heard = new AbortController();
      const done = (said: FromDrawer | null) => {
        clearTimeout(timer);
        heard.abort();
        resolve(said);
      };
      const timer = setTimeout(() => done(null), ms);
      const { signal } = heard;
      worker.addEventListener('message', ({ data }: MessageEvent<FromDrawer>) => done(data), {
        signal,
      });
      worker.addEventListener('error', () => done(null), { signal });
      worker.addEventListener('messageerror', () => done(null), { signal });
    });
  if (!(await hear(SHELF.startMs))) {
    worker.terminate();
    return null;
  }
  return {
    draw: async (paper, ms) => {
      const answer = hear(ms);
      // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a worker has no origin
      worker.postMessage(paper);
      const said = await answer;
      return said?.is === 'drawn' ? said.thumb : 'given up';
    },
    end: () => worker.terminate(),
  };
}

export interface PictureQueue {
  /** Has these drawn after those that wait already. */
  ask: (flakes: readonly ShelfFlake[]) => void;
  stop: () => void;
}

/**
 * The queue. `wanted` is asked as a paper's turn comes: it may have gone, or have a picture by then.
 * `save` is handed the pictures a few at a time, and those are saved before the next is drawn.
 */
export function pictureQueue(on: {
  wanted: (flake: ShelfFlake) => boolean;
  save: (pictures: readonly DrawnPicture[]) => Promise<void>;
}): PictureQueue {
  let waiting: ShelfFlake[] = [];
  /** Those that took longer than `SHELF.drawMs`. */
  let heavy: ShelfFlake[] = [];
  let drawer: Drawer | null = null;
  let running = false;
  let live = true;
  /** Heavy ones that took too long even then. */
  let givenUp = 0;

  const isMore = () => live && waiting.length + heavy.length > 0;
  const giveUp = () => {
    waiting = [];
    heavy = [];
  };
  const drawAll = async (): Promise<void> => {
    let drawn: DrawnPicture[] = [];
    while (isMore()) {
      const isHeavy = waiting.length === 0;
      const flake = (isHeavy ? heavy : waiting).shift();
      if (!flake || !on.wanted(flake)) continue;
      drawer ??= await startDrawer();
      // It does not run here, so it would not for the others either.
      if (!drawer) giveUp();
      if (!drawer || !live) break;
      const folded = flake.folded ?? false;
      const ms = isHeavy ? SHELF.heavyMs : SHELF.drawMs;
      const thumb = await drawer.draw({ doc: flake.doc, folded }, ms);
      if (thumb === 'given up') {
        drawer.end();
        drawer = null;
        if (!isHeavy) heavy.push(flake);
        else if ((givenUp += 1) >= SHELF.giveUps) giveUp();
      } else if (thumb) drawn.push({ id: flake.id, folded, thumb });
      // The last of the usual ones do not wait for the heavy ones.
      if (drawn.length < SHELF.pictureBatch && waiting.length > 0) continue;
      if (drawn.length === 0) continue;
      await on.save(drawn);
      drawn = [];
    }
    if (live && drawn.length > 0) await on.save(drawn);
  };
  const run = async (): Promise<void> => {
    if (running) return;
    running = true;
    try {
      while (isMore()) await drawAll();
    } catch {
      // Those that could not be saved are drawn on the next visit.
    }
    drawer?.end();
    drawer = null;
    running = false;
  };
  return {
    ask: (flakes) => {
      if (!live) return;
      waiting = [...waiting, ...flakes];
      void run();
    },
    stop: () => {
      live = false;
      giveUp();
      drawer?.end();
      drawer = null;
    },
  };
}
