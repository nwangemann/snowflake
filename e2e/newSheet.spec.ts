import { expect, test, type Page } from '@playwright/test';
import type { FlakeDocument } from '../src/core/document.ts';
import {
  act,
  AT_ONCE,
  button,
  commit,
  docOf,
  freshSheet,
  inMode,
  openApp,
  PHONE,
  read,
  stampAt,
  toast,
  undo,
  whenOpen,
} from './app.ts';

// Another sheet from the menu: the number of points, the offer to have the paper before back, and
// that paper found folded among the saved snowflakes when the offer was not taken.

// With less motion a saved snowflake opens and folds back sooner; no motion is measured here.
test.use({ viewport: PHONE, contextOptions: { reducedMotion: 'reduce' } });

/** The offer stands for eight seconds. */
const OFFER_MS = 8000;

const openMenu = (page: Page) => button(page, 'Menu').click();
/** A tile's name goes on after the number of points. */
const points = (page: Page, n: number) =>
  page.locator('.points-tiles').getByRole('button', { name: new RegExp(`^${n} points\\b`) });

/** The three ways to take the paper before back. */
const WAYS = {
  message: (page: Page) => button(toast(page), 'Undo').click(),
  'Undo button': (page: Page) => undo(page).click(),
  keys: (page: Page) => page.keyboard.press('ControlOrMeta+z'),
} as const;
type Way = keyof typeof WAYS;

interface Table {
  /** The paper on the table, with two cuts. */
  work: FlakeDocument;
  /** The saved snowflakes, newest first. */
  flakes: { name: string; doc: FlakeDocument }[];
}

/** Two snowflakes saved, and another paper with two cuts on the table. */
async function layTable(page: Page): Promise<Table> {
  for (const [n, x] of [
    [8, 0.4],
    [6, 0.5],
  ] as const) {
    await freshSheet(page, n);
    await commit(page, stampAt('circle', x, 0.08, 0.06));
    await act(page, 'keepOnShelf(s.history.doc, null)');
  }
  await freshSheet(page);
  for (const x of [0.2, 0.7])
    await commit(page, {
      tool: 'scissors',
      closed: false,
      points: [
        [x, -0.05],
        [x + 0.1, 0.1],
        [x + 0.15, -0.05],
      ],
      keep: 0,
    });
  const flakes = await read<Table['flakes']>(
    page,
    's.shelf.map(({ name, doc }) => ({ name, doc }))',
  );
  expect(flakes.map(({ doc }) => doc.n)).toEqual([6, 8]);
  const work = await docOf(page);
  expect(work.cuts).toHaveLength(2);
  return { work, flakes };
}

const folded = (page: Page): Promise<FlakeDocument[]> =>
  read(page, 's.shelf.filter((flake) => flake.folded).map((flake) => flake.doc)');

/** What a chain is made of: another sheet, or a saved snowflake kept to cut. */
type Step = 'new' | 0 | 1;

async function take(page: Page, step: Step, flakes: Table['flakes']): Promise<void> {
  await openMenu(page);
  if (step === 'new') {
    await points(page, 8).click();
    await expect.poll(async () => (await docOf(page)).cuts).toEqual([]);
    expect((await docOf(page)).n).toBe(8);
  } else {
    const { name, doc } = flakes[step]!;
    await button(page.locator('.shelf-row'), name).click();
    await inMode(page, 'present');
    await button(page.locator('.card'), 'Keep cutting').click();
    await inMode(page, 'cutting');
    await expect.poll(() => docOf(page)).toEqual(doc);
  }
  await expect(page.locator('dialog.menu')).toBeHidden();
  await expect(toast(page)).toHaveCount(1);
}

