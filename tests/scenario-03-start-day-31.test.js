const L = require('./scenario-lib');
const { expect, note, figures, archived, iso } = L;
const ticks = p => p.evaluate(() => document.querySelectorAll('#rail-ticks i').length);
(async () => {
  const seed = { [L.KEY.data]: L.month(2026, 1, { income: 2000, secondChoice: [{ name: 'Rent share', category: 'Others', amount: 500, type: 'take', date: iso(2026, 1, 5) }] }), [L.KEY.settings]: L.settings() };
  const { p, browser, server, errors } = await L.start({ seed, time: new Date(2026, 0, 10, 9, 0) });
  let f = await figures(p);
  expect('10 Jan: available, daily', [f.available, f.screen.daily], [1500, 'RM 68.18 a day · 22 days left']);
  // 1. start day 31
  await p.locator('#settings-toggle').tap(); await p.waitForTimeout(300);
  await p.selectOption('#month-start-select', '31'); await p.waitForTimeout(400);
  note('start-day note in Settings', await p.evaluate(() => document.getElementById('month-start-note').textContent));
  await p.locator('#close-settings').tap(); await p.waitForTimeout(300);
  f = await figures(p);
  note('step 2: current cycle after choosing 31', `${f.cycle}  daily: ${f.screen.daily}  header: ${await p.textContent('#current-month')}`);
  // By design the current cycle stretches to the new day in NEXT month (one cycle per calendar month in History).
  expect('step 2: current cycle stretches to 27 Feb', f.cycle, '2026-01-01..2026-02-28');
  expect('step 2: Home refreshes at once (no reload): daily line and rail', [f.screen.daily, await ticks(p)], ['RM 30.61 a day · 49 days left', 58]);
  // 3. 31 Jan
  await L.jump(p, new Date(2026, 0, 31, 0, 5)); await L.tapAnywhere(p); f = await figures(p);
  note('step 3 (31 Jan): state', `month ${f.month}, cycle ${f.cycle}, history ${JSON.stringify(f.archiveKeys)}, blocked card ${f.screen.blockedCard}`);
  // 4. 10 Feb expense 200
  await L.jump(p, new Date(2026, 1, 10, 10, 0)); await L.tapAnywhere(p); await L.expense(p, 'Feb thing', 'Others', '200');
  // 5. 28 Feb
  await L.jump(p, new Date(2026, 1, 28, 0, 5)); await L.tapAnywhere(p); f = await figures(p);
  note('step 5 (28 Feb): state', `month ${f.month}, cycle ${f.cycle}, ticks ${await ticks(p)}, history ${JSON.stringify(f.archiveKeys)}, income ${f.income}, available ${f.available}, blocked ${f.screen.blockedCard}`);
  // 6. 15 Mar expense 100
  await L.jump(p, new Date(2026, 2, 15, 10, 0)); await L.tapAnywhere(p); await L.expense(p, 'Mar thing', 'Others', '100');
  // 7. 31 Mar
  await L.jump(p, new Date(2026, 2, 31, 0, 5)); await L.tapAnywhere(p); await L.tab(p, 'home'); f = await figures(p);
  note('step 7 (31 Mar): state', `month ${f.month}, cycle ${f.cycle}, ticks ${await ticks(p)}, income ${f.income}, available ${f.available}, daily ${f.screen.daily}, blocked ${f.screen.blockedCard}`);
  expect('final cycle 31 Mar–29 Apr, 30 ticks, RM 40.00 a day', [f.cycle, await ticks(p), f.available, f.screen.daily], ['2026-03-31..2026-04-30', 30, 1200, 'RM 40.00 a day · 30 days left']);
  // 8. History
  const keys = f.archiveKeys; const rows = [];
  for (const k of keys) rows.push(k + ' ' + JSON.stringify(await archived(p, k)));
  note('History', rows.join(' | '));
  expect('History: two cycles, no duplicate keys, nothing overwritten', keys, ['2026-1', '2026-2']);
  expect('History 2026-1', await archived(p, '2026-1'), { income: 2000, spent: 700, inWallets: 0, available: 1300, cycle: '2026-01-01..2026-02-28', currency: 'RM' });
  expect('History 2026-2', await archived(p, '2026-2'), { income: 1300, spent: 100, inWallets: 0, available: 1200, cycle: '2026-02-28..2026-03-31', currency: 'RM' });
  expect('never blocked', f.screen.blockedCard, false);
  expect('page errors', errors, []);
  const fails = L.report('Scenario 3'); await browser.close(); server.close(); process.exit(fails ? 1 : 0);
})();
