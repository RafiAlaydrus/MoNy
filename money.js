/* =========================
   MONEY MATH (SHARED)

   Pure functions over one month's data. No DOM, no storage, no globals of
   its own. Loaded as a browser global by index.html and required directly
   by tests/money-math.test.js, so the app and its tests run the same formulas
   instead of two copies that can drift apart.

   The invariant every function below has to preserve:

     spent + inWallets + inGoals + mainRemaining === totalIncome

   inGoals is the net money moved into savings goals during this month (it is
   negative when more came out of goals than went in). A goal's balance lives
   in settings, outside the month, so it survives every rollover; the month
   only records what moved, which is all its own books need.
========================= */

(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else Object.assign(root, api);
})(typeof self !== "undefined" ? self : globalThis, function () {

  // Wallet items that raise a wallet's balance: "add" pulls from the main
  // balance, "in" arrives from another wallet.
  function isWalletInflow(item) {
    return item.type === "add" || item.type === "in";
  }

  // Every amount the app stores has to be a positive, finite number. A
  // negative would invert the meaning of its own entry - a "take" of -50
  // would hand you money - and drives category totals below zero, which the
  // books cannot represent.
  function isValidAmount(value) {
    const n = Number(value);
    return Number.isFinite(n) && n > 0 && n <= MAX_AMOUNT;
  }

  /* The largest single amount the app accepts. Far beyond any real budget, but
     small enough that sums stay exact in a float and the figure still fits on
     the screen - 1e300 used to be accepted and broke the Home layout. */
  const MAX_AMOUNT = 999999999.99;

  // Comparisons must use the value the app can actually display and store:
  // cents. This avoids treating an exact decimal amount as insufficient due
  // to binary floating-point residue.
  function moneyCents(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return 0;
    const cents = Math.round(n * 100);
    return cents === 0 ? 0 : cents;
  }

  // A balance rounded to the cent, never -0.
  function toCents(value) {
    return moneyCents(value) / 100;
  }

  /* Below half a cent is binary floating-point residue, not money: 1000 minus
     333.33, 333.33 and 333.34 is 1.1e-13. Carried figures stored before
     closing balances were rounded can hold such residue, and treating it as
     real made an empty month look started. */
  function isRealAmount(n, signed) {
    return Number.isFinite(n) && (signed ? Math.abs(n) : n) >= 0.005;
  }

  // Wallets that could cover a shortfall on their own, richest first. Only
  // wallets that cover it in full are offered, so choosing one always lands
  // the main balance back at zero rather than a smaller overspend.
  function walletsCovering(d, wallets, shortfall) {
    return (wallets || [])
      .filter(w => !w.deleted)
      .map(w => ({ wallet: w, balance: walletBalanceOf((d.walletData || {})[w.id]) }))
      .filter(x => moneyCents(x.balance) >= moneyCents(shortfall))
      .sort((a, b) => b.balance - a.balance);
  }

  // The smallest budget a wallet can be set to without its balance going
  // negative: whatever it has already paid out, less whatever it took in.
  // Shrinking a budget below this would conjure money out of nothing.
  function minBudgetOf(wd) {
    if (!wd) return 0;
    const committed = (wd.items || []).reduce((sum, i) => {
      return sum + (isWalletInflow(i) ? -moneyCents(i.amount) : moneyCents(i.amount));
    }, 0);
    return Math.max(committed, 0) / 100;
  }

  /* The carried balance split by where it landed: what stayed in main, and
     what reopened inside each wallet. carryOver holds the same money as a
     single total and remains the figure the maths uses - this is only the
     breakdown, so the history rows can say where each part came from.

     Absent on months carried before the split was stored; those report zero
     and simply show no rows rather than guessing at a division. */
  function carryInOf(d) {
    const c = (d && d.carryIn) || {};
    const main = Number(c.main);
    const wallets = {};
    Object.keys(c.wallets || {}).forEach(id => {
      const v = Number(c.wallets[id]);
      if (isRealAmount(v, false)) wallets[id] = v;
    });
    return { main: isRealAmount(main, d?.signedCarry === true) ? main : 0, wallets };
  }

  /* Savings goal movements recorded in a month: "in" took money from main
     into a goal, "out" brought it back. Money in a goal is set aside, not
     spent, so it never counts as spending or income. */
  function goalNetOf(d) {
    return ((d && Array.isArray(d.goalMoves)) ? d.goalMoves : []).reduce((sum, m) => {
      if (!m) return sum;
      return sum + (m.type === "in" ? moneyCents(m.amount) : m.type === "out" ? -moneyCents(m.amount) : 0);
    }, 0) / 100;
  }

  // Bills listed but not yet ticked off - what is still owed this month.
  function unpaidPriorityOf(d) {
    return ((d && d.priority) || []).reduce(
      (sum, b) => sum + (b.paid ? 0 : moneyCents(b.amount)), 0) / 100;
  }

  /* What the main balance will be once every outstanding bill is paid.

     A FORECAST, not a state: no money has moved, so this deliberately takes
     no part in the invariant and nothing else is derived from it. It exists
     so the balance after bills can be seen without ticking them, and it
     converges on mainRemaining as they are ticked. */
  function projectedRemainingOf(d, wallets) {
    if (monthIsUnset(d)) return 0;
    return mainRemainingOf(d, wallets) - unpaidPriorityOf(d);
  }

  // A Second choice entry that is money coming back out of a wallet rather
  // than new income. Entries written before transfers were tagged only
  // carry the category, so both forms are recognised.
  function isTransferEntry(item) {
    return item.transfer === true || item.category === "Transfer";
  }

  // Money the user got back rather than earned: they fronted a cost and were
  // repaid. Marked explicitly at entry time; entries without the flag predate
  // the question and stay counted as new income.
  function isReimbursement(item) {
    return item.type === "add" && item.newMoney === false && !isTransferEntry(item);
  }

  /* ---------------------------------------------------------------------
     BUDGET CYCLES

     A "month" does not have to start on the 1st. Someone paid on the 25th
     budgets from the 25th, so a cycle runs from the chosen day of one
     calendar month to the day before the next one starts.

     Two formats, deliberately different so they cannot be confused:
       - cycle start dates are "YYYY-MM-DD", zero padded, so plain string
         comparison orders them correctly
       - archive keys stay "YYYY-M", unpadded, exactly as before - a cycle is
         keyed by the calendar month it STARTS in

     The key property, which the tests check exhaustively: every calendar
     month contains exactly one cycle start, so every day belongs to exactly
     one cycle. No gaps, no overlaps, and no two cycles can ever compete for
     the same archive key.
     --------------------------------------------------------------------- */

  function pad2(n) {
    return String(n).padStart(2, "0");
  }

  // Days in a 1-based month. Day 0 of the next month is the last of this one,
  // which handles leap years without a special case.
  function daysInMonth(year, month) {
    return new Date(year, month, 0).getDate();
  }

  /* The day a cycle actually starts in a given month, clamped to months that
     are too short. Choose the 31st and February starts on the 28th - or the
     29th in a leap year - and April on the 30th. Without this a cycle would
     silently roll into the following month. */
  function clampStartDay(year, month, chosenDay) {
    const d = Math.floor(Number(chosenDay));
    if (!Number.isFinite(d) || d < 1) return 1;
    return Math.min(d, daysInMonth(year, month));
  }

  // The start date of the cycle that begins in a given calendar month.
  function cycleStartInMonth(year, month, chosenDay) {
    return `${year}-${pad2(month)}-${pad2(clampStartDay(year, month, chosenDay))}`;
  }

  function parseYmd(s) {
    const [y, m, d] = String(s).split("-").map(Number);
    return { y, m, d };
  }

  // "2026-08-05" -> "2026-8". The archive key is the month the cycle starts in.
  function cycleKeyOf(startDate) {
    const { y, m } = parseYmd(startDate);
    return `${y}-${m}`;
  }

  /* When the cycle after this one begins: the chosen day in the NEXT calendar
     month. Always a month ahead, which is what guarantees one cycle start per
     month and therefore one cycle per archive key. */
  function nextCycleStartOf(startDate, chosenDay) {
    const { y, m } = parseYmd(startDate);
    let ny = y, nm = m + 1;
    if (nm > 12) { nm = 1; ny += 1; }
    return cycleStartInMonth(ny, nm, chosenDay);
  }

  /* Which cycle a given date falls in. Before this month's start day the date
     still belongs to the cycle that began last month. Used to open the very
     first month, and to sanity-check a stored cycle. */
  function cycleStartForDate(dateStr, chosenDay) {
    const { y, m, d } = parseYmd(dateStr);
    if (d >= clampStartDay(y, m, chosenDay)) return cycleStartInMonth(y, m, chosenDay);
    let py = y, pm = m - 1;
    if (pm < 1) { pm = 12; py -= 1; }
    return cycleStartInMonth(py, pm, chosenDay);
  }

  /* The last day of a cycle: the day before the next one starts. Display
     only - the rollover compares against the next start, never against this. */
  function cycleEndOf(startDate, chosenDay) {
    const { y, m, d } = parseYmd(nextCycleStartOf(startDate, chosenDay));
    const prev = new Date(y, m - 1, d - 1);
    return `${prev.getFullYear()}-${pad2(prev.getMonth() + 1)}-${pad2(prev.getDate())}`;
  }

  // Money brought forward from the previous month: what was left in main plus
  // whatever the wallets still held when it closed. Zero for a month that
  // started from nothing, and for every month saved before carry-over existed.
  //
  // It has to count as income for the month it lands in, even though it was
  // not earned there, because the invariant has only one place to put money
  // that is available to spend. The Total income card shows it on its own
  // "Brought forward" line rather than folding it into earnings.
  function carryOverOf(d) {
    if (!d) return 0;
    const n = Number(d.carryOver);
    return isRealAmount(n, d.signedCarry === true) ? n : 0;
  }

  /* Anything that has actually moved money this month: an entry in Spending,
     a paid bill, or a wallet holding a budget or items. An UNPAID bill is a
     plan, not a movement, and an empty wallet slot is created on demand by
     rendering, so neither counts. */
  function monthHasActivity(d) {
    if (!d) return false;
    return (d.secondChoice || []).length > 0 ||
      (Array.isArray(d.goalMoves) && d.goalMoves.length > 0) ||
      (d.priority || []).some(b => b && b.paid) ||
      Object.values(d.walletData || {}).some(wd => wd && (Number(wd.budget) > 0 || (wd.items || []).length > 0));
  }

  // A month with no income typed, nothing brought forward and no money moved
  // has not been started yet, and reports null rather than zero. Carry-over
  // alone is enough to make a month real - the first of the month with money
  // still in hand is not an empty month - and so is recording money: someone
  // who logs their pay as Money In instead of typing it has started too.
  function monthIsUnset(d) {
    if (d && d.signedCarry === true && d.carryIn && ((Number(d.carryIn.main) || 0) !== 0 ||
        Object.values(d.carryIn.wallets || {}).some(value => Number(value) !== 0))) return false;
    return (!d || d.income === null || d.income === undefined) && carryOverOf(d) === 0 && !monthHasActivity(d);
  }

  // What a wallet currently holds.
  function walletBalanceOf(wd) {
    if (!wd) return 0;
    return (wd.items || []).reduce((bal, i) => {
      return bal + (isWalletInflow(i) ? moneyCents(i.amount) : -moneyCents(i.amount));
    }, moneyCents(Number(wd.budget) || 0)) / 100;
  }

  // Net outflow from a wallet: outflows minus inflows. Kept for backward
  // compatibility; the progress bar uses walletAllocatedOf/walletUsedOf
  // instead (see the note on walletAllocatedOf for why).
  function walletSpentOf(wd) {
    if (!wd) return 0;
    return (wd.items || []).reduce((sum, i) => {
      return sum + (isWalletInflow(i) ? -moneyCents(i.amount) : moneyCents(i.amount));
    }, 0) / 100;
  }

  // Every cent ever put into a wallet: its budget plus every inflow item
  // (add + in). This is the progress bar's denominator - unlike wd.budget
  // alone, it grows when a wallet-to-wallet transfer tops the wallet up, so
  // a wallet funded partly or wholly by transfers still gets a meaningful
  // percentage instead of dividing by a budget that never reflected that
  // money.
  function walletAllocatedOf(wd) {
    if (!wd) return 0;
    return (wd.items || []).reduce((sum, i) => {
      return sum + (isWalletInflow(i) ? moneyCents(i.amount) : 0);
    }, moneyCents(Number(wd.budget) || 0)) / 100;
  }

  // Every cent that has left a wallet for any reason - taken and spent, or
  // transferred out. This is the progress bar's numerator. Using this
  // instead of walletSpentOf matters once a wallet has received a transfer:
  // walletSpentOf nets outflows against inflows, so a wallet topped up by a
  // large transfer looks like it has "negative" spending and its bar gets
  // stuck at 0% no matter how much is later taken out. walletUsedOf only
  // counts money leaving, so balance always equals
  // walletAllocatedOf(wd) - walletUsedOf(wd).
  function walletUsedOf(wd) {
    if (!wd) return 0;
    return (wd.items || []).reduce((sum, i) => {
      return sum + (isWalletInflow(i) ? 0 : moneyCents(i.amount));
    }, 0) / 100;
  }

  // Money actually taken out of a wallet and spent. Transfers out move money
  // somewhere else that still counts it, so they are not spending.
  function walletTakenOf(wd) {
    if (!wd) return 0;
    return (wd.items || []).reduce((sum, i) => {
      return sum + (i.type === "take" ? moneyCents(i.amount) : 0);
    }, 0) / 100;
  }

  // One pass over a month producing every derived figure, so income and the
  // spending breakdown can never disagree about how much was reimbursed.
  //
  // Reimbursements cancel spending rather than adding to income: their own
  // category first, then the largest remaining categories, because money
  // fronted from a wallet comes back into main under a different label.
  // Anything that finds no spending to cancel really is new money.
  function monthTotalsOf(d, wallets) {
    // Everything below is whole cents until the very end.
    const categories = {};
    const bump = (cat, cents) => {
      const key = cat || "Others";
      categories[key] = (categories[key] || 0) + cents;
    };

    (d.priority || []).forEach(b => { if (b.paid) bump(b.category, moneyCents(b.amount)); });
    (d.secondChoice || []).forEach(i => { if (i.type === "take") bump(i.category, moneyCents(i.amount)); });

    let inWallets = 0;
    (wallets || []).forEach(w => {
      const wd = (d.walletData || {})[w.id];
      if (!wd) return;
      const taken = moneyCents(walletTakenOf(wd));
      if (taken > 0) bump(w.name, taken);
      inWallets += moneyCents(walletBalanceOf(wd));
    });

    // Reimbursements are applied in a way that does not depend on the order
    // they were entered in. First every category's reimbursements, added
    // together, cancel that category's own spending. Whatever its own
    // category could not absorb is pooled, and the pool then cancels the
    // largest remaining categories (ties broken by name, so the split is
    // the same however the entries or keys happen to be ordered). Only what
    // is still left after that is new money. Totals are identical to netting
    // one entry at a time; only which categories shrink can differ.
    const refundsByCat = {};
    (d.secondChoice || []).forEach(i => {
      if (!isReimbursement(i)) return;
      const own = i.category || "Others";
      refundsByCat[own] = (refundsByCat[own] || 0) + moneyCents(i.amount);
    });

    let pool = 0;
    Object.keys(refundsByCat).forEach(c => {
      const available = Math.max(0, categories[c] || 0);
      const used = Math.min(available, refundsByCat[c]);
      if (used > 0) categories[c] = available - used;
      pool += refundsByCat[c] - used;
    });

    if (pool > 0) {
      Object.keys(categories)
        .filter(c => categories[c] > 0)
        .sort((a, b) => (categories[b] - categories[a]) || (a < b ? -1 : a > b ? 1 : 0))
        .forEach(c => {
          if (pool <= 0) return;
          const used = Math.min(categories[c], pool);
          categories[c] -= used;
          pool -= used;
        });
    }

    const excess = pool;

    // Drop categories the reimbursements emptied
    Object.keys(categories).forEach(c => {
      if (categories[c] <= 0) delete categories[c];
    });

    const spent = Object.values(categories).reduce((a, b) => a + b, 0);

    let totalIncome = null;
    if (!monthIsUnset(d)) {
      const realAdds = (d.secondChoice || []).reduce((sum, i) => {
        if (i.type !== "add") return sum;
        if (isTransferEntry(i) || isReimbursement(i)) return sum;
        return sum + moneyCents(i.amount);
      }, 0);
      // Income may be null while carry-over is not, on the 1st of a month
      // before anything has been earned, so it is coerced rather than read
      // directly.
      totalIncome = (moneyCents(Number(d.income) || 0) + realAdds + excess + moneyCents(carryOverOf(d))) / 100;
    }

    const result = {};
    Object.keys(categories).forEach(c => { result[c] = categories[c] / 100; });

    return {
      categories: result,
      inWallets: inWallets / 100,
      inGoals: goalNetOf(d),
      spent: spent / 100,
      excess: excess / 100,
      totalIncome,
      mainRemaining: mainRemainingOf(d, wallets)
    };
  }

  // Income set on the card, plus money genuinely earned through Second choice.
  // Wallet transfers back and reimbursements are excluded - that money was
  // already counted when it first arrived.
  function totalIncomeOf(d, wallets) {
    if (monthIsUnset(d)) return null;
    return monthTotalsOf(d, wallets).totalIncome;
  }

  // What is left in the main balance: income, minus paid bills, minus money
  // handed over to wallets, plus or minus Second choice movements.
  function mainRemainingOf(d, wallets) {
    if (monthIsUnset(d)) return 0;

    /* Carry-over lands in main, exactly like the income figure. Wallet
       balances brought forward are NOT added here - they are written as each
       wallet's opening budget, which this function already subtracts, and
       counting them twice would invent money.

       All of it is added up in whole cents. Summing decimals as floats leaves
       dust such as 1.1e-13 after a month spent to exactly zero; whole cents
       cannot. What is STORED is unchanged - only the arithmetic differs. */
    let remaining = moneyCents(Number(d.income) || 0) + moneyCents(carryOverOf(d));

    (d.priority || []).forEach(b => {
      if (b.paid) remaining -= moneyCents(b.amount);
    });

    (wallets || []).forEach(w => {
      const wd = (d.walletData || {})[w.id];
      if (!wd) return;
      if (wd.budget) remaining -= moneyCents(wd.budget);
      (wd.items || []).forEach(i => {
        if (i.type === "add") remaining -= moneyCents(i.amount);
      });
    });

    (d.secondChoice || []).forEach(i => {
      remaining += i.type === "add" ? moneyCents(i.amount) : -moneyCents(i.amount);
    });

    remaining -= moneyCents(goalNetOf(d));

    return (remaining === 0 ? 0 : remaining) / 100;
  }

  // What was actually spent per category, net of reimbursements, plus what is
  // still sitting in wallets. Budgeting money into a wallet only moves it;
  // it becomes spending once it is taken out.
  function spendingBreakdownOf(d, wallets) {
    const t = monthTotalsOf(d, wallets);
    return { categories: t.categories, inWallets: t.inWallets, spent: t.spent };
  }

  // Convenience for tests and assertions: does this month balance?
  function reconciles(d, wallets, epsilon = 1e-9) {
    const t = monthTotalsOf(d, wallets);
    if (t.totalIncome === null) return true;
    const sum = t.spent + t.inWallets + t.inGoals + t.mainRemaining;
    return Math.abs(sum - t.totalIncome) < epsilon;
  }

  /* What a month leaves behind when it closes: cash still in main plus every
     wallet balance. This is the figure the next month opens with, and it is
     computed here rather than in app.js so the rollover and the tests agree
     on it. Never negative - an overspent month carries nothing forward rather
     than starting the next one in debt, which would be a second, hidden way
     to go negative.

     Rounded to the cent, because the running sums are binary floats: a month
     spent to exactly zero can end on 1.1e-13, and carrying that made the next
     month look started and file an empty month in History. */
  function closingBalanceOf(d, wallets) {
    if (monthIsUnset(d)) return { main: 0, wallets: {}, total: 0 };

    const main = Math.max(toCents(mainRemainingOf(d, wallets)), 0);
    const walletBalances = {};
    let walletTotal = 0;

    (wallets || []).forEach(w => {
      const bal = toCents(walletBalanceOf((d.walletData || {})[w.id]));
      if (bal > 0) {
        walletBalances[w.id] = bal;
        walletTotal += bal;
      }
    });

    return { main, wallets: walletBalances, total: toCents(main + walletTotal) };
  }

  return {
    isWalletInflow,
    isTransferEntry,
    isReimbursement,
    isValidAmount,
    MAX_AMOUNT,
    moneyCents,
    carryOverOf,
    carryInOf,
    goalNetOf,
    unpaidPriorityOf,
    projectedRemainingOf,
    monthHasActivity,
    monthIsUnset,
    closingBalanceOf,
    daysInMonth,
    clampStartDay,
    cycleStartInMonth,
    cycleKeyOf,
    nextCycleStartOf,
    cycleStartForDate,
    cycleEndOf,
    minBudgetOf,
    walletsCovering,
    walletBalanceOf,
    walletSpentOf,
    walletAllocatedOf,
    walletUsedOf,
    walletTakenOf,
    totalIncomeOf,
    mainRemainingOf,
    spendingBreakdownOf,
    monthTotalsOf,
    reconciles
  };
});
