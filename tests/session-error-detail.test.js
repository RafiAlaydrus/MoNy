/* When a fault stops MoNy loading, the "Editing paused" panel names the error
   and where it happened, in small print, so a screenshot is enough to fix it. */
const { chromium } = require('playwright');
const { serve, reporter } = require('./lib');
(async () => {
  const { server, base } = await serve(); const b = await chromium.launch(); const { check, done } = reporter();
  await check('a start-up fault shows "Editing paused" with the error and its place', async () => {
    const p = await b.newPage();
    await p.route('**/js/09-tabs-history.js', async r => { const res = await r.fetch(); r.fulfill({ response: res, body: (await res.text()) + '\nnull.boom;' }); });
    await p.goto(base); await p.waitForTimeout(2000);
    const r = await p.evaluate(() => ({ shown: !document.getElementById('session-blocker').classList.contains('hidden'), detail: document.getElementById('session-detail').textContent, visible: !document.getElementById('session-detail').classList.contains('hidden') }));
    await p.close();
    return r.shown && r.visible && /boom/.test(r.detail) && /app\.bundle\.js:\d+/.test(r.detail) ? r.detail : 'FAILED: ' + JSON.stringify(r);
  });
  await check('a normal start shows no panel and no detail', async () => {
    const p = await b.newPage(); await p.goto(base); await p.waitForTimeout(1500);
    const r = await p.evaluate(() => ({ shown: !document.getElementById('session-blocker').classList.contains('hidden'), detail: document.getElementById('session-detail').classList.contains('hidden') }));
    await p.close(); return !r.shown && r.detail ? 'clean' : 'FAILED: ' + JSON.stringify(r);
  });
  const f = done(); await b.close(); server.close(); process.exit(f ? 1 : 0);
})();
