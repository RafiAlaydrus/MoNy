/* Phases 2, 5, 6, 7 in a real browser (desktop Chromium): typed input, display
   formatting, time zones, form abuse, XSS, persistence, tabs, quota, corrupt
   storage, migration, import/export. */
const fs = require('fs');
const path = require('path');
const { test, expect, KEY, settings, month, openApp, tab, pickCategory, setIncome, expense, moneyIn, openSettings, closeSettings,
  walletSection, figures, notice, dialogText, stored, allStorage, exportBackup, importBackup, RESULTS } = require('./support');

const T0 = new Date('2026-03-10T10:00:00+08:00');
const seedMonth = (extra = {}) => ({ [KEY.settings]: settings(), [KEY.data]: month(2026, 3, { income: 1000, ...extra }) });
const out = {}; // findings written to audit/results/integration-findings.json for the report
test.afterAll(() => {
  const file = path.join(RESULTS, 'integration-findings.json');
  const prev = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  fs.writeFileSync(file, JSON.stringify({ ...prev, ...out }, null, 2));
});

async function typeAmount(page, value) {
  await tab(page, 'spending');
  await page.clock.runFor(5000); // let any earlier notice finish
  await page.fill('#sc-name', 'Odd'); await pickCategory(page, '#sc-category', 'Others');
  await page.fill('#sc-amount', '');
  await page.locator('#sc-amount').pressSequentially(value);
  const fieldValue = await page.inputValue('#sc-amount');
  const before = (await stored(page)).secondChoice.length;
  await page.locator('#take-money').click(); await page.waitForTimeout(350);
  const st = await stored(page);
  const added = st.secondChoice.length > before ? st.secondChoice[st.secondChoice.length - 1].amount : null;
  const msg = await notice(page);
  // clean up an accepted entry so the next case starts the same
  if (added !== null) await page.evaluate(() => { data.secondChoice.pop(); saveData(); renderSecondChoice(); calculateRemaining(); });
  if (await page.locator('#overspend-modal:not(.hidden) #cancel-overspend').count()) await page.locator('#cancel-overspend').click();
  return { typed: value, fieldValue, stored: added, message: msg };
}

test.describe('Phase 2/6 — amount field in the browser', () => {
  test('what each typed amount becomes', async ({ page, consoleLog }) => {
    await openApp(page, { time: T0, seed: seedMonth({ income: 999999999.99 }) });
    const rows = [];
    for (const v of ['12.5', '12.50', '12,50', '1,234.56', ' 12.50 ', 'RM 12.50', '.5', '5.', '012.50', '', '0', '-5', 'abc', '😀', '1.2.3', '1e5', 'NaN', 'Infinity', '99999999999999', '12.345', '134567879.30'])
      rows.push(await typeAmount(page, v));
    out.typedAmounts = rows;
    const by = Object.fromEntries(rows.map(r => [r.typed, r]));
    expect(by['12.50'].stored).toBe(12.5);
    expect(by['12.345'].stored).toBeNull();
    expect(by['12.345'].message).toBe('Use at most two decimal places.');
    expect(by['-5'].stored).toBeNull();
    expect(by['0'].stored).toBeNull();
    expect(by['1e5'].stored).toBeNull();
    expect(by['99999999999999'].stored).toBeNull();
    // every rejected NON-EMPTY input should say why (an empty field only gets a red outline)
    const silent = rows.filter(r => r.stored === null && r.fieldValue !== '' && !r.message).map(r => r.typed);
    expect.soft(silent, 'rejected without a message').toEqual([]);
    // typed with a decimal COMMA: Chromium's number field drops the comma -> 100x the amount, no warning
    expect.soft(by['12,50'].stored, '"12,50" stored as').not.toBe(1250);
    // "1.2.3" becomes 1.23 silently
    expect.soft(by['1.2.3'].stored, '"1.2.3" stored as').toBeNull();
    // BUG-005: a valid amount refused
    expect.soft(by['134567879.30'].stored, `134567879.30 -> ${by['134567879.30'].message}`).toBe(134567879.3);
    void consoleLog;
  });

  test('negative amounts are formatted the same way everywhere', async ({ page, consoleLog }) => {
    await openApp(page, { time: T0, seed: seedMonth({ income: 100, secondChoice: [{ name: 'TV', category: 'Others', amount: 250, type: 'take', date: '2026-03-09T02:00:00.000Z' }] }) });
    await tab(page, 'home');
    const f = await figures(page);
    const recent = await page.locator('#recent-activity .recent-side strong').first().textContent();
    out.negativeFormats = { available: f.screen.available, inMony: f.screen.inMony, warning: f.screen.warning, recentRow: recent.trim() };
    expect(f.screen.available).toBe('RM −150.00');
    expect(f.screen.inMony, 'In MoNy uses a hyphen before the symbol').toBe(f.screen.available);
    void consoleLog;
  });
});

