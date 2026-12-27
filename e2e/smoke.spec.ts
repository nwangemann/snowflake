import { expect, test } from '@playwright/test';
import { commit, openApp, stampAt, whenOpen } from './app.ts';

test('a first visit says what the page is, until the first cut', async ({ page }) => {
  const errors = await openApp(page);
  const words = page.locator('.arrival');
  await expect(words.getByRole('heading', { name: 'Snowflake' })).toBeVisible();
  await expect(words).toContainText('Unfold a snowflake that is yours alone.');
  await commit(page, stampAt('heart', 0.55, 0.12, 0.08));
  await expect(words).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Snowflake', exact: true })).toHaveCount(1);
  await page.reload();
  await whenOpen(page);
  await expect(words).toHaveCount(0);
  expect(errors).toEqual([]);
});
