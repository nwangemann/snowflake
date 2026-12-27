import { expect, test, type Page } from '@playwright/test';
import { LINK_FIXTURES } from '../src/core/codec.fixtures.ts';
import { SLOW_LINKS } from '../src/core/codec.slow.fixtures.ts';
import { decode, documentBytes, encode, toBase64url } from '../src/core/codec.ts';
import type { CutSource, FlakeDocument } from '../src/core/document.ts';
import { currentPaper, historyFromDocument } from '../src/core/history.ts';
import { nameOf } from '../src/core/naming.ts';
import { OPEN_REPLAY } from '../src/state/constants.ts';
import {
  button,
  card,
  commit,
  copied,
  DESKTOP,
  docOf,
  inMode,
  openApp,
  paperNow,
  read,
  stampAt,
  unfold,
  whenOpen,
  whenSaved,
  withoutShareSheet,
} from './app.ts';

// Links: the flake a link holds is the one that opens, for as long as it is on show, and the
// visitor's own paper waits behind it. A link that cannot be read says so and disturbs nothing.

test.use({ viewport: DESKTOP, contextOptions: { reducedMotion: 'reduce' } });

const linked = (text: string): string => `/?debug#f=${text}`;
const hash = (page: Page): string => new URL(page.url()).hash;

/** Loads the page anew at an address: one that differs only after the `#` would not load it. */
async function arriveAt(page: Page, address: string): Promise<void> {
  await page.goto('about:blank');
  await page.goto(address);
  await whenOpen(page);
}

/** The open flake is this one, on the card of a flake somebody sent. */
async function expectShared(page: Page, doc: FlakeDocument): Promise<void> {
  await inMode(page, 'present');
  expect(await read(page, 's.origin')).toBe('shared');
  expect(await docOf(page)).toEqual(doc);
  const { name, label } = nameOf(doc);
  await expect(card(page).locator('.card-over')).toHaveText('Someone made this for you.');
  await expect(card(page).locator('.card-name')).toHaveText(name);
  await expect(card(page).locator('.card-number')).toHaveText(label);
  await expect(card(page).locator('.card-tile')).toHaveText(['Make your own', 'Save picture']);
}

/** Puts a paper with one cut on the table and waits until it is saved. */
async function ownPaper(page: Page): Promise<FlakeDocument> {
  await commit(page, stampAt('circle', 0.5, 0.13, 0.07));
  await whenSaved(page);
  return docOf(page);
}

