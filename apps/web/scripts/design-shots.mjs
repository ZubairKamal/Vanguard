// Captures dashboard screenshots at the design-reference sizes.
// Output: <repo>/design/dashboard-<size>.png (next to the reference image).
// Requires API (:3001) and web (:3000) running.
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '../../../design');
mkdirSync(OUT, { recursive: true });

const BASE = process.env.E2E_BASE_URL ?? 'http://localhost:3000';

async function login(page) {
  await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });
  await page.getByLabel(/username/i).fill('admin');
  await page.getByLabel(/password/i).fill('ChangeMe123!');
  await page.getByLabel(/company id/i).fill('1');
  await page.getByRole('button', { name: /sign in/i }).click();
  await page.waitForURL('**/dashboard', { timeout: 15_000 });
  await page.waitForTimeout(1200);
}

const browser = await chromium.launch();

for (const [name, viewport] of [
  ['1672x941', { width: 1672, height: 941 }],
  ['1280x720', { width: 1280, height: 720 }],
  ['375x812', { width: 375, height: 812 }],
]) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  await login(page);
  await page.screenshot({ path: join(OUT, `dashboard-${name}.png`) });
  console.log(`saved design/dashboard-${name}.png`);
  await context.close();
}

// dark variant at reference size
{
  const context = await browser.newContext({ viewport: { width: 1672, height: 941 } });
  const page = await context.newPage();
  await page.addInitScript(() => {
    try {
      localStorage.setItem('theme', 'dark');
    } catch {
      // ignore
    }
  });
  await login(page);
  await page.screenshot({ path: join(OUT, 'dashboard-1672x941-dark.png') });
  console.log('saved design/dashboard-1672x941-dark.png');
  await context.close();
}

await browser.close();
console.log('done');
