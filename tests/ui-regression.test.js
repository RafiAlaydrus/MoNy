const { chromium } = require('playwright');
const { TMP: SP, ROOT, BASELINE, oldTree } = require('./lib');
const results = []; const errs = [];
let p;
async function step(name, fn) {
  const before = errs.length;
  try { await fn(); const e = errs.slice(before);
    results.push([e.length ? 'WARN' : 'PASS', name, e.join(' | ')]);
  } catch (e) { results.push(['FAIL', name, String(e.message).split('\n')[0].slice(0, 200)]); }
}
const assert = (c, m) => { if (!c) throw new Error('assert: ' + m); };
const S = async () => p.evaluate(() => JSON.parse(localStorage.getItem('monthly-money-tracker') || 'null'));
const SET = async () => p.evaluate(() => JSON.parse(localStorage.getItem('monthly-money-tracker-settings') || 'null'));
const tab = async t => { await closeModals(); try { await p.click(`.tab-btn[data-tab="${t}"]`); await p.waitForTimeout(250); }catch(e){ results.push(["FAIL","tab "+t,e.message.split("\n")[0]]); } };
const txt = async s => (await p.textContent(s)).replace(/\s+/g, ' ').trim();
const modalOpen = async () => p.evaluate(() => [...document.querySelectorAll('.modal:not(.hidden)')].map(m => m.id));
const closeModals = async () => { for (let i = 0; i < 4; i++) { await p.keyboard.press('Escape'); await p.waitForTimeout(100); } };

