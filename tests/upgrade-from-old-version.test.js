/* UPGRADE TEST: build realistic user data with the OLD app (v1.53.5) through its UI,
   then open the SAME browser profile with the CURRENT working tree and prove the data
   is still there and unchanged (except for allowed additive fields). */
const { chromium } = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');
const { TMP: SP, ROOT, BASELINE, oldTree } = require('./lib');
const OLD = oldTree(); const NEW = ROOT;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png' };
let root = OLD;
const server = http.createServer((req, res) => {
  const u = decodeURIComponent(req.url.split('?')[0]); const f = path.join(root, u === '/' ? 'index.html' : u);
  if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.statusCode = 404; res.end('nf'); return; }
  res.setHeader('Content-Type', types[path.extname(f)] || 'application/octet-stream'); res.setHeader('Cache-Control', 'no-store'); res.end(fs.readFileSync(f));
});
const ALLOWED_ADDED = new Set(['schemaVersion', 'chartSlots']);           // new settings keys that are allowed to appear
const IGNORE_KEYS = new Set(['savedAt']);                                  // timestamps rewritten by the auto-snapshot
const NEW_STORAGE_KEYS = /^(mony-|monthly-money-tracker-latest-backup$)/;   // bookkeeping keys that may be added/changed
function diff(a, b, p = '') {
  const out = [];
  if (a === b) return out;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') { out.push(`${p}: ${JSON.stringify(a)?.slice(0, 60)} -> ${JSON.stringify(b)?.slice(0, 60)}`); return out; }
  if (Array.isArray(a) !== Array.isArray(b)) return [`${p}: array/object mismatch`];
  for (const k of Object.keys(a)) { if (IGNORE_KEYS.has(k)) continue; if (!(k in b)) out.push(`${p}.${k}: REMOVED`); else out.push(...diff(a[k], b[k], `${p}.${k}`)); }
  for (const k of Object.keys(b)) if (!(k in a) && !ALLOWED_ADDED.has(k) && !IGNORE_KEYS.has(k)) out.push(`${p}.${k}: ADDED unexpectedly (${JSON.stringify(b[k])?.slice(0, 40)})`);
  return out;
}
async function build(p, base) {
  const log = [];
  const step = async (n, f) => { try { await f(); } catch (e) { log.push('BUILD-STEP-FAILED ' + n + ': ' + String(e.message).split('\n')[0]); } };
  const pick = (sel, i = 0) => p.locator(`${sel} + .category-picks .category-pick`).nth(i).click();
  await p.goto(base); await p.waitForTimeout(1200);
  await step('skip', async () => { await p.click('#onboarding-skip'); });
  await step('income', async () => { await p.click('#setup-income-btn'); await p.fill('#total-income-input', '3200'); await p.press('#total-income-input', 'Enter'); await p.waitForTimeout(300); });
  await step('pre-endless-content', async () => { await p.click('.tab-btn[data-tab=spending]'); await p.fill('#sc-name', 'Early coffee'); await p.locator('#sc-category + .category-picks .category-pick').first().click(); await p.fill('#sc-amount', '9.9'); await p.click('#take-money'); await p.waitForTimeout(250); await p.click('.tab-btn[data-tab=home]'); });
  await step('endless-roundtrip', async () => {
    await p.click('#settings-toggle'); await p.waitForTimeout(250);
    for (const c of ['#cycle-enabled-toggle', '#cycle-enabled-toggle']) { await p.evaluate(sel => document.querySelector(sel).click(), c); await p.waitForTimeout(250); await p.click('#confirm-cycle-mode'); await p.waitForTimeout(500); }
    await p.click('#close-settings'); await p.waitForTimeout(300);
  });
  await step('income again', async () => { await p.click('#income-card'); await p.fill('#total-income-input', '3200'); await p.press('#total-income-input', 'Enter'); await p.waitForTimeout(300); });
  await step('settings', async () => {
    await p.click('#settings-toggle'); await p.waitForTimeout(300);
    for (const n of ['Trip', 'Fun']) { await p.click('#add-wallet-btn'); await p.fill('#add-wallet-name', n); await p.click('#confirm-add-wallet'); await p.waitForTimeout(250); }
    await p.click('#open-category-panel-btn'); await p.click('#add-cat-priority-btn'); await p.fill('#add-category-name', 'Utilities'); await p.click('#confirm-add-category'); await p.waitForTimeout(250); await p.click('#close-category-panel'); await p.waitForTimeout(250);
    await p.click('#open-recurring-panel-btn'); await p.waitForTimeout(250);
    for (const [t, nm, a] of [['bill', 'Netflix', '55'], ['expense', 'Coffee', '10'], ['income', 'Side', '100']]) { await p.selectOption('#recurring-type', t); await p.fill('#recurring-name', nm); await p.fill('#recurring-amount', a); await p.locator('#recurring-category + .category-picks .category-pick').first().click(); if (t === 'bill') await p.fill('#recurring-due', '5'); await p.click('#add-recurring'); await p.waitForTimeout(200); }
    await p.click('#close-recurring'); await p.waitForTimeout(250);
    await p.fill('#budget-limit-input', '500'); await p.press('#budget-limit-input', 'Tab');
    if (!(await p.isChecked('#chart-toggle'))) await p.evaluate(() => document.getElementById('chart-toggle').click());
    await p.selectOption('#sort-select', 'oldest'); await p.click('#close-settings'); await p.waitForTimeout(300);
  });
  await step('bills', async () => {
    await p.click('.tab-btn[data-tab=bills]');
    for (const [n, a, d] of [['Rent', '800', '2030-01-28'], ['Internet', '120', '']]) { await p.fill('#pb-name', n); await pick('#pb-category', 0); await p.fill('#pb-amount', a); if (d) await p.fill('#pb-due', d); await p.click('#add-priority'); await p.waitForTimeout(250); }
    await p.locator('#priority-list input[type=checkbox]').first().click(); await p.waitForTimeout(300);
  });
  await step('spending', async () => {
    await p.click('.tab-btn[data-tab=spending]');
    const ex = async (n, a, i = 0, d) => { await p.fill('#sc-name', n); await pick('#sc-category', i); await p.fill('#sc-amount', a); if (d) await p.fill('#sc-date', d); await p.click('#take-money'); await p.waitForTimeout(250); };
    await ex('Lunch', '18.5'); await ex('Bus', '4', 1); await ex('Dust one', '0.1'); await ex('Dust two', '0.2');
    await p.fill('#sc-name', 'Bonus'); await pick('#sc-category', 2); await p.fill('#sc-amount', '200'); await p.click('#add-money'); await p.click('#source-new'); await p.waitForTimeout(250);
    await p.fill('#sc-name', 'Refund'); await pick('#sc-category', 0); await p.fill('#sc-amount', '30'); await p.click('#add-money'); await p.click('#source-back'); await p.waitForTimeout(250);
  });
  await step('wallets', async () => {
    await p.click('.tab-btn[data-tab=wallets]'); await p.waitForTimeout(250);
    let s = await p.$$('.wallet-section');
    await (await s[0].$('[data-role=card]')).click(); await (await s[0].$('[data-role=budget-input]')).fill('500'); await p.keyboard.press('Enter'); await p.waitForTimeout(300);
    s = await p.$$('.wallet-section');
    await (await s[0].$('[data-role=item-name]')).fill('Hotel'); await (await s[0].$('[data-role=item-amount]')).fill('100'); await (await s[0].$('[data-role=take-btn]')).click(); await p.waitForTimeout(300);
    s = await p.$$('.wallet-section');
    await (await s[0].$('[data-role=item-name]')).fill('Topup'); await (await s[0].$('[data-role=item-amount]')).fill('50'); await (await s[0].$('[data-role=add-btn]')).click(); await p.waitForTimeout(300);
    for (const di of [1, 0]) { s = await p.$$('.wallet-section'); await (await s[0].$('[data-role=item-name]')).fill('Move' + di); await (await s[0].$('[data-role=item-amount]')).fill('20'); await (await s[0].$('[data-role=transfer-btn]')).click(); await p.waitForTimeout(250); const d = await p.$$('#transfer-destinations button'); await d[di].click(); await p.waitForTimeout(400); }
  });
  // roll this month into History, then add more in the new month
  await step('rollover', async () => {
    await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('monthly-money-tracker')); s.month = '2026-9'; s.cycleStart = '2026-09-01'; s.cycleNext = '2026-10-01'; localStorage.setItem('monthly-money-tracker', JSON.stringify(s)); });
    await p.reload(); await p.waitForTimeout(1500); try { await p.click('#onboarding-skip', { timeout: 800 }); } catch {}
    await p.click('.tab-btn[data-tab=home]'); await p.click('#income-card'); await p.fill('#total-income-input', '1000'); await p.press('#total-income-input', 'Enter'); await p.waitForTimeout(300);
    await p.click('.tab-btn[data-tab=spending]'); await p.fill('#sc-name', 'NewMonthLunch'); await pick('#sc-category', 0); await p.fill('#sc-amount', '12.34'); await p.click('#take-money'); await p.waitForTimeout(300);
  });
  return log;
}
const grab = p => p.evaluate(() => { const o = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); o[k] = localStorage.getItem(k); } return o; });
// The empty Goals card is new UI with nothing in it (v1.55.0) - not a change to anyone's records.
const norm = t => t.replace(/IN (WALLETS|MONY)\s*i?\s*-?RM [\d,.]+/gi, 'SUMMARYCELL').replace(/ ?SAVINGS Goals \+ New goal Save for something .*? Start a goal/, '').replace(/Storage used: .*? of about 5 MB\)/, 'Storage used').replace('Your closed wallets are saved in Settings.', 'CLOSEDMSG').replace("Closed wallets can't be reopened.", 'CLOSEDMSG');
const view = async p => { const o = {}; for (const t of ['home', 'bills', 'spending', 'wallets']) { await p.click(`.tab-btn[data-tab=${t}]`); await p.waitForTimeout(250); o[t] = norm((await p.innerText(`#tab-${t}`)).replace(/\s+/g, ' ').trim()); } await p.click('#history-toggle'); await p.waitForTimeout(400); o.history = norm((await p.innerText("#history-view")).replace(/\s+/g, ' ').trim()); await p.click('#history-back'); await p.waitForTimeout(250); return o; };
(async () => {
  await new Promise(r => server.listen(0, r)); const base = `http://localhost:${server.address().port}/`;
  const withSW = process.argv.includes('--sw');
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: withSW ? 'allow' : 'block' });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => d.accept());
  root = OLD;
  const log = await build(p, base);
  const oldVersion = await (async () => { await p.click('#settings-toggle'); const v = await p.textContent('.setting-version'); await p.click('#close-settings'); return v; })();
  const viewBefore = await view(p); const before = await grab(p);
  await p.waitForTimeout(500);
  // ---- swap to the new code, same browser profile / same origin
  root = NEW;
  if (withSW) {
    await p.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); await r.update(); });
    await p.waitForFunction(() => document.querySelector('.setting-version') && true, null, { timeout: 5000 }).catch(() => {});
    for (let i = 0; i < 40; i++) { await p.waitForTimeout(500); const v = await p.evaluate(() => document.querySelector('.setting-version')?.textContent).catch(() => null); if (v && v !== oldVersion) break; }
  } else { await p.goto(base); }
  await p.waitForTimeout(1500); try { await p.click('#onboarding-skip', { timeout: 800 }); } catch {}
  await p.reload(); await p.waitForTimeout(1500);
  const newVersion = await (async () => { await p.click('#settings-toggle'); const v = await p.textContent('.setting-version'); await p.click('#close-settings'); return v; })();
  const dialogOpen = await p.evaluate(() => !document.getElementById('app-dialog').classList.contains('hidden')); await p.waitForTimeout(1600); const dialogLater = await p.evaluate(() => !document.getElementById('app-dialog').classList.contains('hidden') ? document.getElementById('app-dialog-title').textContent : '');
  const viewAfter = await view(p); const after1 = await grab(p);
  await p.reload(); await p.waitForTimeout(1200); const after2 = await grab(p);

  const problems = [];
  for (const k of Object.keys(before)) {
    if (NEW_STORAGE_KEYS.test(k)) continue;
    if (!(k in after1)) { problems.push(`KEY REMOVED: ${k}`); continue; }
    let a, c; try { a = JSON.parse(before[k]); c = JSON.parse(after1[k]); } catch { if (before[k] !== after1[k]) problems.push(`RAW CHANGED: ${k}`); continue; }
    diff(a, c, k).forEach(d => problems.push(d));
  }
  for (const k of Object.keys(after1)) if (!(k in before) && !NEW_STORAGE_KEYS.test(k)) problems.push(`NEW KEY: ${k}`);
  for (const t of Object.keys(viewBefore)) if (viewBefore[t] !== viewAfter[t]) problems.push(`SCREEN CHANGED (${t}): ` + (() => { const a = viewBefore[t], c = viewAfter[t]; let i = 0; while (i < a.length && a[i] === c[i]) i++; return `...${a.slice(Math.max(0, i - 25), i + 50)} | NOW | ${c.slice(Math.max(0, i - 25), i + 50)}`; })());
  // reloading a second time must not change anything further
  for (const k of Object.keys(after1)) if (!NEW_STORAGE_KEYS.test(k) && after1[k] !== after2[k]) { const a = JSON.parse(after1[k]), c = JSON.parse(after2[k]); const d = diff(a, c, k); if (d.length) problems.push('SECOND RELOAD CHANGED ' + d[0]); }
  const keysBefore = Object.keys(before).filter(k => !NEW_STORAGE_KEYS.test(k)).map(k => `${k}(${before[k].length}B)`);
  console.log(`mode: ${withSW ? 'with service worker update' : 'no service worker'} | ${oldVersion} -> ${newVersion}`);
  console.log('old-app build problems:', log.length ? log : 'none'); console.log('data keys compared:', keysBefore.join(', '));
  const d = JSON.parse(before['monthly-money-tracker']); const ar = JSON.parse(before['monthly-money-tracker-archive'] || '{}');
  console.log(`fixture: income ${d.income}, ${d.priority.length} bills, ${d.secondChoice.length} spending rows, ${Object.keys(d.walletData).length} wallets, archived months ${Object.keys(ar).length}, endless periods ${JSON.parse(before['monthly-money-tracker-endless-archive'] || '[]').length}`);
  const notes = await p.evaluate(() => typeof bookNotes === 'function' ? bookNotes({ data: JSON.parse(localStorage.getItem('monthly-money-tracker')), settings: JSON.parse(localStorage.getItem('monthly-money-tracker-settings')), archive: JSON.parse(localStorage.getItem('monthly-money-tracker-archive') || '{}'), endlessArchive: JSON.parse(localStorage.getItem('monthly-money-tracker-endless-archive') || '[]') }) : []); notes.forEach(n => problems.push('FALSE ALARM in the books check on real upgraded data: ' + n));
  console.log('page errors:', errs.length ? errs : 'none'); if (dialogOpen || dialogLater) problems.push('UNEXPECTED DIALOG after upgrade: ' + dialogLater);
  console.log(problems.length ? `DATA CHANGED (${problems.length}):\n  ` + problems.slice(0, 15).join('\n  ') : 'RESULT: PASS - every stored record identical after upgrade; every screen reads the same');
  await b.close(); server.close(); process.exit(problems.length || errs.length ? 1 : 0);
})();
