import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { decode } from '../src/core/codec.ts';
import { documentId } from '../src/core/naming.ts';
import {
  act,
  AT_ONCE,
  button,
  card,
  commit,
  copied,
  cutCount,
  DESKTOP,
  docOf,
  freshSheet,
  historyOf,
  inMode,
  openApp,
  read,
  stampAt,
  toast,
  undo,
  unfold,
  whenOpen,
  whenSaved,
  withoutShareSheet,
} from './app.ts';
import {
  fillDevice,
  openEmptyPage,
  readDevice,
  type Device,
  type StoredFlake,
} from './stored/device.ts';

// What a visitor does with a snowflake that is saved: opens it, shares it, takes it up to cut, and
// deletes it. The device is one that has been used (`stored.spec.ts` holds that all of it opens).

test.use({ viewport: DESKTOP, contextOptions: { reducedMotion: 'reduce' } });

const DEVICE = JSON.parse(
  readFileSync(new URL('./stored/first-release.json', import.meta.url), 'utf8'),
) as Device;
const WORK = DEVICE.work.current;
const HIGHEST = DEVICE.work.highest;
const flakes = DEVICE.flakes.filter((flake) => !flake.folded);
/** One with its picture and a number of its own, and the one numbered last. */
const FLAKE = flakes.find((flake) => flake.thumb && flake.ordinal !== undefined)!;
const LAST = flakes.reduce((a, b) => ((b.ordinal ?? 0) > (a.ordinal ?? 0) ? b : a));

async function comeBack(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await withoutShareSheet(page);
  await openEmptyPage(page);
  await fillDevice(page, DEVICE);
  await page.goto('/?debug');
  await whenOpen(page);
  return errors;
}

async function open(page: Page, flake: StoredFlake): Promise<void> {
  await button(page, 'Menu').click();
  await button(page, 'See all').click();
  await page.locator(`.shelf-flake[data-id="${flake.id}"]`).click();
  await inMode(page, 'present');
  expect(await docOf(page)).toEqual(flake.doc);
}

const table = async (page: Page) => {
  const { doc, redo } = await historyOf(page);
  return { doc, redo };
};
const stored = async (page: Page): Promise<StoredFlake[]> => (await readDevice(page)).flakes;
const byId = (a: { id: string }, b: { id: string }): number => (a.id < b.id ? -1 : 1);
const numbers = async (page: Page): Promise<Record<string, number>> =>
  Object.fromEntries(
    (await stored(page)).flatMap(({ id, ordinal }) =>
      ordinal === undefined ? [] : [[id, ordinal]],
    ),
  );

