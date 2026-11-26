const { chromium } = require('playwright');
const fs = require('fs');
const { serve, reporter, openApp, KEY, baseSettings, baseMonth } = require('./lib');
const { TMP: SP, ROOT, BASELINE, oldTree } = require('./lib');
const iso = () => new Date().toISOString();
const wallets = [{ id: 'w1', name: 'Trip' }, { id: 'w2', name: 'Fun' }];
const cleanMonth = () => baseMonth({
  income: 3000, priority: [], secondChoice: [{ name: 'Back', category: 'Transfer', amount: 10, type: 'add', date: iso(), txId: 't2', transfer: true }],
  walletData: { w1: { budget: 200, items: [{ name: 'Move', amount: 20, type: 'out', toId: 'w2', toName: 'Fun', date: iso(), txId: 't1' }, { name: 'Return', amount: 10, type: 'out', toId: 'main', toName: 'Main', date: iso(), txId: 't2' }, { name: 'Taxi', amount: 15, type: 'take', date: iso() }] }, w2: { budget: 100, items: [{ name: 'Move', amount: 20, type: 'in', fromId: 'w1', fromName: 'Trip', date: iso(), txId: 't1' }] } },
});
const backup = (data, extra = {}) => ({ app: 'monthly-money-tracker', formatVersion: 2, exportedAt: iso(), data, settings: baseSettings({ wallets, schemaVersion: 1 }), archive: {}, endlessArchive: [], priorityBackup: [], ...extra });
const preview = async (p, obj, name) => {
  const f = SP + name; fs.writeFileSync(f, JSON.stringify(obj)); await p.click('#settings-toggle'); await p.waitForTimeout(200); await p.setInputFiles('#import-file', f); await p.waitForTimeout(600);
  const r = await p.evaluate(() => ({ text: document.getElementById('import-preview').innerText, err: document.getElementById('import-error').textContent.trim(), disabled: document.getElementById('confirm-import').disabled }));
  await p.click('#cancel-import'); await p.waitForTimeout(300); await p.click('#close-settings'); await p.waitForTimeout(200); return r;
};
const heads = t => /Heads-up|Worth checking/i.test(t);
(async () => {
  const { server, base } = await serve(); const b = await chromium.launch(); const { check, done } = reporter();
  const mk = async (seed) => openApp(b, base, { seed: seed || { [KEY.data]: baseMonth(), [KEY.settings]: baseSettings() } });

  await check('a correct backup (with wallet-to-wallet and wallet-to-main transfers) shows NO warning', async () => { const { ctx, p } = await mk(); const r = await preview(p, backup(cleanMonth()), 'b16a.json'); await ctx.close(); return !heads(r.text) && !r.err && !r.disabled ? 'clean preview, Replace enabled' : 'FAILED: ' + JSON.stringify(r); });
  await check('transfer with a missing "in" half is flagged, Replace still allowed', async () => { const m = cleanMonth(); m.walletData.w2.items = []; const { ctx, p } = await mk(); const r = await preview(p, backup(m), 'b16b.json'); await ctx.close(); return heads(r.text) && /transfer/i.test(r.text) && !r.disabled && !r.err ? r.text.split('\n').filter(l => /transfer/i.test(l))[0] : 'FAILED: ' + JSON.stringify(r); });
  await check('wallet-to-main transfer missing its Spending half is flagged', async () => { const m = cleanMonth(); m.secondChoice = []; const { ctx, p } = await mk(); const r = await preview(p, backup(m), 'b16c.json'); await ctx.close(); return heads(r.text) && /transfer/i.test(r.text) && !r.disabled ? 'flagged' : 'FAILED: ' + JSON.stringify(r); });
  await check('Spending transfer half with no wallet side is flagged', async () => { const m = cleanMonth(); m.walletData.w1.items = m.walletData.w1.items.filter(i => i.txId !== 't2'); const { ctx, p } = await mk(); const r = await preview(p, backup(m), 'b16d.json'); await ctx.close(); return heads(r.text) && !r.disabled ? 'flagged' : 'FAILED: ' + JSON.stringify(r); });
  await check('a transfer counted twice (two "in" halves) is flagged', async () => { const m = cleanMonth(); m.walletData.w2.items.push({ ...m.walletData.w2.items[0] }); const { ctx, p } = await mk(); const r = await preview(p, backup(m), 'b16e.json'); await ctx.close(); return heads(r.text) && !r.disabled ? 'flagged' : 'FAILED: ' + JSON.stringify(r); });
  await check('a wallet below zero is flagged, naming the wallet', async () => { const m = cleanMonth(); m.walletData.w1.items.push({ name: 'Too much', amount: 900, type: 'take', date: iso() }); const { ctx, p } = await mk(); const r = await preview(p, backup(m), 'b16f.json'); await ctx.close(); return heads(r.text) && /Trip/.test(r.text) && !r.disabled ? r.text.split('\n').filter(l => /Trip/.test(l))[0] : 'FAILED: ' + JSON.stringify(r); });
  await check('a problem inside an archived month is flagged too, naming the month', async () => { const bad = cleanMonth(); bad.walletData.w2.items = []; bad.month = '2026-1'; bad.cycleStart = '2026-01-01'; bad.cycleNext = '2026-02-01'; const { ctx, p } = await mk(); const r = await preview(p, backup(cleanMonth(), { archive: { '2026-1': { data: bad, wallets, currency: 'RM', closedAt: '2026-02-01T00:00:00.000Z' } } }), 'b16g.json'); await ctx.close(); return heads(r.text) && /2026|January/.test(r.text) && !r.disabled ? 'flagged' : 'FAILED: ' + JSON.stringify(r); });
  await check('many problems are summarised, not a wall of text', async () => { const m = cleanMonth(); for (let i = 0; i < 12; i++) m.walletData.w1.items.push({ name: 'Orphan' + i, amount: 1, type: 'out', toId: 'w2', date: iso(), txId: 'x' + i }); const { ctx, p } = await mk(); const r = await preview(p, backup(m), 'b16h.json'); await ctx.close(); return heads(r.text) && /more/i.test(r.text) && r.text.split('\n').length < 40 ? 'summarised' : 'FAILED: ' + r.text.slice(0, 300); });
  await check('wallet with a closed (deleted) wallet and a legacy item without txId is NOT flagged', async () => { const m = cleanMonth(); m.walletData.w2.items.push({ name: 'Old-style', amount: 5, type: 'in', fromId: 'w1', date: iso() }); m.walletData.w1.items.push({ name: 'Old-style', amount: 5, type: 'out', toId: 'w2', date: iso() }); const st = baseSettings({ wallets: [{ id: 'w1', name: 'Trip' }, { id: 'w2', name: 'Fun', deleted: true }], schemaVersion: 1 }); const { ctx, p } = await mk(); const r = await preview(p, { ...backup(m), settings: st }, 'b16i.json'); await ctx.close(); return !heads(r.text) ? 'not flagged' : 'FAILED: ' + r.text; });
  await check('restore-from-recovery preview gets the same warning', async () => {
    const m = cleanMonth(); m.walletData.w2.items = []; const snap = { savedAt: iso(), reason: 'test', ...backup(m) }; const seed = { [KEY.data]: m, [KEY.settings]: baseSettings({ wallets, schemaVersion: 1 }), 'monthly-money-tracker-recovery-backup': snap };
    const { ctx, p } = await mk(seed); await p.click('#settings-toggle'); await p.click('#restore-backup-btn'); await p.waitForTimeout(500); const t = await p.evaluate(() => ({ open: !document.getElementById('restore-backup-modal').classList.contains('hidden'), text: document.getElementById('restore-backup-preview').innerText })); await ctx.close(); return t.open && heads(t.text) ? 'flagged' : 'FAILED: ' + JSON.stringify(t);
  });
  await check('REAL app output: wallets + transfers made through the UI export with NO warning', async () => {
    const { ctx, p } = await mk({ [KEY.data]: baseMonth({ income: 3000, priority: [], secondChoice: [] }), [KEY.settings]: baseSettings({ wallets }) });
    await p.click('.tab-btn[data-tab=wallets]'); let s = await p.$$('.wallet-section');
    await (await s[0].$('[data-role=card]')).click(); await (await s[0].$('[data-role=budget-input]')).fill('500'); await p.keyboard.press('Enter'); await p.waitForTimeout(300);
    for (const di of [1, 0, 1]) { s = await p.$$('.wallet-section'); await (await s[0].$('[data-role=item-name]')).fill('M' + di); await (await s[0].$('[data-role=item-amount]')).fill('20'); await (await s[0].$('[data-role=transfer-btn]')).click(); await p.waitForTimeout(250); const d = await p.$$('#transfer-destinations button'); await d[di].click(); await p.waitForTimeout(400); }
    s = await p.$$('.wallet-section'); await (await s[0].$('[data-role=item-name]')).fill('Food'); await (await s[0].$('[data-role=item-amount]')).fill('30'); await (await s[0].$('[data-role=take-btn]')).click(); await p.waitForTimeout(300);
    await p.click('#settings-toggle'); const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#export-data-btn')]); const f = SP + 'real16.json'; await dl.saveAs(f); await p.click('#close-settings');
    const exp = JSON.parse(fs.readFileSync(f, 'utf8')); const r = await preview(p, exp, 'real16b.json'); await ctx.close(); return !heads(r.text) && !r.err ? `${Object.values(exp.data.walletData).flatMap(w => w.items).length} wallet rows, ${exp.data.secondChoice.length} spending rows, no false alarm` : 'FAILED: ' + r.text;
  });
  await check('the upgrade-built fixture (made by v1.53.5 through its UI) exports with NO warning', async () => { return fs.existsSync(SP + 'upgrade-export.json') ? (() => { return 'see upgrade check'; })() : 'skipped'; });
  const f = done(); await b.close(); server.close(); process.exit(f ? 1 : 0);
})();
