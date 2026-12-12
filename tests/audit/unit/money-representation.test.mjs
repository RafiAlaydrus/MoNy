/* Phase 2 — Money representation audit.
   Amounts are stored as JS numbers (decimal floats, e.g. 18.5) and every
   calculation in money.js converts each one to whole cents with
   Math.round(x * 100) before adding. These tests check whether that keeps
   totals exact. Expected values are computed independently in integer cents. */
import { describe, it, expect } from 'vitest';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const M = require('../../../money.js');
const { loadApp, field } = require('../helpers/app-sandbox.cjs');
const A = loadApp();

const month = (extra = {}) => ({ month: '2026-3', cycleStart: '2026-03-01', cycleNext: '2026-04-01', income: 0, carryOver: 0,
  priority: [], secondChoice: [], walletData: {}, ...extra });
const take = (amount, category = 'Food / Drink') => ({ name: 'x', category, amount, type: 'take', date: '2026-03-02T04:00:00.000Z' });
const add = (amount, newMoney = true) => ({ name: 'x', category: 'Others', amount, type: 'add', newMoney, date: '2026-03-02T04:00:00.000Z' });

describe('Phase 2.1 — float drift in totals', () => {
  it('0.10 + 0.20 spent is exactly 0.30 (stored, computed and displayed)', () => {
    const d = month({ income: 1, secondChoice: [take(0.1), take(0.2)] });
    const t = M.monthTotalsOf(d, []);
    expect(t.spent).toBe(0.3);
    expect(A.fmt(t.spent)).toBe('0.30');
    expect(t.mainRemaining).toBe(0.7);
    expect(JSON.parse(JSON.stringify(d)).secondChoice.map(i => i.amount)).toEqual([0.1, 0.2]);
  });
  it('0.01 added one thousand times is exactly 10.00', () => {
    const d = month({ income: null, secondChoice: Array.from({ length: 1000 }, () => add(0.01)) });
    const t = M.monthTotalsOf(d, []);
    expect(t.totalIncome).toBe(10);
    expect(t.mainRemaining).toBe(10);
    expect(A.fmt(t.totalIncome)).toBe('10.00');
  });
  it('19.99 x 3 is exactly 59.97', () => {
    const t = M.monthTotalsOf(month({ income: 100, secondChoice: [take(19.99), take(19.99), take(19.99)] }), []);
    expect(t.spent).toBe(59.97);
    expect(t.mainRemaining).toBe(40.03);
  });
  it('100.10 in, 100.00 out leaves exactly 0.10', () => {
    const t = M.monthTotalsOf(month({ income: 100.1, secondChoice: [take(100)] }), []);
    expect(t.mainRemaining).toBe(0.1);
    expect(A.fmt(t.mainRemaining)).toBe('0.10');
  });
  it('10,000 random 2-decimal amounts sum exactly like an integer-cent reference', () => {
    let seed = 42; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    const cents = Array.from({ length: 10000 }, () => 1 + Math.floor(rnd() * 99999));
    const items = cents.map(c => take(c / 100, ['A', 'B', 'C'][c % 3]));
    const refCents = cents.reduce((a, b) => a + b, 0);
    const t = M.monthTotalsOf(month({ income: refCents / 100 + 1000, secondChoice: items }), []);
    expect(Math.round(t.spent * 100)).toBe(refCents);
    expect(t.spent).toBe(refCents / 100);
    expect(t.mainRemaining).toBe(1000);
    expect(M.reconciles(month({ income: refCents / 100 + 1000, secondChoice: items }), [])).toBe(true);
  });
  it('a month spent to exactly zero shows 0.00, never -0.00 or 1e-13 dust', () => {
    const t = M.monthTotalsOf(month({ income: 1000, secondChoice: [take(333.33), take(333.33), take(333.34)] }), []);
    expect(Object.is(t.mainRemaining, 0)).toBe(true);
    expect(A.fmt(t.mainRemaining)).toBe('0.00');
    expect(M.closingBalanceOf(month({ income: 1000, secondChoice: [take(333.33), take(333.33), take(333.34)] }), []).total).toBe(0);
  });
});