test('a saved snowflake is opened, shared, and taken up to cut, with its Undo @every-engine', async ({
  page,
}) => {
  const errors = await comeBack(page);
  await page.evaluate(`(() => {
    window.__modes = [];
    window.__snow.store.subscribe((s, before) => {
      if (s.mode !== before.mode) window.__modes.push(s.mode);
    });
  })()`);
  await open(page, FLAKE);
  // Open at once, with no reveal, on a card of its own.
  expect(await page.evaluate('window.__modes')).toEqual(['opening', 'present']);
  await expect(card(page).locator('.card-name')).toHaveText(FLAKE.name);
  await expect(card(page).locator('.card-date')).toContainText(
    String(new Date(FLAKE.createdAt).getFullYear()),
  );
  await expect(card(page).locator('.card-tile')).toHaveText([
    'Save picture',
    'Share',
    'Keep cutting',
    'Delete',
    'Back to your paper',
  ]);
  await expect(card(page).locator('.card-more')).toHaveCount(0);

  await button(card(page), 'Share').click();
  await expect(page.locator('.share-message')).toHaveText('Link copied');
  const link = new URL((await copied(page)).at(-1)!);
  expect(await decode(link.hash.replace(/^#f=/, ''))).toEqual(FLAKE.doc);
  expect(await stored(page)).toHaveLength(DEVICE.flakes.length);

  // The paper being cut waits behind it.
  await button(card(page), 'Back to your paper').click();
  await inMode(page, 'cutting');
  expect(await table(page)).toEqual(WORK);
  await expect(toast(page)).toHaveCount(0);

  await open(page, FLAKE);
  await button(card(page), 'Keep cutting').click();
  await inMode(page, 'cutting');
  expect(await docOf(page)).toEqual(FLAKE.doc);
  await expect(toast(page)).toContainText('Your other paper was put away.');
  await whenSaved(page);
  const putAway = async (): Promise<StoredFlake['doc'][]> =>
    (await stored(page)).filter((flake) => flake.folded).map((flake) => flake.doc);
  await expect.poll(putAway).toContainEqual(WORK.doc);
  await button(toast(page), 'Undo').click();
  await expect.poll(() => table(page)).toEqual(WORK);
  await expect(toast(page)).toHaveCount(0, AT_ONCE);
  await whenSaved(page);
  await expect.poll(putAway).not.toContainEqual(WORK.doc);
  expect((await stored(page)).some(({ id }) => id === FLAKE.id)).toBe(true);
  expect(errors).toEqual([]);
});

test('a deleted snowflake comes back by its Undo, and its number is not given again', async ({
  page,
}) => {
  const errors = await comeBack(page);
  const before = await numbers(page);
  const { [LAST.id]: lastNumber, ...others } = before;
  expect(lastNumber).toBe(LAST.ordinal);
  const has = async (): Promise<StoredFlake[]> =>
    (await stored(page)).filter(({ id }) => id === LAST.id);

  await open(page, LAST);
  await button(card(page), 'Delete').click();
  await inMode(page, 'cutting');
  await expect(toast(page)).toContainText('Deleted.');
  expect(await table(page)).toEqual(WORK);
  await expect.poll(has).toEqual([]);
  expect(await numbers(page)).toEqual(others);
  await button(toast(page), 'Undo').click();
  await expect.poll(has).toEqual([LAST]);
  await expect(toast(page)).toHaveCount(0, AT_ONCE);
  expect(await numbers(page)).toEqual(before);

  // Deleted for good, the rest keep their numbers, and the next snowflake gets one never used.
  await open(page, LAST);
  await button(card(page), 'Delete').click();
  await inMode(page, 'cutting');
  await expect.poll(has).toEqual([]);
  await page.reload();
  await whenOpen(page);
  await expect.poll(() => read(page, 's.shelf.length')).toBe(DEVICE.flakes.length - 1);
  expect(await numbers(page)).toEqual(others);
  await commit(page, stampAt('circle', 0.3, 0.05, 0.03));
  await unfold(page);
  await expect(card(page).locator('.card-over')).toHaveText(`Your ${HIGHEST + 1}th snowflake`);
  await expect
    .poll(async () => Object.values(await numbers(page)).toSorted((a, b) => a - b))
    .toEqual([...Object.values(others), HIGHEST + 1].toSorted((a, b) => a - b));
  expect((await stored(page)).toSorted(byId).map(({ id }) => id)).toEqual(
    [
      ...DEVICE.flakes.filter(({ id }) => id !== LAST.id).map(({ id }) => id),
      await read<string>(page, 's.shelf[0].id'),
    ].toSorted(),
  );

  // Nor is the number of a snowflake that was the last to be made.
  await button(card(page), 'New snowflake').click();
  await inMode(page, 'cutting');
  const made = (await stored(page)).find(({ ordinal }) => ordinal === HIGHEST + 1)!;
  await open(page, made);
  await button(card(page), 'Delete').click();
  await inMode(page, 'cutting');
  await expect.poll(() => numbers(page)).toEqual(others);
  await page.reload();
  await whenOpen(page);
  await commit(page, stampAt('circle', 0.4, 0.05, 0.03));
  await unfold(page);
  await expect(card(page).locator('.card-over')).toHaveText(`Your ${HIGHEST + 2}th snowflake`);
  expect(errors).toEqual([]);
});

for (const side of ['folded', 'unfolded']) {
  test(`a cut undone after a copy came in is kept with its paper, ${side} in the copy @every-engine`, async ({
    page,
  }) => {
    const errors = await openApp(page);
    await commit(page, stampAt('circle', 0.3, 0.05, 0.03));
    const first = await docOf(page);
    await commit(page, stampAt('circle', 0.5, 0.05, 0.03));
    const both = (await docOf(page)).cuts;
    await whenSaved(page);

    const id = documentId(first);
    const flake = { id, doc: first, name: '', createdAt: 5, ordinal: 1, thumb: null };
    const copy = {
      is: 'copy',
      flakes: side === 'folded' ? [] : [flake],
      partial: [],
      table: side === 'folded' ? { doc: first, redo: [] } : null,
      savedAt: 9,
      highest: 1,
      unread: 0,
      lacking: 0,
      newer: 0,
    };
    await act(page, `mergeCopy(${JSON.stringify(copy)})`);
    expect((await stored(page)).map((there) => there.id)).toEqual([id]);

    await undo(page).click();
    await whenSaved(page);
    await freshSheet(page);
    await expect
      .poll(async () =>
        (await stored(page)).map(({ doc, redo }) => [...doc.cuts, ...(redo ?? []).toReversed()]),
      )
      .toEqual([both]);
    expect(errors).toEqual([]);
  });
}

test('a paper is kept when a new sheet is taken as it is saved, and storage refuses it once @every-engine', async ({
  page,
}) => {
  const errors = await openApp(page);
  await commit(page, stampAt('circle', 0.3, 0.05, 0.03));
  const paper = await docOf(page);
  // The new sheet comes the moment the next save of the work has been asked for.
  await page.evaluate(`(() => {
    const { put } = IDBObjectStore.prototype;
    let taken = false;
    window.__full = true;
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === 'flakes' && window.__full) throw new DOMException('full', 'QuotaExceededError');
      if (args[1] === 'current' && !taken) {
        taken = true;
        queueMicrotask(() => window.__snow.store.getState().startNew(6, 'plain'));
      }
      return put.apply(this, args);
    };
  })()`);
  await commit(page, stampAt('circle', 0.5, 0.05, 0.03));
  const further = await docOf(page);
  expect(further.cuts.length).toBe(paper.cuts.length + 1);
  await expect.poll(() => cutCount(page)).toBe(0);
  await expect.poll(async () => (await readDevice(page)).work.current?.doc).toEqual(further);
  await page.evaluate('window.__full = false');
  await commit(page, stampAt('circle', 0.4, 0.05, 0.03));
  await whenSaved(page);
  await page.reload();
  await whenOpen(page);
  await expect.poll(async () => (await stored(page)).map(({ doc }) => doc)).toEqual([further]);
  expect(errors).toEqual([]);
});
