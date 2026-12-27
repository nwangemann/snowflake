import { expect, test, type Page } from '@playwright/test';
import { commit, cutCount, DESKTOP, PHONE, stampAt, whenOpen } from './app.ts';

// What a first visit shows before the app's script has arrived: the folded paper and the opening
// words, put into the page by a script of its own. They must stand where the app then draws them,
// leave when it has, and never show to somebody who has a paper or a link.

/** The app's script, which a test holds back to see the page without it. */
const APP_SCRIPT = /assets\/index-[^/]*\.js$/;

/** The most the first paint's paper and words may stand from the app's own, in CSS pixels. */
const MOST_APART = 0.5;

type Box = [left: number, top: number, width: number, height: number];
interface Placed {
  /** The corners of the folded paper on the screen. */
  paper: [number, number][];
  /** The boxes of the name and of the sentence. */
  words: Box[];
}

const boxesOf = (within: string): string =>
  `['h1', 'p'].map((tag) => { const r = document.querySelector('${within} ' + tag).getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; })`;

/** Where the first paint has put its paper and words. */
const firstPaint = (page: Page): Promise<Placed> =>
  page.evaluate<Placed>(`({
    paper: document.querySelector('#first polygon').getAttribute('points').split(' ').map((p) => p.split(',').map(Number)),
    words: ${boxesOf('#first')},
  })`);

/** Where the app draws its paper, from the stage's own frame and view, and where its words stand. */
const appsOwn = (page: Page): Promise<Placed> =>
  page.evaluate<Placed>(`(({ stage, store }) => {
    const f = stage.getFrame(); const v = stage.getView();
    const unit = f.baseHeight / f.height / v.zoom; const c = Math.cos(f.angle); const s = Math.sin(f.angle);
    return {
      paper: store.getState().history.plan.wedge.map(([x, y]) => [
        f.width / 2 + (c * x - s * y - v.cx) / unit,
        f.height / 2 - (s * x + c * y - v.cy) / unit,
      ]),
      words: ${boxesOf('.arrival')},
    };
  })(window.__snow)`);

/** Something to wait at until it is opened. */
function gate(): { shut: Promise<void>; open: () => void } {
  const made = { shut: Promise.resolve(), open: (): void => {} };
  made.shut = new Promise<void>((resolve) => {
    made.open = resolve;
  });
  return made;
}

const apart = (a: Placed, b: Placed): number =>
  Math.max(
    ...a.paper.flatMap((point, at) => point.map((value, k) => Math.abs(value - b.paper[at]![k]!))),
    ...a.words.flatMap((box, at) => box.map((value, k) => Math.abs(value - b.words[at]![k]!))),
  );

for (const [name, size] of [
  ['a phone', PHONE],
  ['a desktop', DESKTOP],
] as const) {
  test(`the paper and words of a first visit stand where the app draws them, on ${name} @every-engine`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    const held = gate();
    await page.route(APP_SCRIPT, async (route) => {
      await held.shut;
      await route.continue();
    });
    await page.goto('/?debug', { waitUntil: 'commit' });

    // Without the app's script the page already shows both.
    await expect(page.locator('#first polygon')).toBeVisible();
    await expect(page.locator('#first h1')).toBeVisible();
    await expect(page.locator('#root .arrival')).toHaveCount(0);
    const before = await firstPaint(page);

    held.open();
    await whenOpen(page);
    // Once the app has drawn its own paper, the first one is gone.
    await expect(page.locator('#first')).toHaveCount(0);
    await expect(page.locator('.arrival h1')).toBeVisible();
    expect(apart(before, await appsOwn(page))).toBeLessThan(MOST_APART);
  });
}

test('somebody who has cut here before is not shown a new sheet first @every-engine', async ({
  page,
}) => {
  await page.goto('/?debug');
  await whenOpen(page);
  await commit(page, stampAt('circle', 0.5, 0.15, 0.08));
  expect(await cutCount(page)).toBe(1);

  await page.route(APP_SCRIPT, () => {});
  await page.goto('/?debug', { waitUntil: 'commit' });
  await expect(page.locator('#first')).toBeAttached();
  await expect(page.locator('#first polygon')).toHaveCount(0);
});

test('a link does not open on a new sheet @every-engine', async ({ page }) => {
  await page.route(APP_SCRIPT, () => {});
  await page.goto('/?debug#f=anything', { waitUntil: 'commit' });
  await expect(page.locator('#first')).toBeAttached();
  await expect(page.locator('#first polygon')).toHaveCount(0);
});
