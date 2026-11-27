/* Shared helpers for the ten user scenarios (scenario-*.test.js): realistic
   sequences of user actions across days and cycles, on an emulated iPhone with
   the clock faked, checked against exact figures. */
const { chromium, devices } = require('playwright');
const fs = require('fs');
const { serve, KEY, TMP } = require('./lib');
const OUT = TMP;

const iso = (y, m, d, h = 12) => new Date(y, m - 1, d, h).toISOString();
const ymd = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const settings = (extra = {}) => ({
  showChart: true, currency: 'RM', sortOrder: 'newest', budgetLimit: null, wallets: [], collapsed: {}, activeTab: 'home',
  carryOver: true, cycleEnabled: true, monthStartDay: 1, theme: 'dark', recurring: [], dateOrderMigrated: true, schemaVersion: 1,
  categories: { priority: ['Bills', 'Subscription', 'Others'], secondChoice: ['Food / Drink', 'Transport', 'Others'] }, ...extra
});
const month = (y, m, extra = {}) => {
  const ny = m === 12 ? y + 1 : y, nm = m === 12 ? 1 : m + 1;
  return { month: `${y}-${m}`, cycleStart: ymd(y, m, 1), cycleNext: ymd(ny, nm, 1), endless: false, income: null, carryOver: 0, signedCarry: false,
    carryIn: { main: 0, wallets: {} }, priority: [], priorityLocked: false, walletData: {}, secondChoice: [], ...extra };
};

