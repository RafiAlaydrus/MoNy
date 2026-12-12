/* Phase 3 — every money calculation in money.js (and the few in js/ that the
   sandbox can reach), example-based. Expected figures are hand-computed in cents. */
import { describe, it, expect } from 'vitest';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const M = require('../../../money.js');
const { loadApp } = require('../helpers/app-sandbox.cjs');

const W = [{ id: 'w1', name: 'Grocery' }, { id: 'w2', name: 'Fuel' }];
const at = '2026-03-05T04:00:00.000Z';
const month = (extra = {}) => ({ month: '2026-3', cycleStart: '2026-03-01', cycleNext: '2026-04-01', income: null, carryOver: 0,
  carryIn: { main: 0, wallets: {} }, priority: [], secondChoice: [], walletData: {}, ...extra });
const take = (amount, category = 'Food / Drink') => ({ name: 't', category, amount, type: 'take', date: at });
const earn = (amount, category = 'Others') => ({ name: 'e', category, amount, type: 'add', newMoney: true, date: at });
const refund = (amount, category = 'Food / Drink') => ({ name: 'r', category, amount, type: 'add', newMoney: false, date: at });
const bill = (amount, paid = true, category = 'Bills') => ({ name: 'b', category, amount, paid, date: at });
const netWorth = (d, wallets) => {
  const t = M.monthTotalsOf(d, wallets);
  return Math.round((t.mainRemaining + t.inWallets + t.inGoals) * 100);
};

describe('Phase 3 — empty and single-entry months', () => {
  it('a month with nothing in it reports null income and zero everywhere (no NaN, no crash)', () => {
    const t = M.monthTotalsOf(month(), W);
    expect(t).toEqual({ categories: {}, inWallets: 0, inGoals: 0, spent: 0, excess: 0, totalIncome: null, mainRemaining: 0 });
    expect(M.mainRemainingOf(month(), W)).toBe(0);
    expect(M.closingBalanceOf(month(), W)).toEqual({ main: 0, wallets: {}, total: 0 });
    expect(M.unpaidPriorityOf(month())).toBe(0);
    expect(M.projectedRemainingOf(month(), W)).toBe(0);
  });
  it('totals tolerate missing arrays (old records)', () => {
    const t = M.monthTotalsOf({ income: 10 }, []);
    expect(t.totalIncome).toBe(10);
    expect(t.mainRemaining).toBe(10);
  });
  it('income 0 typed is a started month with income 0', () => {
    expect(M.monthTotalsOf(month({ income: 0 }), []).totalIncome).toBe(0);
  });
  it('single expense with no income makes Available negative', () => {
    const t = M.monthTotalsOf(month({ secondChoice: [take(12.5)] }), []);
    expect([t.totalIncome, t.spent, t.mainRemaining]).toEqual([0, 12.5, -12.5]);
  });
  it('income only / expense only / mixed', () => {
    expect(M.monthTotalsOf(month({ income: 3000 }), []).mainRemaining).toBe(3000);
    const mixed = M.monthTotalsOf(month({ income: 3000, priority: [bill(800), bill(50, false)], secondChoice: [take(18.5), earn(200)] }), []);
    expect(mixed.totalIncome).toBe(3200);
    expect(mixed.spent).toBe(818.5);
    expect(mixed.mainRemaining).toBe(2381.5);
    expect(M.unpaidPriorityOf(month({ priority: [bill(800), bill(50, false)] }))).toBe(50);
    expect(M.projectedRemainingOf(month({ income: 3000, priority: [bill(800), bill(50, false)] }), [])).toBe(2150);
  });
  it('a zero amount is not a valid entry', () => {
    expect(M.isValidAmount(0)).toBe(false);
    expect(M.isValidAmount('0.00')).toBe(false);
  });
  it('negative amounts are refused by validation (refunds are a separate "money coming back" entry)', () => {
    expect(M.isValidAmount(-10)).toBe(false);
  });
});

