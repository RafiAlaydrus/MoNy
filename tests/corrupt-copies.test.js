const { chromium } = require('playwright');
const { serve, reporter, openApp, KEY, baseSettings, baseMonth } = require('./lib');
const grab = p => p.evaluate(() => { const o = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); o[k] = localStorage.getItem(k); } return o; });
const good = () => ({ [KEY.data]: baseMonth(), [KEY.settings]: baseSettings() });
(async () => {
  const { server, base } = await serve(); const b = await chromium.launch(); const { check, done } = reporter();
  // A page whose stored month is replaced by a different damaged value before each load
  const corruptAndReload = async (p, key, raw) => { await p.evaluate(([k, r]) => { sessionStorage.setItem('__seeded', '1'); localStorage.setItem(k, r); }, [key, raw]); await p.reload(); await p.waitForTimeout(900); const ok = await p.$('#confirm-app-dialog:visible'); if (ok) await ok.click(); await p.waitForTimeout(250); };

  await check('first damage: original text kept under -corrupt', async () => {
    const s = good(); s[KEY.data] = '{bad one'; const { ctx, p } = await openApp(b, base, { seed: s }); const a = await grab(p); await ctx.close();
    return a[KEY.data + '-corrupt'] === '{bad one' && !(KEY.data + '-corrupt-2' in a) ? 'kept' : 'FAILED: ' + JSON.stringify(Object.keys(a).filter(k => /corrupt/.test(k)));
  });
  await check('second, different damage does NOT overwrite the first: both kept, newest first', async () => {
    const s = good(); s[KEY.data] = '{bad one'; const { ctx, p } = await openApp(b, base, { seed: s }); await corruptAndReload(p, KEY.data, '{bad two'); const a = await grab(p); await ctx.close();
    return a[KEY.data + '-corrupt'] === '{bad two' && a[KEY.data + '-corrupt-2'] === '{bad one' ? 'newest "{bad two", older "{bad one" both kept' : 'FAILED: ' + JSON.stringify({ c: a[KEY.data + '-corrupt'], c2: a[KEY.data + '-corrupt-2'] });
  });
  await check('three copies are kept; a fourth pushes out only the oldest', async () => {
    const s = good(); s[KEY.data] = '{bad 1'; const { ctx, p } = await openApp(b, base, { seed: s }); for (const r of ['{bad 2', '{bad 3', '{bad 4']) await corruptAndReload(p, KEY.data, r); const a = await grab(p); await ctx.close();
    const got = [a[KEY.data + '-corrupt'], a[KEY.data + '-corrupt-2'], a[KEY.data + '-corrupt-3']]; const extra = KEY.data + '-corrupt-4' in a;
    return JSON.stringify(got) === JSON.stringify(['{bad 4', '{bad 3', '{bad 2']) && !extra ? 'kept 4,3,2; 1 dropped' : 'FAILED: ' + JSON.stringify(got) + ' extra=' + extra;
  });
  await check('the same damage seen again (e.g. a reload) is not duplicated', async () => {
    const s = good(); s[KEY.data] = '{bad same'; const { ctx, p } = await openApp(b, base, { seed: s }); await corruptAndReload(p, KEY.data, '{bad same'); await corruptAndReload(p, KEY.data, '{bad same'); const a = await grab(p); await ctx.close();
    return a[KEY.data + '-corrupt'] === '{bad same' && !(KEY.data + '-corrupt-2' in a) ? 'one copy' : 'FAILED: ' + JSON.stringify(Object.keys(a).filter(k => /corrupt/.test(k)));
  });
  await check('settings and history damage rotate independently', async () => {
    const s = good(); s[KEY.settings] = '{set one'; s[KEY.archive] = '{arch one'; const { ctx, p } = await openApp(b, base, { seed: s }); await corruptAndReload(p, KEY.settings, '{set two'); const a = await grab(p); await ctx.close();
    return a[KEY.settings + '-corrupt'] === '{set two' && a[KEY.settings + '-corrupt-2'] === '{set one' && a[KEY.archive + '-corrupt'] === '{arch one' ? 'independent' : 'FAILED';
  });
  await check('wrong-shape set-aside copies (string settings) rotate the same way', async () => {
    const s = good(); s[KEY.settings] = '"just a string"'; const { ctx, p } = await openApp(b, base, { seed: s }); await corruptAndReload(p, KEY.settings, '"another string"'); const a = await grab(p); await ctx.close();
    return a[KEY.settings + '-corrupt'] === '"another string"' && a[KEY.settings + '-corrupt-2'] === '"just a string"' ? 'rotated' : 'FAILED: ' + JSON.stringify([a[KEY.settings + '-corrupt'], a[KEY.settings + '-corrupt-2']]);
  });
  await check('damaged pending-save note rotates too (v1.53.6 behaviour kept)', async () => {
    const s = good(); s['monthly-money-tracker-pending-write'] = '{j one'; const { ctx, p } = await openApp(b, base, { seed: s }); await corruptAndReload(p, 'monthly-money-tracker-pending-write', '{j two'); const a = await grab(p); await ctx.close();
    const k = 'monthly-money-tracker-pending-write-corrupt'; return a[k] === '{j two' && a[k + '-2'] === '{j one' && !('monthly-money-tracker-pending-write' in a) ? 'rotated, note cleared' : 'FAILED: ' + JSON.stringify([a[k], a[k + '-2']]);
  });
  await check('repaired-field originals (-invalid) are kept the same way', async () => {
    const s = good(); s[KEY.data].priority = 'one'; const { ctx, p } = await openApp(b, base, { seed: s }); const a1 = await grab(p); const first = a1[KEY.data + '-invalid'];
    await p.evaluate(k => { const d = JSON.parse(localStorage.getItem(k)); sessionStorage.setItem('__seeded', '1'); d.priority = 'two'; localStorage.setItem(k, JSON.stringify(d)); }, KEY.data); await p.reload(); await p.waitForTimeout(900); const ok = await p.$('#confirm-app-dialog:visible'); if (ok) await ok.click();
    const a2 = await grab(p); await ctx.close(); return first && a2[KEY.data + '-invalid'] && a2[KEY.data + '-invalid-2'] === first && a2[KEY.data + '-invalid'] !== first ? 'older original kept as -invalid-2' : 'FAILED: ' + JSON.stringify([!!first, !!a2[KEY.data + '-invalid'], a2[KEY.data + '-invalid-2'] === first]);
  });
  await check('healthy data creates no copies at all', async () => { const { ctx, p } = await openApp(b, base, { seed: good() }); const a = await grab(p); await ctx.close(); return !Object.keys(a).some(k => /-(corrupt|invalid)/.test(k)); });
  await check('storage full while setting aside: app still starts, nothing thrown', async () => {
    const s = good(); s[KEY.data] = '{bad full'; const { ctx, p, errs } = await openApp(b, base, { seed: s, init: () => { const orig = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (/-corrupt/.test(k)) throw new DOMException('full', 'QuotaExceededError'); return orig.call(this, k, v); }; } });
    const loaded = await p.evaluate(() => !!document.getElementById('remaining-money')); await ctx.close(); return loaded && !errs.length;
  });
  const f = done(); await b.close(); server.close(); process.exit(f ? 1 : 0);
})();
