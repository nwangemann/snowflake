// Replaying a document without blocking the page. A document inside every limit can still be
// heavy (hundreds of dense pattern cuts take seconds), so the cuts are replayed a slice at a
// time: as many as fit in `sliceMs` of work, then the page gets a turn before the next slice.
// A replay that is still running after `abandonMs` is given up.
//
// One cut always runs whole, and a link can hold a cut that takes many seconds. So a link is replayed
// in a worker (`historyAway`, ADR 0012), which the page can end in the middle of a cut.

import type { CutSource, FlakeDocument } from '../core/document.ts';
import { replaySteps } from '../core/document.ts';
import type { History } from '../core/history.ts';
import type { Region } from '../core/paper.ts';

export interface SliceOptions {
  /** Work done before the page gets a turn, in milliseconds (one cut always runs whole). */
  sliceMs: number;
  /** Elapsed time after which the replay is given up, in milliseconds. */
  abandonMs: number;
  /** Asked between slices: false stops the replay (the page is going away). */
  live?: () => boolean;
}

const yieldToPage = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/**
 * The history for a document, replayed slice by slice. Null when it was given up (too slow, or
 * no longer wanted). A replay that throws rejects.
 */
export async function historyInSlices(
  doc: FlakeDocument,
  undone: CutSource[],
  options: SliceOptions,
): Promise<History | null> {
  const replay = replaySteps(doc);
  const start = performance.now();
  let sliceStart = start;
  for (;;) {
    if (!replay.step()) break;
    const now = performance.now();
    if (now - sliceStart < options.sliceMs) continue;
    if (now - start > options.abandonMs) return null;
    await yieldToPage();
    if (options.live && !options.live()) return null;
    sliceStart = performance.now();
  }
  return { doc, plan: replay.plan, papers: replay.papers, redo: undone };
}

/** What the worker says: that it runs, and then the paper after every cut, or that a cut threw. */
export type FromWorker = { is: 'ready' } | { is: 'papers'; papers: Region[] } | { is: 'broken' };

/** The worker, or null where the browser has none or refuses it. */
function startWorker(): Worker | null {
  if (typeof Worker === 'undefined') return null;
  try {
    return new Worker(new URL('./replay.worker.ts', import.meta.url), { type: 'module' });
  } catch {
    return null;
  }
}

export interface AwayOptions extends SliceOptions {
  /** Time the worker has to say that it runs, in milliseconds: its file may have to be fetched. */
  startMs: number;
}

/**
 * The history for a document from outside, replayed in a worker while the page answers as ever. Null
 * when it was given up: after `abandonMs` from the worker's start, in the middle of a cut if need be,
 * or because the worker failed. A replay that throws rejects.
 *
 * Where no worker starts, the document is replayed on the page, slice by slice. One that has started
 * is never followed by a second try there: the document may be what ended it.
 */
export async function historyAway(
  doc: FlakeDocument,
  options: AwayOptions,
): Promise<History | null> {
  const worker = startWorker();
  if (!worker) return historyInSlices(doc, [], options);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const papers = await new Promise<Region[] | 'no worker' | 'given up' | 'broken'>((resolve) => {
    let started = false;
    const failed = () => resolve(started ? 'given up' : 'no worker');
    worker.addEventListener('message', ({ data }: MessageEvent<FromWorker>) => {
      if (data.is === 'papers') resolve(data.papers);
      else if (data.is === 'broken') resolve('broken');
      else {
        started = true;
        clearTimeout(timer);
        timer = setTimeout(failed, options.abandonMs);
      }
    });
    worker.addEventListener('error', failed);
    worker.addEventListener('messageerror', failed);
    timer = setTimeout(failed, options.startMs);
    // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a worker has no origin
    worker.postMessage(doc);
  });
  clearTimeout(timer);
  worker.terminate();
  if (options.live && !options.live()) return null;
  if (papers === 'no worker') return historyInSlices(doc, [], options);
  if (papers === 'given up') return null;
  if (papers === 'broken') throw new Error('A cut of the document could not be made');
  return { doc, plan: replaySteps(doc).plan, papers, redo: [] };
}