describe('Phase 3 — refunds (money coming back)', () => {
  it('a refund reduces spending in its own category, not income', () => {
    const t = M.monthTotalsOf(month({ income: 1000, secondChoice: [take(100, 'Food / Drink'), refund(30, 'Food / Drink')] }), []);
    expect(t.categories).toEqual({ 'Food / Drink': 70 });
    expect(t.spent).toBe(70);
    expect(t.totalIncome).toBe(1000);
    expect(t.mainRemaining).toBe(930);
  });
  it('a refund larger than the spending it cancels: remainder cancels the largest other category, then becomes income', () => {
    const t = M.monthTotalsOf(month({ income: 1000, secondChoice: [take(20, 'Food / Drink'), take(50, 'Transport'), refund(100, 'Food / Drink')] }), []);
    expect(t.categories).toEqual({});
    expect(t.spent).toBe(0);
    expect(t.excess).toBe(30);
    expect(t.totalIncome).toBe(1030);
    expect(M.reconciles(month({ income: 1000, secondChoice: [take(20, 'Food / Drink'), take(50, 'Transport'), refund(100, 'Food / Drink')] }), [])).toBe(true);
  });
  it('an entry saved before the "new money?" question (no newMoney flag) counts as income', () => {
    const t = M.monthTotalsOf(month({ income: 0, secondChoice: [{ name: 'old', category: 'Others', amount: 40, type: 'add', date: at }] }), []);
    expect(t.totalIncome).toBe(40);
  });
});

describe('Phase 3 — transfers between own balances', () => {
  const base = () => month({ income: 1000, walletData: { w1: { budget: 300, items: [] }, w2: { budget: 0, items: [] } } });
  it('moving money into a wallet (budget) is not spending and does not change net worth', () => {
    const before = netWorth(month({ income: 1000 }), W);
    const d = base();
    const t = M.monthTotalsOf(d, W);
    expect(t.spent).toBe(0);
    expect(t.totalIncome).toBe(1000);
    expect([t.mainRemaining, t.inWallets]).toEqual([700, 300]);
    expect(netWorth(d, W)).toBe(before);
  });
  it('wallet -> wallet transfer: no income, no spending, net worth unchanged', () => {
    const d = base(); const before = netWorth(d, W);
    d.walletData.w1.items.push({ name: 'move', amount: 120, type: 'out', toId: 'w2', date: at, txId: 't1' });
    d.walletData.w2.items.push({ name: 'move', amount: 120, type: 'in', fromId: 'w1', date: at, txId: 't1' });
    const t = M.monthTotalsOf(d, W);
    expect([t.totalIncome, t.spent]).toEqual([1000, 0]);
    expect([M.walletBalanceOf(d.walletData.w1), M.walletBalanceOf(d.walletData.w2)]).toEqual([180, 120]);
    expect(netWorth(d, W)).toBe(before);
  });
  it('wallet -> main transfer: shows as Money In but is not income', () => {
    const d = base(); const before = netWorth(d, W);
    d.walletData.w1.items.push({ name: 'back', amount: 50, type: 'out', toId: 'main', date: at, txId: 't2' });
    d.secondChoice.push({ name: 'back', category: 'Transfer', amount: 50, type: 'add', date: at, txId: 't2', transfer: true });
    const t = M.monthTotalsOf(d, W);
    expect([t.totalIncome, t.spent, t.mainRemaining, t.inWallets]).toEqual([1000, 0, 750, 250]);
    expect(netWorth(d, W)).toBe(before);
  });
  it('wallet spending ("take") is counted under the wallet name', () => {
    const d = base(); d.walletData.w1.items.push({ name: 'veg', amount: 45.6, type: 'take', date: at });
    const t = M.monthTotalsOf(d, W);
    expect(t.categories).toEqual({ Grocery: 45.6 });
    expect(t.spent).toBe(45.6);
    expect(M.walletTakenOf(d.walletData.w1)).toBe(45.6);
    expect(M.walletUsedOf(d.walletData.w1)).toBe(45.6);
    expect(M.walletAllocatedOf(d.walletData.w1)).toBe(300);
  });
  it('topping a wallet up from main ("add" item) moves money, not spending', () => {
    const d = base(); d.walletData.w1.items.push({ name: 'top up', amount: 25, type: 'add', date: at });
    const t = M.monthTotalsOf(d, W);
    expect([t.spent, t.mainRemaining, t.inWallets]).toEqual([0, 675, 325]);
  });
  it('minBudgetOf: a wallet budget cannot be shrunk below what it already paid out', () => {
    expect(M.minBudgetOf({ budget: 300, items: [{ type: 'take', amount: 120 }, { type: 'in', amount: 20 }] })).toBe(100);
    expect(M.minBudgetOf(undefined)).toBe(0);
  });
  it('walletsCovering offers only wallets that can cover the whole shortfall, richest first', () => {
    const d = month({ walletData: { w1: { budget: 10, items: [] }, w2: { budget: 50, items: [] } } });
    expect(M.walletsCovering(d, W, 10).map(x => x.wallet.id)).toEqual(['w2', 'w1']);
    expect(M.walletsCovering(d, W, 10.01).map(x => x.wallet.id)).toEqual(['w2']);
  });
});

