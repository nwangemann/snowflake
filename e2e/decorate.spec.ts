import { expect, test, type Page, type Route } from '@playwright/test';
import type { CutSource } from '../src/core/document.ts';
import {
  act,
  button,
  commit,
  cutCount,
  cutsOf,
  drawn,
  freshSheet,
  inMode,
  openApp,
  pathOf,
  PHONE,
  pointOnScreen,
  read,
  redo,
  redoCount,
  stampAt,
  undo,
  unfold,
  whenOpen,
  whenSaved,
} from './app.ts';

// Decorate on a phone's screen, where its row of tiles and its dock have the least room: sets,
// borders round the rim and round the windows, and the part of the app that arrives late.

test.use({ viewport: PHONE });

const TARGET_PX = 44;
/** The late part of the app, by the name of its chunk. */
const PART = /\/assets\/decoratePart-[^/]*\.js$/;
const DID_NOT_LOAD = 'Decorate did not load. Try it again.';
/** Longer than a line takes to show, and shorter than it stays. */
const SAID_MS = 500;

const WINDOWS = [stampAt('heart', 0.5, 0.13, 0.07), stampAt('star5', 0.72, 0.2, 0.07)];

const decorate = (page: Page) => button(page.locator('.tools'), 'Decorate');
const tiles = (page: Page) => page.locator('.decor-tiles > button');
const sets = (page: Page) => page.locator('.decor-sets').getByRole('button');
const set = (page: Page, name: string) => button(page.locator('.decor-sets'), name);
/** The switch for where a border goes. */
const where = (page: Page) => page.locator('.decor-where');
const keep = (page: Page) => button(page, 'Keep the decoration').click();
const drop = async (page: Page) => {
  await button(page, 'Discard the decoration').click();
  await expect.poll(() => holes(page)).toBe('');
};
/** The holes a decoration would make, as they are drawn on the paper. */
const holes = (page: Page) => pathOf(page.locator('svg.overlay g.decor path').first());

async function openDecorate(page: Page): Promise<void> {
  await decorate(page).click();
  await expect(tiles(page).first()).toBeVisible();
}
async function shelf(page: Page, name: 'Edges' | 'Borders' | 'Fills'): Promise<void> {
  const choice = page.locator('.decor-options .segment', { hasText: name });
  await choice.click();
  await expect(choice).toHaveAttribute('aria-pressed', 'true');
}
/** The sets and the picks for the sheet, which an upright phone keeps under a tab of their own. */
async function ideas(page: Page): Promise<void> {
  await page.locator('.decor-options .segment', { hasText: 'Ideas' }).click();
}
/** Presses a style's own tile, not one of those picked for the sheet. */
async function style(page: Page, name: string): Promise<void> {
  await tiles(page).and(button(page, name)).click();
  await drawn(page);
}
async function place(page: Page, name: 'Rim' | 'Windows' | 'Both'): Promise<void> {
  await button(where(page), name).click();
  await expect(button(where(page), name)).toHaveAttribute('aria-pressed', 'true');
  await drawn(page);
}
const lit = (page: Page) => where(page).locator('[aria-pressed="true"]');

const commitAll = async (page: Page, cuts: readonly CutSource[]): Promise<void> => {
  for (const cut of cuts) await commit(page, cut);
};

/** What Undo says of the steps there are. */
const steps = (page: Page) => undo(page).getAttribute('aria-description');

/** That the pending decoration's buttons and the dock lie inside the screen and on nothing else. */
async function expectApart(page: Page, what: string): Promise<void> {
  await drawn(page);
  const found = await page.evaluate<{ buttons: number; over: string[]; inside: boolean }>(`(() => {
    const boxes = (query) => [...document.querySelectorAll(query)].map((element) => {
      const { left, top, right, bottom } = element.getBoundingClientRect();
      return { name: element.className, left, top, right, bottom };
    }).filter((box) => box.right > box.left && box.bottom > box.top);
    const buttons = boxes('.decor-actions button');
    const near = [...buttons, ...boxes('.dock > :not(.messages), .messages > *')];
    const all = [...near, ...boxes('.unfold-button, .options, .tools, .history')];
    const over = near.flatMap((a, i) => all.slice(i + 1)
      .filter((b) => a.left < b.right - 0.5 && a.right > b.left + 0.5
        && a.top < b.bottom - 0.5 && a.bottom > b.top + 0.5)
      .map((b) => a.name + ' on ' + b.name));
    const inside = near.every((a) => a.left >= 0 && a.top >= 0
      && a.right <= innerWidth && a.bottom <= innerHeight);
    return { buttons: buttons.length, over, inside };
  })()`);
  expect(found, what).toEqual({ buttons: 2, over: [], inside: true });
}

