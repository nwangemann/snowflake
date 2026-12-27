import { readdirSync, readFileSync } from 'node:fs';
import { test as base, expect, type Page } from '@playwright/test';
import {
  fillDevice,
  openEmptyPage,
  paperOf,
  readDevice,
  type Device,
  type StoredFlake,
  type StoredWork,
} from './stored/device.ts';

// What an earlier release left on a visitor's device still opens. Each file in `stored` is what the
// app of one release had stored after real use (`scripts/stored-device.mjs`). It is put into the
// browser before the page opens. A test that fails here is a release that would lose somebody's
// snowflakes: the app is what is mended, never the file. The copies a release wrote, beside them, are
// opened by `src/state/copyFile.test.ts`.

const FOLDER = new URL('./stored/', import.meta.url);
const isDevice = (name: string): boolean => name.endsWith('.json') && !name.startsWith('copy-');
/** A page that is drawing: longer than its pictures and its saves take. */
const SLOW_MS = 20_000;
const SETTLED_MS = 1500;

interface Release extends Device {
  /** A fingerprint of the paper of the work (`table`) and of every record, by id. */
  papers: Record<string, string>;
}

// Every engine gets a profile on disk, as a visitor has. The private windows Playwright opens differ
// in what they do with a picture that is a Blob: WebKit's database refuses it there, and Firefox
// keeps in memory what it otherwise keeps in files.
const test = base.extend({
  context: async ({ browserName, playwright, baseURL, viewport }, give, info) => {
    const context = await playwright[browserName].launchPersistentContext(
      info.outputPath('profile'),
      {
        ...(baseURL === undefined ? {} : { baseURL }),
        viewport,
        reducedMotion: 'reduce',
      },
    );
    await give(context);
    await context.close();
  },
});

test.use({ viewport: { width: 1280, height: 800 } });

const newestFirst = (flakes: readonly StoredFlake[]): StoredFlake[] =>
  flakes.toSorted((a, b) => b.createdAt - a.createdAt);

/** The records without the pictures that those which had none may gain once they have been seen. */
const withoutDrawn = (flakes: readonly StoredFlake[], drawn: ReadonlySet<string>): StoredFlake[] =>
  flakes.map((flake) => (drawn.has(flake.id) ? { ...flake, thumb: null } : flake));

/** What the page has stored now; its pictures are left out where `drawn` names them. */
async function stored(page: Page, drawn: ReadonlySet<string> = new Set()): Promise<Device> {
  const device = await readDevice(page);
  return { ...device, flakes: withoutDrawn(device.flakes, drawn) };
}

const table = (page: Page): Promise<StoredWork> =>
  page.evaluate(`(({ doc, redo }) => ({ doc, redo }))(window.__snow.store.getState().history)`);

const inMode = (page: Page, mode: string): Promise<unknown> =>
  page.waitForFunction(`window.__snow.store.getState().mode === '${mode}'`, null, {
    timeout: SLOW_MS,
  });

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

/** Opens the page as the visitor of that release does on their next visit. */
async function comeBack(page: Page, release: Release): Promise<void> {
  await openEmptyPage(page);
  await fillDevice(page, release);
  await page.goto('/?debug');
  await page.waitForFunction('window.__snow?.store?.getState().restored === true');
}

/** Opens the menu's view of everything saved. */
async function seeAll(page: Page): Promise<void> {
  await button(page, 'Menu').click();
  await button(page, 'See all').click();
}

const entry = (page: Page, id: string) => page.locator(`.shelf-flake[data-id="${id}"]`);

/** "Your 3rd snowflake": what the card says over the name. */
function countLine(nth: number): string {
  if (nth === 1) return 'Your first snowflake';
  const ending = { one: 'st', two: 'nd', few: 'rd', other: 'th' }[
    new Intl.PluralRules('en', { type: 'ordinal' }).select(nth) as 'one' | 'two' | 'few' | 'other'
  ];
  return `Your ${nth}${ending} snowflake`;
}

