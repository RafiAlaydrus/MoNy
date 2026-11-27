const L = require('./scenario-lib');
const { expect, note, figures, iso, fs } = L; const deep = require('./deepdiff');
const MAIN_KEYS = ['monthly-money-tracker', 'monthly-money-tracker-settings', 'monthly-money-tracker-archive', 'monthly-money-tracker-endless-archive', 'monthly-money-tracker-priority-backup'];
const pick = (st) => Object.fromEntries(MAIN_KEYS.map(k => [k, st[k] === undefined ? null : JSON.parse(st[k])]));
const shareStub = () => {
  const mm = window.matchMedia.bind(window);
  window.matchMedia = q => /display-mode:\s*standalone/.test(q) ? { matches: true, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} } : mm(q);
  Object.defineProperty(navigator, 'standalone', { configurable: true, value: true });
  navigator.canShare = () => true; navigator.share = async d => { window.__file = d.files[0]; };
};
(async () => {
  const hist = k => ({ data: L.month(2026, k, { income: 3000, secondChoice: [{ name: 'Old ' + k, category: 'Others', amount: 100 * k, type: 'take', date: iso(2026, k, 10) }] }), wallets: [], currency: 'RM', closedAt: iso(2026, k + 1, 1) });
  const seed = {
    [L.KEY.data]: L.month(2026, 3, { income: 4000,
      priority: [{ name: 'Rent', category: 'Bills', amount: 1500, paid: true, date: iso(2026, 3, 1), paidAt: iso(2026, 3, 1) }, { name: 'Internet', category: 'Bills', amount: 120, paid: false, date: iso(2026, 3, 1), due: '2026-03-20', dueDay: 20 }],
      secondChoice: [{ name: 'Groceries', category: 'Food / Drink', amount: 250, type: 'take', date: iso(2026, 3, 5) }, { name: 'From Fun', category: 'Transfer', amount: 50, type: 'add', transfer: true, txId: 't1', date: iso(2026, 3, 8) }],
      walletData: { sav: { budget: 1000, items: [] }, fun: { budget: 200, items: [{ name: 'Bowling', amount: 80, type: 'take', date: iso(2026, 3, 7) }, { name: 'From Fun', amount: 50, type: 'out', toId: 'main', toName: 'Main', txId: 't1', date: iso(2026, 3, 8) }] } } }),
    [L.KEY.settings]: L.settings({ wallets: [{ id: 'sav', name: 'Savings' }, { id: 'fun', name: 'Fun' }] }),
    [L.KEY.archive]: { '2026-1': hist(1), '2026-2': hist(2) },
  };
  const { p, browser, server, errors, ctx, base } = await L.start({ seed, time: new Date(2026, 2, 15, 14, 0), extraInit: shareStub, sw: 'allow' });
  let f = await figures(p);
  expect('start figures', [f.spent, f.wallets.Fun, f.inWallets, f.available, f.billsLeft, f.screen.projection, f.screen.daily], [1830, 70, 1070, 1100, 120, 'After bills: RM 980.00', 'RM 57.64 a day · 17 days left']);
  // 1. export through the share sheet
  await p.locator('#settings-toggle').tap(); await p.locator('#export-data-btn').tap(); await p.waitForTimeout(600);
  const fileA = await p.evaluate(async () => window.__file ? { name: window.__file.name, text: await window.__file.text() } : null);
  expect('1: shared a backup file', !!fileA && /^money-tracker-2026-03-15-\d{6}\.json$/.test(fileA.name), true);
  fs.writeFileSync(L.OUT + 'fileA.json', fileA.text); const A = JSON.parse(fileA.text);
  await p.locator('#close-settings').tap(); await p.waitForTimeout(200);
  // 2–6
  await L.tab(p, 'bills'); await p.locator('#priority-list li', { hasText: 'Internet' }).locator('input[type=checkbox]').tap(); await p.waitForTimeout(300);
  await L.expense(p, 'Dinner', 'Food / Drink', '300');
  await p.locator('#settings-toggle').tap(); await p.locator('#open-category-panel-btn').tap(); await p.waitForTimeout(300);
  const catInput = p.locator('#cat-secondChoice-list .category-name-input').first(); await catInput.fill('Meals'); await catInput.press('Enter'); await p.waitForTimeout(300);
  await p.locator('#close-category-panel').tap(); await p.waitForTimeout(300);
  await p.locator('.wallet-setting-row', { has: p.locator('input[value="Fun"]') }).locator('.wallet-delete-btn').tap(); await p.waitForTimeout(300); await p.locator('#confirm-delete-wallet').tap(); await p.waitForTimeout(400);
  await p.locator('#add-wallet-btn').tap(); await p.fill('#add-wallet-name', 'Car'); await p.locator('#confirm-add-wallet').tap(); await p.waitForTimeout(300);
  await p.locator('#close-settings').tap(); await p.waitForTimeout(300);
  f = await figures(p);
  expect('before import: available / wallets / spent', [f.available, f.inWallets, f.spent], [750, 1000, 2250]);
  expect('before import: Fun closed, Car exists, category Meals', [Object.keys(f.wallets).sort(), await p.evaluate(() => settings.categories.secondChoice)], [['Car', 'Savings'], ['Meals', 'Transport', 'Others']]);
  const preImport = pick(await L.storage(p));
  // 7. second tab
  const p2 = await ctx.newPage(); await p2.goto(base); await p2.waitForTimeout(1500);
  const t2 = await p2.evaluate(() => [!document.getElementById('session-blocker').classList.contains('hidden'), document.getElementById('session-title').textContent]);
  expect('7: second tab is paused', t2, [true, 'Editing paused']);
  // 8. import file A in tab 1
  await p.locator('#settings-toggle').tap(); await p.setInputFiles('#import-file', L.OUT + 'fileA.json'); await p.waitForTimeout(700);
  const prev = await p.evaluate(() => ({ text: document.getElementById('import-preview').innerText, err: document.getElementById('import-error').textContent.trim(), disabled: document.getElementById('confirm-import').disabled }));
  note('8: preview', prev.text.replace(/\n+/g, ' | '));
  expect('8: preview has no error and no heads-up', [prev.err, /Heads-up/.test(prev.text), prev.disabled], ['', false, false]);
  await Promise.all([p.waitForNavigation(), p.locator('#confirm-import').tap()]); await p.waitForTimeout(1500);
  f = await figures(p);
  expect('8: after import: available / wallets / Fun / bills left', [f.available, f.inWallets, f.wallets.Fun, f.billsLeft], [1100, 1070, 70, 120]);
  expect('8: no Car, category back to Food / Drink', [Object.keys(f.wallets).sort(), await p.evaluate(() => settings.categories.secondChoice)], [['Fun', 'Savings'], ['Food / Drink', 'Transport', 'Others']]);
  const afterImport = pick(await L.storage(p));
  const fileKeys = { 'monthly-money-tracker': A.data, 'monthly-money-tracker-settings': A.settings, 'monthly-money-tracker-archive': A.archive, 'monthly-money-tracker-endless-archive': A.endlessArchive && A.endlessArchive.length ? A.endlessArchive : null, 'monthly-money-tracker-priority-backup': A.priorityBackup && A.priorityBackup.length ? A.priorityBackup : null };
  const diffs = Object.keys(fileKeys).filter(k => JSON.stringify(fileKeys[k]) !== JSON.stringify(afterImport[k]));
  note('8: keys that differ from file A', diffs.length ? diffs.map(k => deep(fileKeys[k], afterImport[k], k).join('; ')).join(' || ') : 'none');
  const realDiffs = diffs.flatMap(k => deep(fileKeys[k], afterImport[k], k)).filter(x => !/activeTab/.test(x));
  expect('8: stored records equal file A (ignoring the remembered tab)', realDiffs, []);
  expect('8: recovery copy holds the 750 state', await p.evaluate(() => { const r = JSON.parse(localStorage.getItem('monthly-money-tracker-recovery-backup')); return moneyValue(mainRemainingOf(r.data, r.settings.wallets)); }), 750);
  // 9. tab 2 did not write
  const t2b = await p2.evaluate(() => !document.getElementById('session-blocker').classList.contains('hidden'));
  expect('9: tab 2 still paused, storage = imported state', [t2b, JSON.stringify(pick(await L.storage(p)))], [true, JSON.stringify(afterImport)]);
  // 10. restore browser recovery
  await p.locator('#settings-toggle').tap(); await p.locator('#restore-backup-btn').tap(); await p.waitForTimeout(500);
  note('10: restore preview', (await p.innerText('#restore-backup-preview')).replace(/\n+/g, ' | '));
  await Promise.all([p.waitForNavigation(), p.locator('#confirm-restore-backup').tap()]); await p.waitForTimeout(1500);
  f = await figures(p);
  expect('10: back to pre-import: available / Fun closed / Car / Meals', [f.available, Object.keys(f.wallets).sort(), await p.evaluate(() => settings.categories.secondChoice[0])], [750, ['Car', 'Savings'], 'Meals']);
  const afterRestore = pick(await L.storage(p));
  const rdiff = MAIN_KEYS.filter(k => JSON.stringify(preImport[k]) !== JSON.stringify(afterRestore[k]));
  note('10: keys that differ from the pre-import snapshot', rdiff.length ? rdiff.map(k => deep(preImport[k], afterRestore[k], k).join('; ')).join(' || ') : 'none');
  const realR = rdiff.flatMap(k => deep(preImport[k], afterRestore[k], k)).filter(x => !/: undefined -> \{"budget":null,"items":\[\]\}$/.test(x) && !/activeTab/.test(x));
  expect('10: storage equals the snapshot taken before import (ignoring empty placeholders)', realR, []);
  // the import's own recovery copy is now kept as the EARLIER copy
  await p.locator('#settings-toggle').tap(); await p.locator('#restore-backup-btn').tap(); await p.waitForTimeout(400);
  const sw = await p.evaluate(() => [!document.getElementById('restore-switch-copy').classList.contains('hidden'), document.getElementById('restore-switch-copy').textContent]);
  expect('10: an earlier recovery copy is offered too', sw, [true, 'Use the earlier copy instead']);
  const latestAvail = await p.evaluate(() => moneyValue(mainRemainingOf(pendingRestore.data, pendingRestore.settings.wallets)));
  await p.locator('#restore-switch-copy').tap(); await p.waitForTimeout(300);
  const earlierAvail = await p.evaluate(() => moneyValue(mainRemainingOf(pendingRestore.data, pendingRestore.settings.wallets)));
  expect('10: latest copy = imported state (1,100), earlier copy = before the import (750)', [latestAvail, await p.textContent('#restore-backup-title'), earlierAvail], [1100, 'Restore the earlier copy?', 750]);
  await p.locator('#cancel-restore-backup').tap(); await p.waitForTimeout(300); await p.locator('#close-settings').tap(); await p.waitForTimeout(300);
  // 11. offline reload
  await p2.close();
  const swReady = await p.evaluate(() => navigator.serviceWorker.controller ? 'controlled' : 'not controlled');
  await ctx.setOffline(true); await p.reload(); await p.waitForTimeout(1800);
  f = await figures(p).catch(e => ({ error: e.message }));
  expect(`11: offline reload (service worker ${swReady}) shows same state`, [f.available, f.wallets && Object.keys(f.wallets).sort()], [750, ['Car', 'Savings']]);
  expect('page errors', errors, []);
  const fails = L.report('Scenario 6'); await browser.close(); server.close(); process.exit(fails ? 1 : 0);
})();