describe('Phase 3 — category totals', () => {
  it('category totals sum exactly to spent (bills + spending + wallet takes)', () => {
    const d = month({ income: 5000, priority: [bill(800, true, 'Bills'), bill(15.9, true, 'Subscription'), bill(99, false)],
      secondChoice: [take(12.3, 'Food / Drink'), take(7.7, 'Transport'), { name: 'nocat', amount: 5, type: 'take', date: at }],
      walletData: { w1: { budget: 200, items: [{ name: 'v', amount: 33.33, type: 'take', date: at }] } } });
    const t = M.monthTotalsOf(d, W);
    const sum = Object.values(t.categories).reduce((a, b) => a + Math.round(b * 100), 0);
    expect(sum).toBe(Math.round(t.spent * 100));
    expect(t.categories.Others).toBe(5); // no category -> Others, never dropped
    expect(t.categories.Bills).toBe(800); // unpaid bill not counted
  });
  it('a category deleted from Settings keeps its entries in the totals under the old name', () => {
    const t = M.monthTotalsOf(month({ income: 100, secondChoice: [take(10, 'Gym (deleted)')] }), []);
    expect(t.categories).toEqual({ 'Gym (deleted)': 10 });
  });
  it('a closed (deleted) wallet still counts what it spent', () => {
    const wallets = [{ id: 'w1', name: 'Old', deleted: true }];
    const t = M.monthTotalsOf(month({ income: 100, walletData: { w1: { budget: 40, items: [{ name: 'x', amount: 40, type: 'take', date: at }] } } }), wallets);
    expect(t.spent).toBe(40);
  });
  it('wallet data with no wallet definition is ignored by totals (money not counted anywhere)', () => {
    const d = month({ income: 100, walletData: { ghost: { budget: 40, items: [] } } });
    const t = M.monthTotalsOf(d, []);
    // mainRemaining ignores the ghost budget too, so the books still balance
    expect([t.mainRemaining, t.inWallets]).toEqual([100, 0]);
  });
});

describe('Phase 3 — budgets', () => {
  it('wallet remaining = budget - spent; budget 0 with nothing spent is 0', () => {
    expect(M.walletBalanceOf({ budget: 500, items: [{ type: 'take', amount: 120.45 }] })).toBe(379.55);
    expect(M.walletBalanceOf({ budget: 0, items: [] })).toBe(0);
    expect(M.walletBalanceOf({ budget: null, items: [] })).toBe(0);
    expect(M.walletBalanceOf(undefined)).toBe(0);
  });
  it('an over-budget wallet (only reachable through imported data) shows a negative balance', () => {
    expect(M.walletBalanceOf({ budget: 10, items: [{ type: 'take', amount: 15 }] })).toBe(-5);
  });
  it('closing balance never carries a negative main forward and drops empty wallets', () => {
    const d = month({ income: 100, secondChoice: [take(150)], walletData: { w1: { budget: 20, items: [] }, w2: { budget: 0, items: [] } } });
    expect(M.closingBalanceOf(d, W)).toEqual({ main: 0, wallets: { w1: 20 }, total: 20 });
  });
});

describe('Phase 3 — carry-over and savings goals', () => {
  it('carried money counts as available, wallets carried as budgets are not counted twice', () => {
    const d = month({ carryOver: 150, carryIn: { main: 100, wallets: { w1: 50 } }, walletData: { w1: { budget: 50, items: [] } } });
    const t = M.monthTotalsOf(d, W);
    expect([t.totalIncome, t.mainRemaining, t.inWallets]).toEqual([150, 100, 50]);
    expect(M.carryInOf(d)).toEqual({ main: 100, wallets: { w1: 50 } });
  });
  it('money moved into a goal leaves Available but is neither spending nor income', () => {
    const d = month({ income: 500, goalMoves: [{ type: 'in', amount: 200 }, { type: 'out', amount: 50 }] });
    const t = M.monthTotalsOf(d, []);
    expect([t.totalIncome, t.spent, t.inGoals, t.mainRemaining]).toEqual([500, 0, 150, 350]);
    expect(M.reconciles(d, [])).toBe(true);
  });
});

