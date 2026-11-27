const L = require('./scenario-lib');
const { expect, note, figures, iso, fs } = L; const deep = require('./deepdiff');
(async () => {
  const seed = { [L.KEY.data]: L.month(2026, 7, { income: 999999999.99 }), [L.KEY.settings]: L.settings() };
  const { p, browser, server, errors } = await L.start({ seed, time: new Date(2026, 6, 1, 10, 0) });
  let f;
  // 1
  await L.expense(p, 'A', 'Food / Drink', '0.10'); await L.expense(p, 'B', 'Food / Drink', '0.20'); await L.expense(p, 'C', 'Transport', '0.07');
  f = await figures(p); expect('1: spent 0.37, available 999,999,999.62', [f.spent, f.available, f.screen.available], [0.37, 999999999.62, 'RM 999,999,999.62']);
  // 2
  await L.moneyIn(p, 'Bonus', 'Others', '100000', true); f = await figures(p);
  expect('2: income / available', [f.income, f.available], [1000099999.99, 1000099999.62]);
  // 3
  await p.locator('#settings-toggle').tap(); await p.locator('#add-wallet-btn').tap(); await p.fill('#add-wallet-name', 'Big'); await p.locator('#confirm-add-wallet').tap(); await p.waitForTimeout(300); await p.locator('#close-settings').tap(); await p.waitForTimeout(300);
  await L.tab(p, 'wallets'); const big = L.section(p, 'Big');
  await big.locator('[data-role=card]').tap(); await big.locator('[data-role=budget-input]').fill('1000099999.62'); await big.locator('[data-role=budget-input]').press('Enter'); await p.waitForTimeout(300);
  const n1 = await L.notice(p); f = await figures(p);
  expect('3a: budget over the limit refused with a message', [f.wallets.Big, /too large/.test(n1)], [0, true]); note('3a: message', n1);
  await L.section(p, 'Big').locator('[data-role=card]').tap(); await L.section(p, 'Big').locator('[data-role=budget-input]').fill('999999999.99'); await L.section(p, 'Big').locator('[data-role=budget-input]').press('Enter'); await p.waitForTimeout(300);
  f = await figures(p); expect('3b: budget 999,999,999.99 accepted, available 99,999.63', [f.wallets.Big, f.available], [999999999.99, 99999.63]);
  // 4
  await L.expense(p, 'Last', 'Others', '99999.64');
  const opts = await p.evaluate(() => [...document.querySelectorAll('#overspend-options .transfer-dest-btn')].map(b => b.childNodes[0].textContent.trim()));
  expect('4: offers to cover exactly 0.01 from Big', opts.includes('Cover RM 0.01 from Big'), true);
  await p.locator('#overspend-options .transfer-dest-btn', { hasText: 'Cover RM 0.01 from Big' }).tap(); await p.waitForTimeout(500);
  f = await figures(p);
  expect('4: Big / available / spent / income', [f.wallets.Big, f.available, f.spent, f.income], [999999999.98, 0, 100000.01, 1000099999.99]);
  expect('4: Available shows exactly RM 0.00', f.screen.available, 'RM 0.00');
  const txOk = await p.evaluate(() => { const c = {}; Object.values(data.walletData).forEach(w => w.items.forEach(i => { if (i.txId) c[i.txId] = (c[i.txId] || 0) + 1; })); data.secondChoice.forEach(i => { if (i.txId) c[i.txId] = (c[i.txId] || 0) + 1; }); return Object.values(c); });
  expect('4: the 0.01 cover has both halves', txOk, [2]);
  // 5. currencies
  await L.tab(p, 'home'); const beforeCur = await L.storage(p); const shots = [];
  for (const c of ['¥', 'Rp', 'RM']) {
    await p.locator('#settings-toggle').tap(); await p.selectOption('#currency-select', c); await p.waitForTimeout(300); await p.locator('#close-settings').tap(); await p.waitForTimeout(300);
    for (const t of ['home', 'wallets']) {
      await L.tab(p, t); const ov = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      const file = L.OUT + `s10-${c === '¥' ? 'JPY' : c === 'Rp' ? 'IDR' : 'RM'}-${t}.png`; await p.screenshot({ path: file });
      shots.push(`${c} ${t}: overflow ${ov}px, ${t === 'home' ? (await figures(p)).screen.available : await L.section(p, 'Big').locator('[data-role=balance]').textContent()}`);
    }
  }
  note('5: what each currency shows', shots.join(' | '));
  expect('5: no horizontal overflow in any currency', shots.every(s => / overflow 0px/.test(s)), true);
  const afterCur = await L.storage(p); const cd = Object.keys(beforeCur).flatMap(k => deep(JSON.parse(beforeCur[k]), JSON.parse(afterCur[k] || 'null'), k)).filter(x => !/activeTab|latest-backup\.savedAt/.test(x));
  expect('5: back in RM, nothing but the currency label changed', cd, []);
  // 6. export + import the same file
  await p.locator('#settings-toggle').tap();
  const [dl] = await Promise.all([p.waitForEvent('download'), p.locator('#export-data-btn').tap()]); const file = L.OUT + 's10.json'; await dl.saveAs(file);
  await p.setInputFiles('#import-file', file); await p.waitForTimeout(600);
  const prev = await p.evaluate(() => ({ text: document.getElementById('import-preview').innerText, err: document.getElementById('import-error').textContent.trim(), disabled: document.getElementById('confirm-import').disabled }));
  note('6: preview', prev.text.replace(/\n+/g, ' | '));
  expect('6: same file imports with no error', [prev.err, prev.disabled], ['', false]);
  expect('6: and no false "Heads-up" warning', /Heads-up/.test(prev.text), false);
  await p.locator('#cancel-import').tap(); await p.waitForTimeout(200); await p.locator('#close-settings').tap(); await p.waitForTimeout(200);
  // 7. typing odd values into the amount field
  await L.tab(p, 'spending'); const rows0 = await p.evaluate(() => data.secondChoice.length); const outcomes = [];
  for (const v of ['0.005', '1e3', '1,000', '-5', ' 12.5 ', '0']) {
    await p.evaluate(() => { document.getElementById('undo-toast').classList.add('hidden'); });
    await p.fill('#sc-name', 'Odd'); await L.pickCat(p, '#sc-category', 'Others'); await p.fill('#sc-amount', '');
    await p.locator('#sc-amount').pressSequentially(v); const shownValue = await p.inputValue('#sc-amount');
    await p.locator('#take-money').tap(); await p.waitForTimeout(350);
    const modals = await L.openModals(p); if (modals.includes('overspend-modal')) { await p.locator('#cancel-overspend').tap(); await p.waitForTimeout(250); }
    const added = await p.evaluate(n => data.secondChoice.length > n ? data.secondChoice[data.secondChoice.length - 1].amount : null, rows0 + outcomes.filter(o => o.saved !== null).length);
    outcomes.push({ typed: JSON.stringify(v), fieldValue: JSON.stringify(shownValue), saved: added, message: (await L.notice(p)) || '(none)', prompt: modals.includes('overspend-modal') });
  }
  outcomes.forEach(o => note(`7: typed ${o.typed}`, `field read ${o.fieldValue}; saved ${o.saved === null ? 'nothing' : o.saved}; ${o.prompt ? 'over-budget prompt (cancelled); ' : ''}message: ${o.message}`));
  expect('7: nothing odd was saved', outcomes.filter(o => o.saved !== null).map(o => o.typed), []);
  const msg = v => outcomes.find(o => o.typed === JSON.stringify(v)).message;
  expect('7: refusals say why', [msg('0.005'), msg('1e3'), msg('-5'), msg('0')], ['Use at most two decimal places.', 'Type the amount as a plain number, like 12.50.', 'The amount must be more than zero.', 'The amount must be more than zero.']);
  // stored amounts all ≤ 2 decimals
  const bad = await p.evaluate(() => { const a = []; const chk = (x, w) => { if (Math.abs(x * 100 - Math.round(x * 100)) > 1e-6) a.push(w + '=' + x); }; chk(data.income, 'income'); data.secondChoice.forEach(i => chk(i.amount, i.name)); Object.values(data.walletData).forEach(w => { chk(w.budget || 0, 'budget'); w.items.forEach(i => chk(i.amount, i.name)); }); return a; });
  expect('every stored amount has at most 2 decimals', bad, []);
  expect('page errors', errors, []);
  const fails = L.report('Scenario 10'); await browser.close(); server.close(); process.exit(fails ? 1 : 0);
})();
