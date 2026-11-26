/* Computed-style snapshot tool. Used to prove a stylesheet change alters nothing: snapshot before, snapshot after, compare.
   node css-snapshot.js snap <out.json> [css-file]       snapshot every element in many UI states, both themes
   node css-snapshot.js cmp <a.json> <b.json>             list differences
   node css-snapshot.js redundant                          which light-theme override rules change NOTHING in any state */
const { chromium } = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');
const os = require('os');
const ROOT = path.resolve(__dirname, '..');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png' };
const today = new Date(); const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const iso = d => new Date(today.getFullYear(), today.getMonth(), d, 12).toISOString();
function seed(theme) {
  const start = ymd(new Date(today.getFullYear(), today.getMonth(), 1)), next = ymd(new Date(today.getFullYear(), today.getMonth() + 1, 1));
  const month = (y, m) => ({ month: `${y}-${m + 1}`, cycleStart: ymd(new Date(y, m, 1)), cycleNext: ymd(new Date(y, m + 1, 1)), endless: false, income: 3000, carryOver: 0, signedCarry: false, carryIn: { main: 0, wallets: {} }, priority: [{ name: 'Rent', category: 'Bills', amount: 800, paid: true, date: iso(1) }], priorityLocked: false, walletData: { w1: { budget: 200, items: [{ name: 'Tesco', amount: 30, type: 'take', date: iso(2) }] } }, secondChoice: [{ name: 'Lunch', category: 'Food / Drink', amount: 18.5, type: 'take', date: iso(2) }] });
  const settings = { showChart: true, currency: 'RM', sortOrder: 'newest', budgetLimit: 500, wallets: [{ id: 'w1', name: 'Groceries' }, { id: 'w2', name: 'Fuel' }], collapsed: {}, activeTab: 'home', carryOver: true, cycleEnabled: true, monthStartDay: 1, theme, recurring: [{ name: 'Netflix', type: 'bill', category: 'Subscription', amount: 55, dueDay: 5 }], dateOrderMigrated: true, schemaVersion: 1, categories: { priority: ['Bills', 'Subscription', 'Others'], secondChoice: ['Food / Drink', 'Transport', 'Others'] } };
  const data = { ...month(today.getFullYear(), today.getMonth()), priority: [{ name: 'Rent', category: 'Bills', amount: 1200, paid: true, date: iso(1), due: start }, { name: 'Netflix', category: 'Subscription', amount: 55, paid: false, date: iso(1), due: ymd(new Date(today.getFullYear(), today.getMonth(), Math.min(28, today.getDate() + 2))) }], walletData: { w1: { budget: 600, items: [{ name: 'Tesco', amount: 80, type: 'take', date: iso(2) }, { name: 'Move', amount: 20, type: 'out', toId: 'w2', toName: 'Fuel', date: iso(3), txId: 't1' }] }, w2: { budget: 300, items: [{ name: 'Move', amount: 20, type: 'in', fromId: 'w1', fromName: 'Groceries', date: iso(3), txId: 't1' }] } }, secondChoice: [{ name: 'Lunch', category: 'Food / Drink', amount: 18.5, type: 'take', date: iso(2) }, { name: 'Bus', category: 'Transport', amount: 4, type: 'take', date: iso(3) }, { name: 'Bonus', category: 'Others', amount: 200, type: 'add', newMoney: true, date: iso(3) }, { name: 'Refund', category: 'Food / Drink', amount: 5, type: 'add', newMoney: false, date: iso(3) }] };
  const pm = new Date(today.getFullYear(), today.getMonth() - 1, 1);
  const archive = { [`${pm.getFullYear()}-${pm.getMonth() + 1}`]: { data: month(pm.getFullYear(), pm.getMonth()), wallets: [{ id: 'w1', name: 'Groceries' }], currency: 'RM', closedAt: pm.toISOString() } };
  return { data, settings, archive };
}
const SNAP = `(() => {
  const props = ['color','background-color','border-top-color','border-top-width','border-bottom-color','border-bottom-width','border-left-color','border-right-color','opacity','display','font-size','font-weight','outline-color','box-shadow','text-decoration-line','fill','stroke','accent-color','color-scheme','visibility','filter'];
  const out = []; const els = document.querySelectorAll('body *'); let i = 0;
  for (const el of els) { if (el.tagName === 'SCRIPT') continue; const cs = getComputedStyle(el); out.push((el.id || el.className && el.className.baseVal === undefined && String(el.className).split(' ')[0] || el.tagName) + '#' + (i++) + ':' + props.map(p => cs.getPropertyValue(p)).join('|')); }
  return out; })()`;
