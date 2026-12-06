import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { paths, ensureDataDirectories } from './config.mjs';

let context;
let browserPage;

async function launchPersistent({ headless = false } = {}) {
  if (context) return context;
  ensureDataDirectories();
  const { chromium } = await import('playwright');
  context = await chromium.launchPersistentContext(paths.browserProfile, {
    headless,
    viewport: { width: 1440, height: 900 },
    args: headless ? [] : ['--start-maximized'],
  });
  browserPage = context.pages()[0] ?? await context.newPage();
  context.on('close', () => { context = undefined; browserPage = undefined; });
  return context;
}

export async function openFacebookSession() {
  const browser = await launchPersistent({ headless: false });
  if (!browserPage || browserPage.isClosed()) browserPage = browser.pages()[0] ?? await browser.newPage();
  if (!browserPage.url().startsWith('https://www.facebook.com/')) {
    await browserPage.goto('https://www.facebook.com/marketplace/', { waitUntil: 'domcontentloaded' });
  }
  return { opened: true, url: browserPage.url() };
}

export async function getBrowserStatus() {
  if (!context || !browserPage || browserPage.isClosed()) return { open: false, loggedIn: false };
  const url = browserPage.url();
  const loggedIn = url.includes('/marketplace') && !url.includes('/login');
  return { open: true, loggedIn, url };
}

export async function withMarketplacePage(task) {
  const browser = await launchPersistent({ headless: process.env.MARKETPLACE_HEADLESS !== '0' });
  if (!browserPage || browserPage.isClosed()) browserPage = browser.pages()[0] ?? await browser.newPage();
  return task(browserPage);
}

export async function captureViewport(page, destination) {
  const target = path.resolve(destination);
  return page.screenshot({ path: target, type: 'jpeg', quality: 78, fullPage: false });
}

export async function collectVisibleCards(page) {
  return page.evaluate(() => {
    const anchors = [...document.querySelectorAll('a[href*="/marketplace/item/"]')];
    const seen = new Set();
    return anchors.flatMap((anchor) => {
      const href = anchor.href;
      if (!href || seen.has(href)) return [];
      seen.add(href);
      const rect = anchor.getBoundingClientRect();
      if (rect.bottom < 0 || rect.top > innerHeight) return [];
      const text = (anchor.innerText || anchor.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ');
      if (!text) return [];
      return [{ text: text.slice(0, 600), url: href }];
    });
  });
}

export function marketplaceSearchUrl(term) {
  return `https://www.facebook.com/marketplace/search/?query=${encodeURIComponent(term)}`;
}

export async function closeBrowserSession() {
  if (context) await context.close();
  context = undefined;
  browserPage = undefined;
}

export const browserProfileUrl = pathToFileURL(paths.browserProfile).href;

