import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';

/**
 * Playwright functional/responsive pass over the same routes Lighthouse audits.
 * Lighthouse measures load performance; this checks what a user actually hits:
 * console/page errors, failed requests, horizontal overflow at 375/390/1440,
 * broken images, and missing titles. Screenshots are saved only for failures.
 */

const VIEWPORTS = [
  { name: 'mobile375', width: 375, height: 667 },
  { name: 'mobile390', width: 390, height: 844 },
  { name: 'desktop1440', width: 1440, height: 900 },
];

function slugify(p) {
  return (p === '/' ? 'home' : p.replaceAll('/', '-').replace(/^-+|-+$/g, '')) || 'home';
}

export async function runFunctional({ baseUrl, routePaths, outDir }) {
  const shotsDir = path.join(outDir, 'functional');
  fs.mkdirSync(shotsDir, { recursive: true });
  let browser;
  try {
    browser = await chromium.launch();
  } catch {
    browser = await chromium.launch({ channel: 'chrome' });
  }
  const checks = [];
  try {
    for (const vp of VIEWPORTS) {
      const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
      const page = await context.newPage();
      const consoleErrors = [];
      const pageErrors = [];
      const failedRequests = [];
      page.on('console', (msg) => { if (msg.type() === 'error') consoleErrors.push(msg.text().slice(0, 200)); });
      page.on('pageerror', (err) => pageErrors.push(String(err).slice(0, 200)));
      page.on('requestfailed', (req) => {
        const err = req.failure()?.errorText ?? '';
        if (!err.includes('ERR_ABORTED')) failedRequests.push(`${req.method()} ${req.url().slice(0, 160)} (${err})`);
      });
      for (const routePath of routePaths) {
        consoleErrors.length = 0; pageErrors.length = 0; failedRequests.length = 0;
        const url = new URL(routePath, baseUrl).href;
        const issues = [];
        let status = null;
        try {
          const res = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
          status = res ? res.status() : null;
          await page.waitForTimeout(1500);
        } catch (err) {
          issues.push(`navigation failed: ${String(err).slice(0, 200)}`);
        }
        if (status !== null && status >= 400) issues.push(`HTTP ${status}`);
        if (status === null && issues.length === 0) issues.push('no response');
        try {
          const probe = await page.evaluate(() => ({
            title: document.title || '',
            overflow: document.documentElement.scrollWidth > window.innerWidth + 2,
            brokenImages: Array.from(document.images)
              .filter((i) => i.complete && i.naturalWidth === 0)
              .slice(0, 3)
              .map((i) => (i.currentSrc || i.src || '').slice(0, 160)),
          }));
          if (!probe.title) issues.push('missing document title');
          if (probe.overflow) issues.push('horizontal overflow');
          for (const src of probe.brokenImages) issues.push(`broken image: ${src}`);
        } catch { /* page already gone; navigation issue recorded above */ }
        for (const e of [...new Set(consoleErrors)].slice(0, 3)) issues.push(`console error: ${e}`);
        for (const e of [...new Set(pageErrors)].slice(0, 3)) issues.push(`page error: ${e}`);
        for (const f of failedRequests.slice(0, 3)) issues.push(`failed request: ${f}`);
        if (issues.length > 0) {
          const shot = path.join(shotsDir, `${vp.name}-${slugify(routePath)}.png`);
          try { await page.screenshot({ path: shot, fullPage: false }); } catch { /* ignore */ }
        }
        checks.push({ route: routePath, viewport: vp.name, status, issueCount: issues.length, issues: issues.slice(0, 10) });
      }
      await context.close();
    }
  } finally {
    await browser.close();
  }
  const failed = checks.filter((c) => c.issueCount > 0);
  return {
    viewports: VIEWPORTS.map((v) => v.name),
    totalChecks: checks.length,
    failedChecks: failed.length,
    checks,
    failures: failed,
  };
}