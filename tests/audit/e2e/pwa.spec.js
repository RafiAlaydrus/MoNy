/* Phase 8 (PWA) — manifest, icons, service worker, offline use.
   Service workers are allowed here (the other specs block them). */
const fs = require('fs');
const path = require('path');
const { test, expect, KEY, settings, month, openApp, expense, stored, figures, RESULTS } = require('./support');

test.use({ serviceWorkers: 'allow' });

test('manifest is valid and every icon it lists is served', async ({ page, request, consoleLog }) => {
  await page.goto('./');
  const href = await page.evaluate(() => document.querySelector('link[rel=manifest]')?.getAttribute('href'));
  expect(href).toBeTruthy();
  const res = await request.get(href); expect(res.ok()).toBe(true);
  const m = await res.json();
  for (const f of ['name', 'short_name', 'start_url', 'display', 'icons']) expect(m[f], f).toBeTruthy();
  expect(m.icons.some(i => i.sizes === '192x192')).toBe(true);
  expect(m.icons.some(i => i.sizes === '512x512')).toBe(true);
  for (const icon of m.icons) expect((await request.get(icon.src)).ok(), icon.src).toBe(true);
  const maskable = m.icons.some(i => /maskable/.test(i.purpose || ''));
  fs.writeFileSync(path.join(RESULTS, `pwa-manifest-${test.info().project.name}.json`), JSON.stringify({ maskable, display: m.display, start_url: m.start_url, scope: m.scope, id: m.id }, null, 2));
  void consoleLog;
});

test('offline: the app opens, an entry can be added, and back online nothing is lost or duplicated', async ({ page, context, consoleLog }) => {
  test.setTimeout(120000);
  await openApp(page, { seed: { [KEY.settings]: settings(), [KEY.data]: (() => { const n = new Date(); return month(n.getFullYear(), n.getMonth() + 1, { income: 500 }); })() }, wait: 1500 });
  await page.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.controller, null, { timeout: 30000 }).catch(() => {});
  if (!(await page.evaluate(() => !!navigator.serviceWorker.controller))) { await page.reload(); await page.waitForTimeout(1500); }
  expect(await page.evaluate(() => !!navigator.serviceWorker.controller), 'service worker controls the page').toBe(true);
  await context.setOffline(true);
  await page.reload(); await page.waitForTimeout(1500);
  await page.waitForFunction(() => typeof calculateRemaining === 'function', null, { timeout: 15000 });
  await expense(page, 'Offline lunch', 'Food / Drink', '11.20');
  expect((await stored(page)).secondChoice.map(i => i.name)).toEqual(['Offline lunch']);
  await context.setOffline(false);
  await page.reload(); await page.waitForTimeout(1500);
  const f = await figures(page);
  expect([f.rows, f.spent]).toEqual([1, 11.2]);
  void consoleLog;
});
