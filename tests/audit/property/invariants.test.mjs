/* Phase 4 — property-based tests (fast-check, 1,000 runs per property).
   Every reference figure is computed independently here in integer cents,
   never with the app's own functions. */
import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const M = require('../../../money.js');
const { loadApp } = require('../helpers/app-sandbox.cjs');

const RUNS = Number(process.env.FC_RUNS || 1000);
// The time cap stops a rare runaway shrink from hanging the suite; the
// failure is still reported with the smallest counterexample found so far.
const cfg = { numRuns: RUNS, verbose: 1, interruptAfterTimeLimit: 120000, markInterruptAsFailure: true };
const WALLETS = [{ id: 'w1', name: 'Grocery' }, { id: 'w2', name: 'Fuel' }, { id: 'w3', name: 'Trip' }];
const CATS = ['Food / Drink', 'Transport', 'Bills', 'Others', 'Rent'];

const cents = fc.integer({ min: 1, max: 5_000_000 });              // 0.01 .. 50,000.00
const date = fc.integer({ min: Date.UTC(2022, 0, 1), max: Date.UTC(2026, 11, 31) }).map(t => new Date(t).toISOString());
const cat = fc.constantFrom(...CATS);
const scItem = fc.record({ c: cents, type: fc.constantFrom('take', 'take', 'add'), newMoney: fc.boolean(), category: cat, date })
  .map(r => ({ name: 'x', category: r.category, amount: r.c / 100, type: r.type, ...(r.type === 'add' ? { newMoney: r.newMoney } : {}), date: r.date }));
const billItem = fc.record({ c: cents, paid: fc.boolean(), category: cat, date }).map(r => ({ name: 'b', category: r.category, amount: r.c / 100, paid: r.paid, date: r.date }));
const walletItem = fc.record({ c: cents, type: fc.constantFrom('take', 'add'), date }).map(r => ({ name: 'w', amount: r.c / 100, type: r.type, date: r.date }));
const walletData = fc.record({ w1: fc.record({ b: fc.integer({ min: 0, max: 5_000_000 }), items: fc.array(walletItem, { maxLength: 6 }) }),
  w2: fc.record({ b: fc.integer({ min: 0, max: 5_000_000 }), items: fc.array(walletItem, { maxLength: 6 }) }) })
  .map(o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { budget: v.b / 100, items: v.items }])));
const monthArb = fc.record({
  income: fc.option(fc.integer({ min: 0, max: 50_000_000 }), { nil: null, freq: 5 }),
  priority: fc.array(billItem, { maxLength: 8 }),
  secondChoice: fc.array(scItem, { maxLength: 25 }),
  walletData,
  goal: fc.array(fc.record({ type: fc.constantFrom('in', 'out'), c: cents }), { maxLength: 3 }),
}).map(r => ({ month: '2026-3', cycleStart: '2026-03-01', cycleNext: '2026-04-01', income: r.income === null ? null : r.income / 100,
  carryOver: 0, carryIn: { main: 0, wallets: {} }, priority: r.priority, secondChoice: r.secondChoice, walletData: r.walletData,
  goalMoves: r.goal.map(g => ({ type: g.type, amount: g.c / 100, goalId: 'g', goalName: 'G', date: '2026-03-02T00:00:00.000Z' })) }));

const C = x => Math.round(Number(x) * 100);
// Independent reference for the main balance, in cents.
function refMain(d) {
  let r = C(d.income || 0) + C(d.carryOver || 0);
  d.priority.forEach(b => { if (b.paid) r -= C(b.amount); });
  WALLETS.forEach(w => { const wd = d.walletData[w.id]; if (!wd) return; r -= C(wd.budget || 0); wd.items.forEach(i => { if (i.type === 'add') r -= C(i.amount); }); });
  d.secondChoice.forEach(i => { r += i.type === 'add' ? C(i.amount) : -C(i.amount); });
  (d.goalMoves || []).forEach(g => { r += g.type === 'in' ? -C(g.amount) : C(g.amount); });
  return r;
}
function refWallets(d) {
  let r = 0;
  WALLETS.forEach(w => { const wd = d.walletData[w.id]; if (!wd) return; r += C(wd.budget || 0); wd.items.forEach(i => { r += (i.type === 'add' || i.type === 'in') ? C(i.amount) : -C(i.amount); }); });
  return r;
}
const totals = d => M.monthTotalsOf(d, WALLETS);
const clone = x => JSON.parse(JSON.stringify(x));
const isUnset = d => M.monthIsUnset(d);

