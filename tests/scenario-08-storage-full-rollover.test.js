const L = require('./scenario-lib');
const { expect, note, figures, archived, iso } = L; const deep = require('./deepdiff');
const MAIN = ['monthly-money-tracker', 'monthly-money-tracker-settings', 'monthly-money-tracker-archive', 'monthly-money-tracker-endless-archive', 'monthly-money-tracker-priority-backup'];
const pick = st => Object.fromEntries(MAIN.map(k => [k, st[k] === undefined ? null : JSON.parse(st[k])]));
const april = () => ({ [L.KEY.data]: L.month(2026, 4, { income: 3000, secondChoice: [{ name: 'Food', category: 'Food / Drink', amount: 1000, type: 'take', date: iso(2026, 4, 10) }], walletData: { r: { budget: 500, items: [] } } }), [L.KEY.settings]: L.settings({ wallets: [{ id: 'r', name: 'Rainy' }] }) });
// Fails the first write that follows the journal write - i.e. the 2nd write of a multi-key save
const quotaStub = () => {
  if (sessionStorage.getItem('__quota') !== 'on') return;
  const orig = Storage.prototype.setItem; let armed = false;
  Storage.prototype.setItem = function (k, v) {
    if (this === localStorage && k === 'monthly-money-tracker-pending-write') armed = true;
    else if (this === localStorage && armed) { armed = false; window.__quotaThrown = (window.__quotaThrown || 0) + 1; throw new DOMException('The quota has been exceeded.', 'QuotaExceededError'); }
    return orig.call(this, k, v);
  };
};
const closeDialog = async p => { const t = await L.dialog(p); const b = await p.$('#confirm-app-dialog:visible'); if (b) { await b.tap(); await p.waitForTimeout(250); } return t; };
(async () => {
  let { p, browser, server, errors } = await L.start({ seed: april(), time: new Date(2026, 3, 30, 21, 0), extraInit: quotaStub });
  let f = await figures(p); expect('30 Apr: spent / wallets / available', [f.spent, f.inWallets, f.available], [1000, 500, 1500]);
  const snap = pick(await L.storage(p));
  await p.evaluate(() => sessionStorage.setItem('__quota', 'on')); await p.reload(); await p.waitForTimeout(1000);
  // 3. rollover hits the storage-full error
  await L.jump(p, new Date(2026, 4, 1, 0, 5)); await L.tapAnywhere(p);
  note('3: dialog', await closeDialog(p) || '(none)');
  f = await figures(p);
  expect('3: quota error was hit', await p.evaluate(() => window.__quotaThrown), 1);
  expect('3: blocked card, still April, no crash', [f.screen.blockedCard, f.month, f.available, errors.length], [true, '2026-4', 1500, 0]);
  expect('3: nothing half-written, no journal left', [JSON.stringify(pick(await L.storage(p))) === JSON.stringify(snap), await p.evaluate(() => localStorage.getItem('monthly-money-tracker-pending-write'))], [true, null]);
  // 4. reload with the stub still on
  await p.reload(); await p.waitForTimeout(1200); note('4: dialog at launch', await closeDialog(p) || '(none)');
  f = await figures(p);
  const now4 = pick(await L.storage(p)); const d4 = MAIN.flatMap(k => deep(snap[k], now4[k], k));
  expect('4: still April, all records identical to the snapshot', [f.month, f.available, f.archiveKeys, d4], ['2026-4', 1500, [], []]);
  // 5. storage fixed, Try again
  await p.evaluate(() => sessionStorage.setItem('__quota', 'off')); await p.reload(); await p.waitForTimeout(1200); await closeDialog(p);
  f = await figures(p); note('5: after reload with storage fixed', `month ${f.month}, blocked ${f.screen.blockedCard}`);
  if (f.screen.blockedCard) { await p.locator('#rollover-retry').tap(); await p.waitForTimeout(500); }
  f = await figures(p);
  expect('5: History 2026-4', await archived(p, '2026-4'), { income: 3000, spent: 1000, inWallets: 500, available: 1500, cycle: '2026-04-01..2026-05-01', currency: 'RM' });
  expect('5: May: income / available / Rainy, archived once', [f.month, f.income, f.available, f.wallets.Rainy, f.archiveKeys], ['2026-5', 2000, 1500, 500, ['2026-4']]);
  expect('5: no journal left', await p.evaluate(() => localStorage.getItem('monthly-money-tracker-pending-write')), null);
  expect('page errors A', errors, []);
  await browser.close(); server.close();

  // Part A2: the app was KILLED mid-save (journal + half the new records on disk)
  const crash = april();
  const prevArchive = null, prevData = JSON.stringify(crash[L.KEY.data]);
  crash['monthly-money-tracker-pending-write'] = JSON.stringify([['monthly-money-tracker-archive', prevArchive], ['monthly-money-tracker', prevData]]);
  crash[L.KEY.archive] = { '2026-4': { data: crash[L.KEY.data], wallets: [{ id: 'r', name: 'Rainy' }], currency: 'RM', closedAt: '2026-05-01T00:05:00.000Z' } };
  ({ p, browser, server, errors } = await L.start({ seed: crash, time: new Date(2026, 3, 30, 23, 0) }));
  f = await figures(p);
  expect('A2: killed mid-save -> rolled back at launch: no 2026-4, still April, journal gone', [f.archiveKeys, f.month, f.available, await p.evaluate(() => localStorage.getItem('monthly-money-tracker-pending-write'))], [[], '2026-4', 1500, null]);
  expect('page errors A2', errors, []);
  await browser.close(); server.close();

  // Part B: damaged journal
  const seedB = april(); seedB['monthly-money-tracker-pending-write'] = '{not json';
  ({ p, browser, server, errors } = await L.start({ seed: seedB, time: new Date(2026, 3, 30, 21, 0) }));
  await p.waitForTimeout(800);
  const warn1 = await closeDialog(p); f = await figures(p);
  expect('B: app starts and warns once', [!!warn1, /interrupted save/i.test(warn1), f.available], [true, true, 1500]);
  expect('B: journal set aside, records untouched', await p.evaluate(() => [localStorage.getItem('monthly-money-tracker-pending-write'), localStorage.getItem('monthly-money-tracker-pending-write-corrupt')]), [null, '{not json']);
  await p.reload(); await p.waitForTimeout(1800); expect('B: no second warning on reload', await L.dialog(p), '');
  expect('page errors B', errors, []);
  await browser.close(); server.close();

  // Part C: storage padded to ~55% -> reminder + storage line
  const seedC = april(); const archive = {};
  for (let i = 1; i <= 46; i++) { const d = new Date(2026, 3 - i, 1); const y = d.getFullYear(), m = d.getMonth() + 1; const sc = []; for (let j = 0; j < 300; j++) sc.push({ name: 'Item ' + j, category: 'Food / Drink', amount: 5 + (j % 40), type: 'take', date: iso(y, m, 1 + (j % 27)) }); archive[`${y}-${m}`] = { data: L.month(y, m, { income: 20000, secondChoice: sc }), wallets: [], currency: 'RM', closedAt: iso(y, m, 28) }; }
  seedC[L.KEY.archive] = archive;
  ({ p, browser, server, errors } = await L.start({ seed: seedC, time: new Date(2026, 3, 30, 21, 0) }));
  f = await figures(p);
  const rem = await p.evaluate(() => [!document.getElementById('backup-reminder').classList.contains('hidden'), document.getElementById('backup-reminder-title').textContent, document.getElementById('backup-reminder-text').textContent]);
  note('C: reminder', JSON.stringify(rem));
  await p.locator('#history-toggle').tap(); await p.waitForTimeout(500);
  const line = await p.textContent('#storage-line'); const real = await p.evaluate(() => Object.keys(localStorage).reduce((n, k) => n + (k.length + localStorage.getItem(k).length) * 2, 0));
  note('C: storage line vs measured', `${line} | measured ${(real / 1048576).toFixed(2)} MB = ${Math.round(real / (5 * 1024 * 1024) * 100)}%`);
  expect('C: "Storage is filling up" card shown', [rem[0], rem[1]], [true, 'Storage is filling up']);
  expect('C: storage line matches measurement', new RegExp(`${Math.round(real / (5 * 1024 * 1024) * 100)}%`).test(line), true);
  // Two resets with a large History: the earlier recovery copy would push storage past 60%, so it is not kept
  for (let i = 0; i < 2; i++) { await p.locator('#history-back').tap().catch(() => {}); await p.locator('#settings-toggle').tap(); await p.locator('#reset-month-btn').tap(); await p.waitForTimeout(300); await Promise.all([p.waitForNavigation(), p.locator('#confirm-reset').tap()]); await p.waitForTimeout(1200); }
  const rec = await p.evaluate(() => [localStorage.getItem('monthly-money-tracker-recovery-backup') !== null, localStorage.getItem('monthly-money-tracker-recovery-backup-2') !== null, JSON.parse(localStorage.getItem('monthly-money-tracker')).income]);
  expect('C: big History: resets work, latest recovery kept, earlier copy NOT kept (space)', rec, [true, false, null]);
  expect('page errors C', errors, []);
  const fails = L.report('Scenario 8'); await browser.close(); server.close(); process.exit(fails ? 1 : 0);
})();
