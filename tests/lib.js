const http = require('http'); const fs = require('fs'); const path = require('path');
const os = require('os'); const { execSync } = require('child_process');
const ROOT = path.resolve(__dirname, '..');
/* Scratch space for test output. */
const TMP = path.join(os.tmpdir(), 'mony-tests') + path.sep;
fs.mkdirSync(TMP, { recursive: true });
/* The released version that upgrade tests start from: v1.53.5. Built from git
   history on demand, so the repository needs its full history (CI: fetch-depth 0). */
const BASELINE = '43f5bba';
function oldTree() {
  const dir = path.join(TMP, 'old-' + BASELINE);
  if (!fs.existsSync(path.join(dir, 'index.html'))) {
    fs.mkdirSync(dir, { recursive: true });
    execSync(`git -C "${ROOT}" archive ${BASELINE} | tar -x -C "${dir}"`, { stdio: 'pipe', shell: '/bin/bash' });
  }
  return dir;
}
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png' };
function serve(dir = ROOT) {
  const server = http.createServer((req, res) => {
    const u = decodeURIComponent(req.url.split('?')[0]); const f = path.join(dir, u === '/' ? 'index.html' : u);
    if (!f.startsWith(dir) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.statusCode = 404; res.end('nf'); return; }
    res.setHeader('Content-Type', types[path.extname(f)] || 'application/octet-stream'); res.setHeader('Cache-Control', 'no-store'); res.end(fs.readFileSync(f));
  });
  return new Promise(r => server.listen(0, () => r({ server, base: `http://localhost:${server.address().port}/` })));
}
function reporter() {
  const results = [];
  const check = async (name, fn) => { try { const r = await fn(); const bad = r === false || (typeof r === 'string' && r.startsWith('FAILED')); results.push([bad ? 'FAIL' : 'PASS', name, typeof r === 'string' ? r : '']); } catch (e) { results.push(['FAIL', name, String(e.message).split('\n')[0].slice(0, 240)]); } };
  const done = (extra = '') => { for (const r of results) console.log(r[0].padEnd(5), r[1], r[2] ? '— ' + r[2] : ''); const f = results.filter(r => r[0] === 'FAIL').length; console.log(`\n${results.filter(r => r[0] === 'PASS').length} pass, ${f} fail ${extra}`); return f; };
  return { check, done, results };
}
// a fresh page with the onboarding skipped and optional storage seeded
async function openApp(b, base, { seed, init, viewport = { width: 390, height: 844 }, sw = 'block', userAgent } = {}) {
  const ctx = await b.newContext({ viewport, serviceWorkers: sw, ...(userAgent ? { userAgent } : {}), acceptDownloads: true }); const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => d.accept());
  await p.addInitScript(() => { if (!localStorage.getItem('monthly-money-tracker-onboarding') && !sessionStorage.getItem('__seeded')) { localStorage.setItem('monthly-money-tracker-onboarding', JSON.stringify({ version: 1, status: 'skipped' })); } });
  if (init) await p.addInitScript(init);
  if (seed) await p.addInitScript(([seed]) => { if (!sessionStorage.getItem('__seeded')) { sessionStorage.setItem('__seeded', '1'); for (const [k, v] of Object.entries(seed)) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v)); } }, [seed]);
  await p.goto(base); await p.waitForTimeout(900);
  return { ctx, p, errs };
}
const KEY = { data: 'monthly-money-tracker', settings: 'monthly-money-tracker-settings', archive: 'monthly-money-tracker-archive', endless: 'monthly-money-tracker-endless-archive' };
const today = new Date(); const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function baseSettings(extra = {}) { return { showChart: true, currency: 'RM', sortOrder: 'newest', budgetLimit: null, wallets: [], collapsed: {}, activeTab: 'home', carryOver: true, cycleEnabled: true, monthStartDay: 1, theme: 'dark', recurring: [], dateOrderMigrated: true, categories: { priority: ['Bills', 'Subscription', 'Others'], secondChoice: ['Food / Drink', 'Transport', 'Others'] }, ...extra }; }
function baseMonth(extra = {}) { const start = ymd(new Date(today.getFullYear(), today.getMonth(), 1)), next = ymd(new Date(today.getFullYear(), today.getMonth() + 1, 1)); const iso = d => new Date(today.getFullYear(), today.getMonth(), d, 12).toISOString(); return { month: `${today.getFullYear()}-${today.getMonth() + 1}`, cycleStart: start, cycleNext: next, endless: false, income: 3000, carryOver: 0, signedCarry: false, carryIn: { main: 0, wallets: {} }, priority: [{ name: 'Rent', category: 'Bills', amount: 800, paid: true, date: iso(1) }, { name: 'Net', category: 'Subscription', amount: 50, paid: false, date: iso(1) }], priorityLocked: false, walletData: {}, secondChoice: [{ name: 'Lunch', category: 'Food / Drink', amount: 18.5, type: 'take', date: iso(2) }], ...extra }; }
module.exports = { ROOT, TMP, BASELINE, oldTree, serve, reporter, openApp, KEY, baseSettings, baseMonth, ymd, today };
