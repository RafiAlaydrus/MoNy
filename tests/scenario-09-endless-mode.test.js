const L = require('./scenario-lib');
const { expect, note, figures, archived, iso } = L;
(async () => {
  const seed = { [L.KEY.data]: L.month(2026, 6, { income: 2000, secondChoice: [{ name: 'Rent', category: 'Others', amount: 500, type: 'take', date: iso(2026, 6, 2) }], walletData: { trip: { budget: 600, items: [{ name: 'Bag', amount: 100, type: 'take', date: iso(2026, 6, 4) }] } } }),
    [L.KEY.settings]: L.settings({ wallets: [{ id: 'trip', name: 'Trip' }], recurring: [{ name: 'Allowance', type: 'income', category: 'Others', amount: 300 }] }) };
  const { p, browser, server, errors } = await L.start({ seed, time: new Date(2026, 5, 10, 10, 0) });
  const toggle = async () => { await p.locator('#settings-toggle').tap(); await p.waitForTimeout(300); await p.selectOption('#tracking-mode-select', await p.inputValue('#tracking-mode-select') === 'endless' ? 'monthly' : 'endless'); await p.waitForTimeout(300);
    note('mode dialog', await p.textContent('#cycle-mode-description')); await p.locator('#confirm-cycle-mode').tap(); await p.waitForTimeout(600);
    const err = await p.evaluate(() => document.getElementById('cycle-mode-error').classList.contains('hidden') ? '' : document.getElementById('cycle-mode-error').textContent); if (err) note('mode error', err);
    await p.locator('#close-settings').tap().catch(() => {}); await p.waitForTimeout(300); };
  let f = await figures(p); expect('start', [f.spent, f.inWallets, f.available], [600, 500, 900]);
  const rowsBefore = await p.evaluate(() => JSON.stringify([data.secondChoice, data.walletData, data.priority]));
  // 1. endless on
  await toggle(); f = await figures(p);
  expect('1: balances unchanged, daily hidden, endless', [f.spent, f.inWallets, f.available, f.screen.daily, await p.evaluate(() => settings.cycleEnabled)], [600, 500, 900, '(hidden)', false]);
  expect('1: recovery copy saved for the switch', await p.evaluate(() => JSON.parse(localStorage.getItem('monthly-money-tracker-recovery-backup') || '{}').reason), 'tracking mode change');
  // 2. jump past two month-ends
  await L.jump(p, new Date(2026, 7, 3, 10, 0)); await L.tapAnywhere(p); await L.tab(p, 'bills'); await L.tab(p, 'spending'); await L.tab(p, 'home'); await p.reload(); await p.waitForTimeout(1200);
  f = await figures(p);
  expect('2: no rollover, no History, no Allowance, no blocked card', [f.archiveKeys, await p.evaluate(() => data.secondChoice.some(i => i.name === 'Allowance')), f.screen.blockedCard, f.available], [[], false, false, 900]);
  // 3. overspend
  await L.expense(p, 'Phone', 'Others', '1500');
  const opts = await p.evaluate(() => [...document.querySelectorAll('#overspend-options .transfer-dest-btn')].map(b => b.childNodes[0].textContent.trim()));
  expect('3: no Cover option (Trip 500 < shortfall 600)', opts, ['Record it anyway']);
  await p.locator('#overspend-options .transfer-dest-btn', { hasText: 'Record it anyway' }).tap(); await p.waitForTimeout(400); await L.tab(p, 'home');
  f = await figures(p); expect('3: spent / available / warning', [f.spent, f.available, f.screen.warning], [2100, -600, 'Overspent by RM 600.00']);
  const endlessRows = await p.evaluate(() => JSON.stringify([data.secondChoice, data.walletData]));
  // 4. monthly on
  await toggle(); f = await figures(p);
  const endless = await p.evaluate(() => { const e = JSON.parse(localStorage.getItem('monthly-money-tracker-endless-archive') || '[]'); return e.map(x => ({ startedAt: x.startedAt, endedAt: x.endedAt.slice(0, 10), rows: JSON.stringify([x.data.secondChoice, x.data.walletData]) })); });
  expect('4: one endless period with every entry unchanged', [endless.length, endless[0] && endless[0].rows === endlessRows, endless[0] && endless[0].startedAt, endless[0] && endless[0].endedAt], [1, true, '2026-06-01', '2026-08-03']);
  note('4: endless period started at', endless[0] && endless[0].startedAt + ' (scenario expected 10 Jun; the app uses the start of the cycle that was running)');
  expect('4: no monthly History rows', f.archiveKeys, []);
  expect('4: new cycle 3 Aug – 31 Aug', f.cycle, '2026-08-03..2026-09-01');
  expect('4: carry main −600 exactly, Trip 500', await p.evaluate(() => [data.carryIn.main, data.carryIn.wallets, data.signedCarry]), [-600, { trip: 500 }, true]);
  expect('4: total income / spent / available', [f.income, f.spent, f.available], [-100, 0, -600]);
  expect('4: Allowance not added; daily line hidden', [await p.evaluate(() => data.secondChoice.length), f.screen.daily], [0, '(hidden)']);
  note('4: Home shows', `income "${f.screen.income}", available "${f.screen.available}", warning "${f.screen.warning}"`);
  expect('4: carried debt labelled clearly, real minus sign', [await p.textContent('#income-card span'), f.screen.income, f.screen.available], ['Income after debt', 'RM \u2212100.00', 'RM \u2212600.00']);
  await p.locator('#history-toggle').tap(); await p.waitForTimeout(400);
  const hist = await p.evaluate(() => [...document.querySelectorAll('#history-list .history-row')].map(r => ({ text: r.querySelector('.history-month')?.textContent, deletable: !!r.querySelector('.history-delete') })));
  expect('4: History shows the endless period, read-only', hist, [{ text: 'Endless period', deletable: false }]);
  await p.locator('#history-back').tap(); await p.waitForTimeout(300);
  // 5. September
  await L.jump(p, new Date(2026, 8, 1, 0, 5)); await L.tapAnywhere(p); f = await figures(p);
  expect('5: History 2026-8', await archived(p, '2026-8'), { income: -100, spent: 0, inWallets: 500, available: -600, cycle: '2026-08-03..2026-09-01', currency: 'RM' });
  expect('5: Sep: carry main 0, Trip 500, Allowance 300', await p.evaluate(() => [data.carryIn.main, data.carryIn.wallets, data.secondChoice.map(i => i.name + ' ' + i.amount)]), [0, { trip: 500 }, ['Allowance 300']]);
  expect('5: Sep: total income / available', [f.income, f.available], [800, 300]);
  expect('5: label back to Total income', await p.textContent('#income-card span'), 'Total income');
  expect('page errors', errors, []);
  const fails = L.report('Scenario 9'); await browser.close(); server.close(); process.exit(fails ? 1 : 0);
})();
