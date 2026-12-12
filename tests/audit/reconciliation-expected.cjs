/* Expected figures for tests/fixtures/reconciliation-dataset.json, worked out
   from the raw entries in INTEGER CENTS with plain rules - none of the app's
   functions are used. Shared by the unit test and the E2E test.

   Rules (from the README and the data model):
   - Total income = income typed + carried in + money in marked "new money".
     Money coming back (newMoney:false) and transfers (transfer:true) are not income.
   - Spent = paid bills + Spending expenses + wallet expenses ("take"),
     minus refunds, which cancel spending in their own category.
     (The dataset keeps each refund smaller than its category, so no spill-over.)
   - Main balance = income + carried - paid bills - wallet budgets - wallet top-ups
     + every Spending "add" - every Spending "take".
   - Wallet balance = budget + top-ups + transfers in - transfers out - expenses. */
const C = x => Math.round(Number(x || 0) * 100);

function expectedMonth(d, wallets) {
  const cat = {};
  const bump = (k, v) => { cat[k] = (cat[k] || 0) + v; };
  let earned = C(d.income), main = C(d.income) + C(d.carryOver);
  for (const b of d.priority) if (b.paid) { bump(b.category, C(b.amount)); main -= C(b.amount); }
  for (const i of d.secondChoice) {
    if (i.type === 'take') { bump(i.category, C(i.amount)); main -= C(i.amount); continue; }
    main += C(i.amount);
    if (i.transfer === true) continue;
    if (i.newMoney === false) { bump(i.category, -C(i.amount)); continue; }
    earned += C(i.amount);
  }
  const walletBalances = {};
  for (const w of wallets) {
    const wd = d.walletData[w.id]; if (!wd) continue;
    let bal = C(wd.budget); main -= C(wd.budget);
    for (const i of wd.items) {
      if (i.type === 'add') { bal += C(i.amount); main -= C(i.amount); }
      else if (i.type === 'in') bal += C(i.amount);
      else if (i.type === 'out') bal -= C(i.amount);
      else if (i.type === 'take') { bal -= C(i.amount); bump(w.name, C(i.amount)); }
    }
    walletBalances[w.name] = bal;
  }
  for (const k of Object.keys(cat)) if (cat[k] === 0) delete cat[k];
  const spent = Object.values(cat).reduce((a, b) => a + b, 0);
  const inWallets = Object.values(walletBalances).reduce((a, b) => a + b, 0);
  return { carried: C(d.carryOver), earned, totalIncome: earned + C(d.carryOver), spent, net: earned - spent, main, walletBalances, inWallets, categories: cat };
}

function expectedAll(backup) {
  const wallets = backup.settings.wallets;
  const out = {};
  for (const [key, entry] of Object.entries(backup.archive)) out[key] = expectedMonth(entry.data, entry.wallets);
  out[backup.data.month] = expectedMonth(backup.data, wallets);
  return out;
}

const money = c => `${c < 0 ? '−' : ''}${(Math.abs(c) / 100).toLocaleString('en', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
module.exports = { expectedMonth, expectedAll, C, money };
