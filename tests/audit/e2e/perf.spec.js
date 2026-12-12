/* Phase 10 — performance with 10,000 and 50,000 transactions (desktop Chromium).
   Data is seeded straight into localStorage in the current real month (no fake
   clock, so timings are real). Results go to audit/results/perf.json. */
const fs = require('fs');
const path = require('path');
const { test, expect, KEY, settings, RESULTS } = require('./support');

test.describe.configure({ mode: 'serial' });
const results = {};
test.afterAll(() => fs.writeFileSync(path.join(RESULTS, 'perf.json'), JSON.stringify(results, null, 2)));

function bigMonth(n) {
  const now = new Date(); const y = now.getFullYear(), m = now.getMonth() + 1;
  const pad = v => String(v).padStart(2, '0');
  const cats = ['Food / Drink', 'Transport', 'Others'];
  const secondChoice = Array.from({ length: n }, (_, i) => ({ name: `Item ${i}`, category: cats[i % 3], amount: ((i * 37) % 5000 + 1) / 100, type: i % 10 === 0 ? 'add' : 'take', ...(i % 10 === 0 ? { newMoney: true } : {}),
    date: new Date(y, m - 1, 1 + (i % 28), 9, i % 60).toISOString() }));
  return { month: `${y}-${m}`, cycleStart: `${y}-${pad(m)}-01`, cycleNext: m === 12 ? `${y + 1}-01-01` : `${y}-${pad(m + 1)}-01`, endless: false,
    income: 9999999, carryOver: 0, signedCarry: false, carryIn: { main: 0, wallets: {} }, priority: [], priorityLocked: false, walletData: {}, secondChoice };
}

for (const n of [10000, 20000, 25000, 50000]) {
  test.describe(`${n} transactions`, () => {
    test.use({ allowConsoleErrors: true });
    test(`load, add, switch view, history, search, export`, async ({ page }) => {
      test.setTimeout(300000); page.setDefaultTimeout(30000);
      const r = results[n] = {};
      const raw = JSON.stringify(bigMonth(n));
      r.recordSizeMB = +(raw.length * 2 / 1048576).toFixed(2); // localStorage counts UTF-16
      await page.goto('./');
      await page.waitForTimeout(500);
      r.seed = await page.evaluate(([k, raw, ks, s]) => {
        localStorage.clear();
        localStorage.setItem('monthly-money-tracker-onboarding', JSON.stringify({ version: 1, status: 'skipped' }));
        localStorage.setItem(ks, JSON.stringify(s));
        try { localStorage.setItem(k, raw); return 'ok'; } catch (e) { return 'FAILED: ' + e.name; }
      }, [KEY.data, raw, KEY.settings, settings()]);
      if (r.seed !== 'ok') { r.note = 'The record does not fit in localStorage, so the app cannot hold this many entries in one month.'; return; }

      // 1. initial load (navigation start -> first render finished)
      const t0 = Date.now();
      await page.reload();
      await page.waitForFunction(() => typeof calculateRemaining === 'function' && !document.getElementById('app-loading'), null, { timeout: 120000 });
      r.initialLoadMs = Date.now() - t0;
      r.loadDialog = await page.evaluate(() => document.getElementById('app-dialog').classList.contains('hidden') ? '' : document.getElementById('app-dialog-title').textContent);
      r.storedRows = await page.evaluate(() => data.secondChoice.length);

      // 2. add one transaction (synchronous handler: validate, save, re-render)
      await page.locator('.tab-btn[data-tab=spending]').click();
      await page.fill('#sc-name', 'Perf'); await page.evaluate(() => { const s = document.getElementById('sc-category'); s.value = 'Others'; s.dispatchEvent(new Event('change')); });
      await page.fill('#sc-amount', '1.23');
      r.addOneMs = await page.evaluate(() => { const t = performance.now(); document.getElementById('take-money').click(); return Math.round(performance.now() - t); });
      r.addSaved = await page.evaluate(n => JSON.parse(localStorage.getItem('monthly-money-tracker')).secondChoice.length === n + 1, n);
      r.recoverySnapshotCurrent = await page.evaluate(n => { const s = JSON.parse(localStorage.getItem('monthly-money-tracker-latest-backup') || 'null'); return !!s && s.data.secondChoice.length === n + 1; }, n);
      r.addDialog = await page.evaluate(() => document.getElementById('app-dialog').classList.contains('hidden') ? '' : document.getElementById('app-dialog-message').textContent.slice(0, 120));

      // 3. switch views (there is no month picker: the closest is switching tab)
      r.switchToHomeMs = await page.evaluate(() => { const t = performance.now(); document.querySelector('.tab-btn[data-tab=home]').click(); return Math.round(performance.now() - t); });
      r.switchToSpendingMs = await page.evaluate(() => { const t = performance.now(); document.querySelector('.tab-btn[data-tab=spending]').click(); return Math.round(performance.now() - t); });
      r.spendingRowsInDom = await page.locator('#sc-table tr').count();

      // 4. open History (reports/trend chart)
      r.openHistoryMs = await page.evaluate(() => { const t = performance.now(); document.getElementById('history-toggle').click(); return Math.round(performance.now() - t); });
      await page.waitForTimeout(500);
      await page.evaluate(() => { const b = document.querySelector('#history-back, #close-history, #history-close'); if (b) b.click(); });
      await page.waitForTimeout(300);

      // 5. one keystroke in Find activity (filters every record)
      await page.evaluate(() => document.getElementById('activity-toggle').click()); await page.waitForTimeout(300);
      r.searchKeystrokeMs = await page.evaluate(() => { const q = document.getElementById('activity-query'); q.value = 'Item 1'; const t = performance.now(); q.dispatchEvent(new Event('input')); return Math.round(performance.now() - t); });
      await page.evaluate(() => document.getElementById('activity-close').click());

      // 6. export
      await page.evaluate(() => document.getElementById('settings-toggle').click()); await page.waitForTimeout(300);
      const t1 = Date.now();
      const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 120000 }), page.locator('#export-data-btn').click()]);
      r.exportMs = Date.now() - t1;
      const file = path.join(RESULTS, `perf-export-${n}.json`); await dl.saveAs(file);
      r.exportRows = JSON.parse(fs.readFileSync(file, 'utf8')).data.secondChoice.length;
      fs.unlinkSync(file);
      expect(r.storedRows).toBe(n);
    });
  });
}
