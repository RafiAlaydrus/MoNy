/* Amount fields read exactly what was typed (BUG-002, BUG-005) and a backup
   with an amount written as text is refused (BUG-007).
   Run: cd tests && node amount-input.test.js */
const { chromium } = require('playwright');
const fs = require('fs');
const { serve, reporter, openApp, KEY, baseSettings, baseMonth, TMP } = require('./lib');

(async () => {
  const { check, done } = reporter();
  const { server, base } = await serve(); const b = await chromium.launch();
  const seedData = baseMonth({ income: 2000000000, secondChoice: [{ name: 'Old noise', category: 'Food / Drink', amount: 33.300000000000004, type: 'take', date: new Date().toISOString() }, { name: 'Legacy', category: 'Food / Drink', amount: 12.345, type: 'take', date: new Date().toISOString() }] });
  const seedSettings = baseSettings();
  const { ctx, p, errs } = await openApp(b, base, { seed: { [KEY.data]: seedData, [KEY.settings]: seedSettings } });
  p.setDefaultTimeout(4000);
  const S = () => p.evaluate(k => JSON.parse(localStorage.getItem(k)), KEY.data);
  // The toast's text, blanked before each attempt; earlier toasts' timers may hide the toast itself at any moment.
  const notice = () => p.evaluate(() => document.getElementById('undo-text').textContent.trim());
  const clearNotice = () => p.evaluate(() => { document.getElementById('undo-text').textContent = ''; });

  await check('opening the app leaves the stored records exactly as they were', async () => {
    const now = await S();
    return JSON.stringify(now.secondChoice) === JSON.stringify(seedData.secondChoice) && JSON.stringify(now.priority) === JSON.stringify(seedData.priority) && now.income === seedData.income
      ? 'amounts ' + now.secondChoice.map(i => i.amount).join(', ') : 'FAILED: ' + JSON.stringify(now.secondChoice);
  });

  await check('every money field is type=text with inputmode=decimal', async () => {
    const r = await p.evaluate(() => ['sc-amount', 'pb-amount', 'total-income-input', 'budget-limit-input', 'goal-target', 'goal-amount', 'recurring-amount']
      .map(id => { const el = document.getElementById(id); return `${id}:${el.type}:${el.inputMode}`; }));
    return r.every(s => s.endsWith(':text:decimal')) ? r.length + ' fields' : 'FAILED: ' + r.join(' ');
  });

  await p.click('.tab-btn[data-tab="spending"]'); await p.waitForTimeout(250);
  const tryExpense = async amt => {
    await clearNotice();
    await p.fill('#sc-name', 'T ' + amt); await p.click('#sc-category + .category-picks .category-pick');
    await p.fill('#sc-amount', amt);
    const n0 = (await S()).secondChoice.length; await p.click('#take-money'); await p.waitForTimeout(300);
    const after = (await S()).secondChoice;
    const err = await p.evaluate(() => document.getElementById('sc-amount').classList.contains('input-error'));
    return { added: after.length > n0, amount: after.length > n0 ? after.find(i => i.name === ('T ' + amt).trim())?.amount : undefined, note: await notice(), err };
  };

  await check('"12,50" saves 12.50', async () => { const r = await tryExpense('12,50'); return r.added && r.amount === 12.5 ? 'saved ' + r.amount : 'FAILED: ' + JSON.stringify(r); });
  await check('"12.50" saves 12.50', async () => { const r = await tryExpense('12.50'); return r.added && r.amount === 12.5 ? 'saved ' + r.amount : 'FAILED: ' + JSON.stringify(r); });
  await check('" 7,5 " (spaces, one decimal) saves 7.50', async () => { const r = await tryExpense(' 7,5 '); return r.added && r.amount === 7.5 ? 'saved ' + r.amount : 'FAILED: ' + JSON.stringify(r); });
  for (const bad of ['1.2.3', '1,234.50', '1.234,50', '12,345', '1e3', 'abc']) {
    await check(`"${bad}" refused with a message, nothing saved`, async () => { const r = await tryExpense(bad); return !r.added && r.err && r.note.length > 0 ? r.note : 'FAILED: ' + JSON.stringify(r); });
  }
  await check('"12.345" refused: at most two decimal places', async () => { const r = await tryExpense('12.345'); return !r.added && /two decimal/.test(r.note) ? r.note : 'FAILED: ' + JSON.stringify(r); });
  await check('"" refused (outlined), nothing saved', async () => { const r = await tryExpense(''); return !r.added && r.err ? 'outlined' : 'FAILED: ' + JSON.stringify(r); });
  await check('134567879.30 accepted (BUG-005)', async () => { const r = await tryExpense('134567879.30'); return r.added && r.amount === 134567879.3 ? 'saved ' + r.amount : 'FAILED: ' + JSON.stringify(r); });
  await check('"134217728,10" (comma, above 2^27) accepted', async () => { const r = await tryExpense('134217728,10'); return r.added && r.amount === 134217728.1 ? 'saved ' + r.amount : 'FAILED: ' + JSON.stringify(r); });
  await check('every cent value 134217728.00-.99 is read as valid', async () => {
    const bad = await p.evaluate(() => { const out = []; for (let c = 0; c < 100; c++) { const el = { value: `134217728.${String(c).padStart(2, '0')}` }; if (amountProblem(el) || !isValidAmount(inputAmount(el))) out.push(el.value); } return out; });
    return bad.length === 0 ? '100 of 100' : 'FAILED: ' + bad.join(' ');
  });
  await check('999999999.99 accepted', async () => { const r = await tryExpense('999999999.99'); return r.added && r.amount === 999999999.99 ? 'saved ' + r.amount : 'FAILED: ' + JSON.stringify(r); });
  await check('1000000000 refused as too large', async () => { const r = await tryExpense('1000000000'); return !r.added && /too large/.test(r.note) ? r.note : 'FAILED: ' + JSON.stringify(r); });

  await check('bill amount "45,90" saves 45.90', async () => {
    await p.click('.tab-btn[data-tab="bills"]'); await p.waitForTimeout(250);
    await p.fill('#pb-name', 'Water'); await p.click('#pb-category + .category-picks .category-pick').catch(() => {});
    await p.fill('#pb-amount', '45,90'); await p.click('#add-priority'); await p.waitForTimeout(300);
    const bill = (await S()).priority.find(x => x.name === 'Water'); return bill && bill.amount === 45.9 ? 'saved ' + bill.amount : 'FAILED: ' + JSON.stringify((await S()).priority);
  });

  await check('a stored amount with float residue fills the field cleanly; a legacy third decimal is kept', async () => {
    const r = await p.evaluate(() => [amountFieldText(33.300000000000004), amountFieldText(12.345), amountFieldText(999999999.99), amountFieldText(null), amountFieldText(0)]);
    return JSON.stringify(r) === JSON.stringify(['33.3', '12.345', '999999999.99', '', '0']) ? r.join(' | ') : 'FAILED: ' + JSON.stringify(r);
  });

  await check('the old records are still untouched after all that', async () => {
    const now = (await S()).secondChoice; const old = now.filter(i => i.name === 'Old noise' || i.name === 'Legacy').map(i => i.amount);
    return JSON.stringify(old) === JSON.stringify([33.300000000000004, 12.345]) ? old.join(', ') : 'FAILED: ' + JSON.stringify(old);
  });

  // ---- import
  const backup = (month) => ({ app: 'monthly-money-tracker', formatVersion: 2, exportedAt: new Date().toISOString(), data: month, settings: baseSettings(), archive: {}, endlessArchive: [], priorityBackup: [] });
  const importFile = async (obj, name) => {
    const file = TMP + name; fs.writeFileSync(file, JSON.stringify(obj));
    await p.evaluate(() => { const m = document.getElementById('import-modal'); if (!m.classList.contains('hidden')) document.getElementById('cancel-import').click(); });
    await p.waitForTimeout(200);
    if (!(await p.isVisible('#import-file')) && !(await p.evaluate(() => document.getElementById('settings-panel')?.classList.contains('open')))) { await p.click('#settings-toggle').catch(() => {}); await p.waitForTimeout(300); }
    await p.setInputFiles('#import-file', file); await p.waitForTimeout(600);
    return p.evaluate(() => ({ err: document.getElementById('import-error').textContent.trim(), disabled: document.getElementById('confirm-import').disabled }));
  };
  await check('import refuses an amount written as text, naming the entry', async () => {
    const m = baseMonth(); m.secondChoice = [{ name: 'Coffee', category: 'Food / Drink', amount: '7.50', type: 'take', date: new Date().toISOString() }];
    const r = await importFile(backup(m), 'amount-as-text.json');
    return r.disabled && /Coffee/.test(r.err) && /text/.test(r.err) ? r.err : 'FAILED: ' + JSON.stringify(r);
  });
  await check('import refuses a text amount in a bill and a wallet item too', async () => {
    const out = await p.evaluate(() => {
      const iso = new Date().toISOString();
      const mk = extra => ({ data: { month: '2026-1', income: 100, priority: [], secondChoice: [], walletData: {}, ...extra } });
      return [validateImport(mk({ priority: [{ name: 'Rent', category: 'Bills', amount: '800', paid: false, date: iso }] })),
        validateImport(mk({ walletData: { w1: { budget: 50, items: [{ name: 'Snack', type: 'take', amount: '5', date: iso }] } } })),
        validateImport(mk({ walletData: { w1: { budget: '50', items: [] } } })),
        validateImport({ ...mk({}), settings: { goals: [{ id: 'g', name: 'Car', target: '1000', saved: 0 }] } })];
    });
    return out.every(Boolean) && /Rent/.test(out[0]) && /Snack/.test(out[1]) ? out.join(' / ') : 'FAILED: ' + JSON.stringify(out);
  });
  await check('import still accepts float residue and legacy third decimals that older versions saved', async () => {
    const r = await p.evaluate(() => {
      const iso = new Date().toISOString();
      return validateImport({ data: { month: '2026-1', income: 100, priority: [], secondChoice: [{ name: 'A', category: 'F', amount: 33.300000000000004, type: 'take', date: iso }, { name: 'B', category: 'F', amount: 12.345, type: 'take', date: iso }], walletData: {}, carryOver: 1.1e-13 } });
    });
    return r === null ? 'accepted' : 'FAILED: ' + r;
  });
  await check('import accepts a normal backup', async () => {
    const r = await importFile(backup(baseMonth()), 'normal-backup.json');
    return !r.disabled && !r.err ? 'ready to import' : 'FAILED: ' + JSON.stringify(r);
  });
  await check('no page errors', async () => errs.length === 0 ? 'none' : 'FAILED: ' + errs.join(' | '));

  await ctx.close(); const f = done(); await b.close(); server.close(); process.exit(f ? 1 : 0);
})();
