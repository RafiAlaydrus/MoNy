const L = require('./scenario-lib');
const { expect, note, figures, iso } = L;
(async () => {
  const seed = { [L.KEY.data]: L.month(2026, 2, { income: 2000, secondChoice: [
    { name: 'Food', category: 'Food / Drink', amount: 300, type: 'take', date: iso(2026, 2, 3) },
    { name: 'Bus', category: 'Transport', amount: 120, type: 'take', date: iso(2026, 2, 4) },
    { name: 'Misc', category: 'Others', amount: 50, type: 'take', date: iso(2026, 2, 5) }] }), [L.KEY.settings]: L.settings({ showChart: true }) };
  const { p, browser, server, errors } = await L.start({ seed, time: new Date(2026, 1, 10, 10, 0) });
  const chart = () => p.evaluate(() => { const rows = [...document.querySelectorAll('#chart-legend .legend-item')].map(r => r.textContent.replace(/\s+/g, ' ').trim()); return { total: document.getElementById('chart-total').textContent.trim(), rows, negative: rows.some(r => /−|-\s*RM|RM -/.test(r)) }; });
  let f = await figures(p); expect('start', [f.spent, f.available], [470, 1530]);
  await L.moneyIn(p, 'Refund shoes', 'Transport', '200', false); f = await figures(p);
  expect('1: spent / available / income', [f.spent, f.available, f.income], [270, 1730, 2000]);
  expect('1: categories', f.categories, { 'Food / Drink': 220, Others: 50 });
  await L.moneyIn(p, 'Big refund', 'Others', '400', false); f = await figures(p);
  expect('2: spent / income / available (130 left over = new money)', [f.spent, f.income, f.available], [0, 2130, 2130]);
  expect('2: categories empty', f.categories, {});
  // 3. edit Big refund to 100
  await L.tab(p, 'spending'); await p.locator('#sc-table tr.row-editable', { hasText: 'Big refund' }).tap(); await p.waitForTimeout(300);
  await p.fill('#sc-amount', '100'); await p.locator('#add-money').tap(); await p.waitForTimeout(400);
  note('3: open dialogs after Save', JSON.stringify(await L.openModals(p)));
  f = await figures(p);
  expect('3: spent / income / available', [f.spent, f.income, f.available], [170, 2000, 1830]);
  expect('3: categories', f.categories, { 'Food / Drink': 170, Transport: 0 }.Transport === 0 ? { 'Food / Drink': 170 } : {});
  expect('3: Big refund still "money coming back"', await p.evaluate(() => data.secondChoice.find(i => i.name === 'Big refund')).then(x => [x.amount, x.newMoney]), [100, false]);
  await L.tab(p, 'home'); let c = await chart(); note('3: chart', JSON.stringify(c)); expect('3: chart total = spent, no negative bar', [c.total, c.negative], ['RM 170.00', false]);
  // 4. delete Refund shoes
  await L.tab(p, 'spending'); await p.locator('#sc-table tr', { hasText: 'Refund shoes' }).first().focus(); await p.keyboard.press('Delete'); await p.waitForTimeout(250); await p.locator('#confirm-app-dialog').tap(); await p.waitForTimeout(400);
  f = await figures(p);
  expect('4: spent / available / income', [f.spent, f.available, f.income], [370, 1630, 2000]);
  expect('4: categories', f.categories, { 'Food / Drink': 250, Transport: 120 });
  // 5. undo
  await p.locator('#undo-btn').tap(); await p.waitForTimeout(400); f = await figures(p);
  expect('5: back to spent 170 / available 1830', [f.spent, f.available], [170, 1830]);
  await L.tab(p, 'home'); c = await chart(); expect('5: chart total, no negative', [c.total, c.negative], ['RM 170.00', false]);
  expect('data: income still 2000, both refunds newMoney=false, 5 rows', await p.evaluate(() => [data.income, data.secondChoice.filter(i => i.type === 'add').map(i => i.newMoney), data.secondChoice.length]), [2000, [false, false], 5]);
  expect('page errors', errors, []);
  const fails = L.report('Scenario 5'); await browser.close(); server.close(); process.exit(fails ? 1 : 0);
})();
