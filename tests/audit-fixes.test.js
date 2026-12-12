/* Fixes from the external audit:
   BUG-006 refunds that spill over their own category split the same way
           whatever order they were entered in;
   BUG-008 a failed recovery-copy write is told to the user (Home backup card)
           while saving itself still works;
   BUG-010 In MoNy shows a negative the same way Available does;
   BUG-011 a second notice is not cut short by the first one's timer. */
const path = require('path');
const M = require(path.resolve(__dirname, '..', 'money.js'));
const { chromium } = require('playwright');
const { serve, reporter, openApp, KEY, baseSettings, baseMonth } = require('./lib');

const iso = d => new Date(2026, 0, d, 12).toISOString();
function month(entries) {
  return { month: '2026-1', cycleStart: '2026-01-01', cycleNext: '2026-02-01', income: 100, carryOver: 0, signedCarry: false,
    priority: [], walletData: {}, secondChoice: entries };
}
const take = (category, amount, d = 2) => ({ name: category, category, amount, type: 'take', date: iso(d) });
const back = (category, amount, d = 3) => ({ name: 'Back', category, amount, type: 'add', newMoney: false, date: iso(d) });
const sumCents = o => Object.values(o).reduce((a, b) => a + Math.round(b * 100), 0);

(async () => {
  const { check, done } = reporter();

  await check('BUG-006: refund order A and B give the same categories and totals', async () => {
    const A = M.monthTotalsOf(month([take('Food', 10), take('Transport', 5), back('Others', 8), back('Others', 4)]), []);
    const B = M.monthTotalsOf(month([take('Food', 10), take('Transport', 5), back('Others', 4), back('Others', 8)]), []);
    const same = JSON.stringify(A) === JSON.stringify(B);
    return same && A.spent === 3 && sumCents(A.categories) === 300 && JSON.stringify(A.categories) === '{"Transport":3}'
      ? `both ${JSON.stringify(A.categories)}, spent ${A.spent}` : 'FAILED: ' + JSON.stringify({ A, B });
  });

  await check('BUG-006: a tie is broken by category name, whatever the key order', async () => {
    const X = M.monthTotalsOf(month([take('Zoo', 5), take('Apple', 5), back('Others', 3)]), []);
    const Y = M.monthTotalsOf(month([take('Apple', 5), take('Zoo', 5), back('Others', 3)]), []);
    const norm = o => JSON.stringify(Object.keys(o).sort().map(k => [k, o[k]]));
    return norm(X.categories) === norm(Y.categories) && X.categories.Apple === 2 && X.categories.Zoo === 5 && X.spent === Y.spent
      ? norm(X.categories) : 'FAILED: ' + JSON.stringify({ X: X.categories, Y: Y.categories });
  });

  await check('BUG-006: own category absorbs first, the pool never goes below 0, categories sum to spent', async () => {
    let bad = null;
    let seed = 7; const rnd = n => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
    const cats = ['Food', 'Transport', 'Others', 'Fun'];
    for (let t = 0; t < 400 && !bad; t++) {
      const entries = [];
      for (let k = 0; k < 2 + rnd(6); k++) entries.push(rnd(3) ? take(cats[rnd(4)], (1 + rnd(2000)) / 100) : back(cats[rnd(4)], (1 + rnd(2000)) / 100));
      const shuffled = entries.slice().sort(() => rnd(3) - 1);
      const a = M.monthTotalsOf(month(entries), []), b = M.monthTotalsOf(month(shuffled), []);
      const takes = entries.filter(e => e.type === 'take').reduce((s, e) => s + Math.round(e.amount * 100), 0);
      const backs = entries.filter(e => e.type === 'add').reduce((s, e) => s + Math.round(e.amount * 100), 0);
      const norm = o => JSON.stringify(Object.keys(o).sort().map(k => [k, o[k]]));
      if (norm(a.categories) !== norm(b.categories) || a.spent !== b.spent || a.totalIncome !== b.totalIncome) bad = { entries, a, b };
      else if (sumCents(a.categories) !== Math.round(a.spent * 100)) bad = { sum: a };
      else if (Math.round(a.spent * 100) !== Math.max(0, takes - backs)) bad = { spent: a, takes, backs };
      else if (Object.values(a.categories).some(v => v <= 0)) bad = { negative: a };
    }
    return bad ? 'FAILED: ' + JSON.stringify(bad).slice(0, 400) : '400 random months, every order the same';
  });

  const { server, base } = await serve(); const b = await chromium.launch();

  await check('BUG-008: a failed recovery copy shows the backup card; the entry is still saved', async () => {
    const init = () => {
      const real = Storage.prototype.setItem;
      Storage.prototype.setItem = function (k, v) {
        if (k === 'monthly-money-tracker-latest-backup' && window.__failSnapshot) throw new DOMException('full', 'QuotaExceededError');
        return real.call(this, k, v);
      };
    };
    const { ctx, p, errs } = await openApp(b, base, { init, seed: { [KEY.data]: baseMonth(), [KEY.settings]: baseSettings(), 'mony-last-export': String(Date.now()) } });
    const card = () => p.evaluate(() => ({ hidden: document.getElementById('backup-reminder').classList.contains('hidden'), text: document.getElementById('backup-reminder-text').textContent }));
    const before = await card();
    await p.evaluate(() => { window.__failSnapshot = true; });
    await p.click('.tab-btn[data-tab=spending]'); await p.waitForTimeout(200);
    await p.fill('#sc-name', 'Tea'); await p.locator('#sc-category + .category-picks .category-pick').first().click(); await p.fill('#sc-amount', '1.50'); await p.click('#take-money'); await p.waitForTimeout(300);
    await p.click('.tab-btn[data-tab=home]'); await p.waitForTimeout(300);
    const after = await card();
    const saved = await p.evaluate(k => JSON.parse(localStorage.getItem(k)).secondChoice.some(i => i.name === 'Tea'), KEY.data);
    // "Later" hides it for this session; a later success clears the flag.
    await p.click('#backup-reminder-later'); await p.waitForTimeout(200);
    const dismissed = await card();
    const snoozeWritten = await p.evaluate(() => localStorage.getItem('mony-backup-snooze'));
    await p.evaluate(() => { window.__failSnapshot = false; saveData(); });
    const cleared = await p.evaluate(() => saveSnapshot.failed);
    await ctx.close();
    return before.hidden && !after.hidden && /recovery copy couldn't be updated/.test(after.text) && saved && dismissed.hidden && !snoozeWritten && cleared === false && !errs.length
      ? 'card shown, Tea saved, Later hides it, success clears it' : 'FAILED: ' + JSON.stringify({ before, after, saved, dismissed, snoozeWritten, cleared, errs });
  });

  await check('BUG-010: a negative In MoNy uses the same form as Available', async () => {
    const m = baseMonth({ income: 100, priority: [{ name: 'Rent', category: 'Bills', amount: 250, paid: true, date: new Date().toISOString() }], secondChoice: [] });
    const { ctx, p } = await openApp(b, base, { seed: { [KEY.data]: m, [KEY.settings]: baseSettings({ carryOver: false }) } });
    const r = await p.evaluate(() => ({ avail: document.getElementById('remaining-money').textContent, inMony: document.getElementById('summary-in-mony').textContent }));
    await ctx.close();
    return r.inMony === 'RM −150.00' && r.avail === r.inMony ? `both ${r.inMony}` : 'FAILED: ' + JSON.stringify(r);
  });

  await check('BUG-011: a second notice stays up for its full time', async () => {
    const { ctx, p } = await openApp(b, base, { seed: { [KEY.data]: baseMonth(), [KEY.settings]: baseSettings() } });
    await p.evaluate(() => showNotice('first'));
    await p.waitForTimeout(2500);
    await p.evaluate(() => showNotice('second'));
    await p.waitForTimeout(2500); // the first notice's timer has fired by now
    const mid = await p.evaluate(() => { const t = document.getElementById('undo-toast') || document.querySelector('.undo-toast'); return { hidden: t.classList.contains('hidden'), fading: t.classList.contains('fading'), text: t.textContent }; });
    await p.waitForTimeout(2200);
    const end = await p.evaluate(() => { const t = document.getElementById('undo-toast') || document.querySelector('.undo-toast'); return t.classList.contains('hidden'); });
    await ctx.close();
    return !mid.hidden && !mid.fading && /second/.test(mid.text) && end ? 'still showing at 2.5 s, gone after 4 s' : 'FAILED: ' + JSON.stringify({ mid, end });
  });

  await b.close(); server.close();
  process.exit(done() ? 1 : 0);
})();
