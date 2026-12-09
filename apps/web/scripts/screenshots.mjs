// Captures design-review screenshots of the web app at desktop and mobile widths.
// Requires the API (:3001) and web (:3000) servers to be running.
// Usage: node scripts/screenshots.mjs
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '../../../docs/design/screenshots');
mkdirSync(OUT, { recursive: true });

const BASE = process.env.E2E_BASE_URL ?? 'http://localhost:3000';

async function login(page) {
  await page.goto(`${BASE}/login`, { waitUntil: "domcontentloaded" });
  await page.getByLabel(/username/i).fill('admin');
  await page.getByLabel(/password/i).fill('ChangeMe123!');
  await page.getByLabel(/company id/i).fill('1');
  await page.getByRole('button', { name: /sign in/i }).click();
  await page.waitForURL('**/dashboard', { timeout: 15_000 });
  await page.waitForTimeout(800);
}

async function shoot(page, name) {
  await page.screenshot({ path: join(OUT, `${name}.png`), fullPage: false });
  console.log(`saved ${name}.png`);
}

const browser = await chromium.launch();

for (const [label, viewport] of [
  ['desktop', { width: 1440, height: 900 }],
  ['mobile', { width: 375, height: 812 }],
]) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();

  await page.goto(`${BASE}/login`, { waitUntil: "domcontentloaded" });
  await shoot(page, `${label}-login`);

  await login(page);
  await page.waitForTimeout(600); // let chart animations settle
  await shoot(page, `${label}-dashboard`);

  await page.goto(`${BASE}/users`, { waitUntil: "domcontentloaded" });
  await shoot(page, `${label}-users`);

  await page.goto(`${BASE}/users/11`, { waitUntil: "domcontentloaded" });
  await shoot(page, `${label}-user-edit`);

  await context.close();
}

// dark-mode pass at desktop width
{
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.addInitScript(() => {
    try {
      localStorage.setItem('theme', 'dark');
    } catch {
      // storage unavailable — ignore
    }
  });
  await login(page);
  await page.waitForTimeout(600);
  await shoot(page, 'desktop-dashboard-dark');
  await page.goto(`${BASE}/users`, { waitUntil: "domcontentloaded" });
  await shoot(page, 'desktop-users-dark');
  await context.close();
}

await browser.close();
console.log('done');