/** Each chain, and the papers its Undos go back through (a saved one by its place, or the work). */
const CHAINS: { name: string; steps: Step[]; back: (0 | 1 | 'work')[] }[] = [
  { name: 'a kept snowflake and a new sheet', steps: [0, 'new'], back: [0, 'work'] },
  { name: 'two kept snowflakes', steps: [0, 1], back: [0, 'work'] },
  // A sheet without cuts is not kept on the way.
  { name: 'a new sheet and a kept snowflake', steps: ['new', 1], back: ['work'] },
  { name: 'both, twice', steps: [0, 'new', 1, 'new'], back: [1, 0, 'work'] },
];

test('the menu starts a sheet of another number of points, and Undo brings the paper back @every-engine', async ({
  page,
}) => {
  const errors = await openApp(page);
  await commit(page, stampAt('heart', 0.5, 0.13, 0.07));
  const work = await docOf(page);
  expect(work.n).toBe(6);
  for (const [n, way] of [
    [12, 'message'],
    [5, 'Undo button'],
    [4, 'keys'],
  ] as [number, Way][]) {
    await openMenu(page);
    await expect(points(page, 6)).toHaveAttribute('aria-current', 'true');
    await points(page, n).click();
    await expect(page.getByText('Started a new one.')).toBeVisible();
    await expect(page.locator('dialog.menu')).toBeHidden();
    expect(await docOf(page)).toMatchObject({ n, cuts: [] });
    await WAYS[way](page);
    await expect.poll(() => docOf(page), way).toEqual(work);
    await expect(toast(page), way).toHaveCount(0, AT_ONCE);
  }
  expect(errors).toEqual([]);
});

test('papers replaced one after another come back in turn, by each way to undo', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = await openApp(page);
  // Each chain ends with the table as it was laid, so the next one starts from it.
  const { work, flakes } = await layTable(page);
  for (const way of Object.keys(WAYS) as Way[])
    for (const { name, steps, back } of CHAINS) {
      const what = `${name}, ${way}`;
      for (const step of steps) await take(page, step, flakes);
      for (const paper of back) {
        await expect(toast(page), what).toHaveCount(1);
        await WAYS[way](page);
        await expect
          .poll(() => docOf(page), what)
          .toEqual(paper === 'work' ? work : flakes[paper]!.doc);
      }
      await expect(toast(page), what).toHaveCount(0, AT_ONCE);
      await expect.poll(() => folded(page), what).toEqual([]);
    }
  expect(errors).toEqual([]);
});

test('a paper that was replaced is found folded after a reload', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = await openApp(page);
  const { work, flakes } = await layTable(page);
  for (const [at, { name, steps }] of CHAINS.entries()) {
    for (const step of steps) await take(page, step, flakes);
    // The offer runs out by itself, or is cut short by the reload.
    if (at === 0) await expect(toast(page)).toHaveCount(0, { timeout: OFFER_MS + 5000 });
    await expect.poll(() => folded(page), name).toEqual([work]);
    await page.reload();
    await whenOpen(page);
    await expect.poll(() => folded(page), name).toEqual([work]);

    await openMenu(page);
    const entry = page.locator('.shelf-recent[data-folded]');
    await expect(entry).toHaveCount(1);
    await expect(entry).toHaveAccessibleName(
      'Folded paper, 2 cuts, not unfolded yet. Keep cutting it.',
    );
    await expect(entry.locator('img')).toHaveJSProperty('naturalWidth', 256);
    await entry.click();
    await expect.poll(() => docOf(page), name).toEqual(work);
    await inMode(page, 'cutting');
    await expect.poll(() => folded(page), name).toEqual([]);
  }
  expect(errors).toEqual([]);
});

test('the first cut in the new paper ends the offer, and the one before stays saved', async ({
  page,
}) => {
  const errors = await openApp(page);
  const { work, flakes } = await layTable(page);
  await take(page, 0, flakes);
  await commit(page, stampAt('circle', 0.4, 0.05, 0.05));
  await expect(toast(page)).toHaveCount(0, AT_ONCE);
  await expect.poll(() => folded(page)).toEqual([work]);
  expect(errors).toEqual([]);
});
