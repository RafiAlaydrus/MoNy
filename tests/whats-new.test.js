/* The "What's new" card: shown once after an update that brings a new feature,
   never for a fix, never on a fresh install. "Show me" takes the user to the
   feature, "Skip" just closes it, and either way it does not come back. */
const { chromium } = require('playwright');
const { serve, reporter, openApp, KEY, baseSettings, baseMonth, ROOT, TMP } = require('./lib');
const CURRENT = require('fs').readFileSync(require('path').join(ROOT, 'index.html'), 'utf8').match(/setting-version">(v[0-9.]+)/)[1];

(async () => {
  const { server, base } = await serve(); const b = await chromium.launch(); const { check, done } = reporter();
  const seed = (seen) => ({ [KEY.data]: baseMonth(), [KEY.settings]: baseSettings({ schemaVersion: 2 }), ...(seen ? { 'mony-seen-version': seen } : {}) });
  const state = p => p.evaluate(() => ({
    card: !document.getElementById('whats-new').classList.contains('hidden'),
    title: document.getElementById('whats-new-title').textContent,
    list: document.getElementById('whats-new-list').textContent.replace(/\s+/g, ' '),
    banner: !document.getElementById('updated-banner').classList.contains('hidden'),
    key: localStorage.getItem('mony-whats-new'),
    version: document.querySelector('.setting-version').textContent.trim()
  }));

  await check('rule: only feature releases are listed, fixes are not', async () => {
    const r = await openApp(b, base, { seed: seed() });
    const res = await r.p.evaluate(() => {
      const f = window.MoNyWhatsNew.featuresBetween;
      return { fix: f('v1.55.0', 'v1.55.1').length, from154: f('v1.54.1', 'v1.55.0').map(x => x.title), skipped: f('v1.50.0', 'v1.55.3').length, back: f('v1.55.0', 'v1.54.1').length, order: window.MoNyWhatsNew.versionAfter('v1.55.10', 'v1.55.9') };
    });
    await r.ctx.close();
    return res.fix === 0 && res.from154.join() === 'Savings goals' && res.skipped === 1 && res.back === 0 && res.order ? JSON.stringify(res) : 'FAILED: ' + JSON.stringify(res);
  });

  await check('updating from v1.54.1: one card lists every feature since (Savings goals, Coin jars), not the small notice', async () => {
    const r = await openApp(b, base, { seed: seed('v1.54.1') }); await r.p.waitForTimeout(800); const s = await state(r.p);
    await r.ctx.close();
    return s.card && s.title === "What's new" && /Coin jars/.test(s.list) && /Savings goals/.test(s.list) && s.list.indexOf('Coin jars') < s.list.indexOf('Savings goals') && !s.banner && /v1\.55\.0/.test(s.key) && !r.errs.length ? `card lists: newest first` : 'FAILED: ' + JSON.stringify({ s, errs: r.errs });
  });

  await check('updating from v1.56.2: only Coin jars, with its own title and picture', async () => {
    const r = await openApp(b, base, { seed: seed('v1.56.2') }); await r.p.waitForTimeout(800); const s = await state(r.p);
    const art = await r.p.evaluate(() => !!document.querySelector('#whats-new-art svg')); await r.ctx.close();
    return s.card && s.title === 'Coin jars' && art && !/Savings goals/.test(s.list) ? 'Coin jars card with picture' : 'FAILED: ' + JSON.stringify({ s, art });
  });

  await check('Coin jars "Show me" opens Home at the Goals card', async () => {
    const r = await openApp(b, base, { seed: { ...seed('v1.56.2'), [KEY.settings]: baseSettings({ schemaVersion: 3, activeTab: 'spending' }) } }); await r.p.waitForTimeout(800);
    await r.p.click('.whats-new-go'); await r.p.waitForTimeout(800);
    const out = await r.p.evaluate(() => { const g = document.getElementById('goals-section'); const rect = g.getBoundingClientRect(); return { home: !document.getElementById('tab-home').classList.contains('hidden'), spot: g.classList.contains('whats-new-spot'), onScreen: rect.top < innerHeight && rect.bottom > 0 }; });
    await r.ctx.close();
    return out.home && out.spot && out.onScreen && !r.errs.length ? 'Home open, Goals highlighted' : 'FAILED: ' + JSON.stringify({ out, errs: r.errs });
  });
  await check('it floats in the middle of the screen with the picture on top, and a swipe down does not dismiss it', async () => {
    const r = await openApp(b, base, { seed: seed('v1.54.1') }); await r.p.waitForTimeout(900);
    const box = await r.p.evaluate(() => { const c = document.querySelector('#whats-new .modal-card').getBoundingClientRect(); const a = document.querySelector('#whats-new-art svg')?.getBoundingClientRect(); return { top: c.top, bottom: c.bottom, h: innerHeight, artTop: a ? a.top - c.top : null, artW: a ? Math.round(a.width - c.width) : null }; });
    await r.p.mouse.move(195, box.top + 30); await r.p.mouse.down(); await r.p.mouse.move(195, box.top + 300, { steps: 8 }); await r.p.mouse.up(); await r.p.waitForTimeout(500);
    const s = await state(r.p); await r.ctx.close();
    const floating = box.bottom < box.h - 24 && box.top > 24 && box.artTop !== null && box.artTop <= 1 && Math.abs(box.artW) <= 2;
    return floating && s.card ? `card ${Math.round(box.top)}-${Math.round(box.bottom)} of ${box.h}, picture full width on top` : 'FAILED: ' + JSON.stringify({ box, card: s.card });
  });

  await check('"Show me" opens Home at the Goals card and highlights it; the card never comes back', async () => {
    const r = await openApp(b, base, { seed: { ...seed('v1.54.1'), [KEY.settings]: baseSettings({ schemaVersion: 2, activeTab: 'spending' }) } });
    await r.p.waitForTimeout(800);
    await r.p.locator('.whats-new-item', { hasText: 'Savings goals' }).locator('.whats-new-go').click(); await r.p.waitForTimeout(500);
    const after = await r.p.evaluate(() => {
      const g = document.getElementById('goals-section'); const rect = g.getBoundingClientRect();
      return { home: !document.getElementById('tab-home').classList.contains('hidden'), spot: g.classList.contains('whats-new-spot'), onScreen: rect.top < innerHeight && rect.bottom > 0 };
    });
    const s1 = await state(r.p); await r.p.reload(); await r.p.waitForTimeout(1200); const s2 = await state(r.p);
    await r.ctx.close();
    return after.home && after.spot && after.onScreen && !s1.card && s1.key === null && !s2.card && !s2.banner && !r.errs.length
      ? 'went to Goals, gone after reload' : 'FAILED: ' + JSON.stringify({ after, s1, s2, errs: r.errs });
  });

  await check('"Skip" closes it for good', async () => {
    const r = await openApp(b, base, { seed: seed('v1.54.1') }); await r.p.waitForTimeout(800);
    await r.p.click('#whats-new-skip'); await r.p.waitForTimeout(300); const s1 = await state(r.p);
    await r.p.reload(); await r.p.waitForTimeout(1200); const s2 = await state(r.p);
    await r.ctx.close();
    return !s1.card && !s2.card && !s2.banner && s2.key === null ? 'closed, stays closed' : 'FAILED: ' + JSON.stringify({ s1, s2 });
  });

  await check('not dismissed yet: it is still there after a reload', async () => {
    const r = await openApp(b, base, { seed: seed('v1.54.1') }); await r.p.waitForTimeout(800);
    await r.p.reload(); await r.p.waitForTimeout(1200); const s = await state(r.p);
    await r.ctx.close();
    return s.card ? 'still shown' : 'FAILED: ' + JSON.stringify(s);
  });

  await check('a fresh install and an already-current install see no card', async () => {
    const r1 = await openApp(b, base, { seed: seed() }); await r1.p.waitForTimeout(800); const a = await state(r1.p); await r1.ctx.close();
    const r2 = await openApp(b, base, { seed: seed(CURRENT) }); await r2.p.waitForTimeout(800); const c = await state(r2.p); await r2.ctx.close();
    return !a.card && !c.card && !a.banner && !c.banner ? 'nothing shown' : 'FAILED: ' + JSON.stringify({ a, c });
  });

  await check('a fix-only update (this version -> one patch above, not in the list) shows the small notice, not the card', async () => {
    const fs = require('fs'), path = require('path');
    const parts = CURRENT.slice(1).split('.').map(Number); const FIX = `v${parts[0]}.${parts[1]}.${parts[2] + 1}`;
    const dir = path.join(TMP, 'whats-new-fix'); fs.rmSync(dir, { recursive: true, force: true });
    fs.cpSync(ROOT, dir, { recursive: true, filter: src => !/[\\/](\.git|tests|node_modules)([\\/]|$)/.test(src.slice(ROOT.length)) });
    const html = path.join(dir, 'index.html'); fs.writeFileSync(html, fs.readFileSync(html, 'utf8').replace(/setting-version">v[0-9.]+/, `setting-version">${FIX}`));
    const fixSrv = await serve(dir);
    const r = await openApp(b, fixSrv.base, { seed: seed(CURRENT) }); await r.p.waitForTimeout(800); const s = await state(r.p); await r.ctx.close(); fixSrv.server.close();
    return s.version === FIX && !s.card && s.banner ? `${CURRENT} -> ${FIX}: small notice only` : 'FAILED: ' + JSON.stringify({ FIX, s });
  });

  await check('an unanswered card survives a later small update: it still shows, then goes for good once answered', async () => {
    // Saw the feature update (card waiting) on v1.55.0, never answered it, then a fix update arrived.
    const r = await openApp(b, base, { seed: { ...seed('v1.55.0'), 'mony-whats-new': '["v1.55.0"]' } }); await r.p.waitForTimeout(900);
    const s1 = await state(r.p); await r.p.click('#whats-new-skip'); await r.p.waitForTimeout(300);
    await r.p.reload(); await r.p.waitForTimeout(1200); const s2 = await state(r.p); await r.ctx.close();
    return s1.card && /Savings goals/.test(s1.list) && !s1.banner && !s2.card && !s2.banner ? 'card still there after the fix update; gone once skipped' : 'FAILED: ' + JSON.stringify({ s1, s2 });
  });

  await check('it waits for an open dialog to close before showing', async () => {
    const r = await openApp(b, base, { seed: seed('v1.54.1') });
    // reload and raise a dialog the moment the app exists, before the card can show
    await r.p.reload(); await r.p.waitForFunction(() => typeof window.appAlert === 'function'); await r.p.evaluate(() => appAlert('Hold on'));
    await r.p.waitForTimeout(1200); const during = await state(r.p);
    await r.p.locator('#app-dialog button:visible').last().click(); await r.p.waitForTimeout(1200); const after = await state(r.p);
    await r.ctx.close();
    return !during.card && after.card ? 'hidden behind the dialog, shown after' : 'FAILED: ' + JSON.stringify({ during, after });
  });

  await check('the update leaves the records exactly as they were', async () => {
    const r = await openApp(b, base, { seed: seed('v1.54.1') }); await r.p.waitForTimeout(800);
    const d = await r.p.evaluate(k => JSON.parse(localStorage.getItem(k)), KEY.data); await r.ctx.close();
    return JSON.stringify(d) === JSON.stringify(baseMonth()) ? 'unchanged' : 'FAILED';
  });

  const f = done(); await b.close(); server.close(); process.exit(f ? 1 : 0);
})();
