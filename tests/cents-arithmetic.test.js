const { chromium } = require('playwright');
const { execSync } = require('child_process'); const fs = require('fs');
const { serve, reporter, openApp, KEY, baseSettings, baseMonth } = require('./lib');
const { TMP: SP, ROOT, BASELINE, oldTree } = require('./lib');
fs.writeFileSync(SP + 'money.v1535.js', execSync(`git -C "${ROOT}" show ${BASELINE}:money.js`));
const OLD = require(SP + 'money.v1535.js'); const NEW = require(ROOT + '/money.js');
(async () => {
  const { check, done } = reporter();
  let seed = 987654; const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
  const cats = ['Food', 'Fuel', 'Rent', 'Others'];
  const mkMonth = (decimals) => {
    const amt = () => decimals === 2 ? Math.round((rnd() * 500 + 0.01) * 100) / 100 : Math.round((rnd() * 500 + 0.01) * 1000) / 1000;
    const wallets = [{ id: 'w1', name: 'Trip' }, { id: 'w2', name: 'Fun', deleted: rnd() > 0.8 }];
    const d = { income: rnd() > 0.1 ? amt() * 20 : null, carryOver: rnd() > 0.7 ? amt() : 0, priority: [], secondChoice: [], walletData: { w1: { budget: 0, items: [] }, w2: { budget: 0, items: [] } } };
    for (let i = 0; i < rnd() * 6; i++) d.priority.push({ name: 'b', category: cats[(rnd() * 4) | 0], amount: amt(), paid: rnd() > 0.5 });
    for (let i = 0; i < rnd() * 8; i++) { const r = rnd(); d.secondChoice.push({ name: 's', category: cats[(rnd() * 4) | 0], amount: amt(), type: r > 0.4 ? 'take' : 'add', newMoney: r < 0.15 ? false : undefined, transfer: r > 0.38 && r < 0.4 ? true : undefined }); }
    for (const w of ['w1', 'w2']) { d.walletData[w].budget = rnd() > 0.5 ? amt() : 0; for (let i = 0; i < rnd() * 5; i++) d.walletData[w].items.push({ type: ['add', 'take', 'in', 'out'][(rnd() * 4) | 0], amount: amt(), category: 'x' }); }
    return { d, wallets };
  };
  const near = (a, b, e = 1e-6) => (Number.isNaN(a) && Number.isNaN(b)) || Math.abs(a - b) <= e;
  const compare = (decimals, n) => {
    let worst = 0, bad = 0, firstBad = '';
    for (let k = 0; k < n; k++) {
      const { d, wallets } = mkMonth(decimals);
      const pairs = [
        ['mainRemaining', OLD.mainRemainingOf(d, wallets), NEW.mainRemainingOf(d, wallets)],
        ['unpaid', OLD.unpaidPriorityOf(d), NEW.unpaidPriorityOf(d)],
        ['projected', OLD.projectedRemainingOf(d, wallets), NEW.projectedRemainingOf(d, wallets)],
        ['w1 balance', OLD.walletBalanceOf(d.walletData.w1), NEW.walletBalanceOf(d.walletData.w1)],
        ['w1 spent', OLD.walletSpentOf(d.walletData.w1), NEW.walletSpentOf(d.walletData.w1)],
        ['w1 allocated', OLD.walletAllocatedOf(d.walletData.w1), NEW.walletAllocatedOf(d.walletData.w1)],
        ['w1 used', OLD.walletUsedOf(d.walletData.w1), NEW.walletUsedOf(d.walletData.w1)],
        ['w1 taken', OLD.walletTakenOf(d.walletData.w1), NEW.walletTakenOf(d.walletData.w1)],
        ['w2 minBudget', OLD.minBudgetOf(d.walletData.w2), NEW.minBudgetOf(d.walletData.w2)],
      ];
      const to = OLD.monthTotalsOf(d, wallets), tn = NEW.monthTotalsOf(d, wallets);
      pairs.push(['spent', to.spent, tn.spent], ['inWallets', to.inWallets, tn.inWallets], ['excess', to.excess, tn.excess], ['income', to.totalIncome === null ? -1 : to.totalIncome, tn.totalIncome === null ? -1 : tn.totalIncome]);
      /* v1.57.4 (audit BUG-006) spreads refund spill-over across categories the
         same way whatever the entry order, so the per-category split may differ
         from v1.53.5 on purpose. What it adds up to must not. */
      const catSum = c => Object.values(c).reduce((a, v) => a + v, 0); pairs.push(['categories total', catSum(to.categories), catSum(tn.categories)]);
      const co = OLD.closingBalanceOf(d, wallets), cn = NEW.closingBalanceOf(d, wallets); pairs.push(['closing main', co.main, cn.main], ['closing total', co.total, cn.total]);
      for (const [name, a, b] of pairs) { const diff = Math.abs(a - b); worst = Math.max(worst, diff); if (!near(a, b, decimals === 2 ? 1e-6 : 0.0055 * 14)) { bad++; if (!firstBad) firstBad = `${name}: old ${a} new ${b}`; } }
      if (JSON.stringify(OLD.walletsCovering(d, wallets, 5).map(x => x.wallet.id)) !== JSON.stringify(NEW.walletsCovering(d, wallets, 5).map(x => x.wallet.id))) { bad++; firstBad = firstBad || 'walletsCovering order differs'; }
    }
    return { worst, bad, firstBad };
  };
  await check('same answers as v1.53.5 on 30,000 random months (2-decimal amounts)', async () => { const r = compare(2, 30000); return r.bad === 0 ? `0 differences; largest gap ${r.worst.toExponential(1)}` : `FAILED: ${r.bad} differences, e.g. ${r.firstBad}`; });
  await check('legacy 3-decimal amounts stay within rounding (<= half a cent per item)', async () => { const r = compare(3, 8000); return r.bad === 0 ? `largest gap ${r.worst.toFixed(4)}` : `FAILED: ${r.bad} outside tolerance, e.g. ${r.firstBad}`; });
  await check('books balance EXACTLY now (spent + wallets + main == income, zero drift)', async () => { let worst = 0; for (let k = 0; k < 20000; k++) { const { d, wallets } = mkMonth(2); ['w1', 'w2'].forEach(w => { d.walletData[w].items = d.walletData[w].items.filter(i => i.type === 'add' || i.type === 'take'); }); d.secondChoice = d.secondChoice.filter(i => !i.transfer); const t = NEW.monthTotalsOf(d, wallets); if (t.totalIncome === null) continue; const diff = Math.abs((Math.round(t.spent * 100) + Math.round(t.inWallets * 100) + Math.round(t.mainRemaining * 100)) - Math.round(t.totalIncome * 100)); worst = Math.max(worst, diff); } return worst === 0 ? 'drift is exactly 0 cents in 20,000 months' : 'FAILED: drift ' + worst; });
  await check('float-dust case: 1000 - 333.33 - 333.33 - 333.34 is exactly 0 (old: dust)', async () => { const d = { income: 1000, priority: [{ category: 'B', amount: 333.33, paid: true }, { category: 'B', amount: 333.33, paid: true }, { category: 'B', amount: 333.34, paid: true }], secondChoice: [], walletData: {} }; const o = OLD.mainRemainingOf(d, []), n = NEW.mainRemainingOf(d, []); return n === 0 && Object.is(n, 0) ? `new ${n}; old ${o}` : `FAILED: new ${n}`; });
  await check('classic 0.1 + 0.2 spending shows 0.3 exactly', async () => { const d = { income: 10, priority: [], secondChoice: [{ category: 'F', amount: 0.1, type: 'take' }, { category: 'F', amount: 0.2, type: 'take' }], walletData: {} }; const t = NEW.monthTotalsOf(d, []); return t.spent === 0.3 && t.categories.F === 0.3 && NEW.mainRemainingOf(d, []) === 9.7 ? 'spent 0.3, left 9.7' : 'FAILED: ' + JSON.stringify(t); });
  await check('bad data cannot poison totals with NaN', async () => { const d = { income: 100, priority: [{ category: 'B', amount: 'x', paid: true }], secondChoice: [{ category: 'F', amount: undefined, type: 'take' }, { category: 'F', amount: 5, type: 'take' }], walletData: { w: { budget: 'abc', items: [{ type: 'take', amount: null }] } } }; const t = NEW.monthTotalsOf(d, [{ id: 'w', name: 'W' }]); return [t.spent, t.inWallets, t.mainRemaining, t.totalIncome].every(Number.isFinite) ? `spent ${t.spent}, main ${t.mainRemaining}` : JSON.stringify(t); });
  await check('no negative zero anywhere', async () => { const d = { income: 5, priority: [], secondChoice: [{ category: 'F', amount: 5, type: 'take' }], walletData: {} }; return Object.is(NEW.mainRemainingOf(d, []), 0) && Object.is(NEW.monthTotalsOf(d, []).inWallets, 0); });
  await check('reimbursement still cancels its own category first, then the largest', async () => { const d = { income: 100, priority: [], secondChoice: [{ category: 'Food', amount: 30, type: 'take' }, { category: 'Fuel', amount: 50, type: 'take' }, { category: 'Food', amount: 40, type: 'add', newMoney: false }], walletData: {} }; const o = OLD.monthTotalsOf(d, []), n = NEW.monthTotalsOf(d, []); return JSON.stringify(o.categories) === JSON.stringify(n.categories) && o.excess === n.excess && n.categories.Food === undefined && n.categories.Fuel === 40 ? JSON.stringify(n.categories) + ' (Food fully cancelled, 10 taken from Fuel)' : 'FAILED: old ' + JSON.stringify(o) + ' new ' + JSON.stringify(n); });
  // in the real app
  const { server, base } = await serve(); const b = await chromium.launch();
  await check('in the app: pay 333.33 + 333.33 + 333.34 from 1000 -> Available is exactly RM 0.00', async () => {
    const seedData = baseMonth({ income: 1000, priority: [333.33, 333.33, 333.34].map((a, i) => ({ name: 'B' + i, category: 'Bills', amount: a, paid: false, date: new Date().toISOString() })), secondChoice: [] });
    const { ctx, p, errs } = await openApp(b, base, { seed: { [KEY.data]: seedData, [KEY.settings]: baseSettings() } });
    await p.click('.tab-btn[data-tab=bills]'); for (const box of await p.$$('#priority-list input[type=checkbox]')) { await box.click(); await p.waitForTimeout(250); }
    await p.click('.tab-btn[data-tab=home]'); const avail = (await p.textContent('#remaining-money')).replace(/\s+/g, ' ').trim(); const spent = (await p.textContent('#summary-spent')).trim(); const warn = await p.isVisible('#budget-warning');
    await ctx.close(); return /RM 0\.00$/.test(avail) && /1,000\.00/.test(spent) && !warn && !errs.length ? `${avail}, spent ${spent}` : `FAILED: ${avail} | ${spent} | warning=${warn} | ${errs}`;
  });
  await check('in the app: stored amounts are not rewritten by the new arithmetic', async () => {
    const seedData = baseMonth({ secondChoice: [{ name: 'Odd', category: 'Food / Drink', amount: 12.345, type: 'take', date: new Date().toISOString() }, { name: 'Dust', category: 'Food / Drink', amount: 0.1, type: 'take', date: new Date().toISOString() }] });
    const { ctx, p } = await openApp(b, base, { seed: { [KEY.data]: seedData, [KEY.settings]: baseSettings() } }); await p.click('.tab-btn[data-tab=spending]'); await p.waitForTimeout(300);
    const stored = await p.evaluate(() => JSON.parse(localStorage.getItem('monthly-money-tracker')).secondChoice.map(i => i.amount)); await ctx.close(); return JSON.stringify(stored) === '[12.345,0.1]' ? 'stored as typed: ' + stored : 'FAILED: ' + JSON.stringify(stored);
  });
  const f = done(); await b.close(); server.close(); process.exit(f ? 1 : 0);
})();
