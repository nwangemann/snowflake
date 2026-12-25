import { expect, test } from '@playwright/test';

// Where the focus goes as the menu opens and closes, and whether it wears its ring: a ring is for
// the keyboard, and a tile must not look chosen after a click.

test('the menu opened with a click focuses its first tile without a ring @every-engine', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Menu' }).click();
  const tile = page.locator('.points-tile').first();
  await expect(tile).toBeFocused();
  await expect(tile).toHaveAttribute('data-quiet', '');
  // The first key brings the ring to wherever the focus is.
  await page.keyboard.press('Shift');
  await expect(tile).not.toHaveAttribute('data-quiet');
});

test('the menu opened with a key focuses its first tile with its ring @every-engine', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Menu' }).focus();
  await page.keyboard.press('Enter');
  const tile = page.locator('.points-tile').first();
  await expect(tile).toBeFocused();
  await expect(tile).not.toHaveAttribute('data-quiet');
});

test('Esc hands the focus back to the menu button, however the menu was opened @every-engine', async ({
  page,
}) => {
  await page.goto('/');
  const button = page.getByRole('button', { name: 'Menu' });
  await button.click();
  await expect(page.locator('dialog.menu')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog.menu')).toBeHidden();
  await expect(button).toBeFocused();
  await expect(button).not.toHaveAttribute('data-quiet');
});

test('closing the menu with a click leaves the menu button focused without a ring @every-engine', async ({
  page,
}) => {
  await page.goto('/');
  const button = page.getByRole('button', { name: 'Menu' });
  await button.click();
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page.locator('dialog.menu')).toBeHidden();
  await expect(button).toBeFocused();
});

test('that the paper is not saved is said once the menu no longer lies over it @every-engine', async ({
  page,
}) => {
  // Longer than the page takes to be sure that nothing keeps the paper.
  const sure = { timeout: 15_000 };
  await page.addInitScript(`{
    const refuse = () => { throw new DOMException('full', 'QuotaExceededError'); };
    IDBObjectStore.prototype.put = refuse;
    Storage.prototype.setItem = refuse;
  }`);
  await page.goto('/?debug');
  await page.waitForFunction('window.__snow?.stage && window.__snow.store.getState().ready');
  await page.evaluate('window.__snow.store.getState().surprise()');
  await page.waitForFunction('window.__snow.store.getState().history.doc.cuts.length > 0');
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.waitForFunction('window.__snow.store.getState().notKept', undefined, sure);
  const line = page.getByText('Your paper is not saved.');
  // Nothing is put behind the menu, where it would count as said.
  await expect(line).toHaveCount(0);
  expect(await page.evaluate('window.__snow.store.getState().saveNews.seen')).toBe(false);
  await page.keyboard.press('Escape');
  await expect(line).toBeVisible();
  await expect.poll(() => page.evaluate('window.__snow.store.getState().saveNews.seen')).toBe(true);
  // Opening the menu again does not lose what is left of its time.
  await page.getByRole('button', { name: 'Menu' }).click();
  await expect(line).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(line).toBeVisible();
});
