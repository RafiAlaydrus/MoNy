/* BUG-003 / BUG-004: an entry keeps the calendar day it was recorded on when
   the phone moves to another time zone, entries without `day` look exactly as
   they always did, and an endless period's start is not read as UTC midnight.

   Recorded in Kuala Lumpur (UTC+8) at 07:00 on 1 Mar 2026 - which is still
   28 Feb in UTC and in Los Angeles - then the same storage is opened there. */
const { chromium } = require('playwright');
const fs = require('fs');
const { serve, reporter, KEY, TMP } = require('./lib');

const settings = (extra = {}) => ({
  showChart: true, currency: 'RM', sortOrder: 'newest', budgetLimit: null, collapsed: {}, activeTab: 'home',
  carryOver: true, cycleEnabled: true, monthStartDay: 1, theme: 'dark', recurring: [], dateOrderMigrated: true, schemaVersion: 1,
  categories: { priority: ['Bills', 'Subscription', 'Others'], secondChoice: ['Food / Drink', 'Transport', 'Others'] },
  wallets: [{ id: 'food', name: 'Food' }], ...extra
});
// Old entries: no `day`. "Early" is 02:00 UTC on 1 Mar - 28 Feb in Los Angeles.
const OLD_MID = '2026-03-10T12:00:00.000Z';
const OLD_EARLY = '2026-03-01T02:00:00.000Z';
const month = () => ({
  month: '2026-3', cycleStart: '2026-03-01', cycleNext: '2026-04-01', endless: false, income: 3000, carryOver: 0, signedCarry: false,
  carryIn: { main: 0, wallets: {} }, priorityLocked: false,
  priority: [{ name: 'Rent', category: 'Bills', amount: 800, paid: true, date: OLD_MID, paidAt: OLD_MID }],
  secondChoice: [
    { name: 'Old mid', category: 'Others', amount: 10, type: 'take', date: OLD_MID },
    { name: 'Old early', category: 'Others', amount: 20, type: 'take', date: OLD_EARLY }
  ],
  walletData: { food: { budget: 300, items: [{ name: 'Fill up', amount: 300, type: 'add', date: OLD_MID }] } }
});

async function open(browser, base, timezoneId, time, seed, init) {
  const ctx = await browser.newContext({ timezoneId, locale: 'en-US', viewport: { width: 390, height: 844 }, serviceWorkers: 'block', acceptDownloads: true });
  const p = await ctx.newPage(); p.setDefaultTimeout(5000);
  const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => d.accept());
  await p.clock.install({ time });
  await p.addInitScript(([seed]) => {
    if (sessionStorage.getItem('__seeded')) return;
    sessionStorage.setItem('__seeded', '1');
    localStorage.setItem('monthly-money-tracker-onboarding', JSON.stringify({ version: 1, status: 'skipped' }));
    for (const [k, v] of Object.entries(seed)) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
  }, [seed]);
  if (init) await p.addInitScript(init);
  await p.goto(base); await p.waitForTimeout(1000);
  return { ctx, p, errs };
}
const storage = p => p.evaluate(() => { const o = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.startsWith('monthly-money-tracker')) o[k] = localStorage.getItem(k); } return o; });
const stored = p => p.evaluate(k => JSON.parse(localStorage.getItem(k)), KEY.data);
const tab = async (p, t) => { await p.click(`.tab-btn[data-tab=${t}]`); await p.waitForTimeout(300); };
const spent = p => p.evaluate(() => moneyValue(monthTotalsOf(data, allWallets()).spent));

