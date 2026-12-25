import { expect, test, type Locator, type Page } from '@playwright/test';

// Enter, the focus and what is said while something waits to be cut, in the tools' options.
test.use({ viewport: { width: 1280, height: 800 } });

const store = 'window.__snow.store';
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const tiles = (page: Page) => page.locator('.decor-tiles > button');
const picks = (page: Page) => page.locator('.decor-picks button');
const cuts = (page: Page): Promise<number> =>
  page.evaluate(`${store}.getState().history.doc.cuts.length`);
const pending = (page: Page): Promise<boolean> => page.evaluate(`${store}.getState().decorPending`);

async function open(page: Page): Promise<void> {
  await page.goto('/?debug');
  await page.waitForFunction(`window.__snow?.stage && ${store}.getState().restored === true`);
}

/** Holes in the open paper, so that borders have windows to go round. */
async function cutWindows(page: Page): Promise<void> {
  const stamps = [
    ['heart', 0.55, 0.12, 0.08],
    ['star5', 0.75, 0.2, 0.07],
    ['leaf', 0.35, 0.1, 0.07],
    ['drop', 0.8, 0.05, 0.06],
    ['moon', 0.65, 0.25, 0.06],
    ['heart', 0.45, 0.2, 0.06],
  ];
  await page.evaluate(`for (const [stamp, x, y, size] of ${JSON.stringify(stamps)})
    ${store}.getState().commitCut({
      tool: 'stamp', placement: { stamp, x, y, size, rotation: 0, stretch: 1 }, keep: 0 })`);
}

/** Focuses a control as the keyboard does: a browser asks how the focus last moved. */
async function reach(page: Page, control: Locator): Promise<void> {
  // WebKit's plain Tab goes past the buttons.
  const webkit = page.context().browser()?.browserType().name() === 'webkit';
  await page.keyboard.press(webkit ? 'Alt+Tab' : 'Tab');
  await control.focus();
}

async function openDecorate(page: Page): Promise<void> {
  await button(page, 'Decorate').click();
}

async function openPatterns(page: Page): Promise<void> {
  await openDecorate(page);
  await button(page, 'Fills').click();
  await button(page, 'Paint a patch').click();
}

for (const option of ['another pattern', 'Square']) {
  test(`a patch waits, ${option} is clicked, and Enter cuts it @every-engine`, async ({ page }) => {
    await open(page);
    await openPatterns(page);
    await page.mouse.click(640, 360);
    await expect(button(page, 'Cut the pattern')).toBeVisible();
    await (
      option === 'Square'
        ? button(page, option)
        : page.locator('.swatch[aria-pressed="false"]').first()
    ).click();
    await page.keyboard.press('Enter');
    await expect.poll(() => cuts(page)).toBe(1);
  });
}

for (const waits of ['a patch', 'a decoration']) {
  test(`${waits} waits, Sound is clicked, and Enter cuts it @every-engine`, async ({ page }) => {
    await open(page);
    // The switch joins the page's controls with the first cut.
    await cutWindows(page);
    const before = await cuts(page);
    if (waits === 'a patch') {
      await openPatterns(page);
      await page.mouse.click(640, 360);
      await expect(button(page, 'Cut the pattern')).toBeVisible();
    } else {
      await openDecorate(page);
      await button(page, 'Beads').click();
      await expect.poll(() => pending(page)).toBe(true);
    }
    // The press changes the icon under the pointer.
    const sound = button(page, 'Sound');
    const was = await sound.getAttribute('aria-pressed');
    const now = was === 'true' ? 'false' : 'true';
    await sound.click();
    await expect(sound).toHaveAttribute('aria-pressed', now);
    await page.keyboard.press('Enter');
    await expect.poll(() => cuts(page)).toBe(before + 1);
    await expect(sound).toHaveAttribute('aria-pressed', now);
  });
}

test('a border waits, Windows is clicked, and Enter cuts it @every-engine', async ({ page }) => {
  await open(page);
  await cutWindows(page);
  const before = await cuts(page);
  await openDecorate(page);
  await button(page, 'Beads').click();
  await button(page, 'Windows').click();
  await page.keyboard.press('Enter');
  await expect.poll(() => cuts(page)).toBe(before + 1);
});

test('by key, Enter chooses another swatch and Enter again cuts @every-engine', async ({
  page,
}) => {
  await open(page);
  await openPatterns(page);
  await page.mouse.click(640, 360);
  await expect(button(page, 'Cut the pattern')).toBeVisible();
  const other = page.locator('.swatch[aria-pressed="false"]').first();
  const name = (await other.getAttribute('aria-label'))!;
  await reach(page, button(page, name));
  await page.keyboard.press('Enter');
  await expect(button(page, name)).toHaveAttribute('aria-pressed', 'true');
  expect(await cuts(page)).toBe(0);
  await page.keyboard.press('Enter');
  await expect.poll(() => cuts(page)).toBe(1);
});

