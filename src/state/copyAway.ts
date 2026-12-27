// Making a copy of everything saved, and opening one, away from the page: both are done in a worker, so
// however much is saved the page answers meanwhile. Where no worker starts they are done on the page.
// One that has started is never followed by a second try there: the file may be what ended it.

import { COPY_AWAY } from './constants.ts';
import { readCopyFile, type CopyRead, type OpenedCopy } from './copyFile.ts';
import { makeCopy, type MadeCopy, type NotStored } from './copyJob.ts';
import { readKeys, type HeldKeys, type ShelfFlake } from './db.ts';
import type { Merging } from './shelf.ts';
import { shelved, useStore, type AppState } from './store.ts';

/** What of a merge the page is told. */
type Merged = Pick<Merging, 'came' | 'here' | 'refused'>;
/** What of a copy that was read the page is told before it is merged. */
type Counts = Pick<OpenedCopy, 'unread' | 'lacking' | 'newer'>;

/** What the worker is asked: to make a copy, to read one, and to merge the one it has read. */
export type ToCopier =
  | { do: 'make'; notStored: NotStored; savedAt: number }
  | { do: 'read'; file: Blob }
  | { do: 'merge'; deleted: ShelfFlake | null };

/** What it says: that it runs, and then one answer to each thing asked. */
export type FromCopier =
  | { is: 'ready' }
  | MadeCopy
  | ({ is: 'read' } & Counts)
  | Exclude<CopyRead, OpenedCopy>
  | { is: 'merged'; merged: Merged | null }
  | { is: 'broke' };

interface Copier {
  /** Asks one thing; null when the worker ended without an answer. */
  ask: (message: ToCopier) => Promise<FromCopier | null>;
  end: () => void;
}

/** Starts the worker; null when it does not run, by `COPY_AWAY.startMs` at the latest. */
async function startCopier(): Promise<Copier | null> {
  if (typeof Worker === 'undefined') return null;
  let worker: Worker;
  try {
    worker = new Worker(new URL('./copy.worker.ts', import.meta.url), { type: 'module' });
  } catch {
    return null;
  }
  const hear = (ms?: number): Promise<FromCopier | null> =>
    new Promise((resolve) => {
      const heard = new AbortController();
      const { signal } = heard;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const done = (said: FromCopier | null) => {
        clearTimeout(timer);
        heard.abort();
        resolve(said);
      };
      if (ms !== undefined) timer = setTimeout(() => done(null), ms);
      worker.addEventListener('message', ({ data }: MessageEvent<FromCopier>) => done(data), {
        signal,
      });
      worker.addEventListener('error', () => done(null), { signal });
      worker.addEventListener('messageerror', () => done(null), { signal });
    });
  if (!(await hear(COPY_AWAY.startMs))) {
    worker.terminate();
    return null;
  }
  return {
    ask: (message) => {
      const answer = hear();
      // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a worker has no origin
      worker.postMessage(message);
      return answer;
    },
    end: () => worker.terminate(),
  };
}

/** Makes a copy of everything saved, what was cut a moment ago included. */
export async function makeCopyAway(savedAt: number): Promise<MadeCopy> {
  const notStored = await useStore.getState().notStored();
  const copier = await startCopier();
  if (!copier) return makeCopy(notStored, savedAt);
  const said = await copier.ask({ do: 'make', notStored, savedAt });
  copier.end();
  return said?.is === 'made' || said?.is === 'large' ? said : { is: 'failed' };
}

/**
 * What opening a file came to. `merged`: what came in, with `unread` and `lacking` as the copy has
 * them. `refused`: storage would not take it; `unchanged` when all that was here was read back.
 * `stopped`: the worker ended before it could say. The others are `CopyRead`'s. Only after `merged`
 * and `stopped` can the copy have changed anything, and then all of it is in, or nothing.
 */
export type CopyOpened =
  | ({ is: 'merged' } & Merged & Counts)
  | { is: 'refused'; unchanged: boolean }
  | { is: 'stopped' }
  | Exclude<CopyRead, OpenedCopy>;

/**
 * Whether everything that was stored is still there: what was there `before`, by its keys, and that
 * this had not been lost already, as far as the page had read it. A reading that failed says no.
 */
export function isUnchanged(
  page: Pick<AppState, 'shelf' | 'highest'>,
  before: HeldKeys | null,
  after: HeldKeys | null,
): boolean {
  if (!before || !after) return false;
  const isEmpty = before.flakes.length === 0 && before.highest === 0;
  if (before.highest < page.highest || (isEmpty && (page.shelf?.length ?? 0) > 0)) return false;
  const [flakes, work] = [new Set(after.flakes), new Set(after.work)];
  return (
    after.highest >= before.highest &&
    before.flakes.every((id) => flakes.has(id)) &&
    before.work.every((key) => work.has(key))
  );
}

/** Runs `merge`; null when storage refused it, with what was read back then. It only reads. */
async function mergeAndLook<T>(
  merge: () => Promise<T | null>,
): Promise<{ merged: T } | { merged: null; unchanged: boolean }> {
  // The writes under way first, which may take a record away.
  await shelved();
  const { shelf, highest } = useStore.getState();
  const before = await readKeys();
  const merged = await merge();
  if (merged !== null) return { merged };
  return { merged: null, unchanged: isUnchanged({ shelf, highest }, before, await readKeys()) };
}

/** Opens a copy: reads the file and merges it into what is saved here. */
export async function openCopyAway(file: Blob): Promise<CopyOpened> {
  const copier = await startCopier();
  if (!copier) return openHere(file);
  try {
    const read = await copier.ask({ do: 'read', file });
    if (!read || read.is === 'broke') return { is: 'stopped' };
    if (read.is === 'newer' || read.is === 'large' || read.is === 'broken' || read.is === 'failed')
      return { is: read.is };
    if (read.is !== 'read') return { is: 'stopped' };
    const { unread, lacking, newer } = read;
    let stopped = false;
    const done = await mergeAndLook(() =>
      useStore.getState().mergeWith(async (deleted) => {
        const said = await copier.ask({
          do: 'merge',
          deleted: deleted && { ...deleted, thumb: null },
        });
        stopped = said?.is !== 'merged';
        return said?.is === 'merged' ? said.merged : null;
      }),
    );
    if (done.merged) return { is: 'merged', ...done.merged, unread, lacking, newer };
    return stopped ? { is: 'stopped' } : { is: 'refused', unchanged: done.unchanged };
  } finally {
    copier.end();
  }
}

/** The same on the page. */
async function openHere(file: Blob): Promise<CopyOpened> {
  const read = await readCopyFile(file);
  if (read.is !== 'copy') return read;
  const done = await mergeAndLook(() => useStore.getState().mergeCopy(read));
  if (!done.merged) return { is: 'refused', unchanged: done.unchanged };
  const { came, here, refused } = done.merged;
  const { unread, lacking, newer } = read;
  return { is: 'merged', came, here, refused, unread, lacking, newer };
}
