/* While a sheet or dialog is open, dragging must not move the screen behind
   it - but lists inside a sheet that really scroll must still scroll, and the
   normal page must scroll as usual. Uses real touch input on an emulated iPhone. */
const { chromium, devices } = require('playwright');
const { serve, reporter, KEY, baseSettings, baseMonth } = require('./lib');
(async () => {
  const { server, base } = await serve(); const b = await chromium.launch(); const { check, done } = reporter();
  const many = Array.from({ length: 40 }, (_, i) => ({ name: 'Item ' + i, category: 'Food / Drink', amount: 5 + i, type: 'take', date: new Date().toISOString() }));
  const cats = ['Bills', ...Array.from({ length: 22 }, (_, i) => 'Cat ' + (i + 1)), 'Others'];
  const ctx = await b.newContext({ ...devices['iPhone 13'], serviceWorkers: 'block' }); const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(([s]) => { if (!sessionStorage.getItem('x')) { sessionStorage.setItem('x', 1); localStorage.setItem('monthly-money-tracker-onboarding', JSON.stringify({ version: 1, status: 'skipped' })); for (const [k, v] of Object.entries(s)) localStorage.setItem(k, JSON.stringify(v)); } },
    [{ [KEY.data]: baseMonth({ secondChoice: many }), [KEY.settings]: baseSettings({ schemaVersion: 1, categories: { priority: cats, secondChoice: ['Food / Drink', 'Transport', 'Others'] } }) }]);
  await p.goto(base); await p.waitForTimeout(1200);
  await p.evaluate(() => { document.getElementById('updated-banner')?.classList.add('hidden'); window.__prevented = []; document.addEventListener('touchmove', e => window.__prevented.push(e.defaultPrevented)); });
  const cdp = await ctx.newCDPSession(p);
  async function drag(x, y1, y2) {
    await p.evaluate(() => { window.__prevented = []; });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: y1 }] });
    const steps = 8; for (let i = 1; i <= steps; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y1 + (y2 - y1) * i / steps }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await p.waitForTimeout(350);
    const pr = await p.evaluate(() => window.__prevented);  return pr.length ? pr.every(Boolean) ? 'blocked' : pr.some(Boolean) ? 'partly' : 'allowed' : 'no events';
  }
  // a fling keeps scrolling after the finger lifts: stop it before the next check
  const settle = async sel => { await p.waitForTimeout(1500); await p.evaluate(s => { const el = document.querySelector(s); el.scrollTo({ top: 0, behavior: 'instant' }); }, sel); await p.waitForTimeout(200); };
  const centre = async sel => { const r = await p.locator(sel).first().boundingBox(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, top: r.y, bottom: r.y + r.height }; };

  await check('no sheet open: the page scrolls normally', async () => {
    await p.locator('.tab-btn[data-tab=spending]').tap(); await p.waitForTimeout(300);
    const y0 = await p.evaluate(() => scrollY); const r = await drag(200, 600, 250); const y1 = await p.evaluate(() => scrollY);
    return r === 'allowed' && y1 > y0 ? `drag allowed, page scrolled ${y0} -> ${y1}` : `FAILED: ${r}, scrollY ${y0} -> ${y1}`;
  });
  await p.evaluate(() => scrollTo(0, 0)); await p.locator('.tab-btn[data-tab=home]').tap(); await p.waitForTimeout(300);
  // open Settings -> Edit Categories -> + Add Bill Category, keyboard focus in the name field
  await p.locator('#settings-toggle').tap(); await p.waitForTimeout(300);
  await check('Settings sheet still scrolls', async () => {
    const card = '#settings-panel .settings-panel-card'; const s0 = await p.evaluate(c => document.querySelector(c).scrollTop + (document.querySelector('.settings-groups')?.scrollTop || 0), card);
    const c = await centre(card); const r = await drag(c.x, c.y + 150, c.y - 150);
    const s1 = await p.evaluate(c => document.querySelector(c).scrollTop + (document.querySelector('.settings-groups')?.scrollTop || 0), card);
    return r !== 'blocked' && s1 > s0 ? `scrolled ${s0} -> ${s1}` : `FAILED: ${r}, ${s0} -> ${s1}`;
  });
  await p.locator('#open-category-panel-btn').tap(); await p.waitForTimeout(400);
  await check('long category list scrolls inside its sheet', async () => {
    const card = '#category-panel .modal-card'; const s0 = await p.evaluate(c => document.querySelector(c).scrollTop, card);
    const c = await centre(card); const r = await drag(c.x, c.y + 120, c.y - 120); const s1 = await p.evaluate(c => document.querySelector(c).scrollTop, card);
    return r !== 'blocked' && s1 > s0 ? `scrolled ${s0} -> ${s1}` : `FAILED: ${r}, ${s0} -> ${s1}`;
  });
  await check('...and at its bottom, dragging further up does not pull the screen', async () => {
    await p.waitForTimeout(1500); await p.evaluate(() => { const el = document.querySelector('#category-panel .modal-card'); el.scrollTo({ top: el.scrollHeight, behavior: 'instant' }); }); await p.waitForTimeout(200);
    const c = await centre('#category-panel .modal-card'); const r = await drag(c.x, c.y + 100, c.y - 100);
    return r === 'blocked' && await p.evaluate(() => scrollY) === 0 ? 'blocked' : 'FAILED: ' + r;
  });
  await settle('#category-panel .modal-card');
  await p.locator('#add-cat-priority-btn').tap(); await p.waitForTimeout(400); await p.locator('#add-category-name').fill('Emergenc');
  const where = () => p.evaluate(() => [scrollY, document.querySelector('#category-panel .modal-card').scrollTop, document.querySelector('#add-category-modal .modal-card').scrollTop].join(','));
  await check('"Add to Bills" sheet: dragging on the sheet does not move anything', async () => {
    const c = await centre('#add-category-modal .modal-card'); const s0 = await where(); const r = await drag(c.x, c.y, c.y - 200); const s1 = await where();
    return r === 'blocked' && s0 === s1 ? 'blocked, nothing moved' : `FAILED: ${r} ${s0} -> ${s1}`;
  });
  await check('"Add to Bills" sheet: an up/down drag on the name field (keyboard up) does not move anything', async () => {
    const c = await centre('#add-category-name'); const s0 = await where(); const r = await drag(c.x, c.y, c.y - 200); const s1 = await where();
    return r === 'blocked' && s0 === s1 ? 'blocked, nothing moved' : `FAILED: ${r} ${s0} -> ${s1}`;
  });
  await check('...but a sideways drag along the name field (moving the cursor) is left alone', async () => {
    const c = await centre('#add-category-name'); await p.evaluate(() => { window.__prevented = []; });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: c.x, y: c.y }] });
    for (let i = 1; i <= 6; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: c.x - i * 15, y: c.y + 1 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await p.waitForTimeout(200);
    const pr = await p.evaluate(() => window.__prevented); return pr.length && !pr.some(Boolean) ? 'not blocked' : 'FAILED: ' + JSON.stringify(pr);
  });
  await check('"Add to Bills" sheet: dragging on the dimmed background does not move anything', async () => {
    const c = await centre('#add-category-modal .modal-card'); const y = Math.max(40, c.top - 120); const s0 = await where(); const r = await drag(c.x, y, y + 220); const s1 = await where();
    return r === 'blocked' && s0 === s1 ? 'blocked' : `FAILED: ${r} ${s0} -> ${s1}`;
  });
  await check('typing still works in the name field', async () => {
    await p.locator('#add-category-name').focus(); await p.keyboard.press('End'); await p.locator('#add-category-name').press('y'); return (await p.inputValue('#add-category-name')) === 'Emergency';
  });
  await check('swiping the sheet down still closes it', async () => {
    const c = await centre('#add-category-modal .modal-card'); await drag(c.x, c.top + 20, c.top + 200); await p.waitForTimeout(400);
    return await p.evaluate(() => document.getElementById('add-category-modal').classList.contains('hidden')) ? 'closed' : 'FAILED: still open';
  });
  await check('no page errors', async () => errs.length === 0 ? 'none' : 'FAILED: ' + errs[0]);
  const f = done(); await b.close(); server.close(); process.exit(f ? 1 : 0);
})();
