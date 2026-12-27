import { expect, test, type Page } from '@playwright/test';
import { cutCentre, paperOutline, rimLength } from '../src/core/calm.ts';
import type { History } from '../src/core/history.ts';
import { joined, regionArea, toRings, type Region } from '../src/core/paper.ts';
import { sheetMarks } from '../src/core/shapes.ts';
import type { SymmetryOrder, Vec2 } from '../src/core/symmetry.ts';
import {
  AT_ONCE,
  button,
  commit,
  cutCount,
  DESKTOP,
  freshSheet,
  historyOf,
  openApp,
  read,
  undo,
  unfold,
} from './app.ts';

// Surprise, tapped until the sheet is ready: every tap cuts or shakes the button, every cut leaves a
// good snowflake, and what the page says when there is nothing more to cut. What a cut may do is
// written down here and measured from the paper, not read from the app's own table.

test.use({ viewport: DESKTOP });

const READY = 'This one is ready. Unfold it.';
/** What a cut, and the one that opens a sheet, may take of it, and what of it must be left, as shares of the uncut sheet. */
const GUARD = { most: 0.06, opening: 0.26, left: 0.5, reach: 0.9, rim: 0.35, slack: 1e-3 };
/** Taps after which a sheet has long been ready. */
const MOST_TAPS = 32;
/** How far from the crowd of cuts by hand Surprise cuts first, in paper units. */
const AWAY = 0.15;
/** The same choices in every run: chance is what is tested, not what decides whether it passes. */
const SEED = 20_261_225;

const SEEDED = `{
    let state = ${SEED};
    Math.random = () => {
      state = (state + 0x6d2b79f5) | 0;
      let t = Math.imul(state ^ (state >>> 15), 1 | state);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    // Every time the line is put on the page, and how the button moves when a tap cuts nothing.
    window.linesSaid = 0;
    window.shakes = [];
    new MutationObserver((records) => {
      for (const { addedNodes } of records) for (const node of addedNodes)
        if (node.nodeType === 1 && (node.matches('.notice.ready') || node.querySelector('.notice.ready')))
          window.linesSaid += 1;
    }).observe(document, { childList: true, subtree: true });
    const { animate } = Element.prototype;
    Element.prototype.animate = function (frames, options) {
      if (this.matches('button[aria-label="Surprise"]')) window.shakes.push(frames);
      return animate.call(this, frames, options);
    };
  }`;
test.beforeEach(({ context }) => context.addInitScript(SEEDED));

interface Seen {
  cuts: number;
  misses: number;
  ready: boolean;
}
const seen = (page: Page): Promise<Seen> =>
  read(
    page,
    '({ cuts: s.history.doc.cuts.length, misses: s.surpriseMisses, ready: s.surpriseHeld === s.history })',
  );
const linesSaid = (page: Page): Promise<number> => page.evaluate('window.linesSaid');
interface Frame {
  transform?: string;
  opacity?: number | string;
}
const shakes = (page: Page): Promise<Frame[][]> => page.evaluate('window.shakes');

/** One tap, and what came of it: exactly one cut, or exactly one shake. */
async function tap(page: Page, byKey = false): Promise<Seen> {
  const before = await seen(page);
  if (byKey) await page.keyboard.press('r');
  else await button(page, 'Surprise').click();
  await page.waitForFunction(
    `((s) => s.history.doc.cuts.length + s.surpriseMisses > ${before.cuts + before.misses})(window.__snow.store.getState())`,
  );
  const after = await seen(page);
  expect(after.cuts - before.cuts + (after.misses - before.misses)).toBe(1);
  return after;
}

/** Taps until the sheet is ready, every fifth one with the key; how many it took. */
async function untilReady(page: Page): Promise<number> {
  for (let taps = 1; taps <= MOST_TAPS; taps++)
    if ((await tap(page, taps % 5 === 0)).ready) return taps;
  throw new Error(`the sheet is not ready after ${MOST_TAPS} taps`);
}

const reachOf = (paper: Region): number =>
  Math.max(
    ...toRings(paper)
      .flat()
      .map(([x, y]) => Math.hypot(x, y)),
  );

/** Checks each of the sheet's cuts from the `from`th on, from the paper before it and after it. */
function expectGuarded({ plan, papers, doc }: History, from = 0): void {
  const sheet = papers[0]!;
  const rim = (paper: Region) => rimLength(paperOutline(plan, paper, 'plain', 2e-4));
  const whole = { area: regionArea(sheet), reach: reachOf(sheet), rim: rim(sheet) };
  for (let i = from; i < doc.cuts.length; i++) {
    const what = `cut ${i + 1} (${doc.cuts[i]!.tool})`;
    const paper = papers[i + 1]!;
    const took = (regionArea(papers[i]!) - regionArea(paper)) / whole.area;
    expect(joined(plan, paper), what).toBe('whole');
    expect(took, `${what}: taken`).toBeGreaterThan(0);
    expect(took, `${what}: taken`).toBeLessThanOrEqual(
      (i === 0 ? GUARD.opening : GUARD.most) + GUARD.slack,
    );
    expect(regionArea(paper) / whole.area, `${what}: left`).toBeGreaterThanOrEqual(GUARD.left);
    expect(reachOf(paper) / whole.reach, `${what}: reach`).toBeGreaterThanOrEqual(
      GUARD.reach - GUARD.slack,
    );
    expect(rim(paper) / whole.rim, `${what}: rim`).toBeGreaterThanOrEqual(GUARD.rim - GUARD.slack);
  }
}