async function start({ seed, time, device = 'iPhone 13', extraInit, sw = 'block' } = {}) {
  const { server, base } = await serve();
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices[device], serviceWorkers: sw, acceptDownloads: true });
  const p = await ctx.newPage(); p.setDefaultTimeout(5000);
  const errors = []; p.on('pageerror', e => errors.push(e.message)); p.on('dialog', d => d.accept());
  if (time) await p.clock.install({ time });
  await p.addInitScript(([seed]) => {
    if (sessionStorage.getItem('__seeded')) return;
    sessionStorage.setItem('__seeded', '1');
    localStorage.setItem('monthly-money-tracker-onboarding', JSON.stringify({ version: 1, status: 'skipped' }));
    for (const [k, v] of Object.entries(seed || {})) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
  }, [seed]);
  if (extraInit) await p.addInitScript(extraInit);
  await p.goto(base); await p.waitForTimeout(1200);
  return { server, browser, ctx, p, errors, base };
}
// All figures, from the app's own state and from the screen
async function figures(p) {
  return p.evaluate(() => {
    const t = monthTotalsOf(data, allWallets());
    const wallets = {}; allWallets().forEach(w => { if (!w.deleted) wallets[w.name] = moneyValue(getWalletBalance(w.id)); });
    const txt = id => (document.getElementById(id)?.textContent || '').replace(/\s+/g, ' ').trim();
    const shown = el => el && !el.classList.contains('hidden');
    return {
      month: data.month, cycle: `${data.cycleStart}..${data.cycleNext}`,
      income: t.totalIncome === null ? null : moneyValue(t.totalIncome), spent: moneyValue(t.spent), inWallets: moneyValue(t.inWallets),
      available: moneyValue(getMainRemaining()), billsLeft: moneyValue(unpaidPriorityOf(data)), wallets,
      categories: Object.fromEntries(Object.entries(t.categories).map(([k, v]) => [k, moneyValue(v)])),
      screen: { available: txt('remaining-money'), spent: txt('summary-spent'), bills: txt('summary-bills'), wallets: txt('summary-wallets'), income: txt('total-income-display'),
        daily: shown(document.getElementById('daily-line')) ? txt('daily-line') : '(hidden)', projection: shown(document.getElementById('projection-line')) ? txt('projection-line') : '(hidden)',
        warning: shown(document.getElementById('budget-warning')) ? txt('budget-warning') : '',
        blockedCard: shown(document.getElementById('rollover-blocked')), unpaidCard: shown(document.getElementById('unpaid-carry')) ? txt('unpaid-carry-text') : '',
        dueSoon: shown(document.getElementById('due-soon-section')) ? txt('due-soon-list') : '' },
      archiveKeys: Object.keys(JSON.parse(localStorage.getItem('monthly-money-tracker-archive') || '{}')).sort(),
    };
  });
}
// A closed month in History, summarised with the app's own formulas
const archived = (p, key) => p.evaluate(k => { const a = JSON.parse(localStorage.getItem('monthly-money-tracker-archive') || '{}')[k]; if (!a) return null; const e = normalizeArchiveEntry(a); const s = summarizeEntry(a); return { income: moneyValue(s.income), spent: moneyValue(s.spent), inWallets: moneyValue(s.inWallets), available: moneyValue(s.remaining), cycle: `${e.data.cycleStart}..${e.data.cycleNext}`, currency: e.currency }; }, key);
const storage = p => p.evaluate(() => { const o = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.startsWith('monthly-money-tracker')) o[k] = localStorage.getItem(k); } return o; });
const notice = p => p.evaluate(() => { const t = document.getElementById('undo-toast'); return t.classList.contains('hidden') ? '' : document.getElementById('undo-text').textContent; });
const dialog = p => p.evaluate(() => document.getElementById('app-dialog').classList.contains('hidden') ? '' : document.getElementById('app-dialog-title').textContent + ' :: ' + document.getElementById('app-dialog-message').textContent);
const openModals = p => p.evaluate(() => [...document.querySelectorAll('.modal:not(.hidden):not(.is-closing)')].map(m => m.id));
async function jump(p, date) { await p.clock.setSystemTime(date); await p.waitForTimeout(100); }
async function tapAnywhere(p) { await p.locator('#tab-bar .tab-btn[data-tab=home]').tap(); await p.waitForTimeout(500); }
async function tab(p, t) { await p.locator(`.tab-btn[data-tab=${t}]`).tap(); await p.waitForTimeout(300); }
async function pickCat(p, sel, name) { await p.locator(`${sel} + .category-picks .category-pick[data-value="${name}"]`).tap(); }
async function expense(p, name, cat, amt, date) {
  await tab(p, 'spending'); await p.fill('#sc-name', name); await pickCat(p, '#sc-category', cat); await p.fill('#sc-amount', String(amt));
  if (date) await p.fill('#sc-date', date); await p.locator('#take-money').tap(); await p.waitForTimeout(400);
}
async function moneyIn(p, name, cat, amt, newMoney) {
  await tab(p, 'spending'); await p.fill('#sc-name', name); await pickCat(p, '#sc-category', cat); await p.fill('#sc-amount', String(amt));
  await p.locator('#add-money').tap(); await p.waitForTimeout(300); await p.locator(newMoney ? '#source-new' : '#source-back').tap(); await p.waitForTimeout(400);
}
const section = (p, name) => p.locator('.wallet-section', { has: p.locator('.wallet-section-title', { hasText: new RegExp(`^${name}$`) }) });
const log = (...a) => console.log(...a);
const results = [];
function expect(label, actual, wanted) {
  const ok = JSON.stringify(actual) === JSON.stringify(wanted);
  results.push([ok ? 'PASS' : 'FAIL', label, ok ? JSON.stringify(actual) : `got ${JSON.stringify(actual)} | expected ${JSON.stringify(wanted)}`]);
  return ok;
}
function note(label, text) { results.push(['NOTE', label, text]); }
function report(title) {
  log(`\n===== ${title} =====`);
  for (const [s, l, d] of results) log(`${s.padEnd(4)} ${l}${d ? '  →  ' + d : ''}`);
  const f = results.filter(r => r[0] === 'FAIL').length; log(`-- ${results.filter(r => r[0] === 'PASS').length} pass, ${f} fail, ${results.filter(r => r[0] === 'NOTE').length} notes`);
  return f;
}
module.exports = { start, figures, archived, storage, notice, dialog, openModals, jump, tapAnywhere, tab, pickCat, expense, moneyIn, section, settings, month, iso, ymd, expect, note, report, results, KEY, OUT, fs };
