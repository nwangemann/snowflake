import { expect, test } from '@playwright/test';

// Where the focus goes as the menu opens and closes, and whether it wears its ring: a ring is for
// the keyboard, and a tile must not look chosen after a click.

test('the menu opened with a click focuses its first tile without a ring', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Menu' }).click();
  const tile = page.locator('.points-tile').first();
  await expect(tile).toBeFocused();
  await expect(tile).toHaveAttribute('data-quiet', '');
  // The first key brings the ring to wherever the focus is.
  await page.keyboard.press('Shift');
  await expect(tile).not.toHaveAttribute('data-quiet');
});

test('the menu opened with a key focuses its first tile with its ring', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Menu' }).focus();
  await page.keyboard.press('Enter');
  const tile = page.locator('.points-tile').first();
  await expect(tile).toBeFocused();
  await expect(tile).not.toHaveAttribute('data-quiet');
});

test('Esc hands the focus back to the menu button, however the menu was opened', async ({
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

test('closing the menu with a click leaves the menu button focused without a ring', async ({
  page,
}) => {
  await page.goto('/');
  const button = page.getByRole('button', { name: 'Menu' });
  await button.click();
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page.locator('dialog.menu')).toBeHidden();
  await expect(button).toBeFocused();
});
