import { expect, test, type Page } from '@playwright/test';
import {
  act,
  button,
  card,
  commit,
  DESKTOP,
  openApp,
  PHONE,
  read,
  stampAt,
  unfold,
  whenSaved,
} from './app.ts';

// What a finger needs: 44 px for every control, wherever it stands; and what a small screen, large
// words or a second finger must not take away.

const TARGET_PX = 44;
const ON_ITS_SIDE = { width: 844, height: 390 };
/** A wide window with little height. */
const LOW = { width: 1024, height: 600 };
const SMALL = { width: 320, height: 480 };
const SIZES = {
  desktop: DESKTOP,
  phone: PHONE,
  'phone on its side': ON_ITS_SIDE,
  'small phone': SMALL,
};

test.use({ contextOptions: { reducedMotion: 'reduce' } });

const CUTS = [
  stampAt('heart', 0.55, 0.12, 0.08),
  stampAt('star5', 0.75, 0.2, 0.07),
  stampAt('leaf', 0.35, 0.1, 0.07),
];

async function openWithCuts(page: Page): Promise<string[]> {
  const errors = await openApp(page);
  for (const cut of CUTS) await commit(page, cut);
  return errors;
}

/**
 * The controls on show that a finger cannot hit over 44 px each way. What answers is asked of the
 * page point by point, since a control's room can be larger than what is drawn of it. One that is
 * partly scrolled out of its row is left out.
 */
const small = (page: Page): Promise<string[]> =>
  page.evaluate(`(() => {
    const found = [];
    for (const el of document.querySelectorAll('button, input, summary, a[href], [role="slider"]')) {
      if (el.closest('[inert]') || !el.checkVisibility({ visibilityProperty: true })) continue;
      const box = el.getBoundingClientRect();
      const x = box.left + box.width / 2;
      const y = box.top + box.height / 2;
      const own = (px, py) => {
        const hit = document.elementFromPoint(px, py);
        return hit !== null && el.contains(hit);
      };
      if (!own(x, y)) continue;
      let cut = false;
      for (let up = el.parentElement; up; up = up.parentElement) {
        const { overflowX } = getComputedStyle(up);
        if (overflowX === 'visible') continue;
        const room = up.getBoundingClientRect();
        if (box.left < room.left - 1 || box.right > room.right + 1) cut = true;
        if (box.top < room.top - 1 || box.bottom > room.bottom + 1) cut = true;
      }
      if (cut) continue;
      const reach = (dx, dy) => {
        let far = 0;
        while (far < ${TARGET_PX} && own(x + dx * (far + 0.5), y + dy * (far + 0.5))) far += 0.5;
        return far;
      };
      const across = reach(-1, 0) + reach(1, 0);
      const down = reach(0, -1) + reach(0, 1);
      // Half a pixel at each end is what the steps can miss.
      if (across < ${TARGET_PX} - 1 || down < ${TARGET_PX} - 1)
        found.push((el.getAttribute('aria-label') ?? (el.textContent || el.type)) + ' ' + across + ' x ' + down);
    }
    return found;
  })()`);

for (const [size, viewport] of Object.entries(SIZES))
  test(`every control takes a finger: ${size}`, async ({ page }) => {
    test.slow();
    await page.setViewportSize(viewport);
    const errors = await openWithCuts(page);
    const tools = page.locator('.tools');
    const fits = async (what: string): Promise<void> => {
      await expect.poll(() => small(page), what).toEqual([]);
    };
    await fits('scissors');
    await button(tools, 'Stamps').click();
    await fits('stamps');
    await button(tools, 'Decorate').click();
    await act(page, `setDecorShelf('borders')`);
    await button(page.locator('.decor-tiles'), 'Beads').click();
    await expect(page.locator('.decor-brush')).toBeVisible();
    await fits('a border waits');
    await button(page, 'Discard the decoration').click();
    await act(page, `setTool('pattern')`);
    await page.locator('.density').scrollIntoViewIfNeeded();
    await fits('patterns');
    await button(page, 'Menu').click();
    await fits('the menu');
    await page.keyboard.press('Escape');
    await expect(page.locator('dialog.menu')).toBeHidden();
    await unfold(page);
    await expect(card(page)).toHaveAttribute('data-open', 'true');
    await fits('the card');
    await card(page).locator('.card-more > summary').click();
    await fits('Play with it');
    await button(card(page), 'Hide card').click();
    await expect(button(page, 'Show card')).toBeVisible();
    await fits('the card put away');
    expect(errors).toEqual([]);
  });

