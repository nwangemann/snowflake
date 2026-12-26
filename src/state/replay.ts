// Replaying a document without blocking the page. A document inside every limit can still be
// heavy (hundreds of dense pattern cuts take seconds), so the cuts are replayed a slice at a
// time: as many as fit in `sliceMs` of work, then the page gets a turn before the next slice.
// A replay that is still running after `abandonMs` is given up.
//
// One cut always runs whole, and a link can hold a cut that takes many seconds; reading a link made for
// it takes long too. So a link is read and replayed in a worker (`linkAway`, ADR 0012), which the page
// can end in the middle of a cut.

import { decodeLink, type Decoded } from '../core/codec.ts';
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

/** What the worker is sent: the text of a link, and whether to open it or only to say if it would. */
export interface ToWorker {
  text: string;
  open: boolean;
}

/** Why a link does not open. */
export type Refusal = NonNullable<Decoded['refused']>;

/**
 * What the worker says: that it runs, then that the link is refused, or that it is sound. After that,
 * for a link to open, its cuts, a few to a message, and the paper after every cut, or that one threw.
 */
export type FromWorker =
  | { is: 'ready' }
  | { is: 'refused'; refused: Refusal }
  | ({ is: 'sound' } & Pick<FlakeDocument, 'version' | 'n'>)
  | { is: 'cuts'; cuts: CutSource[] }
  | { is: 'papers'; papers: Region[] }
  | { is: 'broken' };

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

/** A link opened, or why it is not. */
export type OpenedLink = { history: History; refused: null } | { history: null; refused: Refusal };

const refusedAs = (refused: Refusal): OpenedLink => ({ history: null, refused });

/**
 * Sends a link to a worker and hears it out. `hear` gets each message after the first and answers
 * with what the link came to, or with nothing while there is more to come. Null when no worker ran.
 *
 * The worker has `abandonMs` to read the link and as long again to replay it, and is then ended, in
 * the middle of a cut if need be. A link given up so, or whose worker failed, is `heavy`.
 */
async function askWorker<T>(
  message: ToWorker,
  options: AwayOptions,
  hear: (said: FromWorker) => T | undefined,
): Promise<T | 'heavy' | null> {
  const worker = startWorker();
  if (!worker) return null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const answer = await new Promise<T | 'heavy' | null>((resolve) => {
    let started = false;
    const failed = () => resolve(started ? 'heavy' : null);
    const allow = (ms: number) => {
      clearTimeout(timer);
      timer = setTimeout(failed, ms);
    };
    worker.addEventListener('message', ({ data }: MessageEvent<FromWorker>) => {
      if (data.is === 'ready') started = true;
      if (data.is === 'ready' || data.is === 'sound') allow(options.abandonMs);
      const heard = hear(data);
      if (heard !== undefined) resolve(heard);
    });
    worker.addEventListener('error', failed);
    worker.addEventListener('messageerror', failed);
    allow(options.startMs);
    // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a worker has no origin
    worker.postMessage(message);
  });
  clearTimeout(timer);
  worker.terminate();
  return answer;
}

/**
 * Opens a link: read, checked, weighed and replayed in a worker while the page answers as ever. It is
 * `heavy` when it holds too much work or was given up (`askWorker`), and `bad` when it is damaged or a
 * cut throws.
 *
 * Where no worker starts, all of it is done on the page, the replay slice by slice. One that has
 * started is never followed by a second try there: the link may be what ended it.
 */
export async function linkAway(text: string, options: AwayOptions): Promise<OpenedLink> {
  let doc: FlakeDocument | undefined;
  const opened = await askWorker<OpenedLink>({ text, open: true }, options, (said) => {
    if (said.is === 'refused') return refusedAs(said.refused);
    if (said.is === 'broken') return refusedAs('bad');
    if (said.is === 'sound') doc = { version: said.version, n: said.n, cuts: [] };
    if (said.is === 'cuts') doc?.cuts.push(...said.cuts);
    if (said.is !== 'papers' || !doc) return undefined;
    const { plan } = replaySteps(doc);
    return { history: { doc, plan, papers: said.papers, redo: [] }, refused: null };
  });
  if (opened) return opened === 'heavy' ? refusedAs(opened) : opened;
  if (options.live && !options.live()) return refusedAs('heavy');
  const read = await decodeLink(text);
  if (!read.doc) return refusedAs(read.refused);
  try {
    const history = await historyInSlices(read.doc, [], options);
    return history ? { history, refused: null } : refusedAs('heavy');
  } catch {
    return refusedAs('bad');
  }
}

/**
 * Why a link would be refused before any of it is replayed, or null when it is sound: read in a worker
 * as `linkAway` does, and on the page where none starts.
 */
export async function refusalAway(text: string, options: AwayOptions): Promise<Refusal | null> {
  const answer = await askWorker<Refusal | 'sound'>({ text, open: false }, options, (said) => {
    if (said.is === 'refused') return said.refused;
    if (said.is === 'broken') return 'bad';
    return said.is === 'sound' ? 'sound' : undefined;
  });
  if (answer === null) return (await decodeLink(text)).refused;
  return answer === 'sound' ? null : answer;
}
