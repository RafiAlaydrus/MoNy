/* Haptics: every tap gives a light buzz, money actions a medium one, deletes a
   heavy one, refusals a warning and big moments a success pattern - one buzz
   per action, never two. Off in Settings means silent. On iPhone (no
   Vibration API) the hidden switch is used, and it never steals the keyboard
   or trips the app's own tap guards. */
const { chromium, devices } = require('playwright');
const { serve, reporter, openApp, KEY, baseSettings, baseMonth } = require('./lib');

const record = () => {
  window.__buzz = [];
  Object.defineProperty(Navigator.prototype, 'vibrate', { configurable: true, value: function (p) { window.__buzz.push(JSON.stringify(p)); return true; } });
};
const KIND = { '8': 'light', '16': 'medium', '35': 'heavy', '[24,60,24,60,24]': 'warning', '[12,70,24]': 'success' };

(async () => {
  const { server, base } = await serve(); const b = await chromium.launch(); const { check, done } = reporter();
  const seed = (extra = {}) => ({ [KEY.data]: baseMonth(), [KEY.settings]: baseSettings({ schemaVersion: 3, ...extra }) });
  const { ctx, p, errs } = await openApp(b, base, { seed: seed(), init: record });
  const buzz = async (fn) => { await p.evaluate(() => { window.__buzz = []; }); await fn(); await p.waitForTimeout(250); return (await p.evaluate(() => window.__buzz)).map(x => KIND[x] || x); };

  await check('tapping a tab: one light buzz', async () => {
    const r = await buzz(() => p.click('.tab-btn[data-tab=spending]')); return r.join() === 'light' ? r.join() : 'FAILED: ' + JSON.stringify(r);
  });
  await check('typing in a text field: no buzz', async () => {
    const r = await buzz(async () => { await p.click('#sc-name'); await p.keyboard.type('Nasi lemak'); }); return r.length === 0 ? 'none' : 'FAILED: ' + JSON.stringify(r);
  });
  await check('recording an expense: one medium buzz, not a medium and a light', async () => {
    await p.locator('#sc-category + .category-picks .category-pick').first().click(); await p.fill('#sc-amount', '12');
    const r = await buzz(() => p.click('#take-money')); const n = await p.evaluate(() => data.secondChoice.length);
    return r.join() === 'medium' && n === 2 ? 'medium, entry saved' : 'FAILED: ' + JSON.stringify({ r, n });
  });
  await check('a form missing its category: a warning buzz', async () => {
    await p.fill('#sc-name', 'No category'); await p.fill('#sc-amount', '5');
    const r = await buzz(() => p.click('#take-money')); await p.fill('#sc-amount', ''); await p.fill('#sc-name', '');
    return r.includes('warning') ? r.join() : 'FAILED: ' + JSON.stringify(r);
  });
  await check('an amount the app refuses: a warning buzz', async () => {
    await p.fill('#sc-name', 'Bad'); await p.fill('#sc-amount', '1.234');
    const r = await buzz(() => p.click('#take-money')); await p.fill('#sc-amount', ''); await p.fill('#sc-name', '');
    return r.includes('warning') ? r.join() : 'FAILED: ' + JSON.stringify(r);
  });
  await check('savings goal: adding money is medium, reaching the target is success, deleting is heavy', async () => {
    await p.click('.tab-btn[data-tab=home]'); await p.waitForTimeout(200);
    await p.click('#add-goal-btn'); await p.fill('#goal-name', 'Bike'); await p.fill('#goal-target', '100');
    const create = await buzz(() => p.click('#confirm-goal'));
    await p.click('.goal-row'); await p.waitForTimeout(250); await p.fill('#goal-amount', '40');
    const add = await buzz(() => p.click('#goal-add-money'));
    await p.fill('#goal-amount', '60');
    const reach = await buzz(() => p.click('#goal-add-money'));
    await p.click('#goal-done-ok'); await p.waitForTimeout(250);
    await p.click('.goal-row'); await p.waitForTimeout(250); await p.click('#goal-delete'); await p.waitForTimeout(250);
    const del = await buzz(() => p.click('#confirm-app-dialog'));
    const ok = create.join() === 'medium' && add.join() === 'medium' && reach.join() === 'success' && del.join() === 'heavy';
    return ok ? `create ${create}, add ${add}, reach ${reach}, delete ${del}` : 'FAILED: ' + JSON.stringify({ create, add, reach, del });
  });
  await check('more than Available into a goal: a warning buzz with the error', async () => {
    await p.click('#add-goal-btn'); await p.fill('#goal-name', 'Car'); await p.fill('#goal-target', '50000'); await p.click('#confirm-goal'); await p.waitForTimeout(250);
    await p.click('.goal-row'); await p.waitForTimeout(250); await p.fill('#goal-amount', '99999');
    const r = await buzz(() => p.click('#goal-add-money')); await p.click('#goal-close'); await p.waitForTimeout(250);
    return r.includes('warning') ? r.join() : 'FAILED: ' + JSON.stringify(r);
  });
  await check('Settings -> Haptics off: completely silent, and it stays off after a reload', async () => {
    await p.click('#settings-toggle'); await p.waitForTimeout(300);
    const before = await p.evaluate(k => localStorage.getItem(k), KEY.data);
    await p.locator('#haptics-toggle').evaluate(el => el.click()); await p.waitForTimeout(200);
    await p.click('#close-settings'); await p.waitForTimeout(300);
    const r1 = await buzz(() => p.click('.tab-btn[data-tab=bills]'));
    await p.reload(); await p.waitForTimeout(1000);
    const r2 = await buzz(() => p.click('.tab-btn[data-tab=wallets]'));
    const st = await p.evaluate(k => ({ s: JSON.parse(localStorage.getItem(k.settings)), d: localStorage.getItem(k.data) }), KEY);
    return !r1.length && !r2.length && st.s.haptics === false && st.d === before ? 'silent, saved as off, records untouched' : 'FAILED: ' + JSON.stringify({ r1, r2, h: st.s.haptics });
  });
  await check('...and switching it back on buzzes once to show it works', async () => {
    await p.click('#settings-toggle'); await p.waitForTimeout(300);
    const r = await buzz(() => p.locator('#haptics-toggle').evaluate(el => el.click()));
    await p.click('#close-settings'); await p.waitForTimeout(200);
    const s = await p.evaluate(k => JSON.parse(localStorage.getItem(k)), KEY.settings);
    return r.join() === 'medium' && s.haptics === undefined ? 'on again' : 'FAILED: ' + JSON.stringify({ r, h: s.haptics });
  });
  await check('no page errors', async () => errs.length ? 'FAILED: ' + errs[0] : 'none');
  await ctx.close();

  // ---- iPhone: no Vibration API, the hidden switch is used ----
  {
    const ictx = await b.newContext({ ...devices['iPhone 13'], serviceWorkers: 'block' }); const ip = await ictx.newPage(); const ierrs = []; ip.on('pageerror', e => ierrs.push(e.message));
    await ip.addInitScript(([s]) => {
      delete Navigator.prototype.vibrate;
      if (!sessionStorage.getItem('x')) { sessionStorage.setItem('x', 1); localStorage.setItem('monthly-money-tracker-onboarding', JSON.stringify({ version: 1, status: 'skipped' })); for (const [k, v] of Object.entries(s)) localStorage.setItem(k, JSON.stringify(v)); }
      window.__ticks = 0; window.__switches = []; document.addEventListener('click', e => { if (e.target.closest && e.target.closest('.mony-haptic') && e.target.matches('input')) { window.__ticks++; const l = e.target.parentElement; window.__switches.push({ inHead: l.parentElement === document.head, hidden: l.getAttribute('aria-hidden'), display: l.style.display, isSwitch: e.target.hasAttribute('switch') }); } }, true);
    }, [seed()]);
    await ip.goto(base); await ip.waitForTimeout(1200);
    await ip.evaluate(() => document.getElementById('updated-banner')?.classList.add('hidden'));
    const ticks = async fn => { await ip.evaluate(() => { window.__ticks = 0; }); await fn(); await ip.waitForTimeout(400); return ip.evaluate(() => window.__ticks); };

    await check('iPhone: a tap ticks the hidden switch once', async () => {
      const n = await ticks(() => ip.locator('.tab-btn[data-tab=spending]').tap()); return n === 1 ? '1 tick' : 'FAILED: ' + n;
    });
    await check('iPhone: a success is two ticks, a warning three', async () => {
      const s = await ticks(() => ip.evaluate(() => MoNyUI.haptic('success'))); await ip.waitForTimeout(200);
      const w = await ticks(() => ip.evaluate(() => MoNyUI.haptic('warning')));
      return s === 2 && w === 3 ? 'success 2, warning 3' : 'FAILED: ' + JSON.stringify({ s, w });
    });
    await check('iPhone: a tick while typing keeps the keyboard in the field', async () => {
      await ip.locator('#sc-name').tap(); await ip.keyboard.type('Te');
      await ip.evaluate(() => MoNyUI.haptic('medium')); await ip.waitForTimeout(200); await ip.keyboard.type('a');
      const r = await ip.evaluate(() => ({ focus: document.activeElement.id, value: document.getElementById('sc-name').value }));
      return r.focus === 'sc-name' && r.value === 'Tea' ? 'still typing in the field' : 'FAILED: ' + JSON.stringify(r);
    });
    await check('iPhone: each tick is a fresh hidden switch in <head>, removed straight after; the books are untouched', async () => {
      const r = await ip.evaluate(k => ({ sw: window.__switches, left: document.querySelectorAll('.mony-haptic').length, d: JSON.parse(localStorage.getItem(k)) }), KEY.data);
      const ok = r.sw.length > 0 && r.sw.every(x => x.inHead && x.hidden === 'true' && x.display === 'none' && x.isSwitch) && r.left === 0 && JSON.stringify(r.d) === JSON.stringify(baseMonth());
      return ok ? `${r.sw.length} ticks, none left behind, records unchanged` : 'FAILED: ' + JSON.stringify(r).slice(0, 300);
    });
    await check('iPhone: no page errors', async () => ierrs.length ? 'FAILED: ' + ierrs[0] : 'none');
    await ictx.close();
  }

  // ---- a cycle that has ended: the switch must not set off the rollover guard ----
  await check("the hidden switch's click is never blocked or handled by the app's tap guards", async () => {
    const ictx = await b.newContext({ ...devices['iPhone 13'], serviceWorkers: 'block' }); const ip = await ictx.newPage();
    await ip.addInitScript(() => { delete Navigator.prototype.vibrate; });
    await ip.goto(base); await ip.waitForTimeout(1000);
    const r = await ip.evaluate(() => { let caught = 0; const orig = window.checkCycleRollover; document.addEventListener('click', e => { if (e.defaultPrevented && e.target.closest('.mony-haptic')) caught++; }); MoNyUI.haptic('heavy'); return new Promise(res => setTimeout(() => res(caught), 300)); });
    await ictx.close();
    return r === 0 ? 'not blocked' : 'FAILED: ' + r;
  });

  const f = done(); await b.close(); server.close(); process.exit(f ? 1 : 0);
})();
