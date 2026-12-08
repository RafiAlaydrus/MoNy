/* Coin jars: every savings goal is drawn as a jar with a stack of coins whose
   height is the share of the target saved. Adding money drops coins in,
   taking money out lifts them away, a full jar lights up, and none of it
   touches the records. Also guards the start-up path: opening the app with
   goals already saved must never stop on "Editing paused". */
const { chromium } = require('playwright');
const { serve, reporter, openApp, KEY, baseSettings, baseMonth } = require('./lib');

(async () => {
  const { server, base } = await serve(); const b = await chromium.launch(); const { check, done } = reporter();
  const now = new Date().toISOString();
  const goals = () => [
    { id: 'g1', name: 'Trip', target: 300, by: null, saved: 120, createdAt: now },
    { id: 'g2', name: 'Laptop', target: 3500, by: null, saved: 3500, reachedAt: now, createdAt: now },
    { id: 'g3', name: 'Tiny', target: 1000, by: null, saved: 1, createdAt: now },
    { id: 'g4', name: 'Almost', target: 100, by: null, saved: 99.99, createdAt: now }
  ];
  const seed = () => ({ [KEY.data]: baseMonth(), [KEY.settings]: baseSettings({ schemaVersion: 3, goals: goals() }) });
  const jar = (p, id) => p.evaluate(id => { const j = document.querySelector(`.goal-tile[data-goal-id="${id}"] .goal-jar`); return j ? { coins: j.querySelectorAll('.goal-coin').length, full: j.classList.contains('goal-jar-full'), badge: !!j.querySelector('.goal-jar-badge') } : null; }, id);
  const blocked = p => p.evaluate(() => { const s = document.getElementById('session-blocker'); return !!s && !s.classList.contains('hidden') && s.offsetParent !== null; });

  const { ctx, p, errs } = await openApp(b, base, { seed: seed() });
  await check('opening the app with goals already saved: no "Editing paused", no errors', async () => {
    const bl = await blocked(p); return !bl && !errs.length ? 'opened normally' : 'FAILED: ' + JSON.stringify({ bl, errs });
  });
  await check('each goal is a jar whose coin stack matches the share saved', async () => {
    const r = { trip: await jar(p, 'g1'), laptop: await jar(p, 'g2'), tiny: await jar(p, 'g3'), almost: await jar(p, 'g4') };
    const ok = r.trip.coins === 6 && !r.trip.full && r.laptop.coins === 14 && r.laptop.full && r.laptop.badge && r.tiny.coins === 1 && r.almost.coins === 13 && !r.almost.full;
    return ok ? '40% = 6 of 14, full = 14 with FULL, RM 1 = 1 coin, 99.99% = 13 (never full early)' : 'FAILED: ' + JSON.stringify(r);
  });
  await check('jars sit two to a row', async () => {
    const r = await p.evaluate(() => [...document.querySelectorAll('.goal-tile')].map(t => Math.round(t.getBoundingClientRect().top)));
    return r[0] === r[1] && r[2] === r[3] && r[2] > r[0] ? 'two per row' : 'FAILED: ' + JSON.stringify(r);
  });
  await check('a single goal sits in the middle of the card, not on the left', async () => {
    const r = await openApp(b, base, { seed: { [KEY.data]: baseMonth(), [KEY.settings]: baseSettings({ schemaVersion: 3, goals: [goals()[0]] }) } });
    const m = await r.p.evaluate(() => { const l = document.getElementById('goals-list').getBoundingClientRect(), t = document.querySelector('.goal-tile').getBoundingClientRect(); return { left: Math.round(t.left - l.left), right: Math.round(l.right - t.right), w: Math.round(t.width), list: Math.round(l.width) }; });
    await r.ctx.close();
    return Math.abs(m.left - m.right) <= 1 && m.w < m.list * 0.6 ? `centred (${m.left}px each side, ${m.w}px wide)` : 'FAILED: ' + JSON.stringify(m);
  });
  await check('adding money drops coins into the sheet jar and the Home jar, and the stack rises', async () => {
    await p.click('.goal-tile[data-goal-id="g1"]'); await p.waitForTimeout(400);
    const before = await p.evaluate(() => document.querySelectorAll('#goal-sheet-jar .goal-coin').length);
    await p.fill('#goal-amount', '60'); await p.click('#goal-add-money'); await p.waitForTimeout(60);
    const moving = await p.evaluate(() => ({ sheet: document.querySelectorAll('#goal-sheet-jar .goal-coin').length, falling: document.getAnimations().filter(a => a.effect?.target?.closest?.('#goal-sheet-jar')).length, tile: document.getAnimations().filter(a => a.effect?.target?.closest?.('.goal-tile[data-goal-id="g1"]')).length }));
    await p.waitForTimeout(1500);
    const after = await p.evaluate(() => ({ sheet: document.querySelectorAll('#goal-sheet-jar .goal-coin').length, running: document.getAnimations().filter(a => a.effect?.target?.closest?.('.goal-jar')).length }));
    const ok = before === 6 && moving.sheet === 10 && moving.falling === 4 && moving.tile === 2 && after.sheet === 10 && after.running === 0 && (await jar(p, 'g1')).coins === 8;
    return ok ? `sheet 6 -> 10 coins (4 fell), Home jar 2 fell (6 -> 8 of 14)` : 'FAILED: ' + JSON.stringify({ before, moving, after });
  });
  await check('taking money out lifts coins away and leaves none behind', async () => {
    await p.fill('#goal-amount', '120'); await p.click('#goal-take-out'); await p.waitForTimeout(60);
    const mid = await p.evaluate(() => document.querySelectorAll('#goal-sheet-jar .goal-coin').length);
    await p.waitForTimeout(1300);
    const end = await p.evaluate(() => document.querySelectorAll('#goal-sheet-jar .goal-coin').length);
    const s = await p.evaluate(k => JSON.parse(localStorage.getItem(k)).goals.find(g => g.id === 'g1').saved, KEY.settings);
    return mid > end && end === 3 && s === 60 ? `${mid} while lifting, ${end} after, RM 60 left` : 'FAILED: ' + JSON.stringify({ mid, end, s });
  });
  await check('filling it: the last coins land, the lid lights up, then Goal reached', async () => {
    await p.fill('#goal-amount', '240'); await p.click('#goal-add-money'); await p.waitForTimeout(150);
    const early = await p.isVisible('#goal-done');
    const full = await p.evaluate(() => document.getElementById('goal-sheet-jar').classList.contains('goal-jar-full'));
    await p.waitForSelector('#goal-done:not(.hidden)', { timeout: 5000 }).catch(() => {});
    const shown = await p.isVisible('#goal-done'); await p.click('#goal-done-ok'); await p.waitForTimeout(300);
    const tile = await jar(p, 'g1');
    return !early && full && shown && tile.full && tile.coins === 14 ? 'coins first, then the celebration; Home jar full' : 'FAILED: ' + JSON.stringify({ early, full, shown, tile });
  });
  await check('the books still balance and no page errors', async () => {
    const ok = await p.evaluate(() => reconciles(data, allWallets())); return ok && !errs.length ? 'balanced' : 'FAILED: ' + JSON.stringify({ ok, errs });
  });
  await ctx.close();

  await check('Reduce Motion: no falling coins, the stack just updates', async () => {
    const ctx2 = await b.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', reducedMotion: 'reduce' }); const p2 = await ctx2.newPage();
    await p2.addInitScript(([s]) => { if (!sessionStorage.getItem('x')) { sessionStorage.setItem('x', 1); localStorage.setItem('monthly-money-tracker-onboarding', JSON.stringify({ version: 1, status: 'skipped' })); for (const [k, v] of Object.entries(s)) localStorage.setItem(k, JSON.stringify(v)); } }, [seed()]);
    await p2.goto(base); await p2.waitForTimeout(1000);
    await p2.click('.goal-tile[data-goal-id="g1"]'); await p2.waitForTimeout(400); await p2.fill('#goal-amount', '60'); await p2.click('#goal-add-money'); await p2.waitForTimeout(60);
    const r = await p2.evaluate(() => ({ anims: document.getAnimations().filter(a => a.effect?.target?.closest?.('.goal-jar')).length, coins: document.querySelectorAll('#goal-sheet-jar .goal-coin').length }));
    await ctx2.close();
    return r.anims === 0 && r.coins === 10 ? 'updated without motion' : 'FAILED: ' + JSON.stringify(r);
  });

  await check('opening the app leaves the records exactly as they were', async () => {
    const r = await openApp(b, base, { seed: seed() });
    const st = await r.p.evaluate(k => ({ d: JSON.parse(localStorage.getItem(k.data)), s: JSON.parse(localStorage.getItem(k.settings)) }), KEY); await r.ctx.close();
    return JSON.stringify(st.d) === JSON.stringify(baseMonth()) && JSON.stringify(st.s.goals) === JSON.stringify(goals()) ? 'unchanged' : 'FAILED';
  });

  const f = done(); await b.close(); server.close(); process.exit(f ? 1 : 0);
})();
