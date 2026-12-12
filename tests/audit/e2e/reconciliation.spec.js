/* Phase 9 — reconciliation, end to end: the known-answer dataset is loaded
   through Settings > Import, and every figure is read OFF THE SCREEN and
   compared with the integer-cent expectations. */
const fs = require('fs');
const path = require('path');
const { test, expect, openApp, tab, openSettings, closeSettings, importBackup, walletSection, RESULTS } = require('./support');
const { expectedAll, money } = require('../reconciliation-expected.cjs');

const FILE = path.join(__dirname, '..', '..', 'fixtures', 'reconciliation-dataset.json');
const backup = JSON.parse(fs.readFileSync(FILE, 'utf8'));
const E = expectedAll(backup);
const clean = s => (s || '').replace(/\s+/g, ' ').trim();

test('Phase 9 reconciliation: imported dataset, numbers read from the screen', async ({ page, consoleLog }) => {
  await openApp(page, { time: new Date('2026-03-28T12:00:00+08:00') });
  const preview = await importBackup(page, FILE);
  expect(preview.err).toBe('');
  expect(preview.text).not.toContain('Heads-up');
  const rows = [];
  const check = (month, metric, expectedText, shown) => { rows.push({ month, metric, expected: expectedText, shown, match: shown === expectedText }); };

  // March (open month): Home
  await tab(page, 'home');
  const mar = E['2026-3'];
  const t = async id => clean(await page.locator('#' + id).textContent());
  check('2026-3', 'Available (main)', `RM ${money(mar.main)}`, await t('remaining-money'));
  check('2026-3', 'Spent', `RM ${money(mar.spent)}`, await t('summary-spent'));
  check('2026-3', 'Total income (incl. brought forward)', `RM ${money(mar.totalIncome)}`, await t('total-income-display'));
  check('2026-3', 'In MoNy (main + wallets)', `RM ${money(mar.main + mar.inWallets)}`, await t('summary-in-mony'));
  // wallets
  await tab(page, 'wallets');
  for (const [name, cents] of Object.entries(mar.walletBalances)) {
    check('2026-3', `Wallet ${name}`, `RM ${money(cents)}`, clean(await walletSection(page, name).locator('[data-role=balance]').first().textContent()));
  }
  // History: January and February
  await page.locator('#history-toggle').click(); await page.waitForTimeout(800);
  for (const [key, label] of [['2026-1', 'January'], ['2026-2', 'February']]) {
    const e = E[key];
    const row = page.locator('.history-row', { hasText: label }).first();
    await row.locator('.history-row-main').click(); await page.waitForTimeout(300);
    const legend = await row.locator('.legend-item').evaluateAll(items => items.map(i => [i.querySelector('.legend-left span:last-child').textContent.trim(), i.querySelector('.legend-amount').textContent.replace(/\s+/g, ' ').trim()]));
    const shown = Object.fromEntries(legend);
    for (const [cat, cents] of Object.entries(e.categories)) check(key, `Category ${cat}`, `RM ${money(cents)}`, shown[cat]);
    check(key, 'In wallets', `RM ${money(e.inWallets)}`, shown['In wallets']);
    check(key, 'Available (main)', `RM ${money(e.main)}`, shown['Available']);
    const spentLine = clean(await row.textContent());
    rows.push({ month: key, metric: 'Spent / income (whole RM in the row summary)', expected: `${Math.round(e.spent / 100)} / ${Math.round(e.totalIncome / 100)}`, shown: spentLine.slice(0, 140), match: null });
  }
  fs.writeFileSync(path.join(RESULTS, `reconciliation-e2e-${test.info().project.name}.json`), JSON.stringify(rows, null, 2));
  const mismatches = rows.filter(r => r.match === false);
  expect(mismatches).toEqual([]);
  void consoleLog;
});
