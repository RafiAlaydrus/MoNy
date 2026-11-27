const L = require('./scenario-lib');
const { expect, note, figures, archived, iso, fs } = L;
const marchSeed = () => ({
  [L.KEY.data]: L.month(2026, 3, { income: 2500, secondChoice: [{ name: 'Groceries', category: 'Food / Drink', amount: 600, type: 'take', date: iso(2026, 3, 5) }],
    walletData: { t: { budget: 300, items: [{ name: 'Taxi', amount: 50, type: 'take', date: iso(2026, 3, 6) }] } } }),
  [L.KEY.settings]: L.settings({ wallets: [{ id: 't', name: 'Travel' }] }),
  [L.KEY.archive]: { '2026-3': { data: L.month(2026, 3, { income: 1000, secondChoice: [{ name: 'Stale', category: 'Others', amount: 999, type: 'take', date: iso(2026, 3, 2) }] }), wallets: [], currency: 'RM', closedAt: '2026-04-01T00:00:00.000Z' } },
});
const realMarchData = JSON.stringify(marchSeed()[L.KEY.data]);
async function closeDialog(p) { const b = await p.$('#confirm-app-dialog:visible'); if (b) { await b.tap(); await p.waitForTimeout(250); } }
async function deleteHistoryMonth(p, key) {
  await p.locator('#history-toggle').tap(); await p.waitForTimeout(400);
  const row = p.locator('.history-row', { has: p.locator('.history-delete') }).filter({ hasText: key === '2026-3' ? 'March 2026' : key });
  await row.locator('.history-delete').tap(); await p.waitForTimeout(300); await p.locator('#confirm-app-dialog').tap(); await p.waitForTimeout(400);
}
(async () => {
  // ---------- Part A
  let { p, browser, server, errors } = await L.start({ seed: marchSeed(), time: new Date(2026, 2, 31, 20, 0) });
  let f = await figures(p);
  expect('31 Mar: spent / wallets / available', [f.spent, f.inWallets, f.available], [650, 250, 1600]);
  await L.jump(p, new Date(2026, 3, 1, 0, 5)); await L.tapAnywhere(p);
  note('step 1 dialog', await L.dialog(p) || '(none)'); await closeDialog(p);
  f = await figures(p);
  expect('step 1: blocked card shown, still March', [f.screen.blockedCard, f.month, f.available], [true, '2026-3', 1600]);
  const before2 = await L.storage(p);
  await L.tab(p, 'spending').catch(() => {}); await p.fill('#sc-name', 'Try').catch(() => {}); await p.locator('#take-money').tap().catch(() => {}); await p.waitForTimeout(400);
  note('step 2 notice', await L.notice(p) || '(none)');
  { const after2 = await L.storage(p); const changed = Object.keys({ ...before2, ...after2 }).filter(k => before2[k] !== after2[k]); const detail = changed.map(k => { try { const a = JSON.parse(before2[k] || 'null'), b = JSON.parse(after2[k] || 'null'); return k + ': ' + Object.keys({ ...a, ...b }).filter(x => JSON.stringify(a[x]) !== JSON.stringify(b[x])).map(x => x + ' ' + JSON.stringify(a[x]) + '->' + JSON.stringify(b[x])).join(', '); } catch { return k; } }); note('step 2: keys that changed', detail.join(' | ') || 'none'); expect('step 2: no MONEY record changed', changed.filter(k => k !== 'monthly-money-tracker-settings'), []); }
  await L.tab(p, 'home');
  // 3. export from the card
  const [dl] = await Promise.all([p.waitForEvent('download'), p.locator('#rollover-export').tap()]);
  const file = L.OUT + 's2-export.json'; await dl.saveAs(file); const exp = JSON.parse(fs.readFileSync(file, 'utf8'));
  expect('step 3: export has current March + stale 2026-3', [exp.data.month, exp.data.income, exp.archive['2026-3'].data.income], ['2026-3', 2500, 1000]);
  // 4. delete stale March, then look for Undo
  await deleteHistoryMonth(p, '2026-3');
  const afterDelete = { toast: await L.notice(p), undoVisible: await p.isVisible('#undo-btn'), archive: await p.evaluate(() => Object.keys(archive)), month: await p.evaluate(() => data.month) };
  note('step 4: right after deleting stale 2026-3', JSON.stringify(afterDelete));
  if (afterDelete.undoVisible) { await p.locator('#undo-btn').tap(); await p.waitForTimeout(400); }
  const a3 = await archived(p, '2026-3');
  note('step 4: what 2026-3 holds now', JSON.stringify(a3));
  expect('2026-3 holds the REAL March (not the stale one)', a3 && [a3.income, a3.spent, a3.inWallets, a3.available], [2500, 650, 250, 1600]);
  expect('real March archive deep-equals the 31 Mar cycle', await p.evaluate(() => JSON.stringify(archive['2026-3'].data)), realMarchData);
  await p.locator('#history-back').tap(); await p.waitForTimeout(300);
  f = await figures(p);
  expect('April: month / income / spent / available / Travel', [f.month, f.income, f.spent, f.available, f.wallets.Travel], ['2026-4', 1850, 0, 1600, 250]);
  expect('April: blocked card gone', f.screen.blockedCard, false);
  await L.expense(p, 'Coffee', 'Food / Drink', '10'); f = await figures(p);
  expect('April: money entry works again', f.spent, 10);
  await p.reload(); await p.waitForTimeout(1200); f = await figures(p);
  expect('after reload: same', [f.month, f.income, f.available, f.spent], ['2026-4', 1850, 1590, 10]);
  expect('no pending-write', await p.evaluate(() => localStorage.getItem('monthly-money-tracker-pending-write')), null);
  // export file is importable
  await p.locator('#settings-toggle').tap(); await p.setInputFiles('#import-file', file); await p.waitForTimeout(600);
  expect('step 3 file previews as importable', await p.evaluate(() => [document.getElementById('import-error').textContent.trim(), document.getElementById('confirm-import').disabled]), ['', false]);
  expect('page errors A', errors, []);
  await browser.close(); server.close();

  // ---------- Part B: delete, then Try again + Undo quickly
  ({ p, browser, server, errors } = await L.start({ seed: marchSeed(), time: new Date(2026, 2, 31, 20, 0) }));
  await L.jump(p, new Date(2026, 3, 1, 0, 5)); await L.tapAnywhere(p); await closeDialog(p);
  await deleteHistoryMonth(p, '2026-3');
  await p.locator('#history-back').tap(); await p.waitForTimeout(200);
  if (await p.isVisible('#rollover-retry')) await p.locator('#rollover-retry').tap();
  const undoThere = await p.isVisible('#undo-btn');
  if (undoThere) { await p.locator('#undo-btn').tap(); await p.waitForTimeout(400); }
  note('Part B: Undo button still visible after rollover?', String(undoThere));
  expect('Part B: 2026-3 is still the real March', await p.evaluate(() => JSON.stringify(archive['2026-3'].data)), realMarchData);
  f = await figures(p);
  expect('Part B: April figures, no double carry', [f.month, f.income, f.available], ['2026-4', 1850, 1600]);
  expect('page errors B', errors, []);
  const fails = L.report('Scenario 2'); await browser.close(); server.close(); process.exit(fails ? 1 : 0);
})();
