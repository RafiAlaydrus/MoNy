/* In MoNy: the Home box that adds Available, what is left in wallets and what
   is saved in goals - the figure to check against a bank balance. The small
   "i" beside it explains it. Reading it never changes the records. */
const { chromium } = require('playwright');
const { serve, reporter, openApp, KEY, baseSettings, baseMonth } = require('./lib');

(async () => {
  const { server, base } = await serve(); const b = await chromium.launch(); const { check, done } = reporter();
  const iso = d => new Date(new Date().getFullYear(), new Date().getMonth(), d, 12).toISOString();
  const month = () => baseMonth({ walletData: { fun: { budget: 300, items: [{ name: 'Cinema', amount: 100, type: 'take', date: iso(3) }] } } });
  const settings = () => baseSettings({ schemaVersion: 3, wallets: [{ id: 'fun', name: 'Fun' }], goals: [{ id: 'g1', name: 'Trip', target: 1000, by: null, saved: 120, createdAt: iso(1) }] });
  const { ctx, p, errs } = await openApp(b, base, { seed: { [KEY.data]: month(), [KEY.settings]: settings() } });
  const box = () => p.evaluate(() => ({ label: document.querySelector('.summary-in-mony span').textContent, value: document.getElementById('summary-in-mony').textContent, avail: mainRemainingOf(data, allWallets()) }));

  await check('the box is called In MoNy and adds Available + wallets + goals', async () => {
    const r = await box();
    // Available 3000 - 800 rent - 18.50 lunch - 300 to Fun = 1881.50; Fun holds 200; the goal holds 120.
    return /In MoNy/.test(r.label) && r.avail === 1881.5 && r.value === 'RM 2,201.50' ? `${r.value} = 1,881.50 + 200.00 + 120.00` : 'FAILED: ' + JSON.stringify(r);
  });
  await check('In wallets is still shown in the Total Spent card', async () => {
    const t = await p.textContent('#chart-section').catch(() => ''); return /In wallets/.test(t) && /200\.00/.test(t) ? 'still there' : 'FAILED: ' + t.slice(0, 200);
  });
  await check('moving money into a goal or a wallet does not change In MoNy; spending does', async () => {
    await p.click('.goal-tile'); await p.waitForTimeout(400); await p.fill('#goal-amount', '50'); await p.click('#goal-add-money'); await p.waitForTimeout(1500);
    const afterGoal = (await box()).value;
    await p.click('#goal-close').catch(() => {}); await p.waitForTimeout(300);
    await p.click('.tab-btn[data-tab=spending]'); await p.waitForTimeout(200);
    await p.fill('#sc-name', 'Tea'); await p.locator('#sc-category + .category-picks .category-pick').first().click(); await p.fill('#sc-amount', '1.50'); await p.click('#take-money'); await p.waitForTimeout(300);
    await p.click('.tab-btn[data-tab=home]'); await p.waitForTimeout(300);
    const afterSpend = (await box()).value;
    return afterGoal === 'RM 2,201.50' && afterSpend === 'RM 2,200.00' ? 'goal move: same; RM 1.50 spent: RM 2,200.00' : 'FAILED: ' + JSON.stringify({ afterGoal, afterSpend });
  });
  await check('tapping the "i" explains it, and OK closes it', async () => {
    await p.click('#in-mony-info'); await p.waitForTimeout(400);
    const d = await p.evaluate(() => ({ open: !document.getElementById('app-dialog').classList.contains('hidden'), text: document.getElementById('app-dialog').textContent.replace(/\s+/g, ' ') }));
    await p.locator('#app-dialog button:visible').last().click(); await p.waitForTimeout(400);
    const closed = await p.evaluate(() => document.getElementById('app-dialog').classList.contains('hidden'));
    return d.open && /In MoNy/.test(d.text) && /match your bank balance/.test(d.text) && closed ? 'explained, then closed' : 'FAILED: ' + JSON.stringify({ d, closed });
  });
  await check('the "i" is small and sits right after the label', async () => {
    const r = await p.evaluate(() => { const i = document.getElementById('in-mony-info').getBoundingClientRect(), s = document.querySelector('.summary-in-mony span').getBoundingClientRect(); return { w: Math.round(i.width), h: Math.round(i.height), inside: i.top >= s.top - 4 && i.bottom <= s.bottom + 4 }; });
    return r.w <= 16 && r.h <= 16 && r.inside ? `${r.w}x${r.h}px beside the label` : 'FAILED: ' + JSON.stringify(r);
  });
  await check('no page errors', async () => errs.length ? 'FAILED: ' + errs[0] : 'none');
  await ctx.close();

  await check('opening the app leaves the records exactly as they were', async () => {
    const r = await openApp(b, base, { seed: { [KEY.data]: month(), [KEY.settings]: settings() } });
    const d = await r.p.evaluate(k => localStorage.getItem(k), KEY.data); await r.ctx.close();
    return d === JSON.stringify(month()) ? 'unchanged' : 'FAILED';
  });
  const f = done(); await b.close(); server.close(); process.exit(f ? 1 : 0);
})();
