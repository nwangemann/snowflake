import { expect, test, type Page } from '@playwright/test';

// The page open in two tabs: one saves the paper on the table, the other says so and keeps what is
// cut in it among the saved snowflakes, until it is the one that saves.

const LINE = 'Your paper is open in another tab.';
/** Longer than a tab waits before it takes another to be there. */
const WAITED_MS = 3000;

async function open(page: Page): Promise<void> {
  await page.goto('/?debug');
  await page.waitForFunction('window.__snow?.store?.getState().restored === true');
}

/** Cuts a corner off the rim at `x`; the paper's cuts, as text. */
const cut = (page: Page, x: number): Promise<string> =>
  page.evaluate(`(() => {
    const store = window.__snow.store;
    const points = [[${x}, -0.05], [${x} + 0.05, 0.08], [${x} + 0.08, -0.05]];
    store.getState().commitCut({ tool: 'scissors', closed: false, points, keep: 0 });
    return JSON.stringify(store.getState().history.doc.cuts);
  })()`);

const onTable = (page: Page): Promise<string> =>
  page.evaluate('JSON.stringify(window.__snow.store.getState().history.doc.cuts)');

/** What storage holds: the paper on the table, and the folded ones among the saved. */
const stored = (page: Page): Promise<{ table: string | null; folded: string[] }> =>
  page.evaluate(`new Promise((resolve, reject) => {
    const request = indexedDB.open('snowflake', 1);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const tx = request.result.transaction(['work', 'flakes']);
      const work = tx.objectStore('work').get('current');
      const flakes = tx.objectStore('flakes').getAll();
      const text = (record) => JSON.stringify(record.doc.cuts);
      tx.oncomplete = () => {
        request.result.close();
        resolve({
          table: work.result ? text(work.result) : null,
          folded: flakes.result.filter((flake) => flake.folded).map(text),
        });
      };
    };
  })`);

test('two tabs lose neither paper, and the second saves once the first has closed @every-engine', async ({
  context,
}) => {
  const first = await context.newPage();
  await open(first);
  const second = await context.newPage();
  await open(second);
  await expect(second.getByText(LINE)).toBeVisible();
  await expect(first.getByText(LINE)).toHaveCount(0);

  const mine = await cut(first, 0.5);
  const theirs = await cut(second, 0.7);
  await expect.poll(() => stored(second)).toEqual({ table: mine, folded: [theirs] });

  await first.close();
  await expect.poll(() => stored(second)).toEqual({ table: theirs, folded: [mine] });
  await second.close();

  const next = await context.newPage();
  await open(next);
  expect(await onTable(next)).toBe(theirs);
  expect(await stored(next)).toEqual({ table: theirs, folded: [mine] });
});

test('the first of two tabs has its paper and the saving back when it is loaded again', async ({
  context,
}) => {
  const first = await context.newPage();
  await open(first);
  const second = await context.newPage();
  await open(second);
  await expect(second.getByText(LINE)).toBeVisible();
  const mine = await cut(first, 0.5);
  const theirs = await cut(second, 0.7);
  await expect.poll(() => stored(second)).toEqual({ table: mine, folded: [theirs] });

  await first.reload();
  await first.waitForFunction('window.__snow?.store?.getState().restored === true');
  expect(await onTable(first)).toBe(mine);
  await first.waitForTimeout(WAITED_MS);
  const further = await cut(first, 0.3);
  await expect.poll(() => stored(first)).toEqual({ table: further, folded: [theirs] });
  await expect(first.getByText(LINE)).toHaveCount(0);
});

test('one tab loaded again is not taken for two', async ({ page }) => {
  await open(page);
  const mine = await cut(page, 0.5);
  await expect.poll(async () => (await stored(page)).table).toBe(mine);
  await page.reload();
  await page.waitForFunction('window.__snow?.store?.getState().restored === true');
  const further = await cut(page, 0.7);
  await page.waitForTimeout(WAITED_MS);
  await expect(page.getByText(LINE)).toHaveCount(0);
  expect(await stored(page)).toEqual({ table: further, folded: [] });
});