test('Just here goes on and off by key @every-engine', async ({ page }) => {
  await open(page);
  await openDecorate(page);
  await button(page, 'Beads').click();
  await reach(page, button(page, 'Just here'));
  await page.keyboard.press('Enter');
  await expect(button(page, 'Just here')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Enter');
  await expect(button(page, 'Just here')).toHaveAttribute('aria-pressed', 'false');
  expect(await cuts(page)).toBe(0);
});

test('Paint a patch by key keeps the focus in the strip @every-engine', async ({ page }) => {
  await open(page);
  await openDecorate(page);
  await button(page, 'Fills').click();
  await reach(page, button(page, 'Paint a patch'));
  await page.keyboard.press('Enter');
  await expect(page.locator('.swatch[aria-pressed="true"]')).toBeFocused();
});

test('a slider wears the focus ring @every-engine', async ({ page }) => {
  await open(page);
  await openDecorate(page);
  await button(page, 'Beads').click();
  const amount = page.getByRole('slider', { name: 'Amount' });
  await expect(amount).toHaveCSS('outline-style', 'none');
  await reach(page, amount);
  await expect(amount).toHaveCSS('outline-style', 'solid');
  await expect(amount).toHaveCSS('outline-color', 'rgb(242, 165, 65)');
});

for (const end of ['pointerup', 'pointercancel']) {
  test(`a key on a tile is heard after a swipe that ends in ${end} @every-engine`, async ({
    page,
  }) => {
    await open(page);
    await openDecorate(page);
    await tiles(page).first().click();
    await expect.poll(() => pending(page)).toBe(true);
    const style = `${store}.getState().decorStyle`;
    const before = await page.evaluate(style);
    // A finger goes along the tiles, and no click follows.
    const path = [
      ['pointerdown', 300],
      ['pointermove', 250],
      ['pointermove', 205],
      [end, 205],
    ];
    await page.evaluate(`for (const [type, clientX] of ${JSON.stringify(path)})
      document.querySelector('.decor-tiles > button').dispatchEvent(new PointerEvent(type, {
        bubbles: true, pointerId: 7, pointerType: 'touch', clientX }))`);
    expect(await page.evaluate(style)).not.toBe(before);
    await button(page, 'Discard the decoration').click();
    await expect.poll(() => pending(page)).toBe(false);
    await reach(page, tiles(page).nth(2));
    await page.keyboard.press('Enter');
    await expect.poll(() => pending(page)).toBe(true);
  });
}

test('the tiles stand still while For this one is picked @every-engine', async ({ page }) => {
  await open(page);
  // Where the first tile after the picks stands, whenever the page changes and at every frame. The
  // changes show the row as it first is, also when the picks come before the next frame.
  await page.evaluate(`{
    window.__places = [];
    const look = () => {
      const tile = document.querySelector('.decor-tiles > button');
      if (tile) window.__places.push([
        tile.getBoundingClientRect().left,
        document.querySelectorAll('.decor-picks button').length,
      ]);
    };
    new MutationObserver(look).observe(document.body, { childList: true, subtree: true });
    const frame = () => {
      look();
      requestAnimationFrame(frame);
    };
    frame();
  }`);
  const places = (): Promise<[number, number][]> => page.evaluate('window.__places');
  for (const [i, shelf] of ['Edges', 'Borders', 'Fills'].entries()) {
    await button(page, 'Scissors').click();
    await page.evaluate(`${store}.getState().setDecorShelf('${shelf.toLowerCase()}')`);
    // Another paper each time, or what was picked before would be there at once.
    await page.evaluate(`${store}.getState().commitCut({ tool: 'stamp', keep: 0, placement: {
      stamp: 'circle', x: ${0.4 + 0.2 * i}, y: 0.12, size: 0.07, rotation: 0, stretch: 1 } })`);
    await page.evaluate('window.__places = []');
    await button(page, 'Decorate').click();
    await expect(picks(page)).toHaveCount(3);
    const seen = await places();
    // The row was there before what is picked for it.
    expect(seen[0]![1], shelf).toBe(0);
    expect(seen.at(-1)![1], shelf).toBe(3);
    expect(new Set(seen.map(([left]) => Math.round(left))).size, shelf).toBe(1);
  }
});

test('For this one is picked again when the sliders stand elsewhere @every-engine', async ({
  page,
}) => {
  await open(page);
  await cutWindows(page);
  const offered = async (amount: number): Promise<(string | null)[]> => {
    await button(page, 'Scissors').click();
    await page.evaluate(
      `${store}.setState({ decorAmount: { edges: ${amount}, borders: ${amount}, fills: ${amount} } })`,
    );
    await button(page, 'Decorate').click();
    await expect(picks(page)).toHaveCount(3);
    return picks(page).evaluateAll((all) => all.map((one) => one.getAttribute('aria-label')));
  };
  const full = await offered(1);
  const least = await offered(0);
  expect(least).not.toEqual(full);
  expect(await offered(0)).toEqual(least);
});

test('the wait for Decorate is said, and its end @every-engine', async ({ page }) => {
  const landing: (() => void)[] = [];
  const held = new Promise<void>((done) => landing.push(done));
  await page.route(/decoratePart.*\.js/, async (route) => {
    await held;
    await route.continue();
  });
  await open(page);
  await button(page, 'Decorate').click();
  const said = page.getByRole('status');
  await expect(said.filter({ hasText: 'Decorate is still loading' })).toHaveCount(1);
  landing[0]!();
  await expect(said.filter({ hasText: 'Decorate is ready' })).toHaveCount(1);
  await expect(tiles(page).first()).toBeVisible();
});
