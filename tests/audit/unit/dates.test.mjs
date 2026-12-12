/* Phase 5 — date and time edge cases for the date code that runs without a
   browser. Run three times by `npm run test:dates`, with TZ=UTC,
   TZ=Asia/Kuala_Lumpur and TZ=America/Los_Angeles. */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const M = require('../../../money.js');
const { loadApp } = require('../helpers/app-sandbox.cjs');
const TZ = process.env.TZ || Intl.DateTimeFormat().resolvedOptions().timeZone;
const app = loadApp();

afterEach(() => vi.useRealTimers());
const at = (y, m, d, h = 0, mi = 0, s = 0) => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(y, m - 1, d, h, mi, s)); };

describe(`Phase 5 — "today" and cycle membership [TZ=${TZ}]`, () => {
  it('23:59:59 on the last day of a month is still that month (local time)', () => {
    at(2026, 3, 31, 23, 59, 59);
    expect(app.todayString()).toBe('2026-03-31');
    expect(M.cycleStartForDate(app.todayString(), 1)).toBe('2026-03-01');
  });
  it('00:00:00 on the 1st is the new month, not the previous one', () => {
    at(2026, 4, 1, 0, 0, 0);
    expect(app.todayString()).toBe('2026-04-01');
    expect(M.cycleStartForDate(app.todayString(), 1)).toBe('2026-04-01');
  });
  it('year boundary Dec 31 -> Jan 1', () => {
    at(2026, 12, 31, 23, 59, 59); expect(M.cycleKeyOf(M.cycleStartForDate(app.todayString(), 1))).toBe('2026-12');
    at(2027, 1, 1, 0, 0, 0); expect(M.cycleKeyOf(M.cycleStartForDate(app.todayString(), 1))).toBe('2027-1');
    expect(M.nextCycleStartOf('2026-12-01', 1)).toBe('2027-01-01');
  });
  it('days in month: 28, 29 (2028-02-29), 30, 31', () => {
    expect([M.daysInMonth(2027, 2), M.daysInMonth(2028, 2), M.daysInMonth(2026, 4), M.daysInMonth(2026, 1)]).toEqual([28, 29, 30, 31]);
  });
  it('start day 31: cycles start on the last day of short months and leave no gaps', () => {
    const starts = []; let s = M.cycleStartForDate('2027-12-31', 31);
    for (let i = 0; i < 14; i++) { starts.push(s); s = M.nextCycleStartOf(s, 31); }
    expect(starts.slice(0, 4)).toEqual(['2027-12-31', '2028-01-31', '2028-02-29', '2028-03-31']);
    expect(starts).toContain('2028-04-30');
    expect(M.cycleEndOf('2028-01-31', 31)).toBe('2028-02-28');
  });
  it('start day 29 in a non-leap February starts on the 28th', () => {
    expect(M.cycleStartInMonth(2027, 2, 29)).toBe('2027-02-28');
  });
  it('every day of 1990 and 2099 belongs to exactly one cycle (far past / far future)', () => {
    for (const y of [1990, 2099]) {
      for (let d = new Date(y, 0, 1, 12); d.getFullYear() === y; d.setDate(d.getDate() + 1)) {
        const ymd = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        const st = M.cycleStartForDate(ymd, 15);
        expect(st <= ymd && ymd < M.nextCycleStartOf(st, 15)).toBe(true);
      }
    }
  });
  it('dayIndex counts calendar days across a DST change (no 23/25h day)', () => {
    expect(app.dayIndex('2026-03-09') - app.dayIndex('2026-03-08')).toBe(1);
    expect(app.dayIndex('2026-11-02') - app.dayIndex('2026-11-01')).toBe(1);
    expect(app.addDaysYmd('2026-03-07', 2)).toBe('2026-03-09');
    expect(app.addDaysYmd('2026-10-31', 2)).toBe('2026-11-02');
  });
  it('endless-period History rows read their YYYY-MM-DD start date as LOCAL (BUG: parsed as UTC, js/09-tabs-history.js:522)', () => {
    const fs = require('fs'), path = require('path');
    const { ROOT } = require('../helpers/app-sandbox.cjs');
    const src = fs.readFileSync(path.join(ROOT, 'js', '09-tabs-history.js'), 'utf8');
    // The endless (not custom-period) entry stores startedAt as "YYYY-MM-DD" (js/09-tabs-history.js:746/781)
    // and buildEndlessHistoryRow reads it with new Date(value) unless kind === "period".
    const asDate = new Function('isValidYmd', 'isPeriod', 'return ' + /const asDate = (value => [^;]+);/.exec(src)[1])(app.isValidYmd, false);
    const shown = asDate('2026-03-01');
    expect(`${shown.getFullYear()}-${shown.getMonth() + 1}-${shown.getDate()}`).toBe('2026-3-1');
  });
});