for (const file of readdirSync(FOLDER).filter(isDevice)) {
  const release = JSON.parse(readFileSync(new URL(file, FOLDER), 'utf8')) as Release;
  const name = file.replace('.json', '');
  const { current, highest } = release.work;
  const folded = release.flakes.filter((flake) => flake.folded);
  const open = release.flakes.filter((flake) => !flake.folded);
  /** Records without a picture get one as they are seen: the one thing opening adds. */
  const undrawn = new Set(release.flakes.filter((flake) => !flake.thumb).map((flake) => flake.id));

  test.describe(`${name} @every-engine`, () => {
    test('opening the page shows all of it and changes nothing', async ({ page }) => {
      await comeBack(page, release);
      expect(await table(page)).toEqual(current);
      expect(await paperOf(page)).toBe(release.papers.table);
      await expect(button(page, 'Undo')).toBeEnabled();
      await expect(button(page, 'Redo')).toBeEnabled();
      const { 'snowflake.scissorsMode': mode, 'snowflake.sound': sound } = release.settings;
      await expect(button(page, mode === 'exact' ? 'Exact' : 'Smooth')).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await expect(button(page, 'Sound').first()).toHaveAttribute(
        'aria-pressed',
        String(sound !== 'off'),
      );

      await seeAll(page);
      const entries = page.locator('.shelf-flake');
      await expect(entries).toHaveCount(release.flakes.length);
      const shown = await entries.evaluateAll((all) =>
        all.map((one) => [
          one.getAttribute('data-id'),
          (one as unknown as { querySelector: (q: string) => { textContent: string } })
            .querySelector('.shelf-name')
            .textContent.trim(),
        ]),
      );
      expect(shown).toEqual(
        newestFirst(release.flakes).map(({ id, folded: isFolded, name: called }) => [
          id,
          isFolded ? 'Not unfolded yet' : called,
        ]),
      );
      await expect(page.locator('#menu-shelf')).toHaveText(`Saved snowflakes ${open.length}`);

      // Every picture that was missing has been drawn, and every save that could follow has been made.
      for (const { id } of release.flakes) {
        const picture = entry(page, id).locator('img');
        await expect(picture).toHaveCount(1, { timeout: SLOW_MS });
        await expect(picture).not.toHaveJSProperty('naturalWidth', 0);
      }
      await page.waitForTimeout(SETTLED_MS);
      const { papers: _papers, ...was } = release;
      expect(await stored(page, undrawn)).toEqual(was);
    });

    test('each saved snowflake opens as it was, with its name and number', async ({ page }) => {
      test.slow();
      await comeBack(page, release);
      const card = page.locator('.card');
      for (const flake of open) {
        await seeAll(page);
        await entry(page, flake.id).click();
        await inMode(page, 'present');
        expect(await table(page)).toEqual({ doc: flake.doc, redo: flake.redo ?? [] });
        expect(await paperOf(page)).toBe(release.papers[flake.id]);
        await expect(card.locator('.card-name')).toHaveText(flake.name);
        await expect(card).toContainText(`No. ${flake.number.toLocaleString('en')}`);
        const nth = flake.variantOf === undefined ? flake.ordinal : flake.variantOf;
        await expect(card).toContainText(countLine(nth ?? 0));
        await card.getByRole('button', { name: 'Back to your paper', exact: true }).click();
        await inMode(page, 'cutting');
      }
      expect(await table(page)).toEqual(current);
      await page.waitForTimeout(SETTLED_MS);
      const { papers: _papers, ...was } = release;
      expect(await stored(page, undrawn)).toEqual(was);
    });

    test('each folded paper goes back on the table with its cuts and its undone cuts', async ({
      page,
    }) => {
      test.slow();
      await comeBack(page, release);
      for (const flake of folded) {
        await seeAll(page);
        await entry(page, flake.id).click();
        await expect.poll(() => table(page)).toEqual({ doc: flake.doc, redo: flake.redo });
        expect(await paperOf(page)).toBe(release.papers[flake.id]);
        // It is the work now, and in one place only.
        await expect
          .poll(async () => {
            const { work, flakes } = await readDevice(page);
            return [work.current, flakes.some(({ id }) => id === flake.id)];
          })
          .toEqual([{ doc: flake.doc, redo: flake.redo }, false]);
      }
      // The paper that was on the table has been put away with its undone cuts.
      const { flakes } = await readDevice(page);
      expect(flakes).toHaveLength(release.flakes.length);
      expect(flakes).toContainEqual(expect.objectContaining({ ...current, folded: true }));
    });

    test('a deleted snowflake is brought back whole', async ({ page }) => {
      await comeBack(page, release);
      const flake = open.find(({ thumb }) => thumb)!;
      const held = async () =>
        (await stored(page, undrawn)).flakes.find(({ id }) => id === flake.id) ?? null;
      await seeAll(page);
      await entry(page, flake.id).click();
      await inMode(page, 'present');
      await page.locator('.card').getByRole('button', { name: 'Delete', exact: true }).click();
      await expect.poll(held).toBeNull();
      await inMode(page, 'cutting');
      await page.locator('.toast').getByRole('button', { name: 'Undo', exact: true }).click();
      await expect.poll(held).toEqual(flake);
    });

    test('a picture that is a Blob is shown, and comes back as bytes', async ({ page }) => {
      const flake = open.find(({ thumb }) => thumb)!;
      const { base64 } = flake.thumb!;
      const was = { ...flake, thumb: { blob: 'image/png', base64 } };
      const flakes = release.flakes.map((one) => (one === flake ? was : one));
      await comeBack(page, { ...release, flakes });
      const held = async () =>
        (await readDevice(page)).flakes.find(({ id }) => id === flake.id) ?? null;
      await seeAll(page);
      const picture = entry(page, flake.id).locator('img');
      await expect(picture).toHaveJSProperty('complete', true);
      await expect(picture).not.toHaveJSProperty('naturalWidth', 0);
      await page.waitForTimeout(SETTLED_MS);
      expect(await held()).toEqual(was);
      await entry(page, flake.id).click();
      await inMode(page, 'present');
      await page.locator('.card').getByRole('button', { name: 'Delete', exact: true }).click();
      await expect.poll(held).toBeNull();
      await inMode(page, 'cutting');
      await page.locator('.toast').getByRole('button', { name: 'Undo', exact: true }).click();
      await expect.poll(held).toEqual({ ...flake, thumb: { base64 } });
    });

    test('a new snowflake is saved beside them with the next number', async ({ page }) => {
      await comeBack(page, release);
      await button(page, 'Redo').click();
      await expect
        .poll(async () => (await readDevice(page)).work.current.doc.cuts.length)
        .toBe(current.doc.cuts.length + 1);
      await button(page, 'Unfold').click();
      await inMode(page, 'present');
      await expect(page.locator('.card')).toContainText(countLine(highest + 1));
      await page.locator('.card .card-more summary').click();
      await expect(page.getByRole('textbox', { name: 'Initials', exact: true })).toHaveValue(
        release.settings['snowflake.initials'] ?? '',
      );
      await expect
        .poll(async () => (await readDevice(page)).flakes.length, { timeout: SLOW_MS })
        .toBe(release.flakes.length + 1);
      const { work, flakes } = await stored(page, undrawn);
      expect(work).toEqual({ ...release.work, current: work.current, highest: highest + 1 });
      const made = flakes.filter(({ id }) => !release.flakes.some((flake) => flake.id === id));
      expect(made).toEqual([
        expect.objectContaining({ doc: work.current.doc, ordinal: highest + 1 }),
      ]);
      expect(flakes.filter((flake) => !made.includes(flake))).toEqual(release.flakes);
    });
  });
}