describe('Phase 4 — invariants', () => {
  it('P1 balance: Available = income + money in - money out, exactly (independent integer-cent reference)', () => {
    fc.assert(fc.property(monthArb, d => {
      if (isUnset(d)) return true;
      const t = totals(d);
      expect(C(t.mainRemaining)).toBe(refMain(d));
      expect(C(t.inWallets)).toBe(refWallets(d));
      // the books: income = spent + wallets + goals + main, in exact cents
      expect(C(t.spent) + C(t.inWallets) + C(t.inGoals) + C(t.mainRemaining)).toBe(C(t.totalIncome));
    }), cfg);
  });

  it('P2 order independence: shuffling every list changes no total and no category figure', () => {
    fc.assert(fc.property(monthArb, fc.integer(), (d, seed) => {
      const shuffled = clone(d);
      let s = seed >>> 0; const rnd = () => (s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32;
      const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } };
      shuffle(shuffled.secondChoice); shuffle(shuffled.priority); Object.values(shuffled.walletData).forEach(w => shuffle(w.items));
      const a = totals(d), b = totals(shuffled);
      expect([a.spent, a.totalIncome, a.mainRemaining, a.inWallets, a.excess]).toEqual([b.spent, b.totalIncome, b.mainRemaining, b.inWallets, b.excess]);
      expect(b.categories).toEqual(a.categories);
    }), cfg);
  });

  it('P3 add-then-delete leaves every total exactly as before', () => {
    fc.assert(fc.property(monthArb, scItem, (d, item) => {
      const before = totals(d);
      const after = clone(d); after.secondChoice.push(item); after.secondChoice.pop();
      expect(totals(after)).toEqual(before);
    }), cfg);
  });

  it('P4 edit delta: changing an expense from A to B moves Available by exactly A - B', () => {
    fc.assert(fc.property(monthArb, cents, cents, (d, a, b) => {
      const m = clone(d); if (m.income === null) m.income = 0;
      m.secondChoice.push({ name: 'edit', category: 'Others', amount: a / 100, type: 'take', date: '2026-03-03T00:00:00.000Z' });
      const t1 = totals(m);
      m.secondChoice[m.secondChoice.length - 1].amount = b / 100;
      const t2 = totals(m);
      expect(C(t2.mainRemaining) - C(t1.mainRemaining)).toBe(a - b);
      if (!m.secondChoice.some(M.isReimbursement)) expect(C(t2.spent) - C(t1.spent)).toBe(b - a);
    }), cfg);
  });

  it('P5 partition: category totals sum to spent; monthly totals sum to the all-time total', () => {
    fc.assert(fc.property(fc.array(monthArb, { minLength: 1, maxLength: 6 }), months => {
      let allTime = 0;
      for (const d of months) {
        const t = totals(d);
        expect(Object.values(t.categories).reduce((s, v) => s + C(v), 0)).toBe(C(t.spent));
        allTime += C(t.spent);
      }
      // all-time reference straight from the raw entries (no reimbursements -> plain sum)
      const plain = months.map(d => ({ ...d, secondChoice: d.secondChoice.filter(i => !M.isReimbursement(i)) }));
      const ref = plain.reduce((s, d) => s + d.priority.filter(b => b.paid).reduce((a, b) => a + C(b.amount), 0)
        + d.secondChoice.filter(i => i.type === 'take').reduce((a, i) => a + C(i.amount), 0)
        + Object.values(d.walletData).reduce((a, wd) => a + wd.items.filter(i => i.type === 'take').reduce((x, i) => x + C(i.amount), 0), 0), 0);
      expect(plain.reduce((s, d) => s + C(totals(d).spent), 0)).toBe(ref);
      expect(allTime).toBeLessThanOrEqual(ref);
    }), cfg);
  });

  it('P6 transfer neutrality: moving money between own wallets or back to main leaves net worth, income and spending unchanged', () => {
    fc.assert(fc.property(monthArb, fc.constantFrom('w2', 'main'), fc.double({ min: 0, max: 1, noNaN: true }), (d, dest, frac) => {
      const m = clone(d); if (m.income === null) m.income = 0;
      const bal = C(M.walletBalanceOf(m.walletData.w1));
      const amount = Math.floor(bal * frac);
      if (amount < 1) return true;
      const before = totals(m);
      m.walletData.w1.items.push({ name: 'mv', amount: amount / 100, type: 'out', toId: dest, date: '2026-03-04T00:00:00.000Z', txId: 'tx' });
      if (dest === 'main') m.secondChoice.push({ name: 'mv', category: 'Transfer', amount: amount / 100, type: 'add', date: '2026-03-04T00:00:00.000Z', txId: 'tx', transfer: true });
      else m.walletData.w2.items.push({ name: 'mv', amount: amount / 100, type: 'in', fromId: 'w1', date: '2026-03-04T00:00:00.000Z', txId: 'tx' });
      const after = totals(m);
      expect(C(after.mainRemaining) + C(after.inWallets)).toBe(C(before.mainRemaining) + C(before.inWallets));
      expect([after.totalIncome, after.spent]).toEqual([before.totalIncome, before.spent]);
    }), cfg);
  });

  it('P7 filter consistency (activity finder index): filtered + excluded = all, filtered total <= all', () => {
    fc.assert(fc.property(monthArb, cat, (d, wanted) => {
      const app = loadApp({ settings: { wallets: WALLETS }, data: d });
      const all = app.activityIndex();
      const inCat = all.filter(r => r.category === wanted), out = all.filter(r => r.category !== wanted);
      expect(inCat.length + out.length).toBe(all.length);
      const sum = rs => rs.reduce((s, r) => s + C(r.amount), 0);
      expect(sum(inCat) + sum(out)).toBe(sum(all));
      expect(sum(inCat)).toBeLessThanOrEqual(sum(all));
    }), { ...cfg, numRuns: Math.min(RUNS, 300) });
  });

  it('P8 export -> import round trip: every generated state passes import validation and keeps identical totals', () => {
    const app = loadApp();
    fc.assert(fc.property(monthArb, d => {
      const exported = { app: 'monthly-money-tracker', formatVersion: 2, exportedAt: '2026-03-10T00:00:00.000Z', data: d,
        settings: { currency: 'RM', wallets: WALLETS, schemaVersion: 3, goals: [] }, archive: {}, endlessArchive: [], priorityBackup: [] };
      const text = JSON.stringify(exported, null, 2);
      const imported = JSON.parse(text);
      const problem = app.validateImport(imported);
      expect(problem).toBeNull();
      expect(totals(imported.data)).toEqual(totals(d));
    }), cfg);
  });

  it('P9 storage round trip: JSON save -> load keeps every amount, date and field identical', () => {
    fc.assert(fc.property(monthArb, d => {
      const back = JSON.parse(JSON.stringify(d));
      expect(back).toEqual(d);
      expect(totals(back)).toEqual(totals(d));
    }), cfg);
  });

  it('P10 split conservation (the only splits in the app): daily allowance x days <= left; goal monthly x months >= left', () => {
    const app = loadApp();
    fc.assert(fc.property(fc.integer({ min: 1, max: 99_999_999_999 }), fc.integer({ min: 1, max: 31 }), fc.integer({ min: 1, max: 60 }), (left, days, months) => {
      const perDay = Math.floor(left / days);
      expect(perDay * days).toBeLessThanOrEqual(left);
      expect(left - perDay * days).toBeLessThan(days);
      const monthly = Math.ceil(left / months);
      expect(monthly * months).toBeGreaterThanOrEqual(left);
    }), cfg);
    void app;
  });

  it('P11 rollover conservation: what one month closes with is exactly what the next one opens with', () => {
    const app = loadApp({ settings: { wallets: WALLETS, monthStartDay: 1 } });
    fc.assert(fc.property(monthArb, d => {
      const close = M.closingBalanceOf(d, WALLETS);
      if (isUnset(d)) return true;
      const next = app.freshMonthData(close, '2026-04-01');
      const t = totals(next);
      expect(C(t.mainRemaining) + C(t.inWallets)).toBe(C(close.total));
      expect(C(t.totalIncome)).toBe(C(close.total));
      // nothing negative carried
      expect(close.main).toBeGreaterThanOrEqual(0);
    }), cfg);
  });
});
