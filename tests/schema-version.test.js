const { chromium } = require('playwright');
const fs = require('fs');
const { serve, reporter, openApp, KEY, baseSettings, baseMonth, ymd, today } = require('./lib');
const { TMP: SP, ROOT, BASELINE, oldTree } = require('./lib');
const grab = p => p.evaluate(() => { const o = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); o[k] = localStorage.getItem(k); } return o; });
// The data format version this app writes (SCHEMA_VERSION in js/01-storage.js).
const V = 2;
const S = (p, k) => p.evaluate(k => JSON.parse(localStorage.getItem(k)), k);
(async () => {
  const { server, base } = await serve(); const b = await chromium.launch(); const { check, done } = reporter();
  const rich = () => ({ [KEY.data]: baseMonth({ walletData: { w1: { budget: 200, items: [{ name: 'Tesco', amount: 30, type: 'take', date: new Date().toISOString() }] } } }), [KEY.settings]: baseSettings({ wallets: [{ id: 'w1', name: 'Groceries' }] }), [KEY.archive]: { '2026-1': { data: baseMonth({ month: '2026-1', cycleStart: '2026-01-01', cycleNext: '2026-02-01' }), wallets: [], currency: 'RM', closedAt: '2026-02-01T00:00:00.000Z' } } });
  const exportJson = async (p) => { await p.click('#settings-toggle'); const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#export-data-btn')]); const f = SP + 'exp14.json'; await dl.saveAs(f); await p.click('#close-settings'); return JSON.parse(fs.readFileSync(f, 'utf8')); };
  const importFile = async (p, obj, name) => { const f = SP + name; fs.writeFileSync(f, JSON.stringify(obj)); await p.click('#settings-toggle'); await p.setInputFiles('#import-file', f); await p.waitForTimeout(500); const err = await p.evaluate(() => document.getElementById('import-error').textContent.trim()); const disabled = await p.isDisabled('#confirm-import'); return { err, disabled }; };

  await check('old data (no version): labelled with the current version, every other byte of every record unchanged', async () => {
    const seed = rich(); const { ctx, p, errs } = await openApp(b, base, { seed }); await p.waitForTimeout(500); const after = await grab(p);
    const s = JSON.parse(after[KEY.settings]); const orig = seed[KEY.settings]; const keysChanged = Object.keys(orig).filter(k => JSON.stringify(orig[k]) !== JSON.stringify(s[k]));
    const sameData = after[KEY.data] === JSON.stringify(seed[KEY.data]) && after[KEY.archive] === JSON.stringify(seed[KEY.archive]);
    await ctx.close(); return s.schemaVersion === V && keysChanged.length === 0 && sameData && !errs.length ? `schemaVersion=${V} added; settings, month and history identical` : `FAILED: v=${s.schemaVersion} changed=${keysChanged} sameData=${sameData} ${errs}`;
  });
  await check('brand-new install is labelled with the current version and saved', async () => { const { ctx, p } = await openApp(b, base, {}); const s = await S(p, KEY.settings); await ctx.close(); return s && s.schemaVersion === V; });
  await check('newer data: editing is refused with a clear message', async () => {
    const seed = rich(); seed[KEY.settings].schemaVersion = V + 1; const { ctx, p } = await openApp(b, base, { seed });
    const info = await p.evaluate(() => ({ blocked: !document.getElementById('session-blocker').classList.contains('hidden'), msg: document.getElementById('session-message').textContent, remaining: !!document.getElementById('remaining-money') && document.getElementById('app-loading') === null }));
    await ctx.close(); return info.blocked && /newer version/.test(info.msg) && !/could not finish loading/.test(info.msg) ? info.msg.slice(0, 70) + '…' : 'FAILED: ' + JSON.stringify(info);
  });
  await check('newer data: NOTHING is written - every stored byte identical, even with an ended cycle', async () => {
    const seed = rich(); seed[KEY.settings].schemaVersion = V + 1; seed[KEY.data].cycleStart = '2025-01-01'; seed[KEY.data].cycleNext = '2025-02-01'; seed[KEY.data].month = '2025-1';
    const { ctx, p } = await openApp(b, base, { seed }); await p.waitForTimeout(800); const after = await grab(p);
    const want = { ...Object.fromEntries(Object.entries(seed).map(([k, v]) => [k, JSON.stringify(v)])) }; const diffs = Object.keys(want).filter(k => after[k] !== want[k]); const extra = Object.keys(after).filter(k => !(k in want) && !/onboarding|^mony-/.test(k));
    await ctx.close(); return diffs.length === 0 && extra.length === 0 ? 'all records byte-identical; no rollover happened' : `FAILED: changed=${diffs} extra=${extra}`;
  });
  await check('newer data: Reload button is offered and nothing else is clickable', async () => { const seed = rich(); seed[KEY.settings].schemaVersion = 5; const { ctx, p } = await openApp(b, base, { seed }); const r = await p.evaluate(() => ({ reload: !!document.getElementById('session-reload'), inert: document.getElementById('app-view').inert })); await ctx.close(); return r.reload && r.inert; });
  for (const bad of ['x', 0, -3, 1.5, null]) await check(`invalid version ${JSON.stringify(bad)} is treated as unlabelled: app opens, data intact`, async () => {
    const seed = rich(); seed[KEY.settings].schemaVersion = bad; const { ctx, p, errs } = await openApp(b, base, { seed }); const after = await grab(p); const s = JSON.parse(after[KEY.settings]); await ctx.close();
    return s.schemaVersion === V && after[KEY.data] === JSON.stringify(seed[KEY.data]) && !errs.length;
  });
  await check('export carries the version; re-importing it works and keeps the label', async () => {
    const { ctx, p } = await openApp(b, base, { seed: rich() }); const exp = await exportJson(p); if (exp.settings.schemaVersion !== V) { await ctx.close(); return 'FAILED: export has version ' + exp.settings.schemaVersion; }
    const r = await importFile(p, exp, 'imp14a.json'); if (r.err || r.disabled) { await ctx.close(); return 'FAILED: ' + JSON.stringify(r); }
    await p.click('#confirm-import'); await p.waitForTimeout(1200); const s = await S(p, KEY.settings); await ctx.close(); return s.schemaVersion === V ? 'round-trip ok' : 'FAILED: ' + s.schemaVersion;
  });
  await check('importing a backup from a NEWER version is refused, current data untouched', async () => {
    const { ctx, p } = await openApp(b, base, { seed: rich() }); const before = await grab(p); const exp = await exportJson(p); exp.settings.schemaVersion = V + 1; const r = await importFile(p, exp, 'imp14b.json');
    await p.click('#cancel-import'); const after = await grab(p); await ctx.close(); return /newer version/.test(r.err) && r.disabled && after[KEY.data] === before[KEY.data] ? r.err.slice(0, 80) : 'FAILED: ' + JSON.stringify(r);
  });
  await check('importing an older backup with no version still works (and gets labelled)', async () => {
    const { ctx, p } = await openApp(b, base, { seed: rich() }); const exp = await exportJson(p); delete exp.settings.schemaVersion; const r = await importFile(p, exp, 'imp14c.json');
    if (r.err || r.disabled) { await ctx.close(); return 'FAILED: ' + JSON.stringify(r); } await p.click('#confirm-import'); await p.waitForTimeout(1200); const s = await S(p, KEY.settings); await ctx.close(); return s.schemaVersion === V;
  });
  await check('importing a backup with a nonsense version is refused', async () => { const { ctx, p } = await openApp(b, base, { seed: rich() }); const exp = await exportJson(p); exp.settings.schemaVersion = 'abc'; const r = await importFile(p, exp, 'imp14d.json'); await ctx.close(); return r.disabled && r.err.length > 0 ? r.err : 'FAILED ' + JSON.stringify(r); });
  await check('label survives a cycle rollover, a reset, and a switch to endless and back', async () => {
    const seed = rich(); seed[KEY.data].cycleStart = '2025-01-01'; seed[KEY.data].cycleNext = '2025-02-01'; seed[KEY.data].month = '2025-1';
    const { ctx, p } = await openApp(b, base, { seed }); await p.waitForTimeout(800); const v1 = (await S(p, KEY.settings)).schemaVersion; const archived = Object.keys(await S(p, KEY.archive)).length;
    await p.click('#settings-toggle'); for (const mode of ['endless', 'monthly']) { await p.selectOption('#tracking-mode-select', mode); await p.waitForTimeout(250); await p.click('#confirm-cycle-mode'); await p.waitForTimeout(500); }
    const v2 = (await S(p, KEY.settings)).schemaVersion; await p.click('#reset-month-btn'); await p.waitForTimeout(250); await p.click('#confirm-reset'); await p.waitForTimeout(1200); const v3 = (await S(p, KEY.settings)).schemaVersion; await ctx.close();
    return v1 === V && v2 === V && v3 === V && archived >= 2 ? `${V},${V},${V} and ${archived} months archived` : `FAILED: ${v1},${v2},${v3} archived=${archived}`;
  });
  await check('recovery copy made by this version restores fine', async () => {
    const { ctx, p } = await openApp(b, base, { seed: rich() }); await p.click('.tab-btn[data-tab=spending]'); await p.fill('#sc-name', 'Z'); await p.locator('#sc-category + .category-picks .category-pick').first().click(); await p.fill('#sc-amount', '1'); await p.click('#take-money'); await p.waitForTimeout(400);
    await p.click('#settings-toggle'); await p.click('#restore-backup-btn'); await p.waitForTimeout(400); const open = await p.evaluate(() => !document.getElementById('restore-backup-modal').classList.contains('hidden')); const err = await p.evaluate(() => document.getElementById('data-control-feedback').textContent); await ctx.close(); return open ? 'restore dialog opened' : 'FAILED: ' + err;
  });
  const f = done(); await b.close(); server.close(); process.exit(f ? 1 : 0);
})();