(async () => {
  const { server, base } = await serve();
  const browser = await chromium.launch();
  const { check, done } = reporter();

  // 1. Kuala Lumpur, 07:00 on 1 Mar 2026 (= 2026-02-28T23:00Z).
  const kl = await open(browser, base, 'Asia/Kuala_Lumpur', new Date('2026-02-28T23:00:00Z'), { [KEY.data]: month(), [KEY.settings]: settings() });
  const before = await stored(kl.p);
  await tab(kl.p, 'spending');
  await kl.p.fill('#sc-name', 'Coffee'); await kl.p.locator('#sc-category + .category-picks .category-pick').first().click();
  await kl.p.fill('#sc-amount', '12'); await kl.p.click('#take-money'); await kl.p.waitForTimeout(400);
  await tab(kl.p, 'wallets');
  const food = kl.p.locator('.wallet-section', { has: kl.p.locator('.wallet-section-title', { hasText: /^Food$/ }) });
  await food.locator('[data-role=item-name]').fill('Back'); await food.locator('[data-role=item-amount]').fill('30');
  await food.locator('[data-role=transfer-btn]').click(); await kl.p.waitForTimeout(300);
  await kl.p.locator('#transfer-destinations button', { hasText: 'Main balance' }).first().click(); await kl.p.waitForTimeout(400);
  const klData = await stored(kl.p);
  const klSpent = await spent(kl.p);
  const coffee = klData.secondChoice.find(e => e.name === 'Coffee');
  await check('KL: new expense keeps the instant and gets day 2026-03-01', () =>
    coffee && coffee.date.startsWith('2026-02-28T23:00') && coffee.day === '2026-03-01' || `FAILED ${JSON.stringify(coffee)}`);
  const halves = [klData.secondChoice.find(e => e.name === 'Back'), klData.walletData.food.items.find(e => e.name === 'Back')];
  await check('KL: both transfer halves share date and day', () =>
    halves.every(h => h && h.day === '2026-03-01' && h.date === halves[0].date && h.txId === halves[0].txId) || `FAILED ${JSON.stringify(halves)}`);
  await check('KL: old entries were not rewritten', () => {
    const pick = d => JSON.stringify([d.secondChoice.filter(e => e.name.startsWith('Old')), d.priority, d.walletData.food.items.filter(e => e.name === 'Fill up')]);
    return pick(klData) === pick(before) || 'FAILED old records changed';
  });
  await check('KL: no page errors', () => kl.errs.length === 0 || `FAILED ${kl.errs.join(' | ')}`);
  const klStorage = await storage(kl.p);
  await kl.ctx.close();

  // 2. The same storage opened in Los Angeles and UTC, four days later.
  for (const zone of ['America/Los_Angeles', 'UTC']) {
    const z = await open(browser, base, zone, new Date('2026-03-05T20:00:00Z'), klStorage);
    const after = await storage(z.p);
    await check(`${zone}: stored records are not rewritten on open`, () => {
      const a = JSON.parse(after[KEY.data]), b = JSON.parse(klStorage[KEY.data]);
      return JSON.stringify([a.secondChoice, a.priority, a.walletData, a.goalMoves]) === JSON.stringify([b.secondChoice, b.priority, b.walletData, b.goalMoves]) || 'FAILED records changed';
    });
    await tab(z.p, 'spending');
    const row = name => z.p.evaluate(n => { const r = [...document.querySelectorAll('#sc-table tr')].find(tr => tr.querySelector('.cell-name')?.textContent.trim() === n); const c = r && r.querySelector('.date-stamp'); return c ? { text: c.textContent.trim(), outside: c.classList.contains('is-outside') } : null; }, name);
    await check(`${zone}: new expense row reads 1 Mar, not outside the month`, async () => { const r = await row('Coffee'); return r && r.text === '1 Mar' && !r.outside || `FAILED ${JSON.stringify(r)}`; });
    await check(`${zone}: transfer row reads 1 Mar`, async () => { const r = await row('Back'); return r && r.text === '1 Mar' && !r.outside || `FAILED ${JSON.stringify(r)}`; });
    await check(`${zone}: day heading over the new entries is 1 Mar`, () => z.p.evaluate(() => {
      const heads = [...document.querySelectorAll('#sc-table tr.day-row')].map(h => h.textContent.trim());
      return heads.some(h => /^Sun,? 1 Mar$/.test(h)) || `FAILED ${JSON.stringify(heads)}`;
    }));
    // Old entries display exactly as the old formula did in this zone.
    await check(`${zone}: old entries display exactly as before`, async () => {
      const want = await z.p.evaluate(([mid, early]) => {
        const old = iso => { const d = new Date(iso); const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; const outside = day < data.cycleStart || day >= data.cycleNext; return { text: d.toLocaleDateString('en-GB', outside ? { day: 'numeric', month: 'short', year: 'numeric' } : { day: 'numeric', month: 'short' }), outside }; };
        return [old(mid), old(early)];
      }, [OLD_MID, OLD_EARLY]);
      const got = [await row('Old mid'), await row('Old early')];
      return JSON.stringify(got) === JSON.stringify(want) || `FAILED got ${JSON.stringify(got)} want ${JSON.stringify(want)}`;
    });
    if (zone === 'America/Los_Angeles') {
      await check('LA: old entry from 02:00 UTC on 1 Mar still reads 28 Feb 2026, outside (unchanged)', async () => { const r = await row('Old early'); return r && r.text === '28 Feb 2026' && r.outside || `FAILED ${JSON.stringify(r)}`; });
    }
    await check(`${zone}: edit form date is 2026-03-01`, () => z.p.evaluate(() => {
      editSecondChoice(data.secondChoice.find(e => e.name === 'Coffee'));
      const v = document.getElementById('sc-date').value; cancelEdit(); return v === '2026-03-01' || `FAILED ${v}`;
    }));
    await check(`${zone}: Spent unchanged`, async () => { const s = await spent(z.p); return s === klSpent || `FAILED ${s} vs ${klSpent}`; });
    await check(`${zone}: Recent activity shows 1 Mar for the new entries`, () => z.p.evaluate(() => {
      renderRecentActivity();
      const rows = [...document.querySelectorAll('#recent-activity .recent-row')].map(r => r.textContent.replace(/\s+/g, ' '));
      const c = rows.find(r => r.includes('Coffee'));
      return !!c && /1 Mar/.test(c) && !/28 Feb/.test(c) || `FAILED ${JSON.stringify(rows)}`;
    }));
    await check(`${zone}: activity date filter 1 Mar..1 Mar finds the new entries`, () => z.p.evaluate(() => {
      activityFrom.value = '2026-03-01'; activityTo.value = '2026-03-01'; renderActivityFinder();
      const t = document.getElementById('activity-results').textContent;
      activityFrom.value = ''; activityTo.value = ''; renderActivityFinder();
      return t.includes('Coffee') && t.includes('Back') || `FAILED ${t.slice(0, 200)}`;
    }));
    await tab(z.p, 'wallets');
    await check(`${zone}: wallet transfer half reads 1 Mar`, () => z.p.evaluate(() => {
      const r = [...document.querySelectorAll('.wallet-section tr')].find(tr => /Back/.test(tr.querySelector('.cell-name')?.textContent || ''));
      const c = r && r.querySelector('.date-stamp');
      return c && c.textContent.trim() === '1 Mar' && !c.classList.contains('is-outside') || `FAILED ${c && c.outerHTML}`;
    }));
    await check(`${zone}: no page errors`, () => z.errs.length === 0 || `FAILED ${z.errs.join(' | ')}`);

    if (zone === 'America/Los_Angeles') {
      // Editing an entry's date sets `day`; an edit that keeps the day leaves the stored date alone.
      await tab(z.p, 'spending');
      await check('LA: editing an old entry to 3 Mar sets day 2026-03-03', async () => {
        await z.p.evaluate(() => editSecondChoice(data.secondChoice.find(e => e.name === 'Old early')));
        await z.p.fill('#sc-date', '2026-03-03'); await z.p.click('#add-money'); await z.p.waitForTimeout(300);
        const e = (await stored(z.p)).secondChoice.find(x => x.name === 'Old early');
        return e && e.day === '2026-03-03' && e.date !== OLD_EARLY || `FAILED ${JSON.stringify(e)}`;
      });
      await check('LA: renaming without changing the day keeps date and adds no day', async () => {
        await z.p.evaluate(() => editSecondChoice(data.secondChoice.find(e => e.name === 'Old mid')));
        await z.p.fill('#sc-name', 'Old mid renamed'); await z.p.click('#add-money'); await z.p.waitForTimeout(300);
        const e = (await stored(z.p)).secondChoice.find(x => x.name === 'Old mid renamed');
        return e && e.date === OLD_MID && !('day' in e) || `FAILED ${JSON.stringify(e)}`;
      });
    }
    await z.ctx.close();
  }

  // 3. Export from KL storage, import elsewhere: `day` survives; a bad one is refused; none is fine.
  const ex = await open(browser, base, 'America/Los_Angeles', new Date('2026-03-05T20:00:00Z'), klStorage);
  await ex.p.click('#settings-toggle'); await ex.p.waitForTimeout(300);
  const [download] = await Promise.all([ex.p.waitForEvent('download'), ex.p.click('#export-data-btn')]);
  const fileText = fs.readFileSync(await download.path(), 'utf8');
  await ex.ctx.close();
  const backup = fileText && JSON.parse(fileText);
  await check('export carries day', () => !!backup && backup.data.secondChoice.find(e => e.name === 'Coffee').day === '2026-03-01' || 'FAILED');
  const tryImport = async (p, obj, name) => {
    fs.writeFileSync(TMP + name, JSON.stringify(obj));
    await p.click('#settings-toggle'); await p.setInputFiles('#import-file', TMP + name); await p.waitForTimeout(500);
    return { err: await p.evaluate(() => document.getElementById('import-error').textContent.trim()), disabled: await p.isDisabled('#confirm-import') };
  };
  const im = await open(browser, base, 'UTC', new Date('2026-03-05T20:00:00Z'), { [KEY.data]: month(), [KEY.settings]: settings() });
  const bad = JSON.parse(fileText); bad.data.secondChoice.find(e => e.name === 'Coffee').day = '2026-02-31';
  const badR = await tryImport(im.p, bad, 'tz-bad-day.json');
  await check('a backup with a malformed day is refused with a clear error', () => badR.disabled && /day isn't a valid date/.test(badR.err) || `FAILED ${JSON.stringify(badR)}`);
  await im.p.click('#cancel-import').catch(() => {}); await im.p.waitForTimeout(200);
  await im.p.evaluate(() => { document.querySelectorAll('.modal:not(.hidden)').forEach(m => concealSurface(m)); });
  await im.p.waitForTimeout(300);
  const none = JSON.parse(fileText);
  none.data.secondChoice.forEach(e => delete e.day); Object.values(none.data.walletData).forEach(w => w.items.forEach(e => delete e.day));
  const noneR = await tryImport(im.p, none, 'tz-no-day.json');
  await check('a backup without day is accepted', () => !noneR.disabled && !noneR.err || `FAILED ${JSON.stringify(noneR)}`);
  await im.p.click('#cancel-import').catch(() => {}); await im.p.waitForTimeout(200);
  await im.p.evaluate(() => { document.querySelectorAll('.modal:not(.hidden)').forEach(m => concealSurface(m)); });
  await im.p.waitForTimeout(300);
  const goodR = await tryImport(im.p, JSON.parse(fileText), 'tz-good.json');
  await check('the exported backup previews as importable', () => !goodR.disabled && !goodR.err || `FAILED ${JSON.stringify(goodR)}`);
  await Promise.all([im.p.waitForNavigation(), im.p.click('#confirm-import')]); await im.p.waitForTimeout(1200);
  await check('import keeps day on every half', async () => {
    const d = await stored(im.p);
    const days = [d.secondChoice.find(e => e.name === 'Coffee'), d.secondChoice.find(e => e.name === 'Back'), d.walletData.food.items.find(e => e.name === 'Back')].map(e => e && e.day);
    return days.every(x => x === '2026-03-01') || `FAILED ${JSON.stringify(days)}`;
  });
  await check('import: no page errors', () => im.errs.length === 0 || `FAILED ${im.errs.join(' | ')}`);
  await im.ctx.close();

  // 4. An invalid day in storage is dropped by repair (falls back to date) and never crashes.
  const broken = month(); broken.secondChoice.push({ name: 'Bad day', category: 'Others', amount: 5, type: 'take', date: OLD_MID, day: 'soon' });
  const rp = await open(browser, base, 'UTC', new Date('2026-03-05T20:00:00Z'), { [KEY.data]: broken, [KEY.settings]: settings() });
  await check('repair drops an invalid day and the row shows the date\'s day', () => rp.p.evaluate(() => {
    const e = data.secondChoice.find(x => x.name === 'Bad day');
    return e && !('day' in e) && entryDateLabel(e).text === '10 Mar' || `FAILED ${JSON.stringify(e)}`;
  }));
  await check('repair: no page errors', () => rp.errs.length === 0 || `FAILED ${rp.errs.join(' | ')}`);
  await rp.ctx.close();

  // 5. BUG-004: an endless period that started on 2026-02-01 reads 1 Feb in Los Angeles.
  const endlessEntry = { data: { ...month(), endless: true }, wallets: [{ id: 'food', name: 'Food' }], currency: 'RM', startedAt: '2026-02-01', endedAt: '2026-03-01T20:00:00.000Z' };
  const en = await open(browser, base, 'America/Los_Angeles', new Date('2026-03-05T20:00:00Z'), { [KEY.data]: month(), [KEY.settings]: settings(), [KEY.endless]: [endlessEntry] });
  await en.p.click('#history-toggle'); await en.p.waitForTimeout(400);
  await check('LA: endless period starts on Feb 1, not Jan 31', () => en.p.evaluate(() => {
    const t = [...document.querySelectorAll('#history-list .history-sub')].map(e => e.textContent).find(t => /2026/.test(t)) || '';
    return /Feb 1, 2026|1 Feb 2026/.test(t) && !/Jan 31|31 Jan/.test(t) || `FAILED ${t}`;
  }));
  await check('LA: endless: no page errors', () => en.errs.length === 0 || `FAILED ${en.errs.join(' | ')}`);
  await en.ctx.close();

  await browser.close(); server.close();
  process.exit(done() ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
