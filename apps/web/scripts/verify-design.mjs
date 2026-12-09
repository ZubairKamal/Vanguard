/* global document, getComputedStyle, location */
// Structural verification of the dashboard clone against the written spec.
import { chromium } from '@playwright/test';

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
  const page = await (await browser.newContext({ viewport })).newPage();
  await login(page);

  const info = await page.evaluate(() => {
    const aside = document.querySelector('aside[aria-label="Module navigation"]');
    const tabs = document.querySelector('[role="tablist"]');
    const kpiCards = document.querySelectorAll('.dash-card');
    const welcome = document.querySelector('h1');
    const sidebarVisible = aside ? getComputedStyle(aside).display !== 'none' && aside.getBoundingClientRect().width > 0 : false;
    const asideWidth = aside?.getBoundingClientRect().width ?? 0;
    const activeTab = document.querySelector('[role="tab"][aria-selected="true"]');
    const activeBg = activeTab ? getComputedStyle(activeTab).backgroundImage : '';
    const hScroll = tabs ? tabs.scrollWidth > tabs.clientWidth : false;
    return {
      url: location.pathname,
      welcome: welcome?.textContent,
      sidebarVisible,
      asideWidth: Math.round(asideWidth),
      dashCards: kpiCards.length,
      activeTabLabel: activeTab?.textContent?.trim(),
      activeTabHasGradient: activeBg.includes('gradient'),
      tabsScroll: hScroll,
      docOverflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    };
  });
  console.log(`\n=== ${name} ===`);
  console.log(JSON.stringify(info, null, 1));
  await page.context().close();
}

await browser.close();
