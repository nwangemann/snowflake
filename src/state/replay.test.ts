import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LINK_FIXTURES } from '../core/codec.fixtures.ts';
import { documentBytes, toBase64url } from '../core/codec.ts';
import { SHARE_LIMITS } from '../core/document.ts';
import { historyFromDocument } from '../core/history.ts';
import { OPEN_REPLAY } from './constants.ts';
import {
  linkAway,
  refusalAway,
  type AwayOptions,
  type FromWorker,
  type ToWorker,
} from './replay.ts';

// A link is read and replayed in a worker that the page can end at any moment. The worker here is a stand-in
// that says what a test tells it to; the real one runs in the browser tests.

const OPTIONS: AwayOptions = { sliceMs: 30, abandonMs: 6000, startMs: 10_000 };
const { document: doc, deflated: text } = LINK_FIXTURES.find(({ key }) => key === 'stamps')!;
const whole = historyFromDocument(doc);

class StandIn extends EventTarget {
  static made: StandIn[] = [];
  sent: ToWorker[] = [];
  ended = false;
  constructor() {
    super();
    StandIn.made.push(this);
  }
  postMessage(message: ToWorker): void {
    this.sent.push(message);
  }
  terminate(): void {
    this.ended = true;
  }
  say(data: FromWorker): void {
    this.dispatchEvent(new MessageEvent('message', { data }));
  }
}
const worker = () => StandIn.made[0]!;
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

const opened = { history: whole, refused: null };
const refusal = (refused: string) => ({ history: null, refused });

/** What came of a call, or `waiting`. */
function outcomeOf(call: Promise<unknown>): { is: unknown } {
  const outcome: { is: unknown } = { is: 'waiting' };
  call.then(
    (value) => (outcome.is = value),
    () => (outcome.is = 'rejected'),
  );
  return outcome;
}
const watched = (options: AwayOptions = OPTIONS) => outcomeOf(linkAway(text, options));

const SOUND: FromWorker = { is: 'sound', version: doc.version, n: doc.n };
/** The worker reads the link and sends its cuts, one to a message. */
function sendCuts(): void {
  worker().say({ is: 'ready' });
  worker().say(SOUND);
  for (const cut of doc.cuts) worker().say({ is: 'cuts', cuts: [cut] });
}

