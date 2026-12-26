import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LINK_FIXTURES } from '../core/codec.fixtures.ts';
import type { FlakeDocument } from '../core/document.ts';
import { historyFromDocument } from '../core/history.ts';
import { historyAway, type AwayOptions, type FromWorker } from './replay.ts';

// A link is replayed in a worker that the page can end at any moment. The worker here is a stand-in
// that says what a test tells it to; the real one runs in the browser tests.

const OPTIONS: AwayOptions = { sliceMs: 30, abandonMs: 6000, startMs: 10_000 };
const doc = LINK_FIXTURES[0]!.document;
const whole = historyFromDocument(doc);

class StandIn extends EventTarget {
  static made: StandIn[] = [];
  sent: FlakeDocument[] = [];
  ended = false;
  constructor() {
    super();
    StandIn.made.push(this);
  }
  postMessage(message: FlakeDocument): void {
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

/** What came of a replay, or `waiting`. */
function watched(options: AwayOptions = OPTIONS): { is: unknown } {
  const outcome: { is: unknown } = { is: 'waiting' };
  historyAway(doc, options).then(
    (history) => (outcome.is = history),
    () => (outcome.is = 'rejected'),
  );
  return outcome;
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

describe('a document replayed in a worker', () => {
  it('is the history the page would have made, and the worker is ended', async () => {
    const outcome = watched();
    expect(worker().sent).toEqual([doc]);
    worker().say({ is: 'ready' });
    worker().say({ is: 'papers', papers: whole.papers });
    await wait(0);
    expect(outcome.is).toEqual(whole);
    expect(worker().ended).toBe(true);
  });

  it('is given up in the middle of a cut, counted from when the worker runs', async () => {
    const outcome = watched();
    await wait(5000);
    worker().say({ is: 'ready' });
    await wait(OPTIONS.abandonMs - 1);
    expect(outcome.is).toBe('waiting');
    await wait(1);
    expect(outcome.is).toBeNull();
    expect(worker().ended).toBe(true);
  });

  it('is given up, not tried again on the page, when a worker that ran fails', async () => {
    const outcome = watched();
    worker().say({ is: 'ready' });
    worker().dispatchEvent(new Event('error'));
    await wait(0);
    expect(outcome.is).toBeNull();
  });

  it('rejects when a cut throws', async () => {
    const outcome = watched();
    worker().say({ is: 'ready' });
    worker().say({ is: 'broken' });
    await wait(0);
    expect(outcome.is).toBe('rejected');
  });

  it('is nobody’s once the page has gone', async () => {
    const outcome = watched({ ...OPTIONS, live: () => false });
    worker().say({ is: 'ready' });
    worker().say({ is: 'papers', papers: whole.papers });
    await wait(0);
    expect(outcome.is).toBeNull();
    expect(worker().ended).toBe(true);
  });
});

describe('a document is replayed on the page', () => {
  it('where there are no workers', async () => {
    vi.stubGlobal('Worker', undefined);
    const outcome = watched();
    await vi.waitFor(() => expect(outcome.is).toEqual(whole));
  });

  it('where a worker is refused', async () => {
    vi.stubGlobal('Worker', function refused() {
      throw new Error('refused');
    });
    const outcome = watched();
    await vi.waitFor(() => expect(outcome.is).toEqual(whole));
  });

  it('where the worker fails before it runs, or does not come in time', async () => {
    const failed = watched();
    worker().dispatchEvent(new Event('error'));
    await vi.waitFor(() => expect(failed.is).toEqual(whole));
    StandIn.made = [];
    const late = watched();
    await wait(OPTIONS.startMs - 1);
    expect(late.is).toBe('waiting');
    await wait(1);
    await vi.waitFor(() => expect(late.is).toEqual(whole));
    expect(worker().ended).toBe(true);
  });
});