for (const viewport of [ON_ITS_SIDE, SMALL, DESKTOP])
  test(`the handles of a fresh stamp stand clear of it at ${viewport.width} x ${viewport.height}`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await openApp(page);
    await button(page.locator('.tools'), 'Stamps').click();
    await button(page.locator('.stamp-tray'), 'heart').click();
    const handles = page.locator('.stamp-handle:visible');
    await expect(handles).toHaveCount(9);
    const at = await handles.evaluateAll((all) =>
      all.map((one) => {
        const { left, right, top, bottom } = one.getBoundingClientRect();
        return {
          id: one.getAttribute('data-handle')!,
          x: (left + right) / 2,
          y: (top + bottom) / 2,
        };
      }),
    );
    const named = (id: string) => at.find((one) => one.id === id)!;
    // Along the stamp's own width and height, as it lies on the screen.
    const [west, east] = [named('w'), named('e')];
    const wide = Math.hypot(east.x - west.x, east.y - west.y);
    const [ux, uy] = [(east.x - west.x) / wide, (east.y - west.y) / wide];
    const apart = (a: { x: number; y: number }, b: { x: number; y: number }): number => {
      const [dx, dy] = [b.x - a.x, b.y - a.y];
      return Math.max(Math.abs(dx * ux + dy * uy), Math.abs(dy * ux - dx * uy));
    };
    for (const [i, a] of at.entries())
      for (const b of at.slice(i + 1)) expect(apart(a, b)).toBeGreaterThan(TARGET_PX - 0.1);
    // The middle, where the stamp is taken hold of, belongs to no handle.
    const middle = { x: (west.x + east.x) / 2, y: (west.y + east.y) / 2 };
    for (const a of at) expect(apart(a, middle)).toBeGreaterThan(TARGET_PX - 0.1);
    // Each answers all over its 44 px, up to its corners: a browser looks at whole pixels, which can
    // be one off each way on a square that is turned.
    const half = TARGET_PX / 2 - 2;
    const missed = await page.evaluate(
      `${JSON.stringify(at)}.flatMap(({ id, x, y }) =>
        [[-1, -1], [1, -1], [1, 1], [-1, 1]].filter(([a, b]) => {
          const [p, q] = [a * ${half}, b * ${half}];
          const hit = document.elementFromPoint(x + p * ${ux} - q * ${uy}, y + p * ${uy} + q * ${ux});
          return hit?.closest('[data-handle]')?.dataset.handle !== id;
        }).map(() => id))`,
    );
    expect(missed).toEqual([]);
  });

for (const [on, id] of [
  ['the stamp', null],
  ['a handle', 'e'],
  ['the round handle', 'rotate'],
] as const)
  test(`a finger on ${on} while another is on the check does nothing`, async ({ browser }) => {
    const context = await browser.newContext({ viewport: PHONE, hasTouch: true });
    const page = await context.newPage();
    await openApp(page);
    await button(page.locator('.tools'), 'Stamps').tap();
    await button(page.locator('.stamp-tray'), 'heart').tap();
    const check = (await button(page, 'Cut the stamp').boundingBox())!;
    await expect(button(page, 'Cut the stamp')).toHaveCSS('touch-action', 'none');
    await expect(button(page, 'Discard the stamp')).toHaveCSS('touch-action', 'none');
    const outline = () => page.locator('svg.overlay g.stamp path').nth(1).getAttribute('d');
    const before = [await outline(), await page.evaluate('window.__snow.stage.getView()')];
    const cdp = await context.newCDPSession(page);
    const first = { x: check.x + check.width / 2, y: check.y + check.height / 2, id: 1 };
    const middleOf = async (handle: string): Promise<{ x: number; y: number }> => {
      const box = (await page.locator(`[data-handle="${handle}"]`).boundingBox())!;
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    };
    const [west, east] = [await middleOf('w'), await middleOf('e')];
    const start = id ? await middleOf(id) : { x: (west.x + east.x) / 2, y: (west.y + east.y) / 2 };
    /** Where the second finger lands, or `by` pixels from there. */
    const second = (by: number) => ({ x: start.x + by, y: start.y + by, id: 2 });
    const touch = (
      type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel',
      touchPoints: { x: number; y: number; id: number }[],
    ) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
    await touch('touchStart', [first]);
    await touch('touchStart', [first, second(0)]);
    for (const by of [15, 30, 45]) await touch('touchMove', [first, second(by)]);
    await page.evaluate(
      'new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))',
    );
    expect([await outline(), await page.evaluate('window.__snow.stage.getView()')]).toEqual(before);
    await touch('touchCancel', []);
    // With both lifted, one finger does what it did.
    await touch('touchStart', [second(0)]);
    for (const by of [15, 30, 45]) await touch('touchMove', [second(by)]);
    await touch('touchEnd', []);
    await expect.poll(outline).not.toBe(before[0]);
    await context.close();
  });

