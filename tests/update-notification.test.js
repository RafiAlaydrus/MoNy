/* Every update must reach the user and be announced.
   Serves a copy of the app as version A, publishes B (and later C) in its place,
   and checks with a real service worker that the app picks the update up and
   always says so - idle, mid-entry, fresh launch, left open, offline. */
const { chromium } = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');
const { ROOT, TMP, reporter, KEY, baseSettings, baseMonth } = require('./lib');

const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png' };
function makeVersion(version, cache) {
  const dir = path.join(TMP, 'upd-' + version);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.cpSync(ROOT, dir, { recursive: true, filter: src => !/[\\/](\.git|tests|node_modules)([\\/]|$)/.test(src.slice(ROOT.length)) });
  const html = path.join(dir, 'index.html'); fs.writeFileSync(html, fs.readFileSync(html, 'utf8').replace(/setting-version">v[0-9.]+/, `setting-version">${version}`));
  const sw = path.join(dir, 'service-worker.js'); fs.writeFileSync(sw, fs.readFileSync(sw, 'utf8').replace(/const CACHE_NAME = "mmt-v\d+";/, `const CACHE_NAME = "${cache}";`));
  return dir;
}
let root; let down = false;
const server = http.createServer((req, res) => {
  if (down) { req.socket.destroy(); return; }
  const u = decodeURIComponent(req.url.split('?')[0]); const f = path.join(root, u === '/' ? 'index.html' : u);
  if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.statusCode = 404; res.end('nf'); return; }
  res.setHeader('Content-Type', types[path.extname(f)] || 'application/octet-stream'); res.setHeader('Cache-Control', 'no-store'); res.end(fs.readFileSync(f));
});
const A = makeVersion('v9.0.0', 'mmt-v900'), B = makeVersion('v9.0.1', 'mmt-v901'), C = makeVersion('v9.0.2', 'mmt-v902');
const seed = { [KEY.data]: baseMonth(), [KEY.settings]: baseSettings({ schemaVersion: 1 }) };

async function session(b, base) {
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'allow' });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.clock.install();
  await p.addInitScript(([s]) => { if (!localStorage.getItem('monthly-money-tracker')) { localStorage.setItem('monthly-money-tracker-onboarding', JSON.stringify({ version: 1, status: 'skipped' })); for (const [k, v] of Object.entries(s)) localStorage.setItem(k, JSON.stringify(v)); } }, [seed]);
  root = A; await p.goto(base);
  await p.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.controller, null, { timeout: 20000 });
  await p.waitForTimeout(800);
  return { ctx, p, errs };
}
const state = p => p.evaluate(() => ({
  version: document.querySelector('.setting-version')?.textContent.trim(),
  updated: !document.getElementById('updated-banner').classList.contains('hidden') ? document.getElementById('updated-text').textContent : '',
  ready: !document.getElementById('update-banner').classList.contains('hidden'),
  income: JSON.parse(localStorage.getItem('monthly-money-tracker') || '{}').income
})).catch(() => ({ version: 'navigating' }));
async function waitFor(p, test, ms = 25000) { const t0 = Date.now(); let s; while (Date.now() - t0 < ms) { s = await state(p); if (test(s)) return s; await new Promise(r => setTimeout(r, 400)); } return s; }
// Coming back to the app after a couple of minutes away
const comeBack = async p => { await p.clock.fastForward('02:00'); await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); };

(async () => {
  await new Promise(r => server.listen(0, r)); const base = `http://localhost:${server.address().port}/`;
  const b = await chromium.launch(); const { check, done } = reporter();

  await check('app open and idle: comes back to the app after an update -> installs and says so', async () => {
    const { ctx, p, errs } = await session(b, base); const s0 = await state(p);
    root = B; await comeBack(p);
    const s = await waitFor(p, x => x.version === 'v9.0.1' && x.updated);
    await ctx.close(); return s0.version === 'v9.0.0' && s.version === 'v9.0.1' && /v9\.0\.1/.test(s.updated) && s.income === 3000 && !errs.length ? `v9.0.0 -> v9.0.1, notice: "${s.updated}"` : 'FAILED: ' + JSON.stringify({ s0, s, errs });
  });
  await check('the notice stays across reloads until OK is tapped, then never comes back', async () => {
    const { ctx, p } = await session(b, base); root = B; await comeBack(p); await waitFor(p, x => x.updated);
    await p.reload(); await p.waitForTimeout(1500); const again = await state(p);
    await p.click('#updated-ok'); await p.reload(); await p.waitForTimeout(1500); const after = await state(p);
    await ctx.close(); return again.updated && !after.updated ? 'kept until OK, then gone' : 'FAILED: ' + JSON.stringify({ again, after });
  });
  await check('mid-entry: shows "update ready", waits, then installs and says so once the entry is saved or cleared', async () => {
    const { ctx, p } = await session(b, base);
    await p.click('.tab-btn[data-tab=spending]'); await p.fill('#sc-name', 'Half-typed');
    root = B; await comeBack(p);
    const waiting = await waitFor(p, x => x.ready, 20000);
    const draftKept = await p.inputValue('#sc-name').catch(() => '');
    await p.fill('#sc-name', '');
    const s = await waitFor(p, x => x.version === 'v9.0.1' && x.updated);
    await ctx.close(); return waiting.ready && waiting.version === 'v9.0.0' && draftKept === 'Half-typed' && s.version === 'v9.0.1' && s.updated ? 'banner while typing, draft kept, then updated + notice' : 'FAILED: ' + JSON.stringify({ waiting, draftKept, s });
  });
  await check('fresh launch after an update was published -> installs and says so', async () => {
    const { ctx, p } = await session(b, base); await p.close();
    root = B; const q = await ctx.newPage(); await q.goto(base);
    const s = await waitFor(q, x => x.version === 'v9.0.1' && x.updated);
    await ctx.close(); return s.version === 'v9.0.1' && s.updated ? 'updated on launch, notice shown' : 'FAILED: ' + JSON.stringify(s);
  });
  await check('app left open on screen with no taps -> picks the update up within 15 minutes', async () => {
    const { ctx, p } = await session(b, base); root = B; await p.clock.fastForward('16:00');
    const s = await waitFor(p, x => x.version === 'v9.0.1' && x.updated);
    await ctx.close(); return s.version === 'v9.0.1' && s.updated ? 'found by the periodic check' : 'FAILED: ' + JSON.stringify(s);
  });
  await check('two updates in a row (A -> B -> C) are both picked up and both announced', async () => {
    const { ctx, p } = await session(b, base); root = B; await comeBack(p); const s1 = await waitFor(p, x => x.version === 'v9.0.1');
    await p.click('#updated-ok').catch(() => {});
    root = C; await comeBack(p); const s2 = await waitFor(p, x => x.version === 'v9.0.2' && x.updated);
    await ctx.close(); return s1.version === 'v9.0.1' && s2.version === 'v9.0.2' && /v9\.0\.2/.test(s2.updated) ? 'both found within minutes, both announced' : 'FAILED: ' + JSON.stringify({ s1, s2 });
  });
  await check('offline when the update is published -> picked up as soon as it is back online', async () => {
    const { ctx, p } = await session(b, base); root = B; down = true; await comeBack(p); await p.waitForTimeout(3000);
    const off = await state(p); down = false; await p.evaluate(() => window.dispatchEvent(new Event('online')));
    const s = await waitFor(p, x => x.version === 'v9.0.1' && x.updated);
    await ctx.close(); return off.version === 'v9.0.0' && s.version === 'v9.0.1' && s.updated ? 'waited offline, updated when online' : 'FAILED: ' + JSON.stringify({ off, s });
  });
  await check('first update after this change (no "last seen" version stored yet) is still announced', async () => {
    const { ctx, p } = await session(b, base); await p.evaluate(() => localStorage.removeItem('mony-seen-version'));
    root = B; await comeBack(p); const s = await waitFor(p, x => x.version === 'v9.0.1' && x.updated);
    await ctx.close(); return s.updated ? 'announced' : 'FAILED: ' + JSON.stringify(s);
  });
  await check('brand-new install shows no "updated" notice', async () => {
    const { ctx, p } = await session(b, base); const s = await state(p); await ctx.close(); return !s.updated ? 'none' : 'FAILED: ' + JSON.stringify(s);
  });
  const f = done(); await b.close(); server.close(); process.exit(f ? 1 : 0);
})();
