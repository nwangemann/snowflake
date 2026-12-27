import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { button, DESKTOP, openApp } from './app.ts';
import { fillDevice, openEmptyPage, readDevice, type Device } from './stored/device.ts';

// The browser drops the site's database under an open page, as Chromium can on a full device: the page
// puts back what it knows. A visitor who clears the site's data finds nothing put back.

test.use({ viewport: DESKTOP, contextOptions: { reducedMotion: 'reduce' } });

const DEVICE = JSON.parse(
  readFileSync(new URL('./stored/1.1.0.json', import.meta.url), 'utf8'),
) as Device;
/** Longer than a page takes over its two looks and the writing. */
const LOOKED_MS = 3000;

const DROP = `new Promise((resolve, reject) => {
  const request = indexedDB.deleteDatabase('snowflake');
  request.onsuccess = () => resolve();
  request.onerror = () => reject(request.error);
})`;

/** What is saved, but for the mark of a tab that has gone. */
async function saved(page: Page) {
  const { work, flakes } = await readDevice(page);
  const plain = flakes.map((flake) => {
    const record = { ...flake };
    delete record.draft;
    return record;
  });
  return { current: work.current, highest: work.highest, flakes: plain };
}

/** Until every record has the picture it lacked, so that nothing changes by itself any more. */
const settled = (page: Page) =>
  expect
    .poll(async () => (await saved(page)).flakes.every(({ thumb }) => thumb !== null))
    .toBe(true);

const count = (page: Page): Promise<number> =>
  page.evaluate(`new Promise((resolve, reject) => {
    const request = indexedDB.open('snowflake', 1);
    request.onupgradeneeded = () => request.transaction.abort();
    request.onerror = () => resolve(0);
    request.onsuccess = () => {
      const all = request.result.transaction('flakes').objectStore('flakes').count();
      all.onsuccess = () => { request.result.close(); resolve(all.result); };
      all.onerror = () => reject(all.error);
    };
  })`);

async function comeBack(page: Page): Promise<void> {
  await openEmptyPage(page);
  await fillDevice(page, DEVICE);
  await openApp(page);
  await button(page, 'Menu').click();
  await settled(page);
  await button(page, 'Close').click();
}

test('snowflakes that the browser has dropped are put back by the open page @every-engine', async ({
  page,
}) => {
  await comeBack(page);
  const before = await saved(page);
  await page.evaluate(DROP);
  await button(page, 'Menu').click();
  await expect.poll(() => count(page)).toBe(before.flakes.length);
  await expect.poll(async () => (await saved(page)).current).toEqual(before.current);
  expect(await saved(page)).toEqual(before);
  await page.reload();
  await button(page, 'Menu').click();
  expect(await saved(page)).toEqual(before);
});

test('nothing is put back once the site’s data is cleared', async ({
  page,
  context,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'only Chromium can be told to clear it');
  await comeBack(page);
  const other = await context.newPage();
  await openApp(other);
  const devtools = await context.newCDPSession(page);
  const origin = new URL(page.url()).origin;
  await devtools.send('Storage.clearDataForOrigin', { origin, storageTypes: 'all' });
  await button(page, 'Menu').click();
  await button(other, 'Menu').click();
  await page.waitForTimeout(LOOKED_MS);
  expect([await count(page), await count(other)]).toEqual([0, 0]);
  // A new page finds a first visit, and makes the marks of one that has cut.
  const next = await context.newPage();
  await openApp(next);
  await next.evaluate("localStorage.setItem('snowflake.introSeen', '1')");
  await next.evaluate("localStorage.setItem('snowflake.unfolded', '1')");
  for (const tab of [page, other]) {
    await button(tab, 'Close').click();
    await button(tab, 'Menu').click();
  }
  await page.waitForTimeout(LOOKED_MS);
  expect(await count(next)).toBe(0);
});
