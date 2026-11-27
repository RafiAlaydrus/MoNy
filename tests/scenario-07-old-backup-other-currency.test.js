const L = require('./scenario-lib');
const { expect, note, figures, archived, iso, fs } = L; const deep = require('./deepdiff');
const MAIN = ['monthly-money-tracker', 'monthly-money-tracker-settings', 'monthly-money-tracker-archive', 'monthly-money-tracker-endless-archive', 'monthly-money-tracker-priority-backup'];
const pick = st => Object.fromEntries(MAIN.map(k => [k, st[k] === undefined ? null : JSON.parse(st[k])]));
const device = () => ({
  [L.KEY.data]: L.month(2026, 3, { income: 1000, secondChoice: [{ name: 'Lunch', category: 'Food / Drink', amount: 100, type: 'take', date: iso(2026, 3, 2) }] }),
  [L.KEY.settings]: L.settings(),
  [L.KEY.archive]: { '2026-2': { data: L.month(2026, 2, { income: 900, secondChoice: [{ name: 'Feb', category: 'Others', amount: 90, type: 'take', date: iso(2026, 2, 3) }] }), wallets: [], currency: 'RM', closedAt: iso(2026, 3, 1) } },
});
(async () => {
  const file = { app: 'monthly-money-tracker', formatVersion: 2, exportedAt: new Date(2026, 0, 20, 9).toISOString(),
    data: L.month(2026, 1, { income: 2500, secondChoice: [{ name: 'Dinner', category: 'Food / Drink', amount: 400, type: 'take', date: iso(2026, 1, 15) }], walletData: { b: { budget: 300, items: [{ name: 'Power', amount: 300, type: 'take', date: iso(2026, 1, 16) }] } } }),
    settings: L.settings({ currency: 'S$', wallets: [{ id: 'b', name: 'Bills' }] }),
    archive: { '2025-12': { data: L.month(2025, 12, { income: 2000, secondChoice: [{ name: 'Dec', category: 'Others', amount: 200, type: 'take', date: iso(2025, 12, 5) }] }), wallets: [], currency: 'S$', closedAt: new Date(2026, 0, 1).toISOString() } },
    endlessArchive: [], priorityBackup: [] };
  fs.writeFileSync(L.OUT + 's7-file.json', JSON.stringify(file));
  let { p, browser, server, errors } = await L.start({ seed: device(), time: new Date(2026, 2, 5, 10, 0) });
  let f = await figures(p); expect('device start: available', f.available, 900);
  const before = pick(await L.storage(p));
  // 1. import
  await p.locator('#settings-toggle').tap(); await p.setInputFiles('#import-file', L.OUT + 's7-file.json'); await p.waitForTimeout(600);
  const prev = await p.evaluate(() => ({ text: document.getElementById('import-preview').innerText, err: document.getElementById('import-error').textContent.trim(), disabled: document.getElementById('confirm-import').disabled }));
  note('1: preview', prev.text.replace(/\n+/g, ' | ')); note('1: error / disabled', JSON.stringify([prev.err, prev.disabled]));
  expect('1: wallet "Bills" sharing a category name is flagged, import still allowed', [/Heads-up/.test(prev.text) && /wallet "Bills" has the same name as a category/.test(prev.text), prev.err, prev.disabled], [true, '', false]);
  await Promise.all([p.waitForNavigation(), p.locator('#confirm-import').tap()]); await p.waitForTimeout(1500);
  note('1: dialog after import', await L.dialog(p) || '(none)'); { const b = await p.$('#confirm-app-dialog:visible'); if (b) { await b.tap(); await p.waitForTimeout(200); } }
  await L.tapAnywhere(p); f = await figures(p);
  expect('2: History keys', f.archiveKeys, ['2025-12', '2026-1']);
  expect('2: History 2026-1', await archived(p, '2026-1'), { income: 2500, spent: 700, inWallets: 0, available: 1800, cycle: '2026-01-01..2026-02-01', currency: 'S$' });
  expect('2: current cycle March, carry 1800', [f.cycle, f.income, f.available, f.spent], ['2026-03-01..2026-04-01', 1800, 1800, 0]);
  expect('2: screens in S$', [f.screen.available, f.screen.income, f.screen.daily], ['S$ 1,800.00', 'S$ 1,800.00', 'S$ 66.66 a day · 27 days left']);
  const anyRM = await p.evaluate(() => /RM\s?\d/.test(document.getElementById('app-view').innerText)); expect('2: no "RM" amount visible on Home', anyRM, false);
  note('2: chart legend (wallet named "Bills" vs category "Bills")', await p.evaluate(() => document.getElementById('chart-legend').innerText.replace(/\n+/g, ' | ')) || '(no spending)');
  // 3. restore browser recovery
  await p.locator('#settings-toggle').tap(); await p.locator('#restore-backup-btn').tap(); await p.waitForTimeout(500);
  const rmsg = await p.evaluate(() => document.getElementById('data-control-feedback').textContent);
  note('3: restore preview / message', (await p.innerText('#restore-backup-preview').catch(() => '')).replace(/\n+/g, ' | ') + ' ' + rmsg);
  if (await p.isVisible('#confirm-restore-backup')) { await Promise.all([p.waitForNavigation(), p.locator('#confirm-restore-backup').tap()]); await p.waitForTimeout(1500); }
  f = await figures(p);
  expect('3: device state back (RM, 900, History 2026-2)', [f.screen.available, f.available, f.archiveKeys], ['RM 900.00', 900, ['2026-2']]);
  const after = pick(await L.storage(p)); const d = MAIN.flatMap(k => deep(before[k], after[k], k));
  note('3: differences from the device state before step 1', d.join(' ; ') || 'none');
  expect('3: no MONEY differences (ignoring remembered tab)', d.filter(x => !/activeTab/.test(x)), []);
  expect('page errors', errors, []);
  await browser.close(); server.close();
  // Part B: partial recovery copy from a closed cycle
  const seedB = device(); seedB['monthly-money-tracker-recovery-backup'] = { savedAt: new Date(2026, 1, 20).toISOString(), partial: true, data: L.month(2026, 2, { income: 777 }), settings: L.settings(), priorityBackup: [] };
  ({ p, browser, server, errors } = await L.start({ seed: seedB, time: new Date(2026, 2, 5, 10, 0) }));
  const b4 = pick(await L.storage(p));
  await p.locator('#settings-toggle').tap(); await p.locator('#restore-backup-btn').tap(); await p.waitForTimeout(500);
  const msg = await p.evaluate(() => document.getElementById('data-control-feedback').textContent); const opened = await p.evaluate(() => !document.getElementById('restore-backup-modal').classList.contains('hidden'));
  expect('B: refused with a message', [opened, /cycle that has since been closed/.test(msg)], [false, true]); note('B: message', msg);
  expect('B: storage unchanged', JSON.stringify(pick(await L.storage(p))), JSON.stringify(b4));
  expect('page errors B', errors, []);
  const fails = L.report('Scenario 7'); await browser.close(); server.close(); process.exit(fails ? 1 : 0);
})();