test('a second notice shown within 4 seconds of the first stays up its full time', async ({ page, consoleLog }) => {
  await openApp(page, { time: T0, seed: seedMonth() });
  await page.evaluate(() => showNotice('first'));
  await page.clock.runFor(3000);
  await page.evaluate(() => showNotice('second'));
  await page.clock.runFor(1500); // 1.5 s into the second notice's 4 s
  expect(await notice(page)).toBe('second');
  void consoleLog;
});

test.describe('Phase 5 — time zones and midnight in the browser', () => {
  test('TRAVEL: entry made 07:00 on 1 March in Kuala Lumpur, phone then set to Los Angeles', async ({ browser, consoleLog }) => {
    const kl = await browser.newContext({ timezoneId: 'Asia/Kuala_Lumpur', serviceWorkers: 'block' });
    const p1 = await kl.newPage();
    await openApp(p1, { time: new Date('2026-03-01T07:00:00+08:00'), seed: { [KEY.settings]: settings({ sortOrder: 'oldest' }), [KEY.data]: month(2026, 3, { income: 500 }) } });
    await expense(p1, 'Breakfast', 'Food / Drink', '12');
    const dump = await allStorage(p1);
    const storedDate = JSON.parse(dump[KEY.data]).secondChoice[0].date;
    const klLabel = (await p1.locator('#sc-table tr', { hasText: 'Breakfast' }).locator('td.date-stamp').textContent()).trim();
    await kl.close();
    const la = await browser.newContext({ timezoneId: 'America/Los_Angeles', serviceWorkers: 'block' });
    const p2 = await la.newPage();
    await openApp(p2, { time: new Date('2026-03-01T08:00:00+08:00'), seed: dump });
    await tab(p2, 'spending');
    const laLabel = (await p2.locator('#sc-table tr', { hasText: 'Breakfast' }).locator('td.date-stamp').textContent()).trim();
    const laTotals = await figures(p2);
    out.travel = { storedDate, klLabel, laLabel, laSpent: laTotals.spent };
    await la.close();
    expect(storedDate.slice(0, 16)).toBe('2026-02-28T23:00');
    expect(laTotals.spent).toBe(12);           // totals do not move
    expect(laLabel).toBe(klLabel);             // FAILS: the day shown changes
    void consoleLog;
  });

  test('endless period in History shows its real start day west of UTC', async ({ browser, consoleLog }) => {
    const la = await browser.newContext({ timezoneId: 'America/Los_Angeles', serviceWorkers: 'block' });
    const p = await la.newPage();
    const ended = month(2026, 2, { income: 100, endless: true, cycleStart: '2026-02-01' });
    await openApp(p, { time: new Date('2026-03-10T10:00:00-08:00'), seed: {
      [KEY.settings]: settings(), [KEY.data]: month(2026, 3, { income: 10 }),
      [KEY.endless]: [{ data: ended, wallets: [], currency: 'RM', startedAt: '2026-02-01', endedAt: '2026-03-01T20:00:00.000Z' }] } });
    await p.locator('#history-toggle').click(); await p.waitForTimeout(600);
    const text = (await p.locator('.history-row', { hasText: 'Endless period' }).first().textContent()).replace(/\s+/g, ' ');
    out.endlessLabelLA = text.slice(0, 120);
    await la.close();
    expect(text).toContain('1 Feb 2026');
    void consoleLog;
  });

  test('an expense tapped just after midnight does not land in the closed month', async ({ page, consoleLog }) => {
    await openApp(page, { time: new Date('2026-03-31T23:59:30+08:00'), seed: seedMonth() });
    await tab(page, 'spending');
    await page.fill('#sc-name', 'Late snack'); await pickCategory(page, '#sc-category', 'Food / Drink'); await page.fill('#sc-amount', '7');
    await page.clock.pauseAt(new Date('2026-04-01T00:00:10+08:00'));
    await page.locator('#take-money').click(); await page.waitForTimeout(300);
    await page.clock.resume(); await page.waitForTimeout(600);
    const st = await stored(page), archive = await stored(page, KEY.archive);
    out.midnight = { month: st.month, current: st.secondChoice.map(i => i.name), march: (archive['2026-3']?.data.secondChoice || []).map(i => i.name) };
    expect(archive['2026-3'] ? archive['2026-3'].data.secondChoice.map(i => i.name) : []).not.toContain('Late snack');
    expect(st.month).toBe('2026-4');
    void consoleLog;
  });

  test('last day 23:59:59 and first day 00:00:00 entries land in the right cycle', async ({ page, consoleLog }) => {
    await openApp(page, { time: new Date('2026-02-28T23:59:00+08:00'), seed: { [KEY.settings]: settings(), [KEY.data]: month(2026, 2, { income: 100 }) } });
    await expense(page, 'Feb last', 'Others', '1');
    await page.clock.runFor(2 * 60 * 1000); await tab(page, 'home'); await page.waitForTimeout(600);
    await expense(page, 'Mar first', 'Others', '2');
    const st = await stored(page), archive = await stored(page, KEY.archive);
    expect(archive['2026-2'].data.secondChoice.map(i => i.name)).toEqual(['Feb last']);
    expect([st.month, st.secondChoice.map(i => i.name)]).toEqual(['2026-3', ['Mar first']]);
    void consoleLog;
  });

  test('start day 31: cycle in February and April', async ({ page, consoleLog }) => {
    await openApp(page, { time: new Date('2027-02-28T09:00:00+08:00'), seed: { [KEY.settings]: settings({ monthStartDay: 31 }),
      [KEY.data]: { ...month(2027, 1, { income: 100 }), cycleStart: '2027-01-31', cycleNext: '2027-02-28' } } });
    const st = await stored(page);
    expect([st.cycleStart, st.cycleNext]).toEqual(['2027-02-28', '2027-03-31']);
    void consoleLog;
  });
});

