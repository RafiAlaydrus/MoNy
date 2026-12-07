/* An update installs by reloading the page. The page being replaced can still
   hold the one-tab editing lock for a moment (iPhone especially), and asking
   for it only once showed "Editing paused - already open in another tab"
   after every update. A reload now waits up to 3 seconds for it; a genuine
   second tab is still paused straight away. */
const { chromium } = require('playwright');
const { serve, reporter, KEY, baseSettings, baseMonth } = require('./lib');
(async () => {
  const { server, base } = await serve(); const b = await chromium.launch(); const { check, done } = reporter();
  const seed = { [KEY.data]: baseMonth(), [KEY.settings]: baseSettings({ schemaVersion: 3 }) };
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  await ctx.addInitScript(([s]) => { if (!localStorage.getItem('monthly-money-tracker')) { localStorage.setItem('monthly-money-tracker-onboarding', JSON.stringify({ version: 1, status: 'skipped' })); for (const [k, v] of Object.entries(s)) localStorage.setItem(k, JSON.stringify(v)); } }, [seed]);
  const blocker = p => p.evaluate(() => !document.getElementById('session-blocker').classList.contains('hidden') ? document.getElementById('session-message').textContent : '');
  const ready = p => p.evaluate(() => typeof window.showTab === 'function' && !document.getElementById('app-loading'));

  const a = await ctx.newPage(); await a.goto(base); await a.waitForTimeout(1200);
  const bp = await ctx.newPage(); const errs = []; bp.on('pageerror', e => errs.push(e.message));
  await check('a second tab is paused straight away', async () => {
    await bp.goto(base); await bp.waitForTimeout(1200); const m = await blocker(bp);
    return /already open/.test(m) ? 'paused' : 'FAILED: ' + m;
  });
  await check('a reload while the old page still holds the lock for a moment: waits, then opens normally', async () => {
    const reloading = bp.reload(); setTimeout(() => a.close(), 1000); await reloading;
    await bp.waitForTimeout(2500); const m = await blocker(bp); const r = await ready(bp);
    return !m && r ? 'opened once the old page let go' : 'FAILED: ' + JSON.stringify({ m, r });
  });
  await check('the same after an automatic update (marked in session storage)', async () => {
    const c = await ctx.newPage(); await c.goto(base); await c.waitForTimeout(1000);
    await bp.evaluate(() => sessionStorage.setItem('mony-updating-from', 'v0.0.1'));
    // bp holds the lock now; c is paused. Hand over: c reloads while bp closes a moment later.
    const reloading = c.evaluate(() => { sessionStorage.setItem('mony-updating-from', 'v0.0.1'); location.reload(); }).catch(() => {});
    await reloading; setTimeout(() => bp.close(), 800);
    await c.waitForTimeout(3000); const m = await blocker(c); const r = await ready(c); await c.close();
    return !m && r ? 'opened' : 'FAILED: ' + JSON.stringify({ m, r });
  });
  await check('a reload while another tab really keeps it: paused after the wait, with the usual message', async () => {
    const keep = await ctx.newPage(); await keep.goto(base); await keep.waitForTimeout(1200);
    const d = await ctx.newPage(); await d.goto(base); await d.waitForTimeout(800); await d.reload();
    await d.waitForTimeout(1500); const early = await blocker(d); await d.waitForTimeout(2500); const late = await blocker(d);
    await d.close(); await keep.close();
    return !early && /already open/.test(late) ? 'waited, then paused' : 'FAILED: ' + JSON.stringify({ early, late });
  });
  await check('no page errors', async () => errs.length ? 'FAILED: ' + errs[0] : 'none');
  const f = done(); await b.close(); server.close(); process.exit(f ? 1 : 0);
})();
