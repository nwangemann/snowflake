import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { button, commit, cutsOf, DESKTOP, openApp, stampAt, whenOpen } from './app.ts';
import {
  fillDevice,
  openEmptyPage,
  readDevice,
  type Device,
  type StoredFlake,
} from './stored/device.ts';

// A copy of everything saved: made on a device that has been used, and opened on one that is empty, as
// somebody with a new phone does. Only what a visitor presses is pressed.

test.use({ viewport: DESKTOP, contextOptions: { reducedMotion: 'reduce' } });

const DEVICE = JSON.parse(
  readFileSync(new URL('./stored/1.1.0.json', import.meta.url), 'utf8'),
) as Device;

/** The work a newer release left aside there goes from copy to copy until one that can read it. */
const NEWER =
  '1 could not be read. A newer version of Snowflake can read more of it. ' +
  'Reload the page, then open it again.';
/** Every record, and the paper on the table, which comes in as a folded paper. */
const COUNT = DEVICE.flakes.length + 1;

/**
 * What is saved, but for what may change with nothing lost: a picture that was missing is drawn, and a
 * paper that the copy has too is no other tab's draft any more.
 */
async function saved(page: Page): Promise<Pick<Device, 'work' | 'flakes'>> {
  const { work, flakes } = await readDevice(page);
  const plain = flakes.map((flake) => {
    const record: Partial<StoredFlake> = { ...flake, thumb: null };
    delete record.draft;
    return record as StoredFlake;
  });
  return { work, flakes: plain };
}

/**
 * Keeps one listener for file choosers on the page. Without it Playwright stops catching them the moment
 * `waitForEvent` has its one; Firefox may then not have opened that one yet, opens its real chooser
 * instead, and that stays open and swallows the next press.
 */
const listenForChoosers = (page: Page) => page.on('filechooser', () => {});
test.beforeEach(({ page }) => void listenForChoosers(page));

const news = (page: Page) => page.locator('.copy-line');

/** Opens the menu, and in it the view of all that is saved. */
async function seeAll(page: Page): Promise<void> {
  await button(page, 'Menu').click();
  await button(page, 'See all').click();
}

/** Presses Save a copy: the file's name and text. */
async function saveCopy(page: Page): Promise<{ name: string; text: string }> {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    button(page, 'Save a copy').click(),
  ]);
  return { name: download.suggestedFilename(), text: readFileSync(await download.path(), 'utf8') };
}

/** Presses Open a copy and chooses this file. */
async function openCopy(page: Page, text: string): Promise<void> {
  // While one is being opened the button does nothing.
  await expect(button(page, 'Open a copy')).toHaveAttribute('aria-disabled', 'false');
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    button(page, 'Open a copy').click(),
  ]);
  await chooser.setFiles({
    name: 'copy.json',
    mimeType: 'application/json',
    buffer: Buffer.from(text),
  });
}

async function comeBack(page: Page): Promise<string[]> {
  await openEmptyPage(page);
  await fillDevice(page, DEVICE);
  return openApp(page);
}

test('a copy of everything saved is opened on an empty device @every-engine', async ({
  page,
  browser,
}) => {
  const errors = await comeBack(page);
  // A moment ago: storage does not have it yet.
  await commit(page, stampAt('circle', 0.4, 0.05, 0.03));
  const table = await cutsOf(page);
  await seeAll(page);
  const { name, text } = await saveCopy(page);
  expect(name).toMatch(/^snowflakes-\d{4}-\d\d-\d\d\.json$/);
  await expect(news(page)).toHaveText(`The copy is in your downloads, called ${name}.`);
  const here = await saved(page);
  expect(here.flakes.map(({ id }) => id)).toEqual(DEVICE.flakes.map(({ id }) => id));
  await openCopy(page, text);
  await expect(news(page)).toHaveText(`${COUNT} were here already, ${NEWER}`);
  expect(await saved(page)).toEqual(here);
  expect(errors).toEqual([]);

  const context = await browser.newContext({ viewport: DESKTOP, reducedMotion: 'reduce' });
  const other = await context.newPage();
  listenForChoosers(other);
  const otherErrors = await openApp(other);
  await button(other, 'Menu').click();
  await expect(button(other, 'Save a copy')).toHaveCount(0);
  await expect(news(other)).toHaveRole('status');
  await openCopy(other, text);
  await expect(news(other)).toHaveText(`${COUNT} came in, ${NEWER}`);
  await expect(other.locator('.shelf-recent')).toHaveCount(4);
  await expect(button(other, 'Save a copy')).toHaveCount(0);
  await button(other, 'See all').click();
  await expect(other.locator('.shelf-flake')).toHaveCount(COUNT);
  const there = await readDevice(other);
  for (const flake of DEVICE.flakes) {
    const { doc, ordinal, createdAt } = there.flakes.find(({ id }) => id === flake.id)!;
    expect({ doc, ordinal, createdAt }).toEqual({
      doc: flake.doc,
      ordinal: flake.ordinal,
      createdAt: flake.createdAt,
    });
  }
  expect(there.flakes.some(({ folded, doc }) => folded && same(doc.cuts, table))).toBe(true);
  expect(there.work.highest).toBe(DEVICE.work.highest);

  // Once more changes nothing.
  await openCopy(other, text);
  await expect(news(other)).toHaveText(`${COUNT} were here already, ${NEWER}`);
  await other.reload();
  await whenOpen(other);
  await seeAll(other);
  await expect(other.locator('.shelf-flake')).toHaveCount(COUNT);
  expect(otherErrors).toEqual([]);
  await context.close();
});

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

