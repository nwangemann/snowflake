// Replaying a document without blocking the page. A document inside every limit can still be
// heavy (hundreds of dense pattern cuts take seconds), so the cuts are replayed a slice at a
// time: as many as fit in `sliceMs` of work, then the page gets a turn before the next slice.
// A replay that is still running after `abandonMs` is given up.

import type { CutSource, FlakeDocument } from '../core/document.ts';
import { replaySteps } from '../core/document.ts';
import type { History } from '../core/history.ts';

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