/** Taps a sheet until it is ready, checks its cuts, taps on, and unfolds it. */
async function useUp(page: Page, order: SymmetryOrder, waits: boolean): Promise<void> {
  const errors = await openApp(page);
  if (order !== 6) await freshSheet(page, order);
  await untilReady(page);
  const line = page.getByText(READY);
  await expect(line).toBeVisible();
  expect(await linesSaid(page)).toBe(1);
  const history = await historyOf(page);
  expect(history.doc.n).toBe(order);
  expect(history.doc.cuts.length).toBeGreaterThan(0);
  expectGuarded(history);

  // The line goes after a while, the same on every sheet, so it is waited for on one. More taps
  // shake the button, cut nothing and do not say it again.
  if (waits) await expect(line).toHaveCount(0, { timeout: 15_000 });
  const [ready, moved] = [await seen(page), (await shakes(page)).length];
  for (let i = 0; i < 12; i++) await tap(page, i % 4 === 3);
  expect(await seen(page)).toEqual({ ...ready, misses: ready.misses + 12 });
  expect(await linesSaid(page)).toBe(1);
  const later = (await shakes(page)).slice(moved);
  expect(later).toHaveLength(12);
  for (const frames of later)
    expect(frames.some(({ transform }) => /translateX\(-?[1-9]/.test(transform ?? ''))).toBe(true);

  // How it opens is measured elsewhere: with less motion it opens sooner.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await unfold(page);
  expect(await cutCount(page)).toBe(ready.cuts);
  expect(errors).toEqual([]);
}

test('Surprise cuts a sheet of 6 points until it is ready, and no further', async ({ page }) => {
  test.slow();
  await useUp(page, 6, true);
});

test('Surprise does so at every other number of points', async ({ browser, baseURL }) => {
  test.slow();
  // Side by side, each sheet a visitor's of its own.
  await Promise.all(
    ([4, 5, 8, 12] as const).map((order) =>
      test.step(`${order} points`, async () => {
        const visitor = await browser.newContext({ baseURL: baseURL!, viewport: DESKTOP });
        await visitor.addInitScript(SEEDED);
        await useUp(await visitor.newPage(), order, false);
        await visitor.close();
      }),
    ),
  );
});

test('Surprise keeps away from cuts by hand, and a changed sheet is asked about again', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = await openApp(page);
  const { plan } = await historyOf(page);
  const corner = sheetMarks(plan, 'plain').aEnd;
  const reach = Math.hypot(...corner);
  // Three small windows crowded by the rim corner on the lower fold.
  const middles = [
    [0.88, 0.22],
    [0.76, 0.2],
    [0.82, 0.5],
  ].map(([far, turn]): Vec2 => [
    reach * far! * Math.cos(plan.omega * turn!),
    reach * far! * Math.sin(plan.omega * turn!),
  ]);
  for (const [x, y] of middles)
    await commit(page, {
      tool: 'scissors',
      closed: true,
      points: [
        [x + 0.028, y],
        [x, y + 0.028],
        [x - 0.028, y],
        [x, y - 0.028],
      ],
      keep: 0,
    });
  expect(await cutCount(page)).toBe(3);
  const mean = (k: 0 | 1) => middles.reduce((sum, p) => sum + p[k], 0) / middles.length;
  const crowd: Vec2 = [mean(0), mean(1)];

  await untilReady(page);
  const history = await historyOf(page);
  for (const cut of history.doc.cuts.slice(3, 6)) {
    const at = cutCentre(cut);
    // A decoration goes all over the sheet and has no middle: not among the first cuts.
    expect(at, cut.tool).not.toBeNull();
    expect(Math.hypot(at![0] - crowd[0], at![1] - crowd[1])).toBeGreaterThan(AWAY);
  }
  expect(history.doc.cuts.length).toBeGreaterThanOrEqual(6);
  expectGuarded(history, 3);
  const line = page.getByText(READY);
  await expect(line).toBeVisible();
  expect(await linesSaid(page)).toBe(1);

  // Undo takes the line away and opens the sheet again; the line is said once a sheet.
  await undo(page).click();
  await expect(line).toHaveCount(0, AT_ONCE);
  expect((await seen(page)).ready).toBe(false);
  await untilReady(page);
  expect(await linesSaid(page)).toBe(1);
  // So does a cut by hand.
  const x = corner[0] * 0.5;
  await commit(page, {
    tool: 'scissors',
    closed: true,
    points: [
      [x - 0.012, -0.01],
      [x + 0.012, -0.01],
      [x, 0.016],
    ],
    keep: 0,
  });
  expect((await seen(page)).ready).toBe(false);
  await untilReady(page);
  expect(await linesSaid(page)).toBe(1);
  const done = await historyOf(page);
  expect(joined(done.plan, done.papers.at(-1)!)).toBe('whole');

  // A new sheet says it again. With less motion the button dims and stays where it is.
  await freshSheet(page);
  expect((await seen(page)).ready).toBe(false);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await untilReady(page);
  await expect(line).toBeVisible();
  expect(await linesSaid(page)).toBe(2);
  const frames = (await shakes(page)).at(-1)!;
  expect(frames.some(({ transform }) => transform?.includes('translate'))).toBe(false);
  expect(frames.map(({ opacity }) => Number(opacity))).toContain(0.4);
  expect(errors).toEqual([]);
});

test('Surprise refused says so, and the second time says to load the page again', async ({
  page,
}) => {
  await page.route(/\/surprise-[^/]*\.js/, (route) => route.abort());
  await openApp(page);
  const press = () => page.locator('.surprise').click();
  await press();
  await expect(page.getByText('Surprise did not load. Try it again.')).toHaveCount(1);
  await press();
  await expect(page.getByText('Reload the page to get Surprise.')).toHaveCount(1);
  expect(await read(page, 's.history.doc.cuts.length')).toBe(0);
});