test.describe('Phase 6 — breaking the forms', () => {
  test('names: empty, 10,000 characters, emoji, Arabic/Chinese/Malay, line breaks, XSS', async ({ page, consoleLog }) => {
    let alerted = false;
    page.on('dialog', d => { alerted = true; d.dismiss().catch(() => {}); });
    await openApp(page, { time: T0, seed: seedMonth() });
    await tab(page, 'spending');
    await page.fill('#sc-name', ''); await pickCategory(page, '#sc-category', 'Others'); await page.fill('#sc-amount', '1');
    await page.locator('#take-money').click(); await page.waitForTimeout(300);
    expect((await stored(page)).secondChoice.length, 'empty name refused').toBe(0);
    const names = ['x'.repeat(10000), 'Teh tarik ☕🇲🇾', 'قهوة', '咖啡', 'Nasi lemak dan teh', 'line1\nline2', '<img src=x onerror=alert(1)>', '<script>alert(1)</script>'];
    for (const n of names) { await expense(page, n, 'Others', '1'); }
    const st = await stored(page);
    out.names = st.secondChoice.map(i => ({ len: i.name.length, start: i.name.slice(0, 30) }));
    expect(st.secondChoice.length).toBe(names.length);
    expect(st.secondChoice.map(i => i.name)).toContain('<img src=x onerror=alert(1)>');
    await tab(page, 'spending');
    await expect(page.locator('#sc-table')).toContainText('<img src=x onerror=alert(1)>');
    await expect(page.locator('#sc-table')).toContainText('<script>alert(1)</script>');
    expect(await page.locator('#sc-table img').count()).toBe(0);
    await tab(page, 'home');
    await page.locator('#activity-toggle').click(); await page.fill('#activity-query', 'img'); await page.waitForTimeout(200);
    expect(await page.locator('#activity-results img').count()).toBe(0);
    await page.locator('#activity-close').click();
    expect(alerted, 'script ran').toBe(false);
    // 10,000-character name does not push the page sideways
    await tab(page, 'spending');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    out.longNameOverflowPx = overflow;
    expect(overflow).toBeLessThanOrEqual(0);
    void consoleLog;
  });

  test('missing category and invalid date are refused', async ({ page, consoleLog }) => {
    await openApp(page, { time: T0, seed: seedMonth() });
    await tab(page, 'spending');
    await page.fill('#sc-name', 'No cat'); await page.fill('#sc-amount', '3');
    await page.locator('#take-money').click(); await page.waitForTimeout(300);
    expect((await stored(page)).secondChoice.length).toBe(0);
    await pickCategory(page, '#sc-category', 'Others'); await page.fill('#sc-date', '2024-01-01');
    await page.locator('#take-money').click(); await page.waitForTimeout(300);
    expect((await stored(page)).secondChoice.length).toBe(0);
    expect(await notice(page)).toBe('Pick a date within a year of today.');
    void consoleLog;
  });

  test('double-clicking Expense, Money In and Add Bill creates one entry each', async ({ page, consoleLog }) => {
    await openApp(page, { time: T0, seed: seedMonth() });
    await tab(page, 'spending');
    await page.fill('#sc-name', 'Dbl'); await pickCategory(page, '#sc-category', 'Others'); await page.fill('#sc-amount', '4');
    await page.locator('#take-money').dblclick(); await page.waitForTimeout(400);
    await page.fill('#sc-name', 'Dbl in'); await pickCategory(page, '#sc-category', 'Others'); await page.fill('#sc-amount', '6');
    await page.locator('#add-money').click(); await page.waitForTimeout(250);
    await page.locator('#source-new').dblclick({ force: true }); await page.waitForTimeout(400);
    await tab(page, 'bills');
    await page.fill('#pb-name', 'Water'); await pickCategory(page, '#pb-category', 'Bills'); await page.fill('#pb-amount', '30');
    await page.locator('#add-priority').dblclick(); await page.waitForTimeout(400);
    const st = await stored(page);
    out.doubleClick = { spending: st.secondChoice.map(i => i.name), bills: st.priority.map(b => b.name),
      errorOutlineAfterSuccess: await page.evaluate(() => ['sc-name', 'sc-amount', 'pb-name', 'pb-amount'].filter(id => document.getElementById(id).classList.contains('input-error'))),
      noticeAfter: await notice(page) };
    expect(st.secondChoice.map(i => i.name)).toEqual(['Dbl', 'Dbl in']);
    expect(st.priority.map(b => b.name)).toEqual(['Water']);
    void consoleLog;
  });

  test('deleting the last entry, a wallet with entries, and a category with entries', async ({ page, consoleLog }) => {
    await openApp(page, { time: T0, seed: { [KEY.settings]: settings({ wallets: [{ id: 'food', name: 'Food' }] }),
      [KEY.data]: month(2026, 3, { income: 1000, walletData: { food: { budget: 200, items: [{ name: 'Veg', amount: 50, type: 'take', date: '2026-03-03T04:00:00.000Z' }] } },
        secondChoice: [{ name: 'Only', category: 'Transport', amount: 5, type: 'take', date: '2026-03-03T04:00:00.000Z' }] }) } });
    await tab(page, 'spending');
    await page.locator('#sc-table tr', { hasText: 'Only' }).click();
    await page.locator('#second-choice-form [data-edit=delete]').click(); await page.waitForTimeout(400);
    await expect(page.locator('#sc-table')).toContainText('No spending activity yet');
    const before = await figures(page);
    // delete wallet that has spending and money left
    await openSettings(page);
    await page.locator('#wallets-settings-list button[aria-label*="Food"]').last().click(); await page.waitForTimeout(300);
    const text = await page.locator('#delete-wallet-text').textContent().catch(() => '');
    await page.locator('#confirm-delete-wallet').click(); await page.waitForTimeout(400);
    await closeSettings(page);
    const after = await figures(page);
    out.deleteWallet = { message: text, before: [before.spent, before.available, before.inWallets], after: [after.spent, after.available, after.inWallets] };
    expect(after.spent).toBe(50);                      // what it spent still counts
    expect(after.available + after.inWallets).toBe(before.available + before.inWallets); // its 150 returns to main
    void consoleLog;
  });
});