beforeEach(() => {
  vi.useFakeTimers();
  StandIn.made = [];
  vi.stubGlobal('Worker', StandIn);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** A link of each kind that is refused, with why. */
async function refusedLinks(): Promise<[link: string, why: string][]> {
  const { decorations } = SHARE_LIMITS;
  const decor = LINK_FIXTURES.flatMap(({ document }) => document.cuts).find(
    ({ tool }) => tool === 'decor',
  )!;
  const cuts = Array.from({ length: decorations + 1 }, () => decor);
  const heavy = documentBytes({ version: 1, n: 6, cuts });
  const newer = Uint8Array.from([doc.version + 1, 0]);
  return [
    ['hello', 'bad'],
    [text.slice(0, -6), 'bad'],
    [`r${toBase64url(heavy)}`, 'heavy'],
    [`r${toBase64url(newer)}`, 'newer'],
  ];
}

describe('a link opened in a worker', () => {
  it('is the history the page would have made, and the worker is ended', async () => {
    const outcome = watched();
    expect(worker().sent).toEqual([{ text, open: true }]);
    sendCuts();
    worker().say({ is: 'papers', papers: whole.papers });
    await wait(0);
    expect(outcome.is).toEqual(opened);
    expect(worker().ended).toBe(true);
  });

  it.each(['bad', 'heavy', 'newer'] as const)('is refused as the worker says: %s', async (why) => {
    const outcome = watched();
    worker().say({ is: 'ready' });
    worker().say({ is: 'refused', refused: why });
    await wait(0);
    expect(outcome.is).toEqual(refusal(why));
    expect(worker().ended).toBe(true);
  });

  it('is given up when it is not read in time, counted from when the worker runs', async () => {
    const outcome = watched();
    await wait(5000);
    worker().say({ is: 'ready' });
    await wait(OPTIONS.abandonMs - 1);
    expect(outcome.is).toBe('waiting');
    await wait(1);
    expect(outcome.is).toEqual(refusal('heavy'));
  });

  it('is given up in the middle of a cut, counted from when it has been read', async () => {
    const outcome = watched();
    worker().say({ is: 'ready' });
    await wait(5000);
    worker().say(SOUND);
    await wait(OPTIONS.abandonMs - 1);
    expect(outcome.is).toBe('waiting');
    await wait(1);
    expect(outcome.is).toEqual(refusal('heavy'));
    expect(worker().ended).toBe(true);
  });

  it('is given up, not tried again on the page, when a worker that ran fails', async () => {
    const outcome = watched();
    worker().say({ is: 'ready' });
    worker().dispatchEvent(new Event('error'));
    await wait(0);
    expect(outcome.is).toEqual(refusal('heavy'));
  });

  it('is bad when a cut throws', async () => {
    const outcome = watched();
    sendCuts();
    worker().say({ is: 'broken' });
    await wait(0);
    expect(outcome.is).toEqual(refusal('bad'));
  });
});

describe('a link is opened on the page', () => {
  it('and refused there as in a worker', async () => {
    vi.stubGlobal('Worker', undefined);
    for (const [link, why] of await refusedLinks()) {
      const outcome = outcomeOf(linkAway(link, OPTIONS));
      await vi.waitFor(() => expect(outcome.is).toEqual(refusal(why)));
      const asked = outcomeOf(refusalAway(link, OPTIONS));
      await vi.waitFor(() => expect(asked.is).toBe(why));
    }
  });

  it('but not once the page has gone', async () => {
    vi.stubGlobal('Worker', undefined);
    const outcome = watched({ ...OPTIONS, live: () => false });
    await vi.waitFor(() => expect(outcome.is).toEqual(refusal('heavy')));
  });

  it('where there are no workers', async () => {
    vi.stubGlobal('Worker', undefined);
    const outcome = watched();
    await vi.waitFor(() => expect(outcome.is).toEqual(opened));
  });

  it('where a worker is refused', async () => {
    vi.stubGlobal('Worker', function refused() {
      throw new Error('refused');
    });
    const outcome = watched();
    await vi.waitFor(() => expect(outcome.is).toEqual(opened));
  });

  it('where the worker fails before it runs, or does not come in time', async () => {
    const failed = watched();
    worker().dispatchEvent(new Event('error'));
    await vi.waitFor(() => expect(failed.is).toEqual(opened));
    StandIn.made = [];
    const late = watched();
    await wait(OPTIONS.startMs - 1);
    expect(late.is).toBe('waiting');
    await wait(1);
    await vi.waitFor(() => expect(late.is).toEqual(opened));
    expect(worker().ended).toBe(true);
  });
});

describe('a link put in the address of an open page', () => {
  it('is only read, and the worker is ended', async () => {
    const outcome = outcomeOf(refusalAway(text, OPTIONS));
    expect(worker().sent).toEqual([{ text, open: false }]);
    worker().say({ is: 'ready' });
    worker().say(SOUND);
    await wait(0);
    expect(outcome.is).toBeNull();
    expect(worker().ended).toBe(true);
  });

  it('is refused as the worker says, or as heavy when it is given up', async () => {
    const refused = outcomeOf(refusalAway(text, OPTIONS));
    worker().say({ is: 'ready' });
    worker().say({ is: 'refused', refused: 'newer' });
    await wait(0);
    expect(refused.is).toBe('newer');
    StandIn.made = [];
    const silent = outcomeOf(refusalAway(text, OPTIONS));
    worker().say({ is: 'ready' });
    await wait(OPTIONS.abandonMs);
    expect(silent.is).toBe('heavy');
  });
});

type Hear = (event: { data: ToWorker }) => void;
const ignore: Hear = () => {};

/** Loads the worker's own file here and gives what it says to one message, to its last word. */
async function saidTo(message: ToWorker, last: FromWorker['is']): Promise<FromWorker[]> {
  const said: FromWorker[] = [];
  let hear: Hear = ignore;
  vi.stubGlobal('postMessage', (one: FromWorker) => said.push(one));
  vi.stubGlobal('addEventListener', (_: string, listener: Hear) => (hear = listener));
  vi.resetModules();
  await import('./replay.worker.ts');
  expect(said).toEqual([{ is: 'ready' }]);
  hear({ data: message });
  await vi.waitFor(() => expect(said.at(-1)!.is).toBe(last));
  return said.slice(1);
}

describe('the worker', () => {
  it('sends the cuts of a sound link a few at a time, then every paper', async () => {
    const said = await saidTo({ text, open: true }, 'papers');
    const parts = said.flatMap((one) => (one.is === 'cuts' ? [one.cuts] : []));
    expect(said).toEqual([
      SOUND,
      ...parts.map((cuts) => ({ is: 'cuts', cuts })),
      { is: 'papers', papers: whole.papers },
    ]);
    expect(parts.flat()).toEqual(doc.cuts);
    expect(parts.length).toBeGreaterThan(1);
    for (const cuts of parts) expect(cuts.length).toBeLessThanOrEqual(OPEN_REPLAY.partCuts);
  });

  it('only says that a link is sound when it is not to be opened', async () => {
    expect(await saidTo({ text, open: false }, 'sound')).toEqual([SOUND]);
  });

  it('says why a link is refused, whether it is to be opened or not', async () => {
    for (const [link, why] of await refusedLinks()) {
      for (const open of [true, false]) {
        const said = await saidTo({ text: link, open }, 'refused');
        expect(said).toEqual([{ is: 'refused', refused: why }]);
      }
    }
  });
});
