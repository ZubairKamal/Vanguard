import { expect, test } from '@playwright/test';

test('home page renders', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Vanguard ERP' })).toBeVisible();
  await expect(page.getByTestId('api-health')).toContainText('API health:');
});