test.describe('Phase 7 — storage, persistence, integration', () => {
  test('data survives reload and closing/reopening the tab', async ({ context, page, consoleLog }) => {
    await openApp(page, { time: T0, seed: seedMonth() });
    await expense(page, 'Keep me', 'Others', '3.33');
    await page.close();
    const p2 = await context.newPage();
    await p2.goto('./'); await p2.waitForTimeout(1200);
    const f = await figures(p2);
    expect([f.rows, f.spent]).toEqual([1, 3.33]);
    void consoleLog;
  });

  test('two tabs: a change in tab A blocks stale tab B from overwriting it', async ({ context, page, consoleLog }) => {
    await openApp(page, { time: T0, seed: seedMonth() });
    const b = await context.newPage(); b.on('dialog', d => d.accept());
    await b.goto('./'); await b.waitForTimeout(1500);
    const bText = (await b.evaluate(() => document.body.innerText)).replace(/\s+/g, ' ');
    await expense(page, 'From A', 'Others', '10');
    // B is read-only: its form is behind the lock, and its state is not written over A's
    const bTried = await b.evaluate(() => { try { return saveData(); } catch (e) { return 'threw: ' + e.message; } });
    const st = await stored(page);
    out.twoTabs = { tabB: bText.slice(0, 160), bSaveResult: bTried, stored: st.secondChoice.map(i => i.name) };
    expect(bText).toContain('Editing paused');
    expect(st.secondChoice.map(i => i.name)).toEqual(['From A']);
    void consoleLog;
  });

  test.describe('quota', () => {
    test.use({ allowConsoleErrors: true });
    test('storage full: the user is told and nothing is half-saved', async ({ page, consoleLog }) => {
      await openApp(page, { time: T0, seed: seedMonth() });
      await page.evaluate(() => {
        const chunk = 'x'.repeat(256 * 1024); let i = 0;
        try { for (; i < 400; i++) localStorage.setItem('zz-filler-' + i, chunk); } catch (_) {}
        try { for (let j = 0; j < 20000; j++) localStorage.setItem('zz-small-' + j, 'x'.repeat(64)); } catch (_) {}
      });
      await expense(page, 'Too much', 'Others', '1');
      const dlg = await dialogText(page);
      const st = await stored(page);
      const mem = await page.evaluate(() => data.secondChoice.map(i => i.name));
      out.quota = { dialog: dlg, storedRows: st.secondChoice.length, memoryRows: mem.length };
      expect(dlg).toMatch(/full|space|storage/i);
      expect(st.secondChoice.length).toBe(0);
      expect(mem).toEqual([]); // screen and storage agree
      await page.reload(); await page.waitForTimeout(1200);
      expect(await page.evaluate(() => data.secondChoice.length)).toBe(0);
      void consoleLog;
    });
  });

  test.describe('corrupt storage', () => {
    test.use({ allowConsoleErrors: true });
    for (const [label, value] of [['invalid JSON', '{"month":"2026-3", income: oops'], ['a string', '"hello"'], ['malformed entry', JSON.stringify(month(2026, 3, { income: 50, secondChoice: [null, 5, { name: 'ok', category: 'Others', amount: 5, type: 'take', date: '2026-03-02T00:00:00.000Z' }] }))]]) {
      test(`main record is ${label}: app opens, user is warned, original kept aside`, async ({ page, consoleLog }) => {
        await openApp(page, { time: T0, seed: { [KEY.settings]: settings(), [KEY.data]: value } });
        const visible = await page.evaluate(() => !document.body.innerText.trim() ? 'blank' : 'content');
        const all = await allStorage(page);
        const aside = Object.keys(all).filter(k => /corrupt|invalid/.test(k));
        out['corrupt_' + label] = { screen: visible, aside, dialog: await dialogText(page) };
        expect(visible).toBe('content');
        expect(aside.length).toBeGreaterThan(0);
        void consoleLog;
      });
    }
  });

  test('schema migration: a record from before wallets and cycles upgrades with nothing lost', async ({ page, consoleLog }) => {
    const legacy = { month: '2026-3', income: 2000, priority: [{ name: 'Rent', category: 'Bills', amount: 700, paid: true }],
      secondChoice: [{ name: 'Food', category: 'Food / Drink', amount: 12.4, type: 'take' }], groceryBudget: 300, groceryItems: [{ name: 'Veg', amount: 20, type: 'take' }] };
    await openApp(page, { time: T0, seed: { [KEY.data]: legacy, [KEY.settings]: { currency: 'RM', secondWalletName: 'Grocery' } } });
    const st = await stored(page), set = await stored(page, KEY.settings);
    const f = await figures(page);
    out.migration = { cycle: [st.cycleStart, st.cycleNext], wallets: set.wallets.map(w => w.name), schema: set.schemaVersion, figures: [f.income, f.spent, f.available, f.inWallets] };
    expect([st.cycleStart, st.cycleNext]).toEqual(['2026-03-01', '2026-04-01']);
    expect(set.wallets.map(w => w.name)).toEqual(['Grocery']);
    expect([f.income, f.spent, f.available, f.inWallets]).toEqual([2000, 732.4, 987.6, 280]);
    void consoleLog;
  });

  test('import: empty, not JSON, wrong app, bad row, duplicate, then a valid file', async ({ page, consoleLog }, testInfo) => {
    await openApp(page, { time: T0, seed: seedMonth({ secondChoice: [{ name: 'Mine', category: 'Others', amount: 1, type: 'take', date: '2026-03-02T00:00:00.000Z' }] }) });
    const dir = path.join(RESULTS, 'import-' + testInfo.project.name); fs.mkdirSync(dir, { recursive: true });
    const good = { app: 'monthly-money-tracker', formatVersion: 2, exportedAt: '2026-03-09T00:00:00.000Z', data: month(2026, 3, { income: 50, secondChoice: [{ name: 'Imported', category: 'Others', amount: 2.5, type: 'take', date: '2026-03-02T00:00:00.000Z' }] }), settings: settings(), archive: {}, endlessArchive: [], priorityBackup: [] };
    const cases = {
      'empty.json': '',
      'notjson.json': 'hello, world',
      'wrong-app.json': JSON.stringify({ app: 'other', data: {} }),
      'bad-row.json': JSON.stringify({ ...good, data: { ...good.data, secondChoice: [...good.data.secondChoice, { name: 'Bad', category: 'Others', amount: -3, type: 'take' }] } }),
      'string-amount.json': JSON.stringify({ ...good, data: { ...good.data, secondChoice: [{ name: 'Str', category: 'Others', amount: '7.50', type: 'take', date: '2026-03-02T00:00:00.000Z' }] } }),
    };
    const results = {};
    for (const [name, body] of Object.entries(cases)) {
      const file = path.join(dir, name); fs.writeFileSync(file, body);
      await openSettings(page);
      await page.setInputFiles('#import-file', file); await page.waitForTimeout(500);
      results[name] = await page.evaluate(() => ({ err: document.getElementById('import-error').textContent.trim(), canConfirm: !document.getElementById('confirm-import').disabled }));
      await page.locator('#cancel-import').click(); await page.waitForTimeout(200);
      await closeSettings(page);
      expect((await stored(page)).secondChoice.map(i => i.name)).toEqual(['Mine']); // nothing changed
    }
    out.importCases = results;
    for (const n of ['empty.json', 'notjson.json', 'wrong-app.json', 'bad-row.json']) {
      expect(results[n].canConfirm, n).toBe(false);
      expect(results[n].err, n).not.toBe('');
    }
    // the same valid file imported twice replaces, never duplicates
    const file = path.join(dir, 'good.json'); fs.writeFileSync(file, JSON.stringify(good));
    await importBackup(page, file); await importBackup(page, file);
    const st = await stored(page);
    expect(st.secondChoice.map(i => i.name)).toEqual(['Imported']);
    void consoleLog;
  });

  test('export: every entry, exact amounts, unambiguous dates, special characters', async ({ page, consoleLog }, testInfo) => {
    const entries = Array.from({ length: 120 }, (_, i) => ({ name: `E${i} “quoted” ü 漢 🎁`, category: i % 2 ? 'Transport' : 'Food / Drink', amount: [0.01, 19.99, 0.1, 9999.99, 0.3][i % 5], type: 'take', date: new Date(Date.UTC(2026, 2, 1 + (i % 9), 4, i % 60)).toISOString() }));
    await openApp(page, { time: T0, seed: seedMonth({ income: 999999, secondChoice: entries }) });
    const exp = await exportBackup(page, path.join(RESULTS, `export-full-${testInfo.project.name}.json`));
    expect(exp.data.secondChoice).toEqual(entries);
    expect(exp.data.secondChoice.every(i => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(i.date))).toBe(true);
    expect(exp.formatVersion).toBe(2);
    void consoleLog;
  });

  test('browser recovery copy: restore brings back the totals from before an import', async ({ page, consoleLog }, testInfo) => {
    await openApp(page, { time: T0, seed: seedMonth({ secondChoice: [{ name: 'Before', category: 'Others', amount: 11.11, type: 'take', date: '2026-03-02T00:00:00.000Z' }] }) });
    const before = await figures(page);
    const other = { app: 'monthly-money-tracker', formatVersion: 2, data: month(2026, 3, { income: 5 }), settings: settings(), archive: {}, endlessArchive: [] };
    const file = path.join(RESULTS, `other-${testInfo.project.name}.json`); fs.writeFileSync(file, JSON.stringify(other));
    await importBackup(page, file);
    expect((await figures(page)).income).toBe(5);
    await openSettings(page);
    await page.locator('#restore-backup-btn').click(); await page.waitForTimeout(300);
    await Promise.all([page.waitForEvent('load'), page.locator('#confirm-restore-backup').click()]); await page.waitForTimeout(1000);
    const after = await figures(page);
    expect({ ...after, screen: undefined }).toEqual({ ...before, screen: undefined });
    void consoleLog;
  });
});
