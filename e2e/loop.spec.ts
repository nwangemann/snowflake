import { expect, test, type Page } from '@playwright/test';
import { drag, openApp } from './app.ts';

// The core loop at phone size: cut across the rim, undo, redo, unfold, and see the card. The stroke
// is a finger's in Chromium, whose DevTools protocol can move one, and the mouse's elsewhere.
test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true });

const STROKE_STEPS = 30;
const STROKE_PAUSE_MS = 12;
const SCRAPS_FALL_MS = 1200;
const REVEAL_TIMEOUT_MS = 15_000;
/** A stroke across the rim corner of the wedge, in paper units. */
const RIM_STROKE: [number, number][] = [
  [0.75, -0.05],
  [0.97, 0.22],
];

const at = (p: [number, number]) => [{ x: p[0], y: p[1], id: 1 }];

const cutCount = (page: Page): Promise<number> =>
  page.evaluate('window.__snow.store.getState().history.doc.cuts.length');

/** Paper points to screen pixels, from the stage's frame and view (the build has no source modules). */
const toScreen = (page: Page, pts: [number, number][]): Promise<[number, number][]> =>
  page.evaluate(`((pts) => {
    const { stage } = window.__snow;
    const f = stage.getFrame();
    const v = stage.getView();
    const unit = f.baseHeight / v.zoom / f.height;
    const c = Math.cos(f.angle);
    const s = Math.sin(f.angle);
    return pts.map(([x, y]) => {
      const wx = x * c - y * s;
      const wy = x * s + y * c;
      return [f.width / 2 + (wx - v.cx) / unit, f.height / 2 - (wy - v.cy) / unit];
    });
  })(${JSON.stringify(pts)})`);

/** One finger put down at the first point, moved through the others and lifted. */
async function dragFinger(page: Page, path: readonly [number, number][]): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(path[0]!) });
  for (const p of path.slice(1)) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(p) });
    await page.waitForTimeout(STROKE_PAUSE_MS);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

test('cut across the rim, undo, redo, unfold, and the card appears @every-engine', async ({
  page,
  browserName,
}) => {
  await page.goto('/?debug');
  await page.waitForFunction('window.__snow?.stage !== undefined');
  await expect(page.getByRole('button', { name: 'Unfold', exact: true })).toBeVisible();
  expect(await cutCount(page)).toBe(0);

  // Draw along the stroke, in real time.
  const [a, b] = RIM_STROKE as [[number, number], [number, number]];
  const path = Array.from({ length: STROKE_STEPS + 1 }, (_, i): [number, number] => [
    a[0] + ((b[0] - a[0]) * i) / STROKE_STEPS,
    a[1] + ((b[1] - a[1]) * i) / STROKE_STEPS,
  ]);
  const screen = await toScreen(page, path);
  if (browserName === 'chromium') await dragFinger(page, screen);
  else await drag(page, screen);

  // The paper changed.
  await expect.poll(() => cutCount(page)).toBe(1);
  await page.waitForTimeout(SCRAPS_FALL_MS);

  const undo = page.getByRole('button', { name: 'Undo', exact: true });
  const redo = page.getByRole('button', { name: 'Redo', exact: true });
  await undo.click();
  await expect.poll(() => cutCount(page)).toBe(0);
  await redo.click();
  await expect.poll(() => cutCount(page)).toBe(1);

  // Unfold: the card opens with the two choices.
  await page.getByRole('button', { name: 'Unfold', exact: true }).click();
  const card = page.getByRole('region', { name: 'Your snowflake' });
  await expect(card).toHaveAttribute('data-open', 'true', { timeout: REVEAL_TIMEOUT_MS });
  await expect(card.getByRole('button', { name: 'Keep cutting' })).toBeVisible();
  await expect(card.getByRole('button', { name: 'New snowflake' })).toBeVisible();
});

// Safari on a phone reads the touch rule of what is drawn under the overlay, and gave every drag with
// some height in it to a scroll of the page. No engine here does that, so the rules themselves are held.
test('a finger on the paper never scrolls the page @every-engine', async ({ page }) => {
  await openApp(page);
  for (const layer of ['.overlay', '.stage'])
    await expect(page.locator(layer), layer).toHaveCSS('touch-action', 'none');
  for (const root of ['html', 'body']) {
    await expect(page.locator(root), root).toHaveCSS('overflow', 'hidden');
    await expect(page.locator(root), root).toHaveCSS('overscroll-behavior', 'none');
  }
  const refused = await page.locator('.overlay').evaluate((overlay) => {
    const move = new Event('touchmove', { bubbles: true, cancelable: true });
    overlay.dispatchEvent(move);
    return move.defaultPrevented;
  });
  expect(refused).toBe(true);
});

test('a pull up from the stamps holds their row, a sideways drag scrolls it @every-engine', async ({
  page,
}) => {
  await openApp(page);
  await page.getByRole('button', { name: 'Stamps', exact: true }).click();
  const held = (dx: number, dy: number) =>
    page.evaluate<boolean>(`(() => {
      const row = document.querySelector('.stamp-tray');
      const send = (type, clientX, clientY) => {
        const event = new Event(type, { bubbles: true, cancelable: true });
        Object.defineProperty(event, 'touches', { value: [{ clientX, clientY }] });
        row.dispatchEvent(event);
        return event.defaultPrevented;
      };
      send('touchstart', 100, 700);
      return send('touchmove', 100 + ${dx}, 700 + ${dy});
    })()`);
  expect(await held(10, -40)).toBe(true);
  expect(await held(-40, -10)).toBe(false);
});

test('on an upright phone the tabs of Decorate stand over named tiles @every-engine', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openApp(page);
  await page.getByRole('button', { name: 'Decorate', exact: true }).click();
  const tabs = page.locator('.decor-options .segment');
  await expect(tabs).toHaveText(['Ideas', 'Edges', 'Borders', 'Fills']);
  await expect(page.locator('.decor-tile-name', { hasText: 'Beads' })).toBeVisible();
  await tabs.first().click();
  await expect(page.locator('.decor-sets button')).toHaveCount(5);
  await page.locator('.decor-sets button').first().click();
  await expect(tabs.first()).toHaveAttribute('aria-pressed', 'true');
  // A style reached with the keys shows on its own shelf.
  await tabs.nth(2).click();
  await page.locator('.decor-tiles > .decor-tile').first().click();
  await tabs.first().click();
  await page.keyboard.press('ArrowRight');
  await expect(tabs.first()).toHaveAttribute('aria-pressed', 'false');
});