describe(`Phase 5 — stored dates [TZ=${TZ}]`, () => {
  it('a picked date is stored as that local day and reads back as the same day', () => {
    at(2026, 3, 1, 7, 0, 0);
    const iso = app.resolveDate('2026-02-15');
    expect(app.dateInputValue(iso)).toBe('2026-02-15');
    expect(app.activityDateValue(iso)).toBe('2026-02-15');
  });
  it('an entry made with no date at 00:30 on the 1st reads back as the 1st', () => {
    at(2026, 4, 1, 0, 30, 0);
    expect(app.dateInputValue(app.resolveDate(''))).toBe('2026-04-01');
  });
  it('recurring entries are dated local noon on the cycle start, so they stay inside the cycle', () => {
    const a = loadApp({ settings: { recurring: [{ name: 'Gym', type: 'expense', amount: 10 }] } });
    const target = { priority: [], secondChoice: [] };
    a.applyRecurringTransactions(target, '2026-04-01');
    expect(a.dateInputValue(target.secondChoice[0].date)).toBe('2026-04-01');
  });
  it('TRAVEL: an expense entered at 07:00 on 1 March in Kuala Lumpur still shows 1 March after the phone changes timezone (BUG: day shifts)', () => {
    // What the app stores when the entry is made in Kuala Lumpur (UTC+8) at 07:00 local, no date picked.
    const storedInKL = new Date(Date.UTC(2026, 2, 1, 7 - 8, 0, 0)).toISOString(); // "2026-02-28T23:00:00.000Z"
    expect(storedInKL).toBe('2026-02-28T23:00:00.000Z');
    // Read back on this device in the current TZ:
    expect(app.dateInputValue(storedInKL)).toBe('2026-03-01');
  });
  it('sorting: same-day entries keep the order they were added (stable)', () => {
    const a = loadApp({ settings: { sortOrder: 'oldest' } });
    const items = ['a', 'b', 'c'].map(n => ({ name: n, date: '2026-03-02T04:00:00.000Z' }));
    expect(a.sortedTransactions(items).map(i => i.name)).toEqual(['a', 'b', 'c']);
    const b = loadApp({ settings: { sortOrder: 'newest' } });
    expect(b.sortedTransactions(items).map(i => i.name)).toEqual(['a', 'b', 'c']);
  });
  it('sorting: undated entries (old versions) go first/last, never crash', () => {
    const a = loadApp({ settings: { sortOrder: 'oldest' } });
    expect(a.sortedTransactions([{ name: 'x', date: '2026-03-02T04:00:00.000Z' }, { name: 'old' }]).map(i => i.name)).toEqual(['old', 'x']);
  });
  it('a picked date more than a year away is refused; 1990 and 2099 cannot be entered', () => {
    at(2026, 12, 12, 10);
    expect(app.datePickProblem('1990-01-01')).toBe('Pick a date within a year of today.');
    expect(app.datePickProblem('2099-01-01')).toBe('Pick a date within a year of today.');
    expect(app.datePickProblem('2026-02-30')).toBe('Choose a valid date.');
    expect(app.datePickProblem('2027-12-12')).toBe('');
  });
  it('no "this week" view exists (week-start question N/A)', () => {
    const fs = require('fs'), path = require('path');
    const { ROOT } = require('../helpers/app-sandbox.cjs');
    const all = fs.readdirSync(path.join(ROOT, 'js')).map(f => fs.readFileSync(path.join(ROOT, 'js', f), 'utf8')).join('\n');
    expect(/this week|startOfWeek|getDay\(\)/.test(all)).toBe(false);
  });
});
