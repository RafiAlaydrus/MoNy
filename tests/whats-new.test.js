/* The "What's new" card: shown once after an update that brings a new feature,
   never for a fix, never on a fresh install. "Show me" takes the user to the
   feature, "Skip" just closes it, and either way it does not come back. */
const { chromium } = require('playwright');
const { serve, reporter, openApp, KEY, baseSettings, baseMonth } = require('./lib');

(async () => {
  const { server, base } = await serve(); const b = await chromium.launch(); const { check, done } = reporter();
  const seed = (seen) => ({ [KEY.data]: baseMonth(), [KEY.settings]: baseSettings({ schemaVersion: 2 }), ...(seen ? { 'mony-seen-version': seen } : {}) });
  const state = p => p.evaluate(() => ({
    card: !document.getElementById('whats-new').classList.contains('hidden'),
    title: document.getElementById('whats-new-title').textContent,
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

  await check('updating from v1.54.1: the card shows "Savings goals", not the small notice', async () => {
    const r = await openApp(b, base, { seed: seed('v1.54.1') }); await r.p.waitForTimeout(800); const s = await state(r.p);
    await r.ctx.close();
    return s.card && s.title === 'Savings goals' && !s.banner && s.key === '["v1.55.0"]' && !r.errs.length ? `card: "${s.title}"` : 'FAILED: ' + JSON.stringify({ s, errs: r.errs });
  });

  await check('"Show me" opens Home at the Goals card and highlights it; the card never comes back', async () => {
    const r = await openApp(b, base, { seed: { ...seed('v1.54.1'), [KEY.settings]: baseSettings({ schemaVersion: 2, activeTab: 'spending' }) } });
    await r.p.waitForTimeout(800);
    await r.p.click('.whats-new-go'); await r.p.waitForTimeout(500);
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
    const r2 = await openApp(b, base, { seed: seed('v1.55.0') }); await r2.p.waitForTimeout(800); const c = await state(r2.p); await r2.ctx.close();
    return !a.card && !c.card && !a.banner && !c.banner ? 'nothing shown' : 'FAILED: ' + JSON.stringify({ a, c });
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
