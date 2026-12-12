/* Shared fixtures and helpers for the audit's browser tests.

   Every page records its console errors, warnings and uncaught exceptions.
   They are appended to audit/results/console.jsonl (for the report) and an
   uncaught exception fails the test unless the test opts out with
   test.use({ allowPageErrors: true }). Console errors fail the test unless
   allowConsoleErrors is set (some tests corrupt storage on purpose, and the
   app logs that with console.error). */
const fs = require('fs');
const path = require('path');
const base = require('@playwright/test');

const RESULTS = path.join(__dirname, '..', 'results');
fs.mkdirSync(RESULTS, { recursive: true });
const CONSOLE_LOG = path.join(RESULTS, 'console.jsonl');

const KEY = {
  data: 'monthly-money-tracker', settings: 'monthly-money-tracker-settings', archive: 'monthly-money-tracker-archive',
  endless: 'monthly-money-tracker-endless-archive', onboarding: 'monthly-money-tracker-onboarding',
};
const ymd = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const settings = (extra = {}) => ({
  showChart: true, currency: 'RM', sortOrder: 'newest', budgetLimit: null, wallets: [], collapsed: {}, activeTab: 'home',
  carryOver: true, cycleEnabled: true, monthStartDay: 1, theme: 'dark', recurring: [], dateOrderMigrated: true, schemaVersion: 3,
  categories: { priority: ['Bills', 'Subscription', 'Others'], secondChoice: ['Food / Drink', 'Transport', 'Others'] }, ...extra,
});
const month = (y, m, extra = {}) => {
  const ny = m === 12 ? y + 1 : y, nm = m === 12 ? 1 : m + 1;
  return { month: `${y}-${m}`, cycleStart: ymd(y, m, 1), cycleNext: ymd(ny, nm, 1), endless: false, income: null, carryOver: 0, signedCarry: false,
    carryIn: { main: 0, wallets: {} }, priority: [], priorityLocked: false, walletData: {}, secondChoice: [], ...extra };
};

const test = base.test.extend({
  allowPageErrors: [false, { option: true }],
  allowConsoleErrors: [false, { option: true }],
  consoleLog: async ({ page, allowPageErrors, allowConsoleErrors }, use, testInfo) => {
    const log = [];
    const record = (pg, type, text) => {
      log.push({ type, text });
      fs.appendFileSync(CONSOLE_LOG, JSON.stringify({ project: testInfo.project.name, test: testInfo.titlePath.slice(1).join(' > '), type, text: String(text).slice(0, 400) }) + '\n');
    };
    page.on('console', m => { if (['error', 'warning'].includes(m.type())) record(page, m.type(), m.text()); });
    page.on('pageerror', e => record(page, 'pageerror', e.message));
    page.context().on('page', pg => {
      pg.on('console', m => { if (['error', 'warning'].includes(m.type())) record(pg, m.type(), m.text()); });
      pg.on('pageerror', e => record(pg, 'pageerror', e.message));
    });
    await use(log);
    const pageErrors = log.filter(l => l.type === 'pageerror');
    const consoleErrors = log.filter(l => l.type === 'error' && !/Failed to load resource/.test(l.text));
    if (log.length) await testInfo.attach('console', { body: JSON.stringify(log, null, 2), contentType: 'application/json' });
    if (!allowPageErrors) base.expect(pageErrors, 'uncaught page errors').toEqual([]);
    if (!allowConsoleErrors) base.expect(consoleErrors, 'console errors').toEqual([]);
  },
});
const expect = base.expect;

/* Opens the app. `seed` is written to localStorage before the first load only;
   `time` installs a fake clock (Date and timers) at that moment. Onboarding is
   skipped unless `onboarding` is true. */
async function openApp(page, { seed, time, onboarding = false, wait = 1000 } = {}) {
  if (time) await page.clock.install({ time });
  await page.addInitScript(([seed, onboarding]) => {
    if (sessionStorage.getItem('__seeded')) return;
    sessionStorage.setItem('__seeded', '1');
    if (!onboarding) localStorage.setItem('monthly-money-tracker-onboarding', JSON.stringify({ version: 1, status: 'skipped' }));
    for (const [k, v] of Object.entries(seed || {})) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
  }, [seed || null, onboarding]);
  page.on('dialog', d => d.accept());
  await page.goto('./');
  await page.waitForFunction(() => typeof window.calculateRemaining === 'function', null, { timeout: 15000 });
  await page.waitForTimeout(wait);
}