async function states(p) {
  const S = [];
  const go = async (name, fn) => { try { await fn(); await p.waitForTimeout(350); S.push(name); await p.evaluate(() => 0); } catch (e) { console.error('state failed', name, String(e.message).split('\n')[0]); } };
  const snaps = {};
  const grab = async name => { snaps[name] = await p.evaluate(SNAP); };
  const closeAll = async () => { for (let i = 0; i < 4; i++) { await p.keyboard.press('Escape'); await p.waitForTimeout(80); } await p.evaluate(() => { document.querySelectorAll('.modal:not(.hidden)').forEach(m => { m.classList.add('hidden'); }); }); };
  return { snaps, run: async (hook) => {
    await hook('home', async () => { await closeAll(); await p.click('.tab-btn[data-tab=home]'); });
    await hook('bills', async () => { await p.click('.tab-btn[data-tab=bills]'); });
    await hook('bill-edit', async () => { await p.click('#priority-list li .bill-text'); });
    await hook('bill-edit-off', async () => { await p.click('#cancel-priority-edit'); });
    await hook('spending', async () => { await p.click('.tab-btn[data-tab=spending]'); });
    await hook('spending-edit', async () => { await p.click('table.day-list tbody tr.row-editable'); });
    await hook('spending-edit-off', async () => { await p.click('#cancel-sc-edit'); });
    await hook('spending-error', async () => { await p.click('#take-money'); });
    await hook('wallets', async () => { await p.click('.tab-btn[data-tab=wallets]'); });
    await hook('wallet-budget-input', async () => { await p.click('.wallet-section [data-role=card]'); });
    await hook('home-income-edit', async () => { await p.click('.tab-btn[data-tab=home]'); await p.click('#income-card'); });
    await hook('home-after', async () => { await p.press('#total-income-input', 'Escape'); await p.fill('#total-income-input', '3000'); await p.press('#total-income-input', 'Enter'); });
    await hook('settings', async () => { await p.click('#settings-toggle'); });
    await hook('category-panel', async () => { await p.click('#open-category-panel-btn'); });
    await hook('add-category', async () => { await p.click('#add-cat-priority-btn'); });
    await hook('add-category-error', async () => { await p.click('#confirm-add-category'); });
    await hook('recurring', async () => { await closeAll(); await p.click('#settings-toggle'); await p.click('#open-recurring-panel-btn'); });
    await hook('add-wallet', async () => { await closeAll(); await p.click('#settings-toggle'); await p.click('#add-wallet-btn'); });
    await hook('import-modal', async () => { await closeAll(); await p.evaluate(() => { const m = document.getElementById('import-modal'); revealSurface(m); document.getElementById('import-error').textContent = 'Example error'; document.getElementById('import-error').classList.remove('hidden'); renderBackupPreview(document.getElementById('import-preview'), { data: JSON.parse(localStorage.getItem('monthly-money-tracker')), settings: JSON.parse(localStorage.getItem('monthly-money-tracker-settings')), archive: {}, endlessArchive: [] }); }); });
    await hook('app-dialog', async () => { await closeAll(); await p.evaluate(() => appAlert('Example message', 'Example title')); });
    await hook('overspend', async () => { await closeAll(); await p.evaluate(() => { document.getElementById('app-dialog').classList.add('hidden'); askOverspend({ amount: 99999, available: 10, label: 'Test', transferName: 'x', proceed() {} }); }); });
    await hook('transfer-modal', async () => { await closeAll(); await p.evaluate(() => openTransferModal(activeWallets()[0], 'x', 5, new Date().toISOString(), () => {})); });
    await hook('toast', async () => { await closeAll(); await p.evaluate(() => showNotice('A notice')); });
    await hook('activity', async () => { await closeAll(); await p.click('#activity-toggle'); await p.fill('#activity-query', 'a'); });
    await hook('history', async () => { await closeAll(); await p.click('#history-toggle'); });
    await hook('history-open-row', async () => { await p.click('.history-row-main'); });
    await hook('onboarding', async () => { await p.click('#history-back'); await p.evaluate(() => showWelcomeOffer()); });
    await hook('tutorial', async () => { await p.click('#onboarding-start'); });
    await hook('tutorial-settings-step', async () => { for (let i = 0; i < 5; i++) await p.click('#tutorial-next'); });
    await hook('locked', async () => { await p.evaluate(() => { finishTutorial('skipped'); }); await p.click('.tab-btn[data-tab=bills]'); await p.evaluate(() => { data.priorityLocked = true; updatePriorityLockUI(); renderPriority(); }); });
    await hook('chart-off', async () => { await p.click('.tab-btn[data-tab=home]'); await p.evaluate(() => { settings.showChart = false; calculateRemaining(); }); });
    await hook('level-mid', async () => { await p.evaluate(() => { data.secondChoice = data.secondChoice.filter(i => i.name !== 'Huge'); data.priority.forEach(b => { b.paid = true; }); data.income = 3000; data.secondChoice.push({ name: 'Mid', category: 'Others', amount: 700, type: 'take', date: new Date().toISOString() }); calculateRemaining(); renderPriority(); }); });
    await hook('level-high', async () => { await p.evaluate(() => { data.secondChoice.push({ name: 'High', category: 'Others', amount: 900, type: 'take', date: new Date().toISOString() }); calculateRemaining(); }); });
    await hook('budget-warning', async () => { await p.evaluate(() => { settings.budgetLimit = 99999999; calculateRemaining(); }); });
    await hook('bill-overdue', async () => { await p.click('.tab-btn[data-tab=bills]'); await p.evaluate(() => { data.priority[1].paid = false; data.priority[1].due = '2000-01-01'; renderPriority(); calculateRemaining(); }); });
    await hook('home-due-soon', async () => { await p.click('.tab-btn[data-tab=home]'); });
    await hook('backup-reminder', async () => { await p.evaluate(() => { localStorage.setItem('mony-first-seen', '1000'); renderBackupReminder(); }); });
    await hook('unpaid-and-blocked-cards', async () => { await p.evaluate(() => { document.getElementById('unpaid-carry').classList.remove('hidden'); document.getElementById('rollover-blocked').classList.remove('hidden'); }); });
    await hook('wallet-bar', async () => { await p.click('.tab-btn[data-tab=wallets]'); await p.evaluate(() => { data.walletData.w1.items.push({ name: 'Big', amount: 400, type: 'take', date: new Date().toISOString() }); renderWallets(); }); });
    await hook('wallet-input-error', async () => { await p.click('.wallet-section [data-role=take-btn]'); });
    await hook('overspent-home', async () => { await p.evaluate(() => { settings.showChart = true; data.secondChoice.push({ name: 'Huge', category: 'Others', amount: 99999, type: 'take', date: new Date().toISOString() }); calculateRemaining(); }); });
  }, grab };
}
async function open(b, base, theme) {
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, reducedMotion: 'reduce' }); const p = await ctx.newPage(); p.on('dialog', d => d.accept()); p.setDefaultTimeout(3000);
  const s = seed(theme);
  await p.addInitScript(([s]) => { if (!localStorage.getItem('monthly-money-tracker')) { localStorage.setItem('monthly-money-tracker', JSON.stringify(s.data)); localStorage.setItem('monthly-money-tracker-settings', JSON.stringify(s.settings)); localStorage.setItem('monthly-money-tracker-archive', JSON.stringify(s.archive)); localStorage.setItem('monthly-money-tracker-onboarding', JSON.stringify({ version: 1, status: 'skipped' })); } }, [s]);
  await p.goto(base); await p.waitForTimeout(1200); return { ctx, p };
}
function server(cssFile) {
  return new Promise(r => { const srv = http.createServer((req, res) => { const u = decodeURIComponent(req.url.split('?')[0]); let f = path.join(ROOT, u === '/' ? 'index.html' : u); if (cssFile && u === '/style.css') f = cssFile; if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.statusCode = 404; res.end(); return; } res.setHeader('Content-Type', types[path.extname(f)] || 'application/octet-stream'); res.setHeader('Cache-Control', 'no-store'); res.end(fs.readFileSync(f)); }); srv.listen(0, () => r({ srv, base: `http://localhost:${srv.address().port}/` })); });
}
async function snapAll(cssFile) {
  const { srv, base } = await server(cssFile); const b = await chromium.launch(); const all = {};
  for (const theme of ['dark', 'light']) {
    const { ctx, p } = await open(b, base, theme); const st = await states(p);
    await st.run(async (name, fn) => { try { await fn(); await p.waitForTimeout(300); await st.grab(name); } catch (e) { console.error(`[${theme}] state "${name}" skipped:`, String(e.message).split('\n')[0]); } });
    for (const [k, v] of Object.entries(st.snaps)) all[`${theme}/${k}`] = v; await ctx.close();
  }
  for (const theme of ['dark', 'light']) {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' }); const p = await ctx.newPage(); p.setDefaultTimeout(3000);
    await p.addInitScript(t => { localStorage.setItem('monthly-money-tracker-onboarding', JSON.stringify({ version: 1, status: 'skipped' })); localStorage.setItem('monthly-money-tracker-settings', JSON.stringify({ theme: t, currency: 'RM', sortOrder: 'newest', wallets: [], showChart: true, collapsed: {}, activeTab: 'home', carryOver: true, cycleEnabled: true, monthStartDay: 1, schemaVersion: 1 })); }, theme);
    await p.goto(base); await p.waitForTimeout(1000);
    for (const t of ['home', 'bills', 'spending', 'wallets']) { await p.click(`.tab-btn[data-tab=${t}]`); await p.waitForTimeout(250); all[`${theme}/empty-${t}`] = await p.evaluate(SNAP); }
    await ctx.close();
  }
  await b.close(); srv.close(); return all;
}
function compare(a, b) { const out = []; for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) { if (!(k in a) || !(k in b)) { out.push(`state ${k} only in one`); continue; } const x = a[k], y = b[k]; if (x.length !== y.length) { out.push(`${k}: element count ${x.length} -> ${y.length}`); continue; } let n = 0, first = ''; for (let i = 0; i < x.length; i++) if (x[i] !== y[i] && !x[i].startsWith('undo-toast#')) { n++; if (!first) first = x[i].split(':')[0] + ' :: ' + x[i].split(':').slice(1).join(':').slice(0, 80) + '  ->  ' + y[i].split(':').slice(1).join(':').slice(0, 80); } if (n) out.push(`${k}: ${n} element(s) differ, e.g. ${first}`); } return out; }
(async () => {
  const [cmd, a, b2] = process.argv.slice(2);
  if (cmd === 'snap') { const all = await snapAll(b2); fs.writeFileSync(a, JSON.stringify(all)); console.log('states:', Object.keys(all).length, 'elements in largest:', Math.max(...Object.values(all).map(v => v.length))); }
  else if (cmd === 'cmp') { const d = compare(JSON.parse(fs.readFileSync(a)), JSON.parse(fs.readFileSync(b2))); console.log(d.length ? 'DIFFERENCES:\n' + d.join('\n') : 'IDENTICAL: every computed style on every element in every state matches'); process.exit(d.length ? 1 : 0); }
  else if (cmd === 'redundant') {
    const { srv, base } = await server(); const b = await chromium.launch(); const { ctx, p } = await open(b, base, 'light'); const st = await states(p);
    const rules = await p.evaluate(() => [...[...document.styleSheets].find(s => s.href && s.href.includes('style.css')).cssRules].map((r, i) => ({ i, sel: r.selectorText || '', type: r.type })).filter(r => r.type === 1 && /^:root\[data-theme="light"\]/.test(r.sel)));
    const used = new Set(); const baseline = {};
    await st.run(async (name, fn) => { try { await fn(); await p.waitForTimeout(250); const base0 = await p.evaluate(SNAP); const touched = await p.evaluate(async ([SNAPSRC, idxs]) => { const sheet = [...document.styleSheets].find(s => s.href && s.href.includes('style.css')); const t = []; const eva = () => eval(SNAPSRC); const b0 = eva().join('\n'); for (const i of idxs) { const text = sheet.cssRules[i].cssText; sheet.deleteRule(i); const after = eva().join('\n'); sheet.insertRule(text, i); if (after !== b0) t.push(i); } return t; }, [SNAP, rules.map(r => r.i)]); touched.forEach(i => used.add(i)); } catch (e) { console.error('state skipped', name, String(e.message).split('\n')[0]); } });
    const unsafe = /:hover|:active|:focus|::placeholder|:disabled|::-webkit|::before|::after|:checked|:invalid|:required|\[disabled\]/;
    const redundant = rules.filter(r => !used.has(r.i)); const safe = redundant.filter(r => !unsafe.test(r.sel));
    console.log(`light-theme override rules: ${rules.length}; changed something in at least one tested state: ${used.size}; changed nothing: ${redundant.length} (${safe.length} without hover/active/pseudo selectors)`);
    fs.writeFileSync(path.join(os.tmpdir(), 'mony-redundant-css-rules.json'), JSON.stringify({ safe: safe.map(r => r.sel), unsafe: redundant.filter(r => unsafe.test(r.sel)).map(r => r.sel) }, null, 1));
    safe.forEach(r => console.log('  redundant:', r.sel.slice(0, 110)));
    await b.close(); srv.close();
  }
})();
