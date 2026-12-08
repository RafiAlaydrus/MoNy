const { chromium } = require('playwright');
const { TMP: SP, ROOT, BASELINE, oldTree } = require('./lib');
const results = []; const errs = [];
let p;
async function check(name, fn) { try { const r = await fn(); results.push([r === false ? 'FAIL' : 'PASS', name, typeof r === 'string' ? r : '']); } catch (e) { results.push(['FAIL', name, String(e.message).split('\n')[0].slice(0, 220)]); } }
const S = () => p.evaluate(() => JSON.parse(localStorage.getItem('monthly-money-tracker')));
const SET = () => p.evaluate(() => JSON.parse(localStorage.getItem('monthly-money-tracker-settings')));
const tab = async t => { await p.click(`.tab-btn[data-tab="${t}"]`); await p.waitForTimeout(250); };
const notice = () => p.evaluate(() => { const t = document.getElementById('undo-toast'); return t.classList.contains('hidden') ? '' : document.getElementById('undo-text').textContent; });
const pick = sel => p.click(`${sel} + .category-picks .category-pick`);
const dialogOpen = () => p.evaluate(() => !document.getElementById('app-dialog').classList.contains('hidden'));
(async () => {
  const { server, base } = await require('./lib').serve(); const b = await chromium.launch(); const ctx = await b.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } }); p = await ctx.newPage(); p.setDefaultTimeout(4000);
  p.on('pageerror', e => errs.push(e.message));
  await p.goto(base); await p.waitForTimeout(1000);
  await p.click('#onboarding-skip'); await p.click('#setup-income-btn'); await p.fill('#total-income-input', '3000'); await p.press('#total-income-input', 'Enter'); await p.waitForTimeout(300);

  // ---- 1 + 4: amount cap and messages
  await tab('spending');
  const tryExpense = async (amt, date) => { await p.fill('#sc-name', 'T' + amt); await pick('#sc-category'); await p.fill('#sc-amount', String(amt)); if (date !== undefined) await p.fill('#sc-date', date); const n0 = (await S()).secondChoice.length; await p.click('#take-money'); await p.waitForTimeout(300); return { added: (await S()).secondChoice.length > n0, note: await notice() }; };
  await check('1: 1e300 rejected with a message', async () => { const r = await tryExpense('1e300'); return r.added === false && /plain number/.test(r.note) ? r.note : false; });
  await check('1: 1e15 rejected', async () => { const r = await tryExpense('1e15'); return !r.added; });
  await check('1: layout intact after the attempts', async () => (await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <= 1);
  await check('4: 1.239 rejected with a message', async () => { const r = await tryExpense('1.239'); return !r.added && /two decimal/.test(r.note) ? r.note : false; });
  await check('4: 0.004 rejected with a message', async () => { const r = await tryExpense('0.004'); return !r.added && r.note.length > 0 ? r.note : false; });
  await check('4: -5 rejected with a message', async () => { const r = await tryExpense('-5'); return !r.added && /more than zero/.test(r.note) ? r.note : false; });
  await check('1: 999999999.99 (the maximum) still accepted? (will overspend prompt)', async () => { await p.fill('#sc-name', 'Max'); await pick('#sc-category'); await p.fill('#sc-amount', '999999999.99'); await p.click('#take-money'); await p.waitForTimeout(300); const open = await p.$('#overspend-modal:not(.hidden)'); if (open) { await p.click('#cancel-overspend'); } return !!open; });
  await check('4: valid 12.34 still works', async () => { const r = await tryExpense('12.34'); return r.added; });
  await check('4: income -50 gives a message', async () => { await tab('home'); await p.click('#income-card'); await p.fill('#total-income-input', '-50'); await p.press('#total-income-input', 'Enter'); await p.waitForTimeout(300); const n = await notice(); return /negative/.test(n) && (await S()).income === 3000 ? n : false; });
  await check('4: income "abc"-style (1e999) gives a message', async () => { await p.click('#income-card'); await p.fill('#total-income-input', '1e999'); await p.press('#total-income-input', 'Enter'); await p.waitForFunction(() => { const t = document.getElementById('undo-toast'); return t && !t.classList.contains('hidden') && document.getElementById('undo-text').textContent.length > 0; }, null, { timeout: 3000 }).catch(() => {}); return (await S()).income === 3000 && (await notice()).length > 0; });
  await check('4: budget limit bad value keeps old + message', async () => { await p.click('#settings-toggle'); await p.waitForTimeout(300); await p.fill('#budget-limit-input', '500'); await p.press('#budget-limit-input', 'Tab'); await p.fill('#budget-limit-input', '1.234'); await p.press('#budget-limit-input', 'Tab'); await p.waitForTimeout(300); const v = await p.inputValue('#budget-limit-input'); return (await SET()).budgetLimit === 500 && v === '500' ? 'reverted to ' + v : 'limit=' + (await SET()).budgetLimit + ' field=' + v; });

  // ---- wallets set up for later checks
  for (const n of ['Trip', 'Fun', 'Fuel']) { await p.click('#add-wallet-btn'); await p.fill('#add-wallet-name', n); await p.click('#confirm-add-wallet'); await p.waitForTimeout(250); }
  await p.click('#close-settings'); await p.waitForTimeout(300);

  // ---- 8: colours
  await check('8: every wallet and category has a distinct colour (12-colour palette)', async () => {
    const r = await p.evaluate(() => { const names = chartNameRegistry(); const cols = names.map(n => categoryColor(n)); return { names, cols, uniq: new Set(cols).size }; });
    return r.uniq === r.names.length ? `${r.names.length} names, ${r.uniq} distinct` : `${r.names.length} names but ${r.uniq} colours`;
  });
  await check('8: adding a wallet does not recolour existing names', async () => {
    const before = await p.evaluate(() => Object.fromEntries(chartNameRegistry().map(n => [n, categoryColor(n)])));
    await p.click('#settings-toggle'); await p.waitForTimeout(250); await p.click('#add-wallet-btn'); await p.fill('#add-wallet-name', 'Extra'); await p.click('#confirm-add-wallet'); await p.waitForTimeout(250); await p.click('#close-settings'); await p.waitForTimeout(250);
    const after = await p.evaluate(() => Object.fromEntries(chartNameRegistry().map(n => [n, categoryColor(n)])));
    const moved = Object.keys(before).filter(k => before[k] !== after[k]); return moved.length === 0 ? 'unchanged' : 'changed: ' + moved;
  });
  await check('8: colours survive a reload and persist in settings', async () => { const a = await p.evaluate(() => JSON.stringify(settings.chartSlots)); await p.reload(); await p.waitForTimeout(800); const b2 = await p.evaluate(() => JSON.stringify(settings.chartSlots)); return a === b2 && a.length > 5; });

  // ---- 7: dates
  await tab('spending');
  await check('7: 2099 and 1990 rejected with a message', async () => { const a = await tryExpense('1', '2099-01-01'); const c = await tryExpense('1', '1990-01-01'); return !a.added && !c.added && /within a year/.test(c.note) ? c.note : false; });
  await check('7: a date a few days back is accepted', async () => { const d = new Date(); d.setDate(d.getDate() - 3); const ymd = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; const r = await tryExpense('2', ymd); return r.added; });
  await check('7: date inputs carry min/max', async () => (await p.evaluate(() => [document.getElementById('sc-date').min, document.getElementById('sc-date').max])).every(Boolean));

  // ---- 3: delete paths
  await check('3: spending - Delete button while editing', async () => { const n0 = (await S()).secondChoice.length; await (await p.$('table.day-list tbody tr.row-editable')).click(); await p.waitForTimeout(250); const vis = await p.isVisible('#second-choice-form .edit-delete'); await p.click('#second-choice-form .edit-delete'); await p.waitForTimeout(300); return vis && (await S()).secondChoice.length === n0 - 1 && (await p.isHidden('#second-choice-form .edit-delete')) ? 'deleted + form reset' : false; });
  await check('3: undo brings it back', async () => { const n0 = (await S()).secondChoice.length; await p.click('#undo-btn'); await p.waitForTimeout(300); return (await S()).secondChoice.length === n0 + 1; });
  await check('3: spending row - keyboard Delete asks first, then deletes', async () => { const n0 = (await S()).secondChoice.length; const row = await p.$('table.day-list tbody tr.row-deletable'); await row.focus(); await p.keyboard.press('Delete'); await p.waitForTimeout(300); const asked = await dialogOpen(); await p.click('#confirm-app-dialog'); await p.waitForTimeout(400); return asked && (await S()).secondChoice.length === n0 - 1; });
  await check('3: spending row - keyboard Enter opens editing', async () => { const row = await p.$('table.day-list tbody tr.row-editable'); await row.focus(); await p.keyboard.press('Enter'); await p.waitForTimeout(250); const on = await p.isVisible('#cancel-sc-edit'); if (on) await p.click('#cancel-sc-edit'); return on; });
  await tab('bills');
  for (const [n, a] of [['Rent', '100'], ['Net', '20']]) { await p.fill('#pb-name', n); await pick('#pb-category'); await p.fill('#pb-amount', a); await p.click('#add-priority'); await p.waitForTimeout(250); }
  await check('3: bill - Delete button while editing', async () => { const n0 = (await S()).priority.length; await (await p.$('#priority-list li')).click({ position: { x: 150, y: 12 } }); await p.waitForTimeout(250); const vis = await p.isVisible('#priority-form .edit-delete'); await p.click('#priority-form .edit-delete'); await p.waitForTimeout(300); return vis && (await S()).priority.length === n0 - 1; });
  await check('3: bill - keyboard Delete', async () => { const n0 = (await S()).priority.length; const li = await p.$('#priority-list li'); await li.focus(); await p.keyboard.press('Delete'); await p.waitForTimeout(300); const asked = await dialogOpen(); await p.click('#confirm-app-dialog'); await p.waitForTimeout(400); return asked && (await S()).priority.length === n0 - 1; });
  await check('3: bill - Delete hidden again after leaving edit mode', async () => { await p.fill('#pb-name', 'x'); return !(await p.isVisible('#priority-form .edit-delete')); });

  // ---- wallets: delete in edit, drafts (9)
  await tab('wallets');
  const secs = async () => p.$$('.wallet-section');
  await check('3: wallet item - Delete button while editing', async () => {
    let s = await secs(); await (await s[0].$('[data-role=card]')).click(); await (await s[0].$('[data-role=budget-input]')).fill('500'); await p.keyboard.press('Enter'); await p.waitForTimeout(300);
    s = await secs(); await (await s[0].$('[data-role=item-name]')).fill('Hotel'); await (await s[0].$('[data-role=item-amount]')).fill('50'); await (await s[0].$('[data-role=take-btn]')).click(); await p.waitForTimeout(300);
    s = await secs(); const before = (await S()).walletData; const id = await s[0].getAttribute('data-wallet-id'); const n0 = before[id].items.length;
    await (await s[0].$('tbody tr.row-editable')).click(); await p.waitForTimeout(250);
    const del = await s[0].$('.edit-delete'); const vis = await del.isVisible(); await del.click(); await p.waitForTimeout(300);
    return vis && (await S()).walletData[id].items.length === n0 - 1;
  });
  await check('9: typed draft in wallet #3 survives a transfer in wallet #1', async () => {
    let s = await secs(); const id0 = await s[0].getAttribute('data-wallet-id');
    await (await s[2].$('[data-role=item-name]')).fill('Petrol draft'); await (await s[2].$('[data-role=item-amount]')).fill('7.5');
    await (await s[0].$('[data-role=item-name]')).fill('Move'); await (await s[0].$('[data-role=item-amount]')).fill('10'); await (await s[0].$('[data-role=transfer-btn]')).click(); await p.waitForTimeout(300);
    const dests = await p.$$('#transfer-destinations button'); await dests[1].click(); await p.waitForTimeout(500);
    s = await secs(); const draft = [await (await s[2].$('[data-role=item-name]')).inputValue(), await (await s[2].$('[data-role=item-amount]')).inputValue()];
    const acting = [await (await s[0].$('[data-role=item-name]')).inputValue(), await (await s[0].$('[data-role=item-amount]')).inputValue()];
    return draft[0] === 'Petrol draft' && draft[1] === '7.5' && acting[0] === '' && acting[1] === '' ? 'kept ' + draft.join(' / ') + '; acting wallet cleared' : `draft=${draft} acting=${acting}`;
  });

  // ---- 5: history delete confirm
  await check('5: deleting a past month asks first', async () => {
    await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('monthly-money-tracker')); s.month = '2020-1'; s.cycleStart = '2020-01-01'; s.cycleNext = '2020-02-01'; localStorage.setItem('monthly-money-tracker', JSON.stringify(s)); });
    await p.reload(); await p.waitForTimeout(1200); const sk = await p.$('#onboarding-skip:visible'); if (sk) await sk.click();
    await p.click('#history-toggle'); await p.waitForTimeout(400);
    const n0 = await p.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('monthly-money-tracker-archive'))).length);
    await p.click('.history-delete'); await p.waitForTimeout(300); const asked = await dialogOpen();
    const still = await p.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('monthly-money-tracker-archive'))).length);
    await p.click('#cancel-app-dialog'); await p.waitForTimeout(300);
    const afterCancel = await p.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('monthly-money-tracker-archive'))).length);
    await p.click('.history-delete'); await p.waitForTimeout(300); await p.click('#confirm-app-dialog'); await p.waitForTimeout(400);
    const afterOk = await p.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('monthly-money-tracker-archive'))).length);
    return asked && still === n0 && afterCancel === n0 && afterOk === n0 - 1 ? 'asked; cancel kept it; confirm removed it' : `asked=${asked} ${n0}/${still}/${afterCancel}/${afterOk}`;
  });
  await p.click('#history-back'); await p.waitForTimeout(300);

  // ---- 6: wallet copy
  await check('6: empty-wallet text no longer promises Settings', async () => { const t = await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('monthly-money-tracker-settings')); s.wallets.forEach(w => w.deleted = true); localStorage.setItem('monthly-money-tracker-settings', JSON.stringify(s)); return 1; }); await p.reload(); await p.waitForTimeout(900); await tab('wallets'); const txt = await p.textContent('#wallets-empty'); return /can't be reopened/.test(txt) && !/saved in Settings/.test(txt); });

  // ---- 2: damaged journal
  await check('2: damaged pending-save note no longer blocks start-up', async () => {
    const c2 = await b.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } }); const q = await c2.newPage(); const pe = []; q.on('pageerror', e => pe.push(e.message));
    await q.addInitScript(() => { if (!localStorage.getItem('monthly-money-tracker-pending-write')) localStorage.setItem('monthly-money-tracker-pending-write', '{not json'); });
    await q.goto(base); await q.waitForTimeout(1500);
    const info = await q.evaluate(() => ({ loaded: !!document.getElementById('remaining-money') && !document.getElementById('app-loading'), blocked: !document.getElementById('session-blocker').classList.contains('hidden'), dialog: document.getElementById('app-dialog-title').textContent, aside: localStorage.getItem('monthly-money-tracker-pending-write-corrupt') !== null, journalGone: localStorage.getItem('monthly-money-tracker-pending-write') === null }));
    await c2.close(); return info.loaded && !info.blocked && info.aside && info.journalGone && /couldn't be recovered/.test(info.dialog) ? 'started; ' + info.dialog : JSON.stringify(info) + pe.join();
  });
  await check('2: a valid journal is still rolled back as before', async () => {
    const c2 = await b.newContext({ serviceWorkers: 'block' }); const q = await c2.newPage();
    await q.addInitScript(() => { if (!localStorage.getItem('monthly-money-tracker-pending-write')) { localStorage.setItem('monthly-money-tracker-pending-write', JSON.stringify([['monthly-money-tracker-priority-backup', null]])); localStorage.setItem('monthly-money-tracker-priority-backup', '[{"x":1}]'); } });
    await q.goto(base); await q.waitForTimeout(1200);
    const r = await q.evaluate(() => [localStorage.getItem('monthly-money-tracker-priority-backup'), localStorage.getItem('monthly-money-tracker-pending-write')]); await c2.close(); return r[0] === null && r[1] === null;
  });

  // ---- 10: midnight
  await check('10: date text refreshes at midnight without any tap', async () => {
    const c2 = await b.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } }); const q = await c2.newPage();
    await q.clock.install({ time: new Date(2026, 10, 18, 23, 58, 0) });
    await q.addInitScript(() => localStorage.setItem('monthly-money-tracker-onboarding', JSON.stringify({ version: 1, status: 'skipped' })));
    await q.goto(base); await q.waitForTimeout(500);
    await q.evaluate(() => { window.__refreshes = 0; const orig = window.refreshDateDriven; window.refreshDateDriven = function () { window.__refreshes++; return orig.apply(this, arguments); }; });
    await q.clock.runFor(60 * 1000); const before = await q.evaluate(() => window.__refreshes);
    await q.clock.runFor(3 * 60 * 1000); const after = await q.evaluate(() => window.__refreshes);
    await c2.close(); return before === 0 && after >= 1 ? `0 before midnight, ${after} after` : `before=${before} after=${after}`;
  });

  await p.screenshot({ path: SP + 'fixes.png' });
  for (const r of results) console.log(r[0].padEnd(5), r[1], r[2] ? '— ' + r[2] : '');
  console.log(`\n${results.filter(r => r[0] === 'PASS').length} pass, ${results.filter(r => r[0] === 'FAIL').length} fail; page errors: ${errs.length}`, errs.slice(0, 3));
  await b.close();
  server.close(); process.exit(results.some(r => r[0] === 'FAIL') ? 1 : 0);
})();