async function tab(page, name) {
  await page.locator(`.tab-btn[data-tab=${name}]`).click();
  await page.waitForTimeout(250);
}
async function pickCategory(page, select, name) {
  const chip = page.locator(`${select} + .category-picks .category-pick[data-value="${name}"]`);
  if (await chip.count()) await chip.first().click();
  else await page.evaluate(([s, v]) => { const e = document.querySelector(s); e.value = v; e.dispatchEvent(new Event('change', { bubbles: true })); }, [select, name]);
}
async function setIncome(page, amount) {
  await tab(page, 'home');
  const setup = page.locator('#setup-income-btn');
  if (await setup.isVisible()) await setup.click(); else await page.locator('#income-card').click();
  await page.fill('#total-income-input', String(amount));
  await page.press('#total-income-input', 'Enter');
  await page.waitForTimeout(400);
}
async function expense(page, name, category, amount, date) {
  await tab(page, 'spending');
  await page.fill('#sc-name', name); await pickCategory(page, '#sc-category', category);
  await page.fill('#sc-amount', String(amount));
  if (date) await page.fill('#sc-date', date);
  await page.locator('#take-money').click(); await page.waitForTimeout(400);
}
async function moneyIn(page, name, category, amount, newMoney = true) {
  await tab(page, 'spending');
  await page.fill('#sc-name', name); await pickCategory(page, '#sc-category', category);
  await page.fill('#sc-amount', String(amount));
  await page.locator('#add-money').click(); await page.waitForTimeout(300);
  await page.locator(newMoney ? '#source-new' : '#source-back').click(); await page.waitForTimeout(400);
}
async function closeSettings(page) {
  await page.locator('#close-settings').click(); await page.waitForTimeout(300);
}
async function openSettings(page) {
  await page.locator('#settings-toggle').click(); await page.waitForTimeout(300);
}
const walletSection = (page, name) => page.locator('.wallet-section', { has: page.locator('.wallet-section-title', { hasText: new RegExp(`^${name}$`) }) });

// Figures from the app's own state AND from the screen.
async function figures(page) {
  return page.evaluate(() => {
    const t = monthTotalsOf(data, allWallets());
    const wallets = {}; allWallets().forEach(w => { if (!w.deleted) wallets[w.name] = moneyValue(getWalletBalance(w.id)); });
    const txt = id => (document.getElementById(id)?.textContent || '').replace(/\s+/g, ' ').trim();
    const shown = id => { const el = document.getElementById(id); return el && !el.classList.contains('hidden'); };
    return {
      income: t.totalIncome === null ? null : moneyValue(t.totalIncome), spent: moneyValue(t.spent), inWallets: moneyValue(t.inWallets),
      available: moneyValue(getMainRemaining()), billsLeft: moneyValue(unpaidPriorityOf(data)), wallets,
      categories: Object.fromEntries(Object.entries(t.categories).map(([k, v]) => [k, moneyValue(v)])),
      screen: { available: txt('remaining-money'), spent: txt('summary-spent'), bills: txt('summary-bills'), inMony: txt('summary-in-mony'),
        income: txt('total-income-display'), warning: shown('budget-warning') ? txt('budget-warning') : '', spendLabel: txt('spend-bar-label') },
      rows: data.secondChoice.length,
    };
  });
}
const notice = page => page.evaluate(() => { const t = document.getElementById('undo-toast'); return t.classList.contains('hidden') ? '' : document.getElementById('undo-text').textContent; });
const dialogText = page => page.evaluate(() => document.getElementById('app-dialog').classList.contains('hidden') ? '' : document.getElementById('app-dialog-title').textContent + ' :: ' + document.getElementById('app-dialog-message').textContent);
const stored = (page, key = KEY.data) => page.evaluate(k => JSON.parse(localStorage.getItem(k) || 'null'), key);
const allStorage = page => page.evaluate(() => { const o = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); o[k] = localStorage.getItem(k); } return o; });

async function exportBackup(page, file) {
  await openSettings(page);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('#export-data-btn').click()]);
  await dl.saveAs(file);
  await closeSettings(page);
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}
async function importBackup(page, file) {
  await openSettings(page);
  await page.setInputFiles('#import-file', file); await page.waitForTimeout(600);
  const preview = await page.evaluate(() => ({ text: document.getElementById('import-preview').innerText, err: document.getElementById('import-error').textContent.trim(), disabled: document.getElementById('confirm-import').disabled, modal: document.getElementById('import-modal-text').textContent }));
  if (!preview.disabled) {
    await Promise.all([page.waitForEvent('load'), page.locator('#confirm-import').click()]);
    await page.waitForTimeout(1000);
  }
  return preview;
}

module.exports = { test, expect, KEY, ymd, settings, month, openApp, tab, pickCategory, setIncome, expense, moneyIn, openSettings, closeSettings,
  walletSection, figures, notice, dialogText, stored, allStorage, exportBackup, importBackup, RESULTS };
