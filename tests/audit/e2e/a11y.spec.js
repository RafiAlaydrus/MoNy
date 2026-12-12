/* Phase 11 — accessibility and UI basics (desktop and iPhone projects).
   axe-core on the main screens in dark and light themes, plus manual checks:
   numeric keyboard, tap targets, colour-only meaning, overflow. Findings are
   written to audit/results/a11y-<project>.json for the report. */
const fs = require('fs');
const path = require('path');
const AxeBuilder = require('@axe-core/playwright').default;
const { test, expect, KEY, settings, month, openApp, tab, RESULTS } = require('./support');

const T0 = new Date('2026-03-10T10:00:00+08:00');
const seed = theme => ({
  [KEY.settings]: settings({ theme, wallets: [{ id: 'food', name: 'Food' }] }),
  [KEY.data]: month(2026, 3, { income: 999999999.99,
    priority: [{ name: 'Rent', category: 'Bills', amount: 1350, paid: true, date: '2026-03-01T04:00:00.000Z' }, { name: 'Internet with a very long provider name that keeps going', category: 'Bills', amount: 129, paid: false, date: '2026-03-01T04:00:00.000Z' }],
    walletData: { food: { budget: 300, items: [{ name: 'Veg', amount: 45.6, type: 'take', date: '2026-03-03T04:00:00.000Z' }] } },
    secondChoice: [
      { name: 'A very long description for a transaction that goes on and on to see whether the row wraps or overflows the screen', category: 'Food / Drink', amount: 123456789.12, type: 'take', date: '2026-03-05T04:00:00.000Z' },
      { name: 'Salary top-up', category: 'Others', amount: 500, type: 'add', newMoney: true, date: '2026-03-06T04:00:00.000Z' }] }),
});

for (const theme of ['dark', 'light']) {
  test(`axe: main screens, ${theme} theme`, async ({ page, consoleLog }, testInfo) => {
    await openApp(page, { time: T0, seed: seed(theme) });
    const found = [];
    const scan = async (screen) => {
      const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
      for (const v of r.violations) found.push({ screen, id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.length, sample: v.nodes.slice(0, 2).map(n => n.target.join(' ')) });
    };
    for (const t of ['home', 'bills', 'spending', 'wallets']) { await tab(page, t); await page.waitForTimeout(300); await scan(t); }
    await page.locator('#settings-toggle').click(); await page.waitForTimeout(500); await scan('settings');
    await page.locator('#close-settings').click(); await page.waitForTimeout(300);
    await page.locator('#history-toggle').click(); await page.waitForTimeout(600); await scan('history');
    const file = path.join(RESULTS, `a11y-${testInfo.project.name}.json`);
    const prev = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
    prev[`axe-${theme}`] = found; fs.writeFileSync(file, JSON.stringify(prev, null, 2));
    expect.soft(found.filter(v => ['critical', 'serious'].includes(v.impact)), 'serious/critical axe violations').toEqual([]);
    void consoleLog;
  });
}

test('manual: numeric keyboard, tap targets, colour-only meaning, overflow', async ({ page, consoleLog }, testInfo) => {
  await openApp(page, { time: T0, seed: seed('dark') });
  const report = {};
  report.amountInputsWithoutDecimalKeyboard = await page.evaluate(() =>
    [...document.querySelectorAll('input[type=number], input[id*=amount], input[data-role*=amount], input[data-role=budget-input]')]
      .filter(i => i.getAttribute('inputmode') !== 'decimal' && i.id !== 'recurring-due').map(i => i.id || i.dataset.role));
  const small = [];
  for (const t of ['home', 'bills', 'spending', 'wallets']) {
    await tab(page, t);
    small.push(...await page.evaluate(t => [...document.querySelectorAll('button, [role=button], a, input[type=checkbox], select, .category-pick, .tab-btn')]
      .filter(el => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && (r.width < 44 || r.height < 44); })
      .map(el => { const r = el.getBoundingClientRect(); return `${t}: ${el.id || el.getAttribute('aria-label') || el.className || el.tagName} ${Math.round(r.width)}x${Math.round(r.height)}`; }), t));
  }
  report.tapTargetsUnder44 = [...new Set(small)];
  await tab(page, 'spending');
  report.amountSigns = await page.evaluate(() => [...document.querySelectorAll('#sc-table .cell-amount')].map(td => td.textContent.trim().slice(0, 2)));
  await tab(page, 'home');
  report.horizontalOverflowPx = {};
  for (const t of ['home', 'bills', 'spending', 'wallets']) { await tab(page, t); report.horizontalOverflowPx[t] = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); }
  report.clippedAmounts = await page.evaluate(() => [...document.querySelectorAll('.cell-amount, #remaining-money, .summary-cell strong, [data-role=balance]')]
    .filter(el => el.scrollWidth > el.clientWidth + 1 && el.getBoundingClientRect().width > 0).map(el => `${el.id || el.className}: "${el.textContent.trim()}"`));
  const file = path.join(RESULTS, `a11y-${testInfo.project.name}.json`);
  const prev = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  prev.manual = report; fs.writeFileSync(file, JSON.stringify(prev, null, 2));
  expect.soft(report.amountInputsWithoutDecimalKeyboard).toEqual([]);
  expect.soft(report.amountSigns.every(s => /^[+−]/.test(s))).toBe(true);
  expect.soft(Object.values(report.horizontalOverflowPx).every(v => v <= 0)).toBe(true);
  void consoleLog;
});
