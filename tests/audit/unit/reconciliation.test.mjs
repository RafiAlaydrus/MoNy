/* Phase 9 — reconciliation against a known-answer dataset (unit level).
   The dataset passes through the app's own import check (validateImport) and
   JSON round trip, then every figure the app computes is compared with the
   integer-cent expectations in audit/reconciliation-expected.cjs. */
import { describe, it, expect } from 'vitest';
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(import.meta.url);
const M = require('../../../money.js');
const { loadApp } = require('../helpers/app-sandbox.cjs');
const { expectedAll, C } = require('../reconciliation-expected.cjs');
const RESULTS = new URL('../results/', import.meta.url);

const backup = JSON.parse(fs.readFileSync(new URL('../../fixtures/reconciliation-dataset.json', import.meta.url), 'utf8'));
const expected = expectedAll(backup);
const months = { '2026-1': backup.archive['2026-1'], '2026-2': backup.archive['2026-2'], '2026-3': { data: backup.data, wallets: backup.settings.wallets } };
const rows = [];

describe('Phase 9 — reconciliation (unit)', () => {
  it('dataset has ~200 transactions and passes the app import check', () => {
    const n = Object.values(months).reduce((s, { data: d }) => s + d.priority.length + d.secondChoice.length + Object.values(d.walletData).reduce((a, w) => a + w.items.length, 0), 0);
    expect(n).toBeGreaterThanOrEqual(190);
    expect(loadApp().validateImport(JSON.parse(JSON.stringify(backup)))).toBeNull();
  });

  it('a few figures checked by hand', () => {
    // Netflix 54.90 is paid every month; the 9,999.99 laptop is the only "Others" spend in March;
    // the February shoe refund cancels its 129.00 purchase, leaving only the 0.01 "Odd cent".
    expect(expected['2026-1'].categories.Subscription).toBe(5490);
    expect(expected['2026-3'].categories.Others).toBe(999999);
    expect(expected['2026-2'].categories.Others).toBe(1);
    expect(expected['2026-1'].categories.Others).toBe(1);
  });

  for (const key of Object.keys(months)) {
    it(`${key}: income, expenses, net, categories and every balance match exactly`, () => {
      const { data: d, wallets } = months[key];
      const e = expected[key];
      const t = M.monthTotalsOf(d, wallets);
      const app = { totalIncome: C(t.totalIncome), spent: C(t.spent), main: C(t.mainRemaining), inWallets: C(t.inWallets),
        net: C(t.totalIncome) - C(d.carryOver) - C(t.spent),
        categories: Object.fromEntries(Object.entries(t.categories).map(([k, v]) => [k, C(v)])),
        walletBalances: Object.fromEntries(wallets.map(w => [w.name, C(M.walletBalanceOf(d.walletData[w.id]))])) };
      for (const metric of ['totalIncome', 'spent', 'net', 'main', 'inWallets']) rows.push({ month: key, metric, expected: e[metric], app: app[metric] });
      for (const [k, v] of Object.entries(e.categories)) rows.push({ month: key, metric: `category ${k}`, expected: v, app: app.categories[k] });
      for (const [k, v] of Object.entries(e.walletBalances)) rows.push({ month: key, metric: `wallet ${k}`, expected: v, app: app.walletBalances[k] });
      expect(app.totalIncome).toBe(e.totalIncome);
      expect(app.spent).toBe(e.spent);
      expect(app.net).toBe(e.net);
      expect(app.main).toBe(e.main);
      expect(app.inWallets).toBe(e.inWallets);
      expect(app.categories).toEqual(e.categories);
      expect(app.walletBalances).toEqual(e.walletBalances);
      // books identity: carried + net = what is held at the end
      expect(e.carried + e.net).toBe(e.main + e.inWallets);
    });
  }

  it('each month opens with exactly what the previous one closed with', () => {
    const jan = expected['2026-1'], feb = expected['2026-2'];
    expect(C(backup.archive['2026-2'].data.carryOver)).toBe(Math.max(jan.main, 0) + Object.values(jan.walletBalances).filter(v => v > 0).reduce((a, b) => a + b, 0));
    expect(C(backup.data.carryOver)).toBe(Math.max(feb.main, 0) + Object.values(feb.walletBalances).filter(v => v > 0).reduce((a, b) => a + b, 0));
    const close = M.closingBalanceOf(backup.archive['2026-2'].data, backup.settings.wallets);
    expect(C(close.total)).toBe(C(backup.data.carryOver));
  });

  it('writes the comparison table for the report', () => {
    fs.mkdirSync(RESULTS, { recursive: true });
    fs.writeFileSync(new URL('reconciliation-unit.json', RESULTS), JSON.stringify(rows, null, 2));
    expect(rows.every(r => r.expected === r.app)).toBe(true);
  });
});