test('a shared link opens the same flake for somebody else, and stays through a reload @every-engine', async ({
  page,
  browser,
  baseURL,
}) => {
  await withoutShareSheet(page);
  const errors = await openApp(page);
  await commit(page, stampAt('heart', 0.6, 0.12, 0.08));
  await commit(page, stampAt('circle', 0.8, 0.2, 0.08));
  await commit(page, {
    tool: 'scissors',
    closed: false,
    points: [
      [0.2, -0.05],
      [0.3, 0.1],
      [0.35, -0.05],
    ],
    keep: 0,
  });
  const doc = await docOf(page);
  await unfold(page);
  await button(card(page), 'Share').click();
  await expect.poll(async () => (await copied(page)).length).toBe(1);
  const link = new URL((await copied(page))[0]!);

  const theirs = await browser.newContext({
    baseURL: baseURL!,
    viewport: DESKTOP,
    reducedMotion: 'reduce',
  });
  const other = await theirs.newPage();
  const otherErrors = await openApp(other);
  const own = await ownPaper(other);
  await arriveAt(other, linked(link.hash.replace(/^#f=/, '')));
  await expectShared(other, doc);
  expect(hash(other)).toBe(link.hash);
  await other.reload();
  await whenOpen(other);
  await expectShared(other, doc);
  expect(hash(other)).toBe(link.hash);
  // None of it is kept among the visitor's own.
  expect(await read(other, 's.shelf')).toEqual([]);

  await button(card(other), 'Make your own').click();
  expect(hash(other)).toBe('');
  await inMode(other, 'cutting');
  expect(await docOf(other)).toEqual(own);
  await other.reload();
  await whenOpen(other);
  expect(await read(other, 's.origin')).toBe('work');
  expect(await docOf(other)).toEqual(own);
  await theirs.close();
  expect([...errors, ...otherErrors]).toEqual([]);
});

/** A link with one byte of a sound one changed. */
function altered(key: string, at: number, value: number): string {
  const bytes = documentBytes(LINK_FIXTURES.find((one) => one.key === key)!.document);
  bytes[at] = value;
  return `r${toBase64url(bytes)}`;
}
// The version, the points and the count take a byte each; then come a cut's header and its fields.
const HEADER = 3;
const decorated = LINK_FIXTURES.find(({ document }) => document.cuts[0]?.tool === 'decor')!.key;
const BAD_LINKS: Record<string, string> = {
  'cut short': LINK_FIXTURES[0]!.deflated.slice(0, -6),
  'not a link': 'hello',
};
/** Sound as far as they can be read: a later release may have made them. */
const NEWER_LINKS: Record<string, string> = {
  'an unknown tool': altered(decorated, HEADER, 3 | 16),
  'an unknown style': altered(decorated, HEADER + 1, 250),
};

test('a link that cannot be read says so and leaves the paper alone', async ({ page }) => {
  const errors = await openApp(page);
  const own = await ownPaper(page);
  const notice = page.locator('.link-notice');
  const expectRefused = async (what: string): Promise<void> => {
    await expect(notice, what).toHaveText("That link didn't open.");
    await expect.poll(() => hash(page), what).toBe('');
    expect(await read(page, '[s.mode, s.origin]'), what).toEqual(['cutting', 'work']);
    expect(await docOf(page), what).toEqual(own);
  };
  for (const [what, text] of Object.entries(BAD_LINKS)) {
    expect(await decode(text), what).toBeNull();
    // As the page is opened with it, and in the address of a page that is open.
    await arriveAt(page, linked(text));
    await expectRefused(what);
    await page.evaluate(`window.__same = true; window.__snow.store.getState().clearLinkProblem()`);
    await expect(notice).toHaveCount(0);
    await page.evaluate(`location.hash = 'f=${text}'`);
    await expectRefused(what);
    expect(await page.evaluate('window.__same'), what).toBe(true);
  }
  // One that uses what this page does not know stays, for the page to be loaded again.
  for (const [what, text] of Object.entries(NEWER_LINKS)) {
    await arriveAt(page, linked(text));
    await expect(notice, what).toHaveText('This page is too old for that link. Reload it.');
    expect(await hash(page), what).toBe(`#f=${text}`);
    expect(await docOf(page), what).toEqual(own);
  }
  // The words go by themselves.
  await expect(notice).toHaveCount(0, { timeout: 7000 });
  await whenSaved(page);
  expect(errors).toEqual([]);
});

/** What the page noted of a worker of its own, times in milliseconds. */
interface Away {
  /** From the link sent to the worker until the page ended it. */
  took: number;
  /**
   * The longest the page went without a turn while the worker ran, once it had said so: the link is sent
   * before the scene starts, which holds the page too. None when it never said so.
   */
  held: number | null;
  /** The same from the worker's end on: the flake is put on the stage and drawn for the first time. */
  after: number;
  /** The worker sent the papers back. */
  answered: boolean;
  /** The most cuts the worker sent in one message. */
  most: number;
}

/** How often the page has inflated a link itself, since it was loaded. */
const inflations = (page: Page): Promise<number> => page.evaluate<number>('window.__inflated');

/**
 * How often the page notes that it had a turn. The holds looked for are hundreds of milliseconds long;
 * turns without a pause would fill a trace with millions of tasks and keep a processor busy.
 */
const TURN_MS = 4;
/** The page's own mark in a trace, where it ends its worker. */
const WORKER_ENDED = 'worker-ended';

/** From the next load on, the page notes how its workers fare and its own longest hold since. */
const watchWorkers = (page: Page): Promise<unknown> =>
  page.addInitScript(`{
    window.__away = [];
    window.__inflated = 0;
    window.DecompressionStream = class extends DecompressionStream {
      constructor(format) {
        super(format);
        window.__inflated += 1;
      }
    };
    // The turns go on after the worker, so that work left for the page is seen as well.
    const watchTurns = (away) => {
      let last = performance.now();
      const turn = () => {
        const now = performance.now();
        if (away.took) away.after = Math.max(away.after, now - last);
        else away.held = Math.max(away.held ?? 0, now - last);
        last = now;
        setTimeout(turn, ${TURN_MS});
      };
      setTimeout(turn, ${TURN_MS});
    };
    // Asked for in the address: how long the page's own start holds it, with no worker at all.
    window.__own = { took: 0, held: null, after: 0 };
    if (new URLSearchParams(location.search).has('alone')) watchTurns(window.__own);
    window.Worker = class extends Worker {
      postMessage(message) {
        super.postMessage(message);
        const sent = performance.now();
        const away = { took: 0, held: null, after: 0, answered: false, most: 0 };
        window.__away.push(away);
        this.addEventListener('message', ({ data }) => {
          if (data.is === 'ready') watchTurns(away);
          if (data.is === 'papers') away.answered = true;
          if (data.is === 'cuts') away.most = Math.max(away.most, data.cuts.length);
        });
        this.ended = () => {
          performance.mark('${WORKER_ENDED}');
          away.took = performance.now() - sent;
        };
      }
      terminate() {
        this.ended();
        super.terminate();
      }
    };
  }`);

/**
 * The longest hold of a page that opens with no link, first frames included. Drawn in software, as on
 * a runner without a graphics card, the scene alone can hold it for seconds.
 */
async function heldAlone(page: Page): Promise<number> {
  await arriveAt(page, '/?debug&alone');
  await page.evaluate(
    'new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done))))',
  );
  return page.evaluate<number>('window.__own.held');
}

/**
 * Whether a first frame of a heavy flake can take as long as its replay did: WebKit in CI, which draws
 * in software. How long the page is held after the worker then says nothing about the replay.
 */
const drawsSlowly = (browserName: string): boolean => !!process.env.CI && browserName === 'webkit';

/** Six links of up to six seconds each, and Node's own replay of those that open. */
const SLOW_LINKS_TIMEOUT_MS = 180_000;

/** What is used of an entry in Chromium's trace; times in microseconds. */
interface TraceEvent {
  name: string;
  pid: number;
  tid: number;
  ts: number;
  dur?: number;
  /** Of `dur`, what the thread itself ran for. */
  tdur?: number;
}
const TRACED = ['toplevel', 'blink.user_timing'];

/**
 * Traces what `open` does, and tells the longest the page itself worked at one go from its worker's end
 * on, in milliseconds. Nearly all of the hold there is the wait for the first picture from the graphics
 * process, which every page on the machine shares: it says how busy the machine is, not whether the
 * page replays. Only Chromium tells the two apart; null in the others.
 */
async function workedAfter(page: Page, name: string, open: () => Promise<void>) {
  if (name !== 'chromium') {
    await open();
    return null;
  }
  const session = await page.context().browser()!.newBrowserCDPSession();
  const events: TraceEvent[] = [];
  session.on('Tracing.dataCollected', ({ value }) =>
    events.push(...(value as unknown as TraceEvent[])),
  );
  await session.send('Tracing.start', {
    transferMode: 'ReportEvents',
    traceConfig: { includedCategories: TRACED, excludedCategories: ['*'] },
  });
  await open();
  const whole = new Promise((done) => session.once('Tracing.tracingComplete', done));
  await session.send('Tracing.end');
  await whole;
  await session.detach();
  const end = events.find((event) => event.name === WORKER_ENDED)!;
  const worked = events
    .filter(({ pid, tid }) => pid === end.pid && tid === end.tid)
    .filter(({ ts, dur = 0, tdur }) => tdur !== undefined && ts + dur >= end.ts)
    .map(({ tdur }) => tdur! / 1000);
  // The task that ended the worker is one of them.
  expect(worked.length).toBeGreaterThan(0);
  return Math.max(...worked);
}

// Whether one of these opens or is given up depends on how fast the machine and the engine are.
test('a link that opens slowly leaves the page free, and opens whole or not at all @every-engine', async ({
  page,
  browserName,
}) => {
  test.setTimeout(SLOW_LINKS_TIMEOUT_MS);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await watchWorkers(page);
  const own = await heldAlone(page);
  expect(own).toBeGreaterThan(0);
  for (const { key, link } of SLOW_LINKS) {
    await test.step(key, async () => {
      const doc = (await decode(link))!;
      let away: Away[] = [];
      const worked = await workedAfter(page, browserName, async () => {
        await arriveAt(page, linked(link));
        away = await page.evaluate<Away[]>('window.__away');
      });
      expect(away, key).toHaveLength(1);
      const { took, held, after, answered } = away[0]!;
      // Replayed on the page, the last cut alone would hold it for most of the time. The scene's own
      // start may still be under way when the worker says that it runs.
      expect(held, key).not.toBeNull();
      expect(held!, key).toBeLessThan(own + took / 2);
      if (!drawsSlowly(browserName)) expect(worked ?? after, key).toBeLessThan(own + took / 2);
      expect(await inflations(page), key).toBe(0);
      if ((await read(page, 's.origin')) === 'shared') {
        expect(answered, key).toBe(true);
        expect(await docOf(page), key).toEqual(doc);
        expect(await paperNow(page), key).toEqual(currentPaper(historyFromDocument(doc)));
        await expect(card(page).locator('.card-name'), key).toHaveText(nameOf(doc).name);
        return;
      }
      expect(took, key).toBeGreaterThanOrEqual(OPEN_REPLAY.abandonMs);
      await expect(page.locator('.link-notice'), key).toHaveText(
        'That snowflake was too detailed to open.',
      );
      expect(hash(page), key).toBe('');
      expect(await read(page, '[s.mode, s.origin, s.history.doc.cuts.length]'), key).toEqual([
        'cutting',
        'work',
        0,
      ]);
    });
  }
  expect(errors).toEqual([]);
});

/** Points in each of the smooth rings below, and how many rings: over a million points, a full link. */
const RING = { points: 3000, count: 399, center: 30, radius: 3 };

test('a link of a million points is read away from the page, also one put in its address @every-engine', async ({
  page,
}) => {
  test.slow();
  const { points, count, center, radius } = RING;
  const ring: CutSource = {
    tool: 'scissors',
    closed: true,
    // Far off the paper: they cut nothing, and are only long to read.
    points: Array.from({ length: points }, (_, i) => {
      const turn = (2 * Math.PI * i) / points;
      return [center + radius * Math.cos(turn), center + radius * Math.sin(turn)] as const;
    }),
    keep: 0,
  };
  const heart = stampAt('heart', 0.5, 0.2, 0.08);
  const rings = Array.from({ length: count }, () => ring);
  const link = (await encode({ version: 1, n: 3, cuts: [...rings, heart] }))!;
  const doc = (await decode(link))!;
  await watchWorkers(page);
  const errors = await openApp(page);
  const expectOpen = async (): Promise<void> => {
    await expect(card(page).locator('.card-name')).toHaveText(nameOf(doc).name);
    expect(await read(page, '[s.origin, s.history.doc.cuts.length]')).toEqual([
      'shared',
      count + 1,
    ]);
    expect(await paperNow(page)).toEqual(currentPaper(historyFromDocument(doc)));
    expect(await inflations(page)).toBe(0);
    const [away] = await page.evaluate<Away[]>('window.__away');
    expect(away!.answered).toBe(true);
    expect(away!.most).toBeLessThanOrEqual(OPEN_REPLAY.partCuts);
  };
  // In the address of the open page, which reads it in a worker too and is then loaded again.
  await page.evaluate('window.__first = true');
  await page.evaluate(`location.hash = 'f=${link}'`);
  await page.waitForFunction('!window.__first');
  await whenOpen(page);
  await expectOpen();
  await arriveAt(page, linked(link));
  await expectOpen();
  // A damaged one leaves the page as it is, and is not read there either.
  await arriveAt(page, '/?debug');
  await page.evaluate(`location.hash = 'f=${link.slice(0, -6)}'`);
  await expect(page.locator('.link-notice')).toHaveText("That link didn't open.");
  expect(await inflations(page)).toBe(0);
  expect(errors).toEqual([]);
});

/** So many pages read the links side by side: each link needs a load of its own. */
const READERS = 4;

test('every link sent so far opens the flake it always did @papers', async ({ context }) => {
  test.slow();
  const errors: string[] = [];
  const opened: string[] = [];
  const left = LINK_FIXTURES.values();
  const readLinks = async (): Promise<void> => {
    const page = await context.newPage();
    page.on('pageerror', (error) => errors.push(String(error)));
    // Taken from one list, so each link is opened once.
    for (const { key, document, deflated } of left) {
      await arriveAt(page, linked(deflated));
      expect(await read(page, 's.origin'), key).toBe('shared');
      expect(await docOf(page), key).toEqual(document);
      expect(await paperNow(page), key).toEqual(currentPaper(historyFromDocument(document)));
      await expect(card(page).locator('.card-name'), key).toHaveText(nameOf(document).name);
      opened.push(key);
    }
  };
  await Promise.all(Array.from({ length: READERS }, readLinks));
  expect(opened.toSorted()).toEqual(LINK_FIXTURES.map(({ key }) => key).toSorted());
  expect(opened.length).toBeGreaterThanOrEqual(41);
  expect(errors).toEqual([]);
});
