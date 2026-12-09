/* global document */
// Smoke-checks the running app: console errors, key elements, auth flow.
import { chromium } from '@playwright/test';

const BASE = process.env.E2E_BASE_URL ?? 'http://localhost:3000';
const errors = [];

const browser = await chromium.launch();
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
page.on('pageerror', (e) => errors.push(String(e)));

// unauthenticated /dashboard should bounce to /login
await page.goto(`${BASE}/dashboard`);
await page.waitForURL('**/login', { timeout: 15_000 });
console.log('redirect-to-login: ok');

// bad login shows error, stays on /login
await page.getByLabel(/username/i).fill('admin');
await page.getByLabel(/password/i).fill('wrong');
await page.getByLabel(/company id/i).fill('1');
await page.getByRole('button', { name: /sign in/i }).click();
await page.waitForSelector('[role="alert"]', { timeout: 10_000 });
console.log('bad-login-error: ok');

// good login
await page.getByLabel(/password/i).fill('ChangeMe123!');
await page.getByRole('button', { name: /sign in/i }).click();
await page.waitForURL('**/dashboard', { timeout: 15_000 });
await page.waitForTimeout(1500);
console.log('login: ok, url =', page.url());

// dashboard content
await page.waitForSelector('text=Revenue trend', { timeout: 10_000 });
const svgCount = await page.locator('main svg.recharts-surface').count();
console.log('recharts surfaces:', svgCount);
const kpis = await page.locator('main .grid > *').count();
console.log('top-level grid children:', kpis);

// users page table
await page.goto(`${BASE}/users`, { waitUntil: "domcontentloaded" });
await page.waitForSelector('table', { timeout: 10_000 });
const rows = await page.locator('tbody tr').count();
console.log('user rows:', rows);
await page.getByPlaceholder(/search users/i).fill('account');
await page.waitForTimeout(300);
console.log('filtered rows:', await page.locator('tbody tr').count());

// edit page
await page.goto(`${BASE}/users/11`, { waitUntil: "domcontentloaded" });
await page.waitForSelector('text=Edit user', { timeout: 10_000 });
console.log('edit page: ok');

// theme toggle to dark
await page.getByRole('button', { name: /theme/i }).first().click();
await page.waitForTimeout(300);
const isDark = await page.evaluate(() => document.documentElement.classList.contains('dark'));
console.log('dark class after toggle:', isDark);

console.log('console errors:', errors.length ? errors : 'none');
await browser.close();