describe('Phase 3 — percentages and averages', () => {
  const app = loadApp();
  it('spend percentage has no divide-by-zero path (income 0 shows the amount instead) — see calculateRemaining', () => {
    const src = require('fs').readFileSync(require('path').join(require('../helpers/app-sandbox.cjs').ROOT, 'js', '06-home.js'), 'utf8');
    expect(src).toContain('const pct = income > 0');
  });
  it('days remaining is never 0 (cannot divide by zero in the daily figure)', () => {
    app.data.cycleNext = '2026-03-01';
    expect(app.daysRemainingInCycle()).toBeGreaterThanOrEqual(1);
  });
});

describe('Phase 3 — currency', () => {
  it('there is no conversion: changing the currency only relabels (multi-currency N/A)', () => {
    const app = loadApp({ settings: { currency: 'USD' } });
    expect(app.cur()).toBe('USD');
    expect(app.fmt(12.5)).toBe('12.50');
  });
});

describe('Phase 3 — recurring transactions (applyRecurringTransactions)', () => {
  const recurring = [
    { name: 'Rent', type: 'bill', category: 'Bills', amount: 1200, dueDay: 31 },
    { name: 'Netflix', type: 'expense', category: 'Subscription', amount: 54.9 },
    { name: 'Salary', type: 'income', category: 'Others', amount: 4500 },
  ];
  it('each template is added once per cycle with the right type and amount', () => {
    const app = loadApp({ settings: { recurring } });
    const target = month();
    app.applyRecurringTransactions(target, '2026-02-01');
    expect(target.priority.map(b => [b.name, b.amount, b.paid, b.due, b.dueDay])).toEqual([['Rent', 1200, false, '2026-02-28', 31]]);
    expect(target.secondChoice.map(i => [i.name, i.type, i.amount, i.newMoney])).toEqual([['Netflix', 'take', 54.9, false], ['Salary', 'add', 4500, true]]);
  });
  it('a bill due on the 31st falls on the last day of short months', () => {
    const app = loadApp();
    const dues = ['2026-02-01', '2026-04-01', '2026-06-01', '2026-09-01', '2026-11-01', '2028-02-01'].map(s => app.dueDateInCycle(s, 31));
    expect(dues).toEqual(['2026-02-28', '2026-04-30', '2026-06-30', '2026-09-30', '2026-11-30', '2028-02-29']);
  });
  it('a bill due on the 29th: Feb 29 in a leap year, Feb 28 otherwise', () => {
    const app = loadApp();
    expect([app.dueDateInCycle('2028-02-01', 29), app.dueDateInCycle('2027-02-01', 29)]).toEqual(['2028-02-29', '2027-02-28']);
  });
  it('the due day survives a short month (31 -> 28 in Feb -> 31 again in March)', () => {
    const app = loadApp();
    const feb = { due: '2026-02-28', dueDay: 31 };
    expect(app.carriedDue(feb, '2026-03-01')).toBe('2026-03-31');
  });
  it('templates with no name or a non-positive amount are skipped', () => {
    const app = loadApp({ settings: { recurring: [{ name: '', type: 'expense', amount: 5 }, { name: 'x', type: 'expense', amount: 0 }] } });
    const target = month(); app.applyRecurringTransactions(target, '2026-03-01');
    expect(target.secondChoice).toEqual([]);
  });
});

describe('Phase 3/4 — refund allocation depends on entry order (found by property P2)', () => {
  it('two "money back" entries with no matching category give the same category breakdown in either order', () => {
    const base = [take(10, 'Food / Drink'), take(5, 'Transport')];
    const a = M.monthTotalsOf(month({ income: 100, secondChoice: [...base, refund(8, 'Others'), refund(4, 'Others')] }), []);
    const b = M.monthTotalsOf(month({ income: 100, secondChoice: [...base, refund(4, 'Others'), refund(8, 'Others')] }), []);
    expect(a.spent).toBe(b.spent); // total agrees (3.00)
    expect(b.categories).toEqual(a.categories); // FAILS: {Food 2, Transport 1} vs {Transport 3}
  });
});