test('a paper that was put aside comes back by a copy with nothing else saved @every-engine', async ({
  page,
}) => {
  const paper = DEVICE.work.current;
  await openEmptyPage(page);
  // What Open a new sheet leaves when the very first paper made the page fail.
  const work = { rescue: paper } as unknown as Device['work'];
  await fillDevice(page, { ...DEVICE, work, flakes: [] });
  const errors = await openApp(page);
  await button(page, 'Menu').click();
  await expect(button(page, 'See all')).toHaveCount(0);
  const { text } = await saveCopy(page);
  await openCopy(page, text);
  await expect(news(page)).toHaveText('1 came in.');
  await expect(button(page, 'Save a copy')).toBeVisible();
  const [folded, ...others] = (await readDevice(page)).flakes;
  expect(others).toEqual([]);
  expect(folded).toMatchObject({ folded: true, doc: paper.doc, redo: paper.redo });
  await page.locator('.shelf-recent').click();
  await expect.poll(() => cutsOf(page)).toEqual(paper.doc.cuts);
  expect(errors).toEqual([]);
});

test('a wrong file is said to be one, and changes nothing @every-engine', async ({ page }) => {
  const errors = await comeBack(page);
  await seeAll(page);
  const before = await saved(page);
  for (const [text, said] of [
    ['a letter', 'This file is not a copy of saved snowflakes, or it is damaged.'],
    ['', 'This file is not a copy of saved snowflakes, or it is damaged.'],
    ['{"kind":"snowflake-copy","version":2}', 'A newer version of Snowflake made this copy.'],
  ] as const) {
    await openCopy(page, text);
    await expect(news(page)).toContainText(said);
    await expect(news(page)).toContainText('What is saved here has not changed.');
  }
  // What was said goes when the menu is opened again.
  await button(page, 'Close').click();
  await button(page, 'Menu').click();
  await expect(news(page)).toHaveCount(0);
  expect(await saved(page)).toEqual(before);
  expect(errors).toEqual([]);
});

/** From now on the first record a copy adds is refused, and with `drops` the browser drops the database. */
const refuseCopy = (page: Page, drops: boolean) =>
  page.evaluate(`IDBObjectStore.prototype.add = function () {
    this.transaction.abort();
    if (${drops}) indexedDB.deleteDatabase('snowflake');
    throw new Error('full');
  }`);

test('a refused copy says that nothing has changed only when that is so @every-engine', async ({
  page,
}) => {
  // Without a worker the page opens the copy itself, where it can be refused.
  await page.addInitScript('delete window.Worker');
  await comeBack(page);
  await seeAll(page);
  const { text } = await saveCopy(page);
  const other = JSON.parse(text) as { flakes: { doc: { cuts: unknown[] } }[] };
  // The first of its papers is new here: it has one cut less.
  other.flakes[0]!.doc.cuts.pop();
  const before = await saved(page);
  await refuseCopy(page, false);
  await openCopy(page, JSON.stringify(other));
  await expect(news(page)).toContainText('What is saved here has not changed.');
  expect(await saved(page)).toEqual(before);

  await refuseCopy(page, true);
  await openCopy(page, JSON.stringify(other));
  await expect(news(page)).toContainText('What was saved here may be gone');
  await expect(news(page)).not.toContainText('has not changed');
  // An open page does not fill the database again.
  await button(page, 'Close').click();
  await button(page, 'Menu').click();
  await expect(page.locator('.shelf-flake')).toHaveCount(0);
  const { work, flakes } = await saved(page);
  expect([work, flakes]).toEqual([{}, []]);
});

test('where a finger is the pointer the copy goes to the share sheet, or is downloaded', async ({
  page,
}) => {
  await page.addInitScript(`{
    const { matchMedia } = window;
    window.matchMedia = (query) =>
      query === '(pointer: coarse)' ? { matches: true } : matchMedia.call(window, query);
    window.__shared = [];
    window.__answer = null;
    Navigator.prototype.canShare = () => true;
    Navigator.prototype.share = async ({ files }) => {
      window.__shared.push(files[0].name);
      if (window.__answer) throw new DOMException('', window.__answer);
    };
  }`);
  await comeBack(page);
  await seeAll(page);
  await button(page, 'Save a copy').click();
  await expect(news(page)).toHaveText(/^The copy is called snowflakes-.*\.json\.$/);
  await page.evaluate(`window.__answer = 'AbortError'`);
  await button(page, 'Save a copy').click();
  await expect(news(page)).toHaveText('No copy was saved.');
  // A sheet that does not open, as when making the copy took long: a download.
  await page.evaluate(`window.__answer = 'NotAllowedError'`);
  await saveCopy(page);
  await expect(news(page)).toContainText('in your downloads');
  expect(await page.evaluate('window.__shared.length')).toBe(3);
});