test('a set is put on in one tap and taken off by one Undo', async ({ page }) => {
  test.slow();
  const errors = await openApp(page);
  await commitAll(page, [
    stampAt('circle', 0.5, 0.12, 0.09),
    stampAt('star6', 0.3, 0.05, 0.07),
    stampAt('circle', 0.68, 0.3, 0.06),
  ]);
  await openDecorate(page);

  // Five tiles after the picks for the sheet, each easy to hit, with room on the sheet for all of them.
  await ideas(page);
  await expect(sets(page)).toHaveCount(5);
  const row = await page.evaluate<{ after: boolean; small: number }>(`(() => {
    const left = (query) => document.querySelector(query).getBoundingClientRect().left;
    const all = [...document.querySelectorAll('.decor-sets button')];
    return {
      after: left('.decor-picks') < left('.decor-sets'),
      small: all.filter((b) => b.offsetWidth < ${TARGET_PX} || b.offsetHeight < ${TARGET_PX}).length,
    };
  })()`);
  expect(row).toEqual({ after: true, small: 0 });
  await expect(page.locator('.decor-sets [aria-disabled]')).toHaveCount(0);

  let last = '';
  for (const name of ['Lace', 'Frost', 'Folk', 'Night', 'Garden']) {
    await set(page, name).click();
    await expect(page.locator('.decor-tiles [aria-pressed="true"]'), name).toHaveCount(1);
    await expect(set(page, name)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.decor-name')).toHaveText(name);
    await drawn(page);
    const shown = await holes(page);
    expect(shown.length, name).toBeGreaterThan(500);
    expect(shown, name).not.toBe(last);
    last = shown;
    // Amount alone in the dock, and nothing cut yet.
    await expect(page.locator('.decor-sliders input')).toHaveCount(1);
    await expect(page.locator('.decor-brush')).toHaveCount(0);
    expect(await cutCount(page), name).toBe(3);
  }
  const amount = page.locator('.decor-sliders input');
  await amount.fill('1');
  await expect.poll(() => holes(page)).not.toBe(last);
  await amount.fill('0.5');
  // The arrows go from set to set, round the end.
  await amount.blur();
  await page.keyboard.press('ArrowRight');
  await expect(set(page, 'Lace')).toHaveAttribute('aria-pressed', 'true');
  await drop(page);
  expect(await cutCount(page)).toBe(3);
  expect(await read(page, 's.decorPending')).toBe(false);

  await set(page, 'Lace').click();
  await keep(page);
  await expect.poll(() => cutCount(page)).toBe(6);
  const worn = (await cutsOf(page)).slice(3);
  expect(worn.map((cut) => cut.tool === 'decor' && cut.spec.style)).toEqual([
    'scallops',
    'eyelets',
    'graded',
  ]);
  expect(await steps(page)).toBe('4 steps');
  // The sheet wears it now: there is no room for it again, and the dock says so.
  await expect(set(page, 'Lace')).toHaveAttribute('aria-disabled', 'true');
  await set(page, 'Lace').click({ force: true });
  await expect(page.locator('.dock .notice.hint')).not.toBeEmpty();
  expect(await read(page, 's.decorPending')).toBe(false);

  await undo(page).click();
  await expect.poll(() => cutCount(page)).toBe(3);
  expect(await redoCount(page)).toBe(3);
  expect(await steps(page)).toBe('3 steps');
  await redo(page).click();
  await expect.poll(() => cutCount(page)).toBe(6);
  expect(await redoCount(page)).toBe(0);
  expect(await steps(page)).toBe('4 steps');

  // Undo held down takes everything off; Redo takes four presses to put it back.
  const { x, y, width, height } = (await undo(page).boundingBox())!;
  await page.mouse.move(x + width / 2, y + height / 2);
  await page.mouse.down();
  await expect.poll(() => cutCount(page)).toBe(0);
  await page.mouse.up();
  expect(await redoCount(page)).toBe(6);
  await expect(undo(page)).toHaveAttribute('aria-disabled', 'true');
  for (const count of [1, 2, 3, 6]) {
    await redo(page).click();
    await expect.poll(() => cutCount(page)).toBe(count);
  }
  expect(await redoCount(page)).toBe(0);

  // The document holds plain cuts: after a reload each is a step of its own.
  await whenSaved(page);
  await page.reload();
  await whenOpen(page);
  expect(await cutCount(page)).toBe(6);
  expect(await steps(page)).toBe('6 steps');
  expect(errors).toEqual([]);
});

test('Unfold keeps a set that is still pending, as one step', async ({ page }) => {
  const errors = await openApp(page);
  await commitAll(page, WINDOWS);
  await openDecorate(page);
  await ideas(page);
  await set(page, 'Frost').click();
  await expect.poll(() => holes(page)).not.toBe('');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await unfold(page);
  expect(await cutCount(page)).toBe(5);
  await expect(page.locator('.card-step')).toHaveCount(5);
  await button(page.locator('.card'), 'Keep cutting').click();
  await inMode(page, 'cutting');
  await undo(page).click();
  await expect.poll(() => cutCount(page)).toBe(2);
  expect(errors).toEqual([]);
});

test('a border goes round the windows in a second press', async ({ page }) => {
  test.slow();
  const errors = await openApp(page);
  await openDecorate(page);
  await shelf(page, 'Borders');
  await style(page, 'Beads');
  // A sheet without windows has nothing to choose.
  expect(await holes(page)).not.toBe('');
  await expect(where(page)).toHaveCount(0);
  const dock = () =>
    page.evaluate(`['.decor-sliders', '.decor-name', '.decor-slider', '.decor-brush'].map((query) => {
      const { left, top, width, height } = document.querySelector(query).getBoundingClientRect();
      return [left, top, width, height].map(Math.round).join();
    })`);
  const without = await dock();
  await drop(page);

  await commitAll(page, WINDOWS);
  await style(page, 'Echo');
  await expect(lit(page)).toHaveText('Rim');
  await style(page, 'Beads');
  // The switch takes no room from the sliders.
  expect(await dock()).toEqual(without);
  await expectApart(page, 'round the rim');
  const places = await where(page)
    .getByRole('button')
    .evaluateAll((all) =>
      (all as unknown as Record<'offsetWidth' | 'offsetHeight' | 'scrollWidth', number>[]).map(
        ({ offsetWidth, offsetHeight, scrollWidth }) => ({
          large: Math.min(offsetWidth, offsetHeight),
          fits: scrollWidth <= offsetWidth,
        }),
      ),
    );
  expect(places).toHaveLength(3);
  for (const { large, fits } of places) {
    expect(large).toBeGreaterThanOrEqual(TARGET_PX);
    expect(fits).toBe(true);
  }

  const rim = await holes(page);
  await place(page, 'Windows');
  const windows = await holes(page);
  expect(windows.length).toBeGreaterThan(100);
  expect(windows).not.toBe(rim);
  await expectApart(page, 'round the windows');
  await place(page, 'Both');
  const both = await holes(page);
  expect(both.length).toBeGreaterThan(Math.max(rim.length, windows.length));
  await expectApart(page, 'round both');

  // The place stays as the arrows and a slider change the border.
  await place(page, 'Windows');
  const now = () => read(page, '[s.decorStyle === "beads", s.decorWhereNow]');
  await page.keyboard.press('ArrowRight');
  await expect.poll(now).toEqual([false, 'windows']);
  await page.keyboard.press('ArrowLeft');
  await expect.poll(now).toEqual([true, 'windows']);
  await page.locator('.decor-slider input').first().focus();
  await page.keyboard.press('ArrowRight');
  await drawn(page);
  expect(await read(page, 's.decorWhereNow')).toBe('windows');

  // Fills and edges have one place; the next border goes where the last one went.
  await shelf(page, 'Fills');
  await style(page, 'Graded fill');
  expect(await read(page, 's.decorPending')).toBe(true);
  await expect(where(page)).toHaveCount(0);
  await shelf(page, 'Edges');
  await style(page, 'Scallops');
  expect(await read(page, 's.decorPending')).toBe(true);
  await expect(where(page)).toHaveCount(0);
  await shelf(page, 'Borders');
  await style(page, 'Echo');
  await expect(lit(page)).toHaveText('Windows');
  await keep(page);
  await expect.poll(() => cutCount(page)).toBe(3);
  expect((await cutsOf(page))[2]).toMatchObject({
    tool: 'decor',
    spec: { style: 'echo', where: 'windows' },
  });
  await undo(page).click();
  await expect.poll(() => cutCount(page)).toBe(2);
  expect(errors).toEqual([]);
});

test('a border follows the windows as they come and go', async ({ page }) => {
  test.slow();
  const errors = await openApp(page);
  await commitAll(page, WINDOWS);
  await openDecorate(page);
  await shelf(page, 'Borders');
  await style(page, 'Beads');
  await place(page, 'Windows');
  await drop(page);

  // A sheet without windows has it round the rim, and the choice is not forgotten.
  await freshSheet(page);
  await style(page, 'Beads');
  expect(await holes(page)).not.toBe('');
  expect(await read(page, '[s.decorPending, s.decorWhereNow, s.decorWhere]')).toEqual([
    true,
    null,
    'windows',
  ]);
  await drop(page);
  await commitAll(page, WINDOWS);
  await style(page, 'Beads');
  await expect(lit(page)).toHaveText('Windows');
  // The windows go from under a pending border.
  await act(page, 'undo()');
  await act(page, 'undo()');
  await expect(where(page)).toHaveCount(0);
  await drawn(page);
  expect(await read(page, 's.decorPending')).toBe(true);
  expect(await holes(page)).not.toBe('');
  await drop(page);

  // A suggestion has a place of its own, which is not the one that is kept.
  await freshSheet(page);
  await commitAll(page, WINDOWS);
  await style(page, 'Beads');
  await place(page, 'Rim');
  await drop(page);
  await ideas(page);
  await expect(page.locator('.decor-picks button')).toHaveCount(3);
  await page.locator('.decor-picks button[aria-label*="round the windows"]').first().click();
  await expect(lit(page)).toHaveText('Windows');
  expect(await read(page, 's.decorWhere')).toBe('rim');
  await place(page, 'Rim');
  expect((await holes(page)).length).toBeGreaterThan(100);
  await drop(page);

  // Brushed in one spot, it stays there as the place changes.
  const brush = page.locator('.decor-brush');
  await shelf(page, 'Borders');
  await style(page, 'Beads');
  await brush.click();
  await page.mouse.click(...(await pointOnScreen(page, [0.72, 0.24])));
  await place(page, 'Windows');
  const spots = page.locator('svg.overlay g.decor path').nth(1);
  expect((await pathOf(spots)).length).toBeGreaterThan(20);
  expect((await holes(page)).length).toBeGreaterThan(50);
  await drop(page);
  expect(errors).toEqual([]);
});

test('where there is nothing to decorate the dock says so, and the tile finds the rim', async ({
  page,
}) => {
  test.slow();
  const errors = await openApp(page);
  const hint = page.locator('.dock .notice.hint');
  // Brushed far from the one window, then asked for round the windows.
  await commit(page, stampAt('circle', 0.3, 0.08, 0.04));
  await openDecorate(page);
  await shelf(page, 'Borders');
  await style(page, 'Beads');
  await page.locator('.decor-brush').click();
  await page.mouse.click(...(await pointOnScreen(page, [0.84, 0.26])));
  await place(page, 'Windows');
  await expect(hint).toHaveText('Nothing to decorate there. Brush along an edge.');
  expect(await holes(page)).toBe('');
  expect(await read(page, 's.decorPending')).toBe(true);
  await place(page, 'Rim');
  expect((await holes(page)).length).toBeGreaterThan(50);
  await drop(page);

  // Many small windows, with no room round them.
  await freshSheet(page);
  const small: CutSource[] = [];
  for (let x = 0.12; x < 0.85; x += 0.07)
    for (let y = 0.02; y < x * 0.57; y += 0.07) small.push(stampAt('circle', x, y, 0.021));
  await commitAll(page, small);
  await style(page, 'Echo');
  await expect(lit(page)).toHaveText('Rim');
  expect(await holes(page)).not.toBe('');
  await place(page, 'Windows');
  await expect(hint).toHaveText('That would take too much from this sheet.');
  expect(await holes(page)).toBe('');
  expect(await read(page, 's.decorPending')).toBe(true);
  await expectApart(page, 'with no room');
  await drop(page);
  await style(page, 'Echo');
  await expect(lit(page)).toHaveText('Rim');
  expect(await read(page, '[s.decorPending, s.decorWhere]')).toEqual([true, 'windows']);
  expect(await holes(page)).not.toBe('');
  expect(errors).toEqual([]);
});

/** Holds the late part back until it is let go. */
async function holdPart(page: Page): Promise<() => Promise<void>> {
  const held: Route[] = [];
  let holding = true;
  await page.route(PART, async (route) => {
    if (holding) held.push(route);
    else await route.continue();
  });
  return async () => {
    holding = false;
    await Promise.all(held.map((route) => route.continue()));
  };
}

test('Decorate is fetched by itself once the page has started', async ({ page }) => {
  const scripts: string[] = [];
  page.on('requestfinished', (request) => {
    // the hash is eight characters, and a hyphen may be one of them
    const name = /\/assets\/([^/]*)-[\w-]{8}\.js$/.exec(request.url())?.[1];
    if (name) scripts.push(name);
  });
  const errors = await openApp(page);
  await expect.poll(() => scripts).toContain('decoratePart');
  expect(scripts[0]).toBe('index');
  await openDecorate(page);
  await tiles(page).nth(1).click();
  await keep(page);
  await expect.poll(() => cutCount(page)).toBe(1);
  expect(errors).toEqual([]);
});

for (const way of ['pressed', 'chosen with its key'] as const)
  test(`Decorate ${way} before it has arrived shows its tiles when it does`, async ({ page }) => {
    const release = await holdPart(page);
    const errors = await openApp(page);
    const choose = () => (way === 'pressed' ? decorate(page).click() : page.keyboard.press('p'));
    // A second time changes nothing.
    await choose();
    await choose();
    await expect(decorate(page)).toHaveAttribute('aria-pressed', 'true');
    await page.mouse.click(PHONE.width / 2, PHONE.height / 2);
    await drawn(page);
    expect(await read(page, 's.tool')).toBe('decor');
    await expect(tiles(page)).toHaveCount(0);
    expect(await cutCount(page)).toBe(0);
    await release();
    await expect(tiles(page).first()).toBeVisible();
    // All of it is there once.
    for (const one of ['.decor-actions', 'svg.overlay g.decor', '.decor-options'])
      await expect(page.locator(one), one).toHaveCount(1);
    expect(errors).toEqual([]);
  });

test('Decorate left before it has arrived does not come back', async ({ page }) => {
  const release = await holdPart(page);
  await openApp(page);
  await decorate(page).click();
  await page.keyboard.press('t');
  const arrived = page.waitForEvent('requestfinished', (request) => PART.test(request.url()));
  await release();
  await arrived;
  await expect(page.locator('.decor-actions')).toHaveCount(1);
  expect(await read(page, 's.tool')).toBe('stamp');
  await expect(tiles(page)).toHaveCount(0);
  await expect(button(page.locator('.stamp-tray'), 'heart')).toBeVisible();
});

/** Refuses the late part until it is told to let it through. */
async function refusePart(page: Page): Promise<() => void> {
  let refuse = true;
  await page.route(PART, (route: Route) => (refuse ? route.abort() : route.continue()));
  return () => {
    refuse = false;
  };
}
/** The page asked for the late part and was refused. */
const refused = (page: Page) =>
  page.waitForEvent('requestfailed', (request) => PART.test(request.url()));

test('Decorate refused is said once, and the next press works', async ({ page }) => {
  const allow = await refusePart(page);
  await openApp(page);
  await page.keyboard.press('t');
  await decorate(page).click();
  await expect(page.getByText(DID_NOT_LOAD)).toHaveCount(1);
  // The tool before is back in hand.
  expect(await read(page, 's.tool')).toBe('stamp');
  await expect(tiles(page)).toHaveCount(0);
  allow();
  await decorate(page).click();
  await expect(tiles(page).first()).toBeVisible();
  expect(await read(page, 's.tool')).toBe('decor');
});

test('Decorate refused twice says to load the page again', async ({ page }) => {
  await refusePart(page);
  await openApp(page);
  await decorate(page).click();
  await expect(page.getByText(DID_NOT_LOAD)).toHaveCount(1);
  await decorate(page).click();
  await expect(page.getByText('Reload the page to get Decorate.')).toHaveCount(1);
});

test('Decorate refused while nobody waits for it says nothing, and the first press works', async ({
  page,
}) => {
  const allow = await refusePart(page);
  const failed = refused(page);
  await openApp(page);
  await failed;
  await page.waitForTimeout(SAID_MS);
  // Counted once: a line that is said goes by itself.
  expect(await page.getByText(DID_NOT_LOAD).count()).toBe(0);
  expect(await read(page, 's.tool')).toBe('scissors');
  allow();
  await decorate(page).click();
  await expect(tiles(page).first()).toBeVisible();
});