(async () => {
  const { server, base } = await require('./lib').serve(); const b = await chromium.launch();
  const ctx = await b.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 844 }, acceptDownloads: true });
  p = await ctx.newPage();
  p.on('pageerror', e => errs.push('PAGEERROR: ' + e.message));
  p.on('console', m => { if (m.type() === 'error') errs.push('CONSOLE: ' + m.text()); });
  p.on('dialog', d => d.accept()); p.setDefaultTimeout(4000);
  const origSel = p.selectOption.bind(p);
  p.selectOption = async (sel, val, ...r) => {
    if (/^#(pb|sc|recurring)-category$/.test(sel)) {
      await p.evaluate(s => { const g = document.querySelector(s).nextElementSibling; return !!g; }, sel);
      const chip = p.locator(`${sel} + .category-picks .category-pick[data-value="${val}"]`);
      if (await chip.count() && await chip.first().isVisible()) { await chip.first().click(); return; }
      await p.evaluate(([s, v]) => { const e = document.querySelector(s); e.value = v; e.dispatchEvent(new Event('change', { bubbles: true })); }, [sel, val]); return;
    }
    return origSel(sel, val, ...r);
  };
  await p.goto(base); await p.waitForTimeout(1200);

  await step('onboarding: skip', async () => { await p.click('#onboarding-skip'); await p.waitForTimeout(300); });
  await step('onboarding: replay tutorial and exit', async () => {
    await p.click('#settings-toggle'); await p.waitForTimeout(300);
    await p.click('#replay-tutorial-btn'); await p.waitForTimeout(600);
    for (let i = 0; i < 12; i++) { const n = await p.$('#tutorial-next:visible'); if (!n) break; await n.click().catch(()=>{}); await p.waitForTimeout(250); }
    const sk = await p.$('#tutorial-skip:visible'); if (sk) { await sk.click(); await p.waitForTimeout(250); }
    const ce = await p.$('#tutorial-confirm-exit:visible'); if (ce) { await ce.click(); await p.waitForTimeout(250); }
    const tc = await p.$('#tutorial-continue:visible'); if (tc) await tc.click();
    await closeModals();
  });
  await step('reload clean after tutorial', async () => { await p.reload(); await p.waitForTimeout(1000);
    const sk = await p.$('#onboarding-skip:visible'); if (sk) await sk.click(); });

  await step('set income 3000', async () => {
    const setup = await p.$('#setup-income-btn:visible'); if (setup) await setup.click(); else await p.click('#income-card');
    await p.fill('#total-income-input', '3000'); await p.press('#total-income-input', 'Enter'); await p.waitForTimeout(500);
    const s = await S(); assert(s && s.income === 3000, 'income stored ' + JSON.stringify(s && s.income));
    assert((await txt('#remaining-money')).includes('3,000'), 'available shows 3,000: ' + await txt('#remaining-money'));
  });
  await step('edit income to 3200 then back to 3000', async () => {
    await p.click('#income-card'); await p.fill('#total-income-input', '3200'); await p.press('#total-income-input', 'Enter'); await p.waitForTimeout(400);
    assert((await S()).income === 3200, 'income 3200');
    await p.click('#income-card'); await p.fill('#total-income-input', '3000'); await p.press('#total-income-input', 'Enter'); await p.waitForTimeout(400);
    assert((await S()).income === 3000, 'income back to 3000');
  });
  await step('income validation: negative / empty / text rejected', async () => {
    await p.click('#income-card'); await p.fill('#total-income-input', '-50'); await p.press('#total-income-input', 'Enter'); await p.waitForTimeout(300);
    assert((await S()).income === 3000, 'negative income rejected, got ' + (await S()).income);
    await p.click('#income-card'); await p.fill('#total-income-input', ''); await p.press('#total-income-input', 'Enter'); await p.waitForTimeout(300);
    assert((await S()).income === 3000, 'empty income kept');
    await p.click('#income-card'); await p.fill('#total-income-input', '0'); await p.press('#total-income-input', 'Enter'); await p.waitForTimeout(300);
    results.push(['INFO', 'income=0 accepted -> ' + (await S()).income, '']);
    await p.click('#income-card').catch(() => {}); await p.fill('#total-income-input', '3000').catch(() => {}); await p.press('#total-income-input', 'Enter').catch(() => {}); await p.waitForTimeout(300);
    await closeModals(); await p.keyboard.press('Escape');
  });

  // categories
  await step('settings: add category', async () => {
    await p.click('#settings-toggle'); await p.waitForTimeout(300);
    await p.click('#open-category-panel-btn'); await p.waitForTimeout(300);
    await p.click('#add-cat-priority-btn'); await p.waitForTimeout(200);
    await p.fill('#add-category-name', 'Utilities'); await p.click('#confirm-add-category'); await p.waitForTimeout(400);
    const st = await SET(); assert(JSON.stringify(st).includes('Utilities'), 'category saved: ' + JSON.stringify(st.categories).slice(0, 200));
  });
  await step('settings: duplicate category rejected', async () => {
    await p.click('#add-cat-priority-btn'); await p.waitForTimeout(200);
    await p.fill('#add-category-name', 'Utilities'); await p.click('#confirm-add-category'); await p.waitForTimeout(300);
    const st = JSON.stringify((await SET()).categories); const n = (st.match(/Utilities/g) || []).length;
    assert(n === 1, 'Utilities appears ' + n + ' times');
    const cancel = await p.$('#cancel-add-category:visible'); if (cancel) await cancel.click();
    await p.click('#close-category-panel'); await p.waitForTimeout(200);
  });
  await step('settings: toggles (chart, carry-over, theme, currency, sort, budget)', async () => {
    for (const th of ['dark', 'light']) { const o = await p.$$eval('#theme-select option', os => os.map(o => o.value)); if (o.includes(th)) await p.selectOption('#theme-select', th); }
    const cur = await p.$$eval('#currency-select option', os => os.map(o => o.value));
    for (const c of cur.slice(0, 4)) { await p.selectOption('#currency-select', c); await p.waitForTimeout(100); }
    await p.selectOption('#currency-select', cur[0]);
    await p.click('#chart-toggle').catch(() => {}); await p.waitForTimeout(200);
    const so = await p.$$eval('#sort-select option', os => os.map(o => o.value));
    for (const s of so) await p.selectOption('#sort-select', s);
    await p.click('#carry-over-toggle').catch(() => {}); await p.waitForTimeout(200);
    if (await p.isVisible('#budget-limit-input')) { await p.fill('#budget-limit-input', '2500'); await p.press('#budget-limit-input', 'Enter'); }
    await p.waitForTimeout(300);
  });
  await step('settings: add wallet "Trip" and "Fun"', async () => {
    for (const n of ['Trip', 'Fun']) {
      await p.click('#add-wallet-btn'); await p.waitForTimeout(200);
      await p.fill('#add-wallet-name', n); await p.click('#confirm-add-wallet'); await p.waitForTimeout(400);
    }
    assert(JSON.stringify(await SET()).includes('Trip') && JSON.stringify(await SET()).includes('Fun'), 'wallets saved');
  });
  await step('settings: duplicate wallet name rejected', async () => {
    await p.click('#add-wallet-btn'); await p.fill('#add-wallet-name', 'trip'); await p.click('#confirm-add-wallet'); await p.waitForTimeout(300);
    const n = (JSON.stringify((await SET())).match(/"Trip"/gi) || []).length; assert(n <= 2, 'dup count ' + n);
    const c = await p.$('#cancel-add-wallet:visible'); if (c) await c.click();
  });
  await step('settings: recurring bill / expense / income', async () => {
    await p.click('#open-recurring-panel-btn'); await p.waitForTimeout(300);
    for (const [t, nm, a] of [['bill', 'Netflix', '55'], ['expense', 'Coffee', '10'], ['income', 'Side', '100']]) {
      await p.selectOption('#recurring-type', t);
      await p.fill('#recurring-name', nm); await p.fill('#recurring-amount', a);
      const cats = await p.$$eval('#recurring-category option', os => os.map(o => o.value).filter(Boolean));
      if (cats.length) await p.selectOption('#recurring-category', cats[0]);
      if (t === 'bill') await p.fill('#recurring-due', '5').catch(() => {});
      await p.click('#add-recurring'); await p.waitForTimeout(300);
    }
    const st = JSON.stringify(await SET()); assert(['Netflix', 'Coffee', 'Side'].every(x => st.includes(x)), 'recurring saved');
    await p.click('#close-recurring'); await p.waitForTimeout(200);
  });
  await step('settings: close', async () => { await p.click('#close-settings'); await p.waitForTimeout(300); });

  // bills
  await tab('bills');
  await step('bills: add Rent 800 (due 28th)', async () => {
    await p.fill('#pb-name', 'Rent');
    const cats = await p.$$eval('#pb-category option', os => os.map(o => o.value).filter(Boolean)); assert(cats.length, 'bill categories exist');
    await p.selectOption('#pb-category', cats[0]); await p.fill('#pb-amount', '800');
    await p.fill('#pb-due', '2030-01-28'); await p.click('#add-priority'); await p.waitForTimeout(400);
    const s = await S(); assert(s.priority.some(x => x.name === 'Rent' && x.amount === 800), 'Rent stored: ' + JSON.stringify(s.priority));
  });
  await step('bills: validation (empty name / zero / negative / no category)', async () => {
    const n0 = (await S()).priority.length;
    await p.fill('#pb-name', ''); await p.fill('#pb-amount', '10'); await p.click('#add-priority'); await p.waitForTimeout(200);
    await p.fill('#pb-name', 'X'); await p.fill('#pb-amount', '0'); await p.click('#add-priority'); await p.waitForTimeout(200);
    await p.fill('#pb-amount', '-5'); await p.click('#add-priority'); await p.waitForTimeout(200);
    await p.fill('#pb-amount', 'abc').catch(() => {}); await p.click('#add-priority'); await p.waitForTimeout(200);
    await closeModals();
    assert((await S()).priority.length === n0, 'invalid bills were added: ' + ((await S()).priority.length - n0));
  });
  await step('bills: add Internet 120', async () => {
    await p.fill('#pb-name', 'Internet'); const cats = await p.$$eval('#pb-category option', os => os.map(o => o.value).filter(Boolean));
    await p.selectOption('#pb-category', cats[cats.length - 1]); await p.fill('#pb-amount', '120'); await p.click('#add-priority'); await p.waitForTimeout(400);
    assert((await S()).priority.length === 2 + 0 || (await S()).priority.length >= 2, 'two bills');
  });
  await step('bills: pay Rent (tick) -> available drops 800', async () => {
    const box = await p.$('#priority-list li input[type=checkbox], #priority-list li [role=checkbox], #priority-list li .check');
    assert(box, 'checkbox found'); await box.click(); await p.waitForTimeout(400);
    const s = await S(); assert(s.priority.some(b => b.paid), 'a bill is paid');
    const paid = s.priority.find(b => b.paid).amount;
    assert((await txt('#remaining-money')).includes(((3000 - paid)).toLocaleString('en-US')), 'available after pay: ' + await txt('#remaining-money') + ' paid ' + paid);
  });
  await step('bills: untick restores', async () => {
    const box = await p.$('#priority-list li input[type=checkbox]:checked'); if (box) { await box.click(); await p.waitForTimeout(300); }
    assert(!(await S()).priority.some(b => b.paid) , 'unpaid again');
  });
  await step('bills: edit a bill', async () => {
    const li = await p.$('#priority-list li'); await li.click(); await p.waitForTimeout(300);
    const cancel = await p.$('#cancel-priority-edit:visible');
    if (cancel) { await p.fill('#pb-amount', '850'); await p.click('#add-priority'); await p.waitForTimeout(300); }
    const s = await S(); assert(s.priority.some(b => b.amount === 850) || !cancel, 'bill edited to 850: ' + JSON.stringify(s.priority.map(b => b.amount)));
  });
  await step('bills: finish setup (lock) and unlock', async () => {
    await p.click('#save-priority'); await p.waitForTimeout(300); await p.click('#confirm-priority'); await p.waitForTimeout(400);
    assert(await p.isVisible('#priority-lock-badge'), 'lock badge shown');
    await p.click('#priority-lock-badge'); await p.waitForTimeout(400); await closeModals();
    const c = await p.$('#confirm-app-dialog:visible'); if (c) await c.click(); await p.waitForTimeout(300);
  });
  await step('bills: delete a bill (undo restores)', async () => {
    const n0 = (await S()).priority.length;
    const del = await p.$('#priority-list li .delete-btn, #priority-list li button[aria-label*="elete"], #priority-list li .row-delete');
    if (!del) { results.push(['INFO', 'bills: no delete button (swipe-only)', '']); return; }
    await del.click(); await p.waitForTimeout(400); const c = await p.$('#confirm-app-dialog:visible'); if (c) await c.click(); await p.waitForTimeout(300);
    assert((await S()).priority.length === n0 - 1, 'deleted');
    await p.click('#undo-btn'); await p.waitForTimeout(300); assert((await S()).priority.length === n0, 'undo restored');
  });

  // spending
  await tab('spending');
  const cats = async () => p.$$eval('#sc-category option', os => os.map(o => o.value).filter(Boolean));
  await step('spending: expense 50 Lunch', async () => {
    await p.fill('#sc-name', 'Lunch'); await p.selectOption('#sc-category', (await cats())[0]); await p.fill('#sc-amount', '50');
    await p.click('#take-money'); await p.waitForTimeout(400);
    assert((await S()).secondChoice.some(i => i.name === 'Lunch' && i.type === 'take' && i.amount === 50), 'Lunch stored');
  });
  await step('spending: money in 200 (new money)', async () => {
    await p.fill('#sc-name', 'Bonus'); await p.selectOption('#sc-category', (await cats())[0]); await p.fill('#sc-amount', '200');
    await p.click('#add-money'); await p.waitForTimeout(300);
    await p.click('#source-new'); await p.waitForTimeout(400);
    const s = await S(); assert(s.secondChoice.some(i => i.name === 'Bonus' && i.type === 'add'), 'Bonus stored');
  });
  await step('spending: money back in 30 (not income)', async () => {
    await p.fill('#sc-name', 'Refund'); await p.selectOption('#sc-category', (await cats())[0]); await p.fill('#sc-amount', '30');
    await p.click('#add-money'); await p.waitForTimeout(300); await p.click('#source-back'); await p.waitForTimeout(400);
    assert((await S()).secondChoice.some(i => i.name === 'Refund'), 'Refund stored');
  });
  await step('spending: validation rejects bad input', async () => {
    const n0 = (await S()).secondChoice.length;
    for (const [nm, am] of [['', '5'], ['Z', '0'], ['Z', '-5'], ['Z', '']]) {
      await p.fill('#sc-name', nm); await p.fill('#sc-amount', am); await p.click('#take-money'); await p.waitForTimeout(200); await closeModals();
    }
    assert((await S()).secondChoice.length === n0, 'bad entries added: ' + ((await S()).secondChoice.length - n0));
  });
  await step('spending: huge overspend triggers overspend prompt, not silent', async () => {
    const before = (await S()).secondChoice.length;
    await p.fill('#sc-name', 'Yacht'); await p.selectOption('#sc-category', (await cats())[0]); await p.fill('#sc-amount', '999999');
    await p.click('#take-money'); await p.waitForTimeout(400);
    const open = await modalOpen(); const added = (await S()).secondChoice.length > before;
    results.push(['INFO', 'overspend 999999 -> modal ' + JSON.stringify(open) + ', added=' + added, '']);
    const c = await p.$('#cancel-overspend:visible'); if (c) await c.click(); await closeModals();
  });
  await step('spending: precision (0.1+0.2 style amounts)', async () => {
    for (const a of ['0.10', '0.20']) { await p.fill('#sc-name', 'Dust' + a); await p.selectOption('#sc-category', (await cats())[0]); await p.fill('#sc-amount', a); await p.click('#take-money'); await p.waitForTimeout(250); }
    const t = await txt('#summary-spent'); results.push(['INFO', 'spent display after dust: ' + t, '']);
  });
  await step('spending: edit entry', async () => {
    const row = await p.$('table.day-list tbody tr:not(.day-heading)'); if (!row) throw new Error('no rows');
    await row.click(); await p.waitForTimeout(300);
    if (await p.isVisible('#cancel-sc-edit')) { await p.click('#cancel-sc-edit'); }
  });
  await step('spending: delete + undo', async () => {
    const n0 = (await S()).secondChoice.length;
    const del = await p.$('table.day-list tbody tr .delete-btn, table.day-list tbody tr button[aria-label*="elete"]');
    if (!del) { results.push(['INFO', 'spending: no delete button found (swipe)', '']); return; }
    await del.click(); await p.waitForTimeout(300); const c = await p.$('#confirm-app-dialog:visible'); if (c) await c.click(); await p.waitForTimeout(300);
    assert((await S()).secondChoice.length === n0 - 1, 'deleted');
    await p.click('#undo-btn'); await p.waitForTimeout(300); assert((await S()).secondChoice.length === n0, 'undo');
  });

  // wallets
  await tab('wallets');
  const W = async (name) => p.$(`.wallet-section[data-wallet-id] >> xpath=self::*[.//h3[text()="${name}"]]`);
  await step('wallets: both wallets render', async () => { assert((await p.$$('.wallet-section')).length >= 2, 'wallet sections ' + (await p.$$('.wallet-section')).length); });
  await step('wallets: set Trip budget 500', async () => {
    const sec = (await p.$$('.wallet-section'))[0];
    await (await sec.$('[data-role=card]')).click(); const inp = await sec.$('[data-role=budget-input]'); await inp.fill('500'); await inp.press('Enter'); await p.waitForTimeout(400);
    const s = await S(); assert(Object.values(s.walletData).some(w => w.budget === 500), 'budget 500 stored');
  });
  await step('wallets: budget above available rejected', async () => {
    const sec = (await p.$$('.wallet-section'))[1];
    await (await sec.$('[data-role=card]')).click(); const inp = await sec.$('[data-role=budget-input]'); await inp.fill('99999'); await inp.press('Enter'); await p.waitForTimeout(300);
    assert(!Object.values((await S()).walletData).some(w => w.budget === 99999), 'over-budget rejected');
    await inp.fill('').catch(() => {}); await p.keyboard.press('Escape');
  });
  await step('wallets: take 100 from Trip', async () => {
    const sec = (await p.$$('.wallet-section'))[0];
    await (await sec.$('[data-role=item-name]')).fill('Hotel'); await (await sec.$('[data-role=item-amount]')).fill('100'); await (await sec.$('[data-role=take-btn]')).click(); await p.waitForTimeout(400);
    const w = Object.values((await S()).walletData).find(w => w.budget === 500); assert(w.items.some(i => i.type === 'take' && i.amount === 100), 'take stored');
  });
  await step('wallets: add 50 to Trip from main', async () => {
    const sec = (await p.$$('.wallet-section'))[0];
    await (await sec.$('[data-role=item-name]')).fill('Topup'); await (await sec.$('[data-role=item-amount]')).fill('50'); await (await sec.$('[data-role=add-btn]')).click(); await p.waitForTimeout(400);
    const w = Object.values((await S()).walletData).find(w => w.budget === 500); assert(w.items.some(i => i.type === 'add' && i.amount === 50), 'add stored');
  });
  await step('wallets: take more than balance prompts', async () => {
    const sec = (await p.$$('.wallet-section'))[0];
    await (await sec.$('[data-role=item-name]')).fill('Big'); await (await sec.$('[data-role=item-amount]')).fill('5000'); await (await sec.$('[data-role=take-btn]')).click(); await p.waitForTimeout(400);
    const open = await modalOpen(); results.push(['INFO', 'wallet overdraw -> modals ' + JSON.stringify(open), '']);
    const c = await p.$('#cancel-overspend:visible'); if (c) await c.click(); await closeModals();
    const w = Object.values((await S()).walletData).find(w => w.budget === 500); assert(!w.items.some(i => i.name === 'Big'), 'overdraw silently accepted!');
  });
  await step('wallets: transfer 100 Trip -> Fun', async () => {
    const sec = (await p.$$('.wallet-section'))[0];
    await (await sec.$('[data-role=item-amount]')).fill('100'); await (await sec.$('[data-role=transfer-btn]')).click(); await p.waitForTimeout(400);
    const dests = await p.$$('#transfer-destinations button'); assert(dests.length >= 2, 'main + wallet destinations: ' + dests.length); await dests[1].click(); await p.waitForTimeout(500);
    const s = await S(); const all = Object.values(s.walletData).flatMap(w => w.items);
    assert(all.some(i => i.type === 'out') && all.some(i => i.type === 'in'), 'out+in pair: ' + JSON.stringify(all.map(i => i.type)));
  });
  await step('invariant: spent + wallets + main == income (live app)', async () => {
    const ok = await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('monthly-money-tracker')); const st = JSON.parse(localStorage.getItem('monthly-money-tracker-settings')); return typeof reconciles === 'function' ? reconciles(s, st.wallets || []) : null; });
    results.push(['INFO', 'reconciles() live = ' + ok, '']); assert(ok !== false, 'books do not reconcile');
  });
  await step('wallets: delete wallet (balance returns)', async () => {
    await p.click('#settings-toggle'); await p.waitForTimeout(300);
    const del = await p.$('#wallets-settings-list .wallet-setting-row button'); assert(del, 'wallet delete btn');
    const btns = await p.$$('#wallets-settings-list .wallet-setting-row button'); await btns[btns.length - 1].click(); await p.waitForTimeout(300);
    const c = await p.$('#confirm-delete-wallet:visible'); if (c) { await c.click(); await p.waitForTimeout(400); }
    await closeModals();
  });

  // home / views
  await tab('home');
  await step('home: due soon, recent activity, rail render', async () => { assert((await txt('#remaining-money')).length > 2, 'available text'); });
  await step('activity finder: search, filters, clear', async () => {
    await p.click('#activity-toggle'); await p.waitForTimeout(300);
    await p.fill('#activity-query', 'lunch'); await p.waitForTimeout(300);
    assert((await txt('#activity-results')).toLowerCase().includes('lunch'), 'finds Lunch');
    await p.fill('#activity-query', 'zzzznomatch'); await p.waitForTimeout(300);
    for (const sel of ['#activity-type', '#activity-source', '#activity-category']) { const o = await p.$$eval(sel + ' option', os => os.map(o => o.value)); for (const v of o) await p.selectOption(sel, v); }
    await p.click('#activity-clear').catch(() => {}); await p.click('#activity-close'); await p.waitForTimeout(200);
  });
  await step('home: view-all buttons', async () => {
    for (const id of ['#recent-view-all', '#due-soon-view-all']) { if (await p.isVisible(id)) { await p.click(id); await p.waitForTimeout(300); await closeModals(); const c = await p.$('#activity-close:visible'); if (c) await c.click(); } }
  });
  await step('home: chart toggle shows breakdown', async () => {
    await p.click('#settings-toggle'); await p.waitForTimeout(250);
    if (!(await p.isVisible('#chart-section'))) await p.click('#chart-toggle');
    await p.click('#close-settings'); await p.waitForTimeout(500);
    results.push(['INFO', 'chart visible=' + await p.isVisible('#chart-section'), '']);
  });

  // export / import / backups
  let exported;
  await step('export: downloads valid JSON containing data', async () => {
    await p.click('#settings-toggle'); await p.waitForTimeout(250);
    const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 5000 }), p.click('#export-data-btn')]);
    exported = SP + 'export.json'; await dl.saveAs(exported);
    const j = JSON.parse(require('fs').readFileSync(exported, 'utf8')); assert(j && typeof j === 'object', 'json'); assert(JSON.stringify(j).includes('Lunch'), 'contains Lunch');
  });
  await step('import: reject garbage file', async () => {
    require('fs').writeFileSync(SP + 'bad.json', '{"nope":true'); await p.setInputFiles('#import-file', SP + 'bad.json'); await p.waitForTimeout(500);
    const open = await modalOpen(); const dis = await p.isDisabled('#confirm-import').catch(() => null); results.push(['INFO', 'garbage import -> modals ' + JSON.stringify(open) + ' confirmDisabled=' + dis, '']);
    const err = await p.isVisible('#import-error'); const c = await p.$('#cancel-import:visible'); if (c) await c.click();
    assert(err || dis || !open.includes('import-modal'), 'garbage import not flagged');
  });
  await step('import: reject valid JSON with wrong shape / negative amount', async () => {
    const j = JSON.parse(require('fs').readFileSync(exported, 'utf8')); const txt0 = JSON.stringify(j).replace(/"amount":50\b/, '"amount":-50');
    require('fs').writeFileSync(SP + 'neg.json', txt0); await p.setInputFiles('#import-file', SP + 'neg.json'); await p.waitForTimeout(500);
    const err = await p.isVisible('#import-error'); const dis = await p.isDisabled('#confirm-import').catch(() => null);
    results.push(['INFO', 'negative-amount import flagged: error=' + err + ' disabled=' + dis, '']);
    const c = await p.$('#cancel-import:visible'); if (c) await c.click(); assert(err || dis, 'negative amount import accepted');
  });
  await step('reset month, then import export restores data', async () => {
    await p.click('#reset-month-btn'); await p.waitForTimeout(300); await p.click('#confirm-reset'); await p.waitForTimeout(600);
    const after = await S(); assert(!after || !after.secondChoice || after.secondChoice.length === 0, 'reset cleared spending');
    await p.click('#settings-toggle').catch(() => {}); await p.waitForTimeout(300);
    await p.setInputFiles('#import-file', exported); await p.waitForTimeout(500); await p.click('#confirm-import'); await p.waitForTimeout(800);
    const back = await S(); assert(back && JSON.stringify(back).includes('Lunch'), 'imported data restored');
  });
  await step('restore browser recovery backup button', async () => {
    await p.reload(); await p.waitForTimeout(800); await p.click('#settings-toggle'); await p.waitForTimeout(250);
    const dis = await p.isDisabled('#restore-backup-btn'); if (!dis) { await p.click('#restore-backup-btn'); await p.waitForTimeout(400); const c = await p.$('#cancel-restore-backup:visible'); if (c) await c.click(); }
    results.push(['INFO', 'restore button disabled=' + dis, '']); await closeModals();
  });
  await step('persistence: reload keeps data', async () => {
    await p.reload(); await p.waitForTimeout(800); assert(JSON.stringify(await S()).includes('Lunch'), 'data persisted');
  });

  // history & rollover
  await step('history: open / back', async () => {
    await p.click('#history-toggle'); await p.waitForTimeout(400); assert(await p.isVisible('#history-view'), 'history visible');
    await p.click('#history-back'); await p.waitForTimeout(300);
  });
  await step('rollover: simulate month change -> archives and starts new', async () => {
    await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('monthly-money-tracker')); s.month = '2020-1'; s.cycleStart = '2020-01-01'; s.cycleNext = '2020-02-01'; localStorage.setItem('monthly-money-tracker', JSON.stringify(s)); });
    await p.reload(); await p.waitForTimeout(1200);
    const sk = await p.$('#onboarding-skip:visible'); if (sk) await sk.click();
    const arch = await p.evaluate(() => JSON.parse(localStorage.getItem('monthly-money-tracker-archive') || '{}'));
    const s = await S(); assert(Object.keys(arch).length >= 1, 'archived ' + Object.keys(arch)); assert(s.month !== '2020-1', 'new month started ' + s.month);
    results.push(['INFO', 'after rollover: month=' + s.month + ' carryOver=' + s.carryOver + ' archive keys=' + Object.keys(arch), '']);
  });
  await step('history: archived month shows, delete archived month', async () => {
    await p.click('#history-toggle'); await p.waitForTimeout(400);
    const rows = await p.$$('#history-list > *'); assert(rows.length >= 1, 'history rows ' + rows.length);
    await rows[0].click().catch(() => {}); await p.waitForTimeout(300);
    if (await p.isVisible('#delete-archive-btn')) { await p.click('#delete-archive-btn'); await p.waitForTimeout(300); const c = await p.$('#confirm-archive-delete:visible'); if (c) await c.click(); await p.waitForTimeout(400); }
    await p.click('#history-back').catch(() => {});
  });
  await step('cycle mode: endless switch', async () => {
    await p.click('#settings-toggle'); await p.waitForTimeout(250);
    await p.selectOption('#tracking-mode-select', 'endless'); await p.waitForTimeout(300);
    const c = await p.$('#confirm-cycle-mode:visible'); if (c) { await c.click(); await p.waitForTimeout(500); }
    results.push(['INFO', 'cycle toggle -> endless=' + (await S()).endless, '']);
    await closeModals();
  });
  await step('month start day change', async () => {
    const ms = await p.$('#month-start-select:visible'); if (!ms) { results.push(['INFO', 'month-start-select hidden (endless)', '']); return; }
    for (const v of ['1', '15', '28', '31']) { await ms.selectOption(v).catch(() => {}); await p.waitForTimeout(200); const c = await p.$('#confirm-app-dialog:visible'); if (c) await c.click(); }
  });
  await step('stress: corrupt storage -> app still boots', async () => {
    await p.evaluate(() => localStorage.setItem('monthly-money-tracker', '{corrupt'));
    await p.reload(); await p.waitForTimeout(1000);
    results.push(['INFO', 'boot after corrupt: tabs usable=' + await p.isVisible('.tab-bar'), '']);
    const corrupt = await p.evaluate(() => localStorage.getItem('monthly-money-tracker-corrupt') !== null);
    results.push(['INFO', 'corrupt copy preserved=' + corrupt, '']);
    /* The app reports the corrupt record it set aside with console.error -
       on purpose, so a support screenshot of the console shows it. That
       error is caused by this test, so it is listed here rather than counted
       as a page error. */
    const expected = /Corrupt storage in monthly-money-tracker - set aside/;
    for (let i = errs.length - 1; i >= 0; i--) if (expected.test(errs[i])) {
      results.push(['INFO', 'expected (caused by this test): ' + errs[i].split('\n')[0].slice(0, 160), '']);
      errs.splice(i, 1);
    }
  });
  await step('stress: second tab (session lock)', async () => {
    const p2 = await ctx.newPage(); await p2.goto(base); await p2.waitForTimeout(800);
    results.push(['INFO', 'second tab shows lock/reload banner=' + await p2.isVisible('#session-reload').catch(() => false), '']); await p2.close();
  });
  await step('viewports: desktop and small phone have no horizontal overflow', async () => {
    for (const [w, h] of [[320, 568], [768, 1024], [1280, 800]]) { await p.setViewportSize({ width: w, height: h }); await p.waitForTimeout(250);
      const o = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); assert(o <= 1, `overflow ${o}px at ${w}`); }
  });
  await p.screenshot({ path: SP + 'final.png' });

  for (const r of results) console.log(r[0].padEnd(5), r[1], r[2] ? '\n      ' + r[2] : '');
  const f = results.filter(r => r[0] === 'FAIL').length, w = results.filter(r => r[0] === 'WARN').length;
  console.log(`\nTOTAL ${results.filter(r => r[0] === 'PASS').length} pass, ${w} warn, ${f} fail; page errors: ${errs.length}`);
  const uniq = [...new Set(errs)]; uniq.slice(0, 15).forEach(e => console.log('ERR', e.slice(0, 220)));
  await b.close();
  server.close(); process.exit(f ? 1 : 0);
})();
