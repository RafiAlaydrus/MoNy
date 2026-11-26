const { chromium } = require('playwright');
const fs = require('fs');
const { serve, reporter, openApp, KEY, baseSettings, baseMonth } = require('./lib');
const { TMP: SP, ROOT, BASELINE, oldTree } = require('./lib');
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1';
const seed = () => ({ [KEY.data]: baseMonth(), [KEY.settings]: baseSettings() });
// browser stubs: standalone display mode + Web Share behaviour
const shareInit = ({ standalone, canShare, share }) => `() => {
  window.__shared = [];
  const mm = window.matchMedia.bind(window);
  window.matchMedia = q => /display-mode:\\s*standalone/.test(q) ? { matches: ${standalone}, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} } : mm(q);
  Object.defineProperty(navigator, 'standalone', { configurable: true, value: ${standalone} });
  ${canShare === null ? '' : `navigator.canShare = d => ${canShare};`}
  ${share === null ? '' : `navigator.share = async d => { window.__shared.push({ files: (d.files || []).map(f => ({ name: f.name, type: f.type, size: f.size })), title: d.title }); window.__lastFile = d.files && d.files[0]; ${share} };`}
}`;
const mk = s => eval('(' + s + ')');
const clickExport = async p => { await p.click('#settings-toggle'); await p.waitForTimeout(250); await p.click('#export-data-btn'); await p.waitForTimeout(600); };
const lastExport = p => p.evaluate(() => localStorage.getItem('mony-last-export'));
(async () => {
  const { server, base } = await serve(); const b = await chromium.launch(); const { check, done } = reporter();

  await check('normal browser: downloads a file named with date AND time', async () => {
    const { ctx, p } = await openApp(b, base, { seed: seed() }); await p.click('#settings-toggle'); const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#export-data-btn')]);
    const name = dl.suggestedFilename(); const f = SP + 'x17.json'; await dl.saveAs(f); const j = JSON.parse(fs.readFileSync(f, 'utf8')); const le = await lastExport(p); await ctx.close();
    return /^money-tracker-\d{4}-\d{2}-\d{2}-\d{6}\.json$/.test(name) && j.data && j.settings && le ? name : 'FAILED: ' + name;
  });
  await check('two exports in the same month get different names (no overwrite)', async () => {
    const { ctx, p } = await openApp(b, base, { seed: seed() }); await p.click('#settings-toggle'); const names = [];
    for (let i = 0; i < 2; i++) { const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#export-data-btn')]); names.push(dl.suggestedFilename()); await p.waitForTimeout(1100); }
    await ctx.close(); return names[0] !== names[1] ? names.join('  vs  ') : 'FAILED: ' + names;
  });
  await check('endless mode file keeps its own prefix', async () => {
    const s = seed(); s[KEY.settings].cycleEnabled = false; s[KEY.data].endless = true; const { ctx, p } = await openApp(b, base, { seed: s }); await p.click('#settings-toggle'); const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#export-data-btn')]); const n = dl.suggestedFilename(); await ctx.close(); return /^mony-endless-\d{4}-\d{2}-\d{2}-\d{6}\.json$/.test(n) ? n : 'FAILED: ' + n;
  });
  await check('iPhone home-screen app: opens the share sheet with the file; no download; counts as backed up', async () => {
    const { ctx, p } = await openApp(b, base, { seed: seed(), userAgent: IPHONE, init: mk(shareInit({ standalone: true, canShare: 'true', share: '' })) });
    let downloaded = false; p.on('download', () => { downloaded = true; }); await clickExport(p);
    const sh = await p.evaluate(() => window.__shared); const txt = await p.evaluate(async () => window.__lastFile ? await window.__lastFile.text() : ''); const le = await lastExport(p); await ctx.close();
    let ok = false; try { const j = JSON.parse(txt); ok = j.data && j.settings && j.formatVersion === 2; } catch {}
    return sh.length === 1 && sh[0].files.length === 1 && /\.json$/.test(sh[0].files[0].name) && sh[0].files[0].type === 'application/json' && !downloaded && ok && le ? `shared ${sh[0].files[0].name} (${sh[0].files[0].size} bytes)` : 'FAILED: ' + JSON.stringify({ sh, downloaded, ok, le });
  });
  await check('share sheet cancelled: NOT counted as backed up, clear message, no download', async () => {
    const { ctx, p } = await openApp(b, base, { seed: seed(), userAgent: IPHONE, init: mk(shareInit({ standalone: true, canShare: 'true', share: "throw Object.assign(new Error('cancel'), { name: 'AbortError' });" })) });
    let downloaded = false; p.on('download', () => { downloaded = true; }); await clickExport(p); const le = await lastExport(p); const note = await p.evaluate(() => { const t = document.getElementById('undo-toast'); return t.classList.contains('hidden') ? '' : document.getElementById('undo-text').textContent; }); await ctx.close();
    return !le && !downloaded && /not saved|cancel/i.test(note) ? note : 'FAILED: ' + JSON.stringify({ le, downloaded, note });
  });
  await check('share fails for another reason: falls back to a normal download and counts it', async () => {
    const { ctx, p } = await openApp(b, base, { seed: seed(), userAgent: IPHONE, init: mk(shareInit({ standalone: true, canShare: 'true', share: "throw Object.assign(new Error('no'), { name: 'NotAllowedError' });" })) });
    await p.click('#settings-toggle'); const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 4000 }), p.click('#export-data-btn')]); const le = await lastExport(p); await ctx.close(); return le && /\.json$/.test(dl.suggestedFilename()) ? 'fell back to download' : 'FAILED';
  });
  await check('iPhone home-screen app but files cannot be shared: normal download', async () => {
    const { ctx, p } = await openApp(b, base, { seed: seed(), userAgent: IPHONE, init: mk(shareInit({ standalone: true, canShare: 'false', share: '' })) });
    await p.click('#settings-toggle'); const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 4000 }), p.click('#export-data-btn')]); const sh = await p.evaluate(() => window.__shared.length); await ctx.close(); return sh === 0 && dl ? 'download' : 'FAILED';
  });
  await check('iPhone in Safari (not installed): normal download, share sheet not used', async () => {
    const { ctx, p } = await openApp(b, base, { seed: seed(), userAgent: IPHONE, init: mk(shareInit({ standalone: false, canShare: 'true', share: '' })) });
    await p.click('#settings-toggle'); const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 4000 }), p.click('#export-data-btn')]); const sh = await p.evaluate(() => window.__shared.length); await ctx.close(); return sh === 0 && dl ? 'download' : 'FAILED';
  });
  await check('desktop installed app: normal download (share sheet is only for iPhone/iPad)', async () => {
    const { ctx, p } = await openApp(b, base, { seed: seed(), init: mk(shareInit({ standalone: true, canShare: 'true', share: '' })) });
    await p.click('#settings-toggle'); const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 4000 }), p.click('#export-data-btn')]); const sh = await p.evaluate(() => window.__shared.length); await ctx.close(); return sh === 0 && dl ? 'download' : 'FAILED';
  });
  await check('file that cannot be created: still reported honestly, not counted (v1.53.5 behaviour kept)', async () => {
    const { ctx, p } = await openApp(b, base, { seed: seed(), init: () => { URL.createObjectURL = () => { throw new Error('no memory'); }; } }); await p.click('#settings-toggle'); await p.click('#export-data-btn'); await p.waitForTimeout(500);
    const le = await lastExport(p); const dlg = await p.evaluate(() => !document.getElementById('app-dialog').classList.contains('hidden') ? document.getElementById('app-dialog-title').textContent : ''); await ctx.close(); return !le && /not saved/i.test(dlg) ? dlg : 'FAILED: ' + JSON.stringify({ le, dlg });
  });
  await check('exported file still imports (format unchanged)', async () => {
    const { ctx, p } = await openApp(b, base, { seed: seed() }); await p.click('#settings-toggle'); const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#export-data-btn')]); const f = SP + 'imp17.json'; await dl.saveAs(f);
    await p.setInputFiles('#import-file', f); await p.waitForTimeout(500); const r = await p.evaluate(() => ({ err: document.getElementById('import-error').textContent.trim(), disabled: document.getElementById('confirm-import').disabled })); await ctx.close(); return !r.err && !r.disabled;
  });
  const f = done(); await b.close(); server.close(); process.exit(f ? 1 : 0);
})();
