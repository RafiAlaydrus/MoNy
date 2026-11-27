const L = require('./scenario-lib');
const { expect, note, figures, iso } = L;
const seed = () => ({
  [L.KEY.data]: L.month(2026, 1, { income: 3000, walletData: { food: { budget: 500, items: [] }, fun: { budget: 300, items: [{ name: 'Cinema', amount: 100, type: 'take', date: iso(2026, 1, 10) }] } } }),
  [L.KEY.settings]: L.settings({ wallets: [{ id: 'food', name: 'Food' }, { id: 'fun', name: 'Fun' }] }),
});
async function transfer(p, from, to, amt, name) {
  await L.tab(p, 'wallets'); const s = L.section(p, from);
  await s.locator('[data-role=item-name]').fill(name); await s.locator('[data-role=item-amount]').fill(String(amt));
  await s.locator('[data-role=transfer-btn]').tap(); await p.waitForTimeout(300);
  await p.locator('#transfer-destinations button', { hasText: to }).first().tap(); await p.waitForTimeout(400);
}
async function take(p, wallet, amt, name) {
  await L.tab(p, 'wallets'); const s = L.section(p, wallet);
  await s.locator('[data-role=item-name]').fill(name); await s.locator('[data-role=item-amount]').fill(String(amt));
  await s.locator('[data-role=take-btn]').tap(); await p.waitForTimeout(400);
}
// delete a row with the keyboard (focus + Delete + confirm)
async function del(p, rowLocator) {
  await rowLocator.first().focus(); await p.keyboard.press('Delete'); await p.waitForTimeout(250);
  await p.locator('#confirm-app-dialog').tap(); await p.waitForTimeout(400);
}
const sum = f => `spent ${f.spent} · wallets ${f.inWallets} · avail ${f.available} · income ${f.income} · Food ${f.wallets.Food} · Fun ${f.wallets.Fun}`;
const txCheck = p => p.evaluate(() => { const c = {}; Object.values(data.walletData).forEach(w => w.items.forEach(i => { if (i.txId) c[i.txId] = (c[i.txId] || 0) + 1; })); data.secondChoice.forEach(i => { if (i.txId) c[i.txId] = (c[i.txId] || 0) + 1; }); return Object.values(c).every(n => n === 2); });
(async () => {
  let { p, browser, server, errors } = await L.start({ seed: seed(), time: new Date(2026, 0, 12, 12, 0) });
  let f = await figures(p); expect('start', [f.spent, f.inWallets, f.available], [100, 700, 2200]);
  await transfer(p, 'Food', 'Fun', 150, 'Move'); f = await figures(p); expect('1: Food→Fun 150', [f.wallets.Food, f.wallets.Fun, f.inWallets, f.available, f.spent], [350, 350, 700, 2200, 100]);
  await transfer(p, 'Fun', 'Main balance', 200, 'Back'); f = await figures(p); expect('2: Fun→main 200', [f.wallets.Fun, f.inWallets, f.available, f.spent, f.income], [150, 500, 2400, 100, 3000]);
  await take(p, 'Fun', 150, 'Concert'); f = await figures(p); expect('3: Concert 150', [f.wallets.Fun, f.spent, f.inWallets, f.available], [0, 250, 350, 2400]);
  const snapAfter3 = sum(f);
  // 4. delete Food→Fun transfer: must be refused
  await L.tab(p, 'wallets'); await del(p, L.section(p, 'Fun').locator('tbody tr', { hasText: 'Move' }));
  note('4: message', await L.dialog(p)); { const b = await p.$('#confirm-app-dialog:visible'); if (b) { await b.tap(); await p.waitForTimeout(250); } }
  f = await figures(p); expect('4: refused, nothing changed', sum(f), snapAfter3);
  // 5–7. three deletes in a row
  await del(p, L.section(p, 'Fun').locator('tbody tr', { hasText: 'Concert' })); f = await figures(p); expect('5: Concert deleted', [f.wallets.Fun, f.spent, f.inWallets, f.available], [150, 100, 500, 2400]);
  await del(p, L.section(p, 'Fun').locator('tbody tr', { hasText: 'Move' })); f = await figures(p); expect('6: Food→Fun deleted (both halves)', [f.wallets.Food, f.wallets.Fun, f.inWallets, f.available], [500, 0, 500, 2400]);
  await L.tab(p, 'spending'); await del(p, p.locator('#sc-table tr', { hasText: 'Back' })); f = await figures(p); expect('7: Fun→main deleted (both halves)', [f.wallets.Fun, f.inWallets, f.available, f.income], [200, 700, 2200, 3000]);
  expect('7: no half-transfers left', await txCheck(p), true);
  // 8. Undo three times
  const undo = async () => { const v = await p.isVisible('#undo-btn'); if (v) { await p.locator('#undo-btn').tap(); await p.waitForTimeout(350); } return v; };
  const u1 = await undo(); f = await figures(p); expect('8a: Undo restores Fun→main', [u1, f.wallets.Fun, f.available], [true, 0, 2400]);
  const u2 = await undo(); f = await figures(p); expect('8b: Undo restores Food→Fun', [u2, f.wallets.Food, f.wallets.Fun], [true, 350, 150]);
  const u3 = await undo(); f = await figures(p); expect('8c: Undo restores Concert', [u3, f.wallets.Fun], [true, 0]);
  expect('8: final = state after step 3', sum(f), snapAfter3);
  expect('8: every transfer has exactly two halves', await txCheck(p), true);
  expect('page errors A', errors, []);
  await browser.close(); server.close();

  // Part B: undo that would push Fun below zero
  ({ p, browser, server, errors } = await L.start({ seed: seed(), time: new Date(2026, 0, 12, 12, 0) }));
  await transfer(p, 'Food', 'Fun', 150, 'Move'); await transfer(p, 'Fun', 'Main balance', 200, 'Back'); await take(p, 'Fun', 150, 'Concert');
  await L.tab(p, 'wallets');
  await del(p, L.section(p, 'Fun').locator('tbody tr', { hasText: 'Concert' }));
  await del(p, L.section(p, 'Fun').locator('tbody tr', { hasText: 'Move' }));
  await L.tab(p, 'spending'); await del(p, p.locator('#sc-table tr', { hasText: 'Back' }));
  await take(p, 'Fun', 200, 'Shoes'); f = await figures(p);
  expect('B: after Shoes', [f.wallets.Food, f.wallets.Fun, f.spent, f.inWallets, f.available], [500, 0, 300, 500, 2200]);
  const before = sum(f); const visible = await p.isVisible('#undo-btn'); note('B: Undo still offered after the take?', String(visible));
  if (visible) { await p.locator('#undo-btn').tap(); await p.waitForTimeout(400); note('B: message', await L.dialog(p) || '(none)'); }
  f = await figures(p); expect('B: Undo refused, nothing changed, Fun not below zero', sum(f), before);
  expect('B: halves intact', await txCheck(p), true);
  expect('page errors B', errors, []);
  const fails = L.report('Scenario 4'); await browser.close(); server.close(); process.exit(fails ? 1 : 0);
})();