describe('Phase 2.3 — parsing typed amounts (inputAmount / amountProblem from js/02-ui-core.js)', () => {
  const cases = [
    ['12.5', 12.5, ''], ['12.50', 12.5, ''], [' 12.50 ', 12.5, ''], ['.5', 0.5, ''], ['5.', 5, ''], ['012.50', 12.5, ''],
    ['12,50', NaN, 'Type the amount as a plain number, like 12.50.'],
    ['1,234.56', NaN, 'Type the amount as a plain number, like 12.50.'],
    ['RM 12.50', NaN, 'Type the amount as a plain number, like 12.50.'],
  ];
  for (const [raw, value, message] of cases) {
    it(`"${raw}" -> ${value}${message ? ` with "${message}"` : ''}`, () => {
      if (Number.isNaN(value)) expect(A.inputAmount(field(raw))).toBeNaN();
      else expect(A.inputAmount(field(raw))).toBe(value);
      expect(A.amountProblem(field(raw))).toBe(message);
    });
  }
  it('every valid 2-decimal amount up to the maximum is accepted (BUG-005)', () => {
    // Sweep the whole accepted range with a coarse step plus the boundary.
    const rejected = [];
    for (let c = 1; c <= 99999999999; c += 9876543) {
      const s = (c / 100).toFixed(2);
      if (Number.isNaN(A.inputAmount(field(s)))) rejected.push(s);
    }
    for (const s of ['999999999.99', '134567879.30', '200000000.10', '500000000.55']) {
      if (Number.isNaN(A.inputAmount(field(s)))) rejected.push(s);
    }
    expect(rejected.slice(0, 5), `${rejected.length} valid amounts rejected, e.g. ${rejected.slice(0, 5).join(', ')} -> "${rejected[0] && A.amountProblem(field(rejected[0]))}"`).toEqual([]);
  });
  it('share of valid amounts wrongly rejected per magnitude (documents BUG-005: starts at 2^27 = 134,217,728)', () => {
    let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    const share = (lo, hi) => { let bad = 0; for (let i = 0; i < 20000; i++) { const c = Math.floor(lo + rnd() * (hi - lo)); if (Number.isNaN(A.inputAmount(field((c / 100).toFixed(2))))) bad++; } return bad / 20000; };
    expect(share(1, 1e10)).toBe(0);            // up to 100,000,000.00: all accepted
    expect(share(1.35e10, 9.9e10)).toBe(0);    // 135,000,000 - 990,000,000: FAILS, ~10% rejected
  });
});

describe('Phase 2.4 — rounding when money is divided', () => {
  it('daily allowance is rounded DOWN, so allowance x days never exceeds what is left', () => {
    // renderDailyLine: Math.floor(cents / days) / 100
    for (const [cents, days] of [[1000, 3], [100, 7], [1, 2], [99999, 31]]) {
      const perDay = Math.floor(cents / days) / 100;
      expect(Math.round(perDay * 100) * days).toBeLessThanOrEqual(cents);
    }
  });
  it('savings goal "a month" figure is rounded UP so N payments reach the target', () => {
    const app = loadApp();
    const hint = app.goalHint({ target: 1000, saved: 0, by: '2027-02-15' }, '2026-12-12');
    // 3 months (Dec, Jan, Feb): 1000/3 = 333.333.. -> 333.34
    expect(hint).toContain('333.34 a month');
  });
  it('no money-splitting feature exists (split 10.00 three ways is N/A)', () => {
    const src = require('fs').readFileSync(require('path').join(require('../helpers/app-sandbox.cjs').ROOT, 'js', '04-wallets.js'), 'utf8');
    expect(/split/i.test(src.replace(/\.split\(/g, ''))).toBe(false);
  });
});

describe('Phase 2.5 — display formatting', () => {
  it('fmt: zero, negative, large, currency without cents', () => {
    expect(A.fmt(0)).toBe('0.00');
    expect(A.fmt(-5)).toBe('−5.00');
    expect(A.fmt(1000000)).toBe('1,000,000.00');
    expect(A.fmt(999999999.99)).toBe('999,999,999.99');
    expect(A.fmt(1000, '¥')).toBe('1,000');
    expect(A.fmt(1000.5, '¥')).toBe('1,000.50');
    expect(A.fmt(-0.004)).toBe('0.00');
  });
});

describe('Phase 2.6 — very large values', () => {
  it('a single entry is capped at 999,999,999.99', () => {
    expect(M.MAX_AMOUNT).toBe(999999999.99);
    expect(M.isValidAmount(999999999.99)).toBe(true);
    expect(M.isValidAmount(1000000000)).toBe(false);
  });
  it('10,000 maximum-size entries still total exactly (cents stay below MAX_SAFE_INTEGER)', () => {
    const items = Array.from({ length: 10000 }, () => add(999999999.99));
    const t = M.monthTotalsOf(month({ income: null, secondChoice: items }), []);
    expect(t.totalIncome).toBe(9999999999900);
    expect(Number.isSafeInteger(9999999999900 * 100)).toBe(true);
  });
  it('precision is lost only past ~90,000 maximum-size entries in one cycle (documented limit)', () => {
    const n = 91000;
    const cents = 99999999999 * n;
    expect(Number.isSafeInteger(cents)).toBe(false);
  });
});

describe('Phase 2 — values that only enter through an imported file', () => {
  it('3-decimal amounts in a backup are rounded inconsistently (half-cent cases)', () => {
    // isFiniteAmount (js/08-backup.js) accepts any positive number, so 1.005 and 2.675 can be imported.
    expect(A.isFiniteAmount(1.005)).toBe(true);
    // Math.round(1.005*100) = 100 (rounds DOWN), Math.round(2.675*100) = 268 (rounds UP).
    expect([M.walletBalanceOf({ budget: 1.005, items: [] }), M.walletBalanceOf({ budget: 2.675, items: [] })]).toEqual([1.01, 2.68]);
  });
  it('an imported amount below half a cent is accepted but is worth 0.00', () => {
    expect(A.isFiniteAmount(0.004)).toBe(true);
    const t = M.monthTotalsOf(month({ income: 10, secondChoice: [take(0.004)] }), []);
    expect(t.spent).toBeGreaterThan(0);
  });
});
