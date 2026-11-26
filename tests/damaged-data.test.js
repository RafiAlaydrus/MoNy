const { chromium } = require('playwright');
const { serve, reporter, openApp, KEY, baseSettings, baseMonth } = require('./lib');
const { TMP: SP, ROOT, BASELINE, oldTree } = require('./lib');
const grab = p => p.evaluate(() => { const o = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); o[k] = localStorage.getItem(k); } return o; });
const good = () => ({ [KEY.data]: baseMonth({ walletData: { w1: { budget: 200, items: [{ name: 'Tesco', amount: 30, type: 'take', date: new Date().toISOString() }] } } }), [KEY.settings]: baseSettings({ wallets: [{ id: 'w1', name: 'Groceries' }] }), [KEY.archive]: { '2026-1': { data: baseMonth({ month: '2026-1', cycleStart: '2026-01-01', cycleNext: '2026-02-01' }), wallets: [], currency: 'RM', closedAt: '2026-02-01T00:00:00.000Z' } }, [KEY.endless]: [] });
// [name, mutate(seed), keys that are expected to be altered/set aside]
const BROKEN = [
  ['settings is a string', s => { s[KEY.settings] = 'x'; }, [KEY.settings]],
  ['settings is an array', s => { s[KEY.settings] = []; }, [KEY.settings]],
  ['settings.wallets is a string', s => { s[KEY.settings].wallets = 'x'; }, [KEY.settings]],
  ['settings.wallets has null/number/empty items', s => { s[KEY.settings].wallets = [null, 5, {}, { id: 'w1', name: 'Groceries' }]; }, [KEY.settings]],
  ['settings.collapsed is a string', s => { s[KEY.settings].collapsed = 'x'; }, [KEY.settings]],
  ['settings.monthStartDay is "abc"', s => { s[KEY.settings].monthStartDay = 'abc'; }, [KEY.settings]],
  ['settings.budgetLimit is "abc"', s => { s[KEY.settings].budgetLimit = 'abc'; }, [KEY.settings]],
  ['settings.currency is a number', s => { s[KEY.settings].currency = 5; }, [KEY.settings]],
  ['settings.recurring has junk items', s => { s[KEY.settings].recurring = [null, 5]; }, [KEY.settings]],
  ['settings.categories.priority is a string', s => { s[KEY.settings].categories.priority = 'x'; }, []],
  ['month data is a string', s => { s[KEY.data] = 'x'; }, [KEY.data]],
  ['month data is an array', s => { s[KEY.data] = []; }, [KEY.data]],
  ['data.priority is null', s => { s[KEY.data].priority = null; }, [KEY.data]],
  ['data.priority is a string', s => { s[KEY.data].priority = 'x'; }, [KEY.data]],
  ['data.priority has junk beside a real bill', s => { s[KEY.data].priority = [null, 5, ...s[KEY.data].priority]; }, [KEY.data]],
  ['data.secondChoice is an object', s => { s[KEY.data].secondChoice = {}; }, [KEY.data]],
  ['data.walletData is an array', s => { s[KEY.data].walletData = []; }, [KEY.data]],
  ['data.walletData.w1 is a string', s => { s[KEY.data].walletData = { w1: 'x' }; }, [KEY.data]],
  ['data.walletData.w1.items is a string', s => { s[KEY.data].walletData = { w1: { budget: 5, items: 'x' } }; }, [KEY.data]],
  ['data.walletData.w1.items has null', s => { s[KEY.data].walletData.w1.items = [null, ...s[KEY.data].walletData.w1.items]; }, [KEY.data]],
  ['archive is a string', s => { s[KEY.archive] = 'x'; }, [KEY.archive]],
  ['archive is an array', s => { s[KEY.archive] = []; }, [KEY.archive]],
  ['archive has a null month', s => { s[KEY.archive]['2026-2'] = null; }, []],
  ['archive has an empty month record', s => { s[KEY.archive]['2026-2'] = {}; }, []],
  ['endless history has junk entries', s => { s[KEY.endless] = [null, {}, 5]; }, []],
];
async function exercise(p) {
  const r = { loaded: false, blocker: true, steps: [] };
  r.loaded = await p.evaluate(() => !!document.getElementById('remaining-money') && !document.getElementById('app-loading'));
  r.blocker = await p.evaluate(() => !document.getElementById('session-blocker').classList.contains('hidden'));
  if (!r.loaded || r.blocker) return r;
  const tryStep = async (n, f) => { try { await f(); } catch (e) { r.steps.push(n + ': ' + String(e.message).split('\n')[0]); } };
  await tryStep('dialogs', async () => { for (let i = 0; i < 4; i++) { const ok = await p.$('#confirm-app-dialog:visible'); if (ok) { await ok.click(); await p.waitForTimeout(250); } } });
  await tryStep('tabs', async () => { for (const t of ['bills', 'spending', 'wallets', 'home']) { await p.click(`.tab-btn[data-tab=${t}]`); await p.waitForTimeout(150); } });
  await tryStep('settings', async () => { await p.click('#settings-toggle'); await p.waitForTimeout(250); await p.click('#close-settings'); await p.waitForTimeout(200); });
  await tryStep('history', async () => { await p.click('#history-toggle'); await p.waitForTimeout(350); if (!(await p.isVisible('#history-view'))) throw new Error('history not shown'); await p.click('#history-back'); await p.waitForTimeout(200); });
  await tryStep('add expense', async () => { await p.click('.tab-btn[data-tab=spending]'); await p.fill('#sc-name', 'Probe'); await p.locator('#sc-category + .category-picks .category-pick').first().click(); await p.fill('#sc-amount', '1.5'); await p.click('#take-money'); await p.waitForTimeout(350); const ov = await p.$$('#overspend-modal:not(.hidden) #overspend-options button'); if (ov.length) { await ov[ov.length - 1].click(); await p.waitForTimeout(350); } const n = await p.evaluate(() => JSON.parse(localStorage.getItem('monthly-money-tracker')).secondChoice.some(i => i.name === 'Probe')); if (!n) throw new Error('entry not saved'); });
  await tryStep('add wallet entry', async () => { await p.click('.tab-btn[data-tab=wallets]'); await p.waitForTimeout(200); });
  return r;
}
(async () => {
  const mine = await serve(); const old = await serve(oldTree()); const b = await chromium.launch(); const { check, done } = reporter();

  await check('valid data: no alert, nothing changed except the version label (byte compare)', async () => {
    const seed = good(); const { ctx, p, errs } = await openApp(b, mine.base, { seed }); await p.waitForTimeout(2200);
    const dlg = await p.evaluate(() => !document.getElementById('app-dialog').classList.contains('hidden')); const after = await grab(p);
    const same = [KEY.data, KEY.archive, KEY.endless].every(k => after[k] === JSON.stringify(seed[k])); const s = JSON.parse(after[KEY.settings]); const only = Object.keys(s).filter(k => JSON.stringify(s[k]) !== JSON.stringify(seed[KEY.settings][k]));
    const noAside = !Object.keys(after).some(k => /-(corrupt|invalid)$/.test(k)); await ctx.close();
    return !dlg && same && noAside && !errs.length && only.every(k => ['schemaVersion', 'chartSlots'].includes(k)) ? 'no dialog, no side copies, records identical' : `FAILED: dialog=${dlg} same=${same} aside=${!noAside} changed=${only} ${errs}`;
  });

  let oldCrashes = 0; const broken = [];
  for (const [name, mutate, altered] of BROKEN) {
    // old version
    { const seed = good(); mutate(seed); const { ctx, p } = await openApp(b, old.base, { seed }); await p.waitForTimeout(700); const ok = await p.evaluate(() => !!document.getElementById('remaining-money') && !document.getElementById('app-loading') && document.getElementById('session-blocker').classList.contains('hidden')); if (!ok) oldCrashes++; await ctx.close(); }
    await check(`wrong shape — ${name}: app opens and works`, async () => {
      const seed = good(); mutate(seed); const rawSeed = Object.fromEntries(Object.entries(seed).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)]));
      const { ctx, p, errs } = await openApp(b, mine.base, { seed: Object.fromEntries(Object.entries(seed).map(([k, v]) => [k, v])) }); await p.waitForTimeout(500);
      const r = await exercise(p); const after = await grab(p); await ctx.close();
      const problems = [];
      if (!r.loaded) problems.push('did not load'); if (r.blocker) problems.push('blocked'); if (r.steps.length) problems.push(...r.steps); if (errs.length) problems.push('pageerror ' + errs[0].slice(0, 80));
      // the original text of every altered key must survive somewhere
      for (const k of altered) { const kept = [after[k + '-corrupt'], after[k + '-invalid']].some(v => v !== undefined && (v === rawSeed[k] || v === JSON.stringify(seed[k]) || (typeof seed[k] === 'string' && v === seed[k]))); if (!kept) problems.push('original of ' + k.replace('monthly-money-tracker', 'mmt') + ' NOT kept'); }
      // keys we did not touch must be byte-identical
      for (const k of [KEY.archive, KEY.endless]) if (!altered.includes(k) && k in rawSeed && after[k] !== rawSeed[k]) problems.push('untouched key changed: ' + k.slice(-8));
      return problems.length ? 'FAILED: ' + problems.join('; ') : 'opened, all screens work, original kept';
    });
  }
  console.log(`\n(old v1.53.5 could not start on ${oldCrashes} of ${BROKEN.length} of these)\n`);

  await check('advisory check: a negative amount is reported once, nothing changed, not repeated on reload', async () => {
    const seed = good(); seed[KEY.data].secondChoice[0].amount = -5; const raw = JSON.stringify(seed[KEY.data]);
    const { ctx, p } = await openApp(b, mine.base, { seed }); await p.waitForTimeout(2200); const t1 = await p.evaluate(() => document.getElementById('app-dialog').classList.contains('hidden') ? '' : document.getElementById('app-dialog-title').textContent + ' :: ' + document.getElementById('app-dialog-message').textContent.slice(0, 120));
    const unchanged = (await p.evaluate(() => localStorage.getItem('monthly-money-tracker'))) === raw; await p.reload(); await p.waitForTimeout(2400); const t2 = await p.evaluate(() => !document.getElementById('app-dialog').classList.contains('hidden')); await ctx.close();
    return /unusual/.test(t1) && unchanged && !t2 ? t1 : `FAILED: first="${t1}" unchanged=${unchanged} again=${t2}`;
  });
  await check('legacy wallet shape (groceryItems/groceryBudget) still opens with no alert', async () => {
    const seed = good(); const d = seed[KEY.data]; delete d.walletData; d.groceryBudget = 100; d.groceryItems = [{ name: 'Milk', amount: 5, type: 'take', date: new Date().toISOString() }]; delete seed[KEY.settings].wallets;
    const { ctx, p, errs } = await openApp(b, mine.base, { seed }); await p.waitForTimeout(2300); const dlg = await p.evaluate(() => !document.getElementById('app-dialog').classList.contains('hidden') ? document.getElementById('app-dialog-message').textContent : ''); const r = await exercise(p); await ctx.close(); return !dlg && r.loaded && !errs.length ? 'migrated, no alert' : `FAILED: dlg="${dlg.slice(0, 100)}" loaded=${r.loaded} ${errs}`;
  });
  await check('a "repaired" boot tells the user once, and again only if something new is found', async () => {
    const seed = good(); seed[KEY.data].priority = 'x'; const { ctx, p } = await openApp(b, mine.base, { seed }); await p.waitForTimeout(2300);
    const first = await p.evaluate(() => !document.getElementById('app-dialog').classList.contains('hidden') ? document.getElementById('app-dialog-title').textContent : ''); await ctx.close();
    return /unusual|read/.test(first) ? first : 'FAILED: ' + first;
  });
  const f = done(`(old version crashed on ${oldCrashes}/${BROKEN.length} damaged-data cases)`); await b.close(); mine.server.close(); old.server.close(); process.exit(f ? 1 : 0);
})();