for (const [viewport, words] of [
  [DESKTOP, 100],
  [DESKTOP, 200],
  [LOW, 125],
] as const)
  test(`Play with it opens under the pointer and closes there: ${viewport.width} x ${viewport.height}, words at ${words}% @every-engine`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await openWithCuts(page);
    await page.addStyleTag({ content: `:root { font-size: ${words}% }` });
    await unfold(page);
    const title = card(page).locator('.card-more > summary');
    await title.scrollIntoViewIfNeeded();
    await expect(card(page)).toHaveCSS('transform', /^(none|matrix\(1, 0, 0, 1, 0, 0\))$/);
    const { x, y, width, height } = (await title.boundingBox())!;
    const group = card(page).locator('.card-more');
    await page.mouse.click(x + width / 2, y + height / 2);
    await expect(group).toHaveAttribute('open', '');
    await expect(card(page).locator('.card-try')).toBeVisible();
    await page.mouse.click(x + width / 2, y + height / 2);
    await expect(group).not.toHaveAttribute('open');
  });

for (const words of [100, 150])
  test(`on a small phone the dial can be reached with words at ${words}% @every-engine`, async ({
    page,
  }) => {
    await page.setViewportSize(SMALL);
    await openWithCuts(page);
    await page.addStyleTag({ content: `:root { font-size: ${words}% }` });
    await unfold(page);
    await card(page).locator('.card-more > summary').click();
    if (words === 100) await expect(card(page).locator('.card-name')).toBeInViewport({ ratio: 1 });
    const tile = button(card(page), '8 points');
    await tile.scrollIntoViewIfNeeded();
    const [box, room] = await Promise.all([
      tile.boundingBox(),
      card(page).locator('.card-body').boundingBox(),
    ]);
    expect(box!.height).toBeLessThanOrEqual(room!.height);
    await expect(tile).toBeInViewport({ ratio: 0.95 });
    await tile.click();
    await expect.poll(() => read(page, 's.variant?.doc.n')).toBe(8);
  });

test('a page that is printed is named after the snowflake, and only then @every-engine', async ({
  page,
}) => {
  await openWithCuts(page);
  const title = await page.title();
  const printed = (event: string) =>
    page.evaluate(`window.dispatchEvent(new Event('${event}')); document.title`);
  expect(await printed('beforeprint')).toBe(title);
  await printed('afterprint');
  await unfold(page);
  const name = (await card(page).locator('.card-name').textContent())!;
  expect(await printed('beforeprint')).toBe(name);
  expect(await printed('afterprint')).toBe(title);
});

test('Back comes before the saved snowflakes for the keyboard @every-engine', async ({ page }) => {
  await openWithCuts(page);
  await unfold(page);
  await whenSaved(page);
  await act(page, 'keepCutting()');
  await expect.poll(() => read(page, 's.mode')).toBe('cutting');
  await button(page, 'Menu').click();
  await page.locator('.menu-see-all').click();
  await expect(page.locator('.shelf-flake').first()).toBeFocused();
  const webkit = page.context().browser()?.browserType().name() === 'webkit';
  for (const name of ['Open a copy', 'Save a copy', 'Back']) {
    await page.keyboard.press(webkit ? 'Shift+Alt+Tab' : 'Shift+Tab');
    await expect(button(page, name)).toBeFocused();
  }
  await page.keyboard.press('Enter');
  await expect(page.locator('.menu-see-all')).toBeFocused();
});
