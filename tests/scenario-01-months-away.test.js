const L = require('./scenario-lib');
const { expect, note, figures, archived, iso } = L;
(async () => {
  const seed = {
    [L.KEY.data]: L.month(2026, 1, { income: 3000,
      priority: [{ name: 'Rent', category: 'Bills', amount: 1200, paid: true, date: iso(2026, 1, 2), paidAt: iso(2026, 1, 2) }, { name: 'Phone', category: 'Bills', amount: 80, paid: false, date: iso(2026, 1, 2), due: '2026-01-25', dueDay: 25 }],
      secondChoice: [{ name: 'Lunch', category: 'Food / Drink', amount: 150, type: 'take', date: iso(2026, 1, 10) }],
      walletData: { g: { budget: 400, items: [{ name: 'Shop', amount: 120, type: 'take', date: iso(2026, 1, 12) }] } } }),
    [L.KEY.settings]: L.settings({ wallets: [{ id: 'g', name: 'Groceries' }], recurring: [{ name: 'Netflix', type: 'bill', category: 'Subscription', amount: 55, dueDay: 5 }, { name: 'Side job', type: 'income', category: 'Others', amount: 500 }] }),
  };
  const { p, browser, server, errors } = await L.start({ seed, time: new Date(2026, 0, 20, 10, 0) });
  let f = await figures(p);
  expect('Jan: spent / wallets / available', [f.spent, f.inWallets, f.available], [1470, 280, 1250]);
  expect('Jan: bills left, after-bills line', [f.billsLeft, f.screen.projection], [80, 'After bills: RM 1,170.00']);
  expect('Jan: daily line', f.screen.daily, 'RM 97.50 a day · 12 days left');

  // 1. roll into February
  await L.jump(p, new Date(2026, 1, 1, 0, 5)); await L.tapAnywhere(p);
  f = await figures(p);
  expect('Feb: History keys', f.archiveKeys, ['2026-1']);
  expect('History 2026-1', await archived(p, '2026-1'), { income: 3000, spent: 1470, inWallets: 280, available: 1250, cycle: '2026-01-01..2026-02-01', currency: 'RM' });
  expect('Feb: total income / spent / available / bills left', [f.income, f.spent, f.available, f.billsLeft], [2030, 0, 1750, 55]);
  expect('Feb: Groceries carried', f.wallets, { Groceries: 280 });
  const febBills = await p.evaluate(() => data.priority.map(b => `${b.name} ${b.amount} paid=${b.paid} due=${b.due}`));
  expect('Feb: bills = Netflix only, due 5 Feb', febBills, ['Netflix 55 paid=false due=2026-02-05']);
  const febIn = await p.evaluate(() => data.secondChoice.map(i => `${i.name} ${i.type} ${i.amount} newMoney=${i.newMoney}`));
  expect('Feb: Side job added once as new money', febIn, ['Side job add 500 newMoney=true']);
  expect('Feb: income card empty', await p.evaluate(() => data.income), null);
  note('Feb: Last cycle card text', f.screen.unpaidCard || '(hidden)');
  expect('Feb: Last cycle card offers Phone only', /^Phone was not paid/.test(f.screen.unpaidCard) && !/Netflix/.test(f.screen.unpaidCard), true);
  const histBefore = await p.evaluate(() => localStorage.getItem('monthly-money-tracker-archive'));

  // 3. back-dated entry
  await L.expense(p, 'Late receipt', 'Food / Drink', '40', '2026-01-28');
  f = await figures(p);
  expect('after back-dated: spent / available', [f.spent, f.available], [40, 1710]);
  expect('back-dated entry is in February cycle', await p.evaluate(() => data.secondChoice.some(i => i.name === 'Late receipt')), true);
  expect('History 2026-1 untouched by back-dated entry', await p.evaluate(() => localStorage.getItem('monthly-money-tracker-archive')), histBefore);

  // 4. double-tap Expense
  await L.tab(p, 'spending'); await p.fill('#sc-name', 'Laptop'); await L.pickCat(p, '#sc-category', 'Others'); await p.fill('#sc-amount', '1900');
  const btn = p.locator('#take-money'); await btn.tap(); await btn.tap({ force: true }).catch(e => note('second tap', 'blocked by the open prompt: ' + e.message.split('\n')[0]));
  await p.waitForTimeout(400);
  const opts = await p.evaluate(() => [...document.querySelectorAll('#overspend-options .transfer-dest-btn')].map(b => b.childNodes[0].textContent.trim()));
  expect('overspend prompt open once', (await L.openModals(p)).filter(m => m === 'overspend-modal').length, 1);
  expect('overspend options', opts, ['Cover RM 190.00 from Groceries', 'Record it anyway']);
  expect('overspend summary', await p.textContent('#overspend-summary'), 'This RM 1,900.00 is RM 190.00 more than the RM 1,710.00 you have left.');
  // 5. record anyway
  await p.locator('#overspend-options .transfer-dest-btn', { hasText: 'Record it anyway' }).tap(); await p.waitForTimeout(400);
  f = await figures(p);
  expect('one Laptop entry', await p.evaluate(() => data.secondChoice.filter(i => i.name === 'Laptop').length), 1);
  expect('after laptop: spent / wallets / available', [f.spent, f.inWallets, f.available], [1940, 280, -190]);
  await L.tab(p, 'home'); f = await figures(p);
  expect('overspent warning', f.screen.warning, 'Overspent by RM 190.00');

  // 6. jump to 15 May, reload
  await L.jump(p, new Date(2026, 4, 15, 10, 0)); await p.reload(); await p.waitForTimeout(1500);
  f = await figures(p);
  expect('May: History keys (no March/April)', f.archiveKeys, ['2026-1', '2026-2']);
  expect('History 2026-2', await archived(p, '2026-2'), { income: 2030, spent: 1940, inWallets: 280, available: -190, cycle: '2026-02-01..2026-03-01', currency: 'RM' });
  expect('History 2026-1 still identical', JSON.stringify(JSON.parse(await p.evaluate(() => localStorage.getItem('monthly-money-tracker-archive')))['2026-1']), JSON.stringify(JSON.parse(histBefore)['2026-1']));
  expect('May: cycle', f.cycle, '2026-05-01..2026-06-01');
  expect('May: carry main 0, Groceries 280', await p.evaluate(() => [data.carryIn.main, data.carryIn.wallets]), [0, { g: 280 }]);
  expect('May: total income / spent / available / bills left', [f.income, f.spent, f.available, f.billsLeft], [780, 0, 500, 55]);
  expect('May: recurring added once each', await p.evaluate(() => [data.priority.map(b => b.name), data.secondChoice.map(i => i.name)]), [['Netflix'], ['Side job']]);
  await L.tab(p, 'bills');
  expect('May: Netflix overdue wording', await p.evaluate(() => document.querySelector('#priority-list .bill-due')?.textContent), 'Overdue 10 days');
  await L.tab(p, 'home'); f = await figures(p);
  expect('May: Netflix in Due soon', /Netflix/.test(f.screen.dueSoon) && /Overdue 10 days/.test(f.screen.dueSoon), true);
  expect('May: after bills, daily line', [f.screen.projection, f.screen.daily], ['After bills: RM 445.00', 'RM 26.17 a day · 17 days left']);
  expect('May: Last cycle card hidden', f.screen.unpaidCard, '');
  expect('no pending-write left', await p.evaluate(() => localStorage.getItem('monthly-money-tracker-pending-write')), null);
  expect('page errors', errors, []);
  const fails = L.report('Scenario 1'); await browser.close(); server.close(); process.exit(fails ? 1 : 0);
})();
