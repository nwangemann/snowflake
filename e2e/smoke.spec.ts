import { expect, test } from '@playwright/test';

test('the app loads and shows its heading', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Snowflake' })).toBeVisible();
  await expect(page.getByText('Cut the paper. Then unfold it.')).toBeVisible();
});
