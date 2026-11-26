const M = require(require('path').resolve(__dirname, '..', 'money.js'));
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL:', m); } };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m}: got ${JSON.stringify(a)} want ${JSON.stringify(b)}`);
console.log('exports:', Object.keys(M).length);

// amounts
ok(M.isValidAmount(5) && M.isValidAmount(0.01), 'valid amounts');
ok(!M.isValidAmount(0) && !M.isValidAmount(-1) && !M.isValidAmount(NaN) && !M.isValidAmount(Infinity) && !M.isValidAmount('x') && !M.isValidAmount(null), 'invalid amounts');

// dates
eq(M.daysInMonth(2024, 2), 29, 'leap feb'); eq(M.daysInMonth(2025, 2), 28, 'feb'); eq(M.daysInMonth(2025, 4), 30, 'apr');
for (const [y, m, d] of [[2025,2,31],[2025,4,31],[2024,2,30],[2025,1,1],[2025,12,31]]) {
  const s = M.cycleStartInMonth(y, m, d);
  const [py,pm,pd]=s.split("-").map(Number); const p={y:py,m:pm,d:pd};
  ok(p.y === y && p.m === m && p.d <= M.daysInMonth(y, m) && p.d >= 1, `cycleStartInMonth ${y}-${m}-${d} -> ${s}`);
}
// cycle continuity: for every day of 3 years and every start day, date is in [start,end) and consecutive
for (const sd of [1, 15, 28, 29, 30, 31]) {
  let prevEnd = null;
  for (let t = Date.UTC(2024, 0, 1); t < Date.UTC(2027, 0, 1); t += 864e5) {
    const dt = new Date(t); const ds = dt.toISOString().slice(0, 10);
    const st = M.cycleStartForDate(ds, sd);
    const nx = M.nextCycleStartOf(st, sd);
    ok(st <= ds && ds < nx, `date ${ds} sd${sd} start ${st} next ${nx}`);
    ok(M.cycleStartForDate(nx, sd) === nx, `next start is its own start ${nx} sd${sd}`);
    const key = M.cycleKeyOf(st);
    ok(/^\d{4}-\d{1,2}/.test(key), 'cycle key ' + key);
    if (fail > 20) process.exit(1);
  }
}

// invariant on random months
let seed = 12345; const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
const amt = () => Math.round((rnd() * 500 + 0.01) * 100) / 100;
const cats = ['Food', 'Fuel', 'Rent', 'Others'];
let worst = 0;
for (let n = 0; n < 5000; n++) {
  const wallets = [{ id: 'w1', name: 'Trip' }, { id: 'w2', name: 'Fun' }];
  const d = { income: amt() * 20, carryOver: 0, priority: [], secondChoice: [], walletData: { w1: { budget: 0, items: [] }, w2: { budget: 0, items: [] } } };
  for (let i = 0; i < rnd() * 5; i++) d.priority.push({ name: 'b', category: cats[(rnd() * 4) | 0], amount: amt(), paid: rnd() > 0.5 });
  for (let i = 0; i < rnd() * 6; i++) {
    const r = rnd();
    d.secondChoice.push({ name: 's', category: cats[(rnd() * 4) | 0], amount: amt(), type: r > 0.4 ? 'take' : 'add', reimbursement: r < 0.15 });
  }
  for (const w of ['w1', 'w2']) {
    d.walletData[w].budget = rnd() > 0.5 ? amt() : 0;
    for (let i = 0; i < rnd() * 4; i++) d.walletData[w].items.push({ type: rnd() > 0.5 ? 'add' : 'take', amount: amt(), category: 'Food' });
  }
  const t = M.monthTotalsOf(d, wallets);
  if (t.totalIncome !== null) {
    const diff = Math.abs(t.spent + t.inWallets + t.mainRemaining - t.totalIncome);
    worst = Math.max(worst, diff);
    ok(diff < 1e-6, `invariant diff ${diff} iter ${n}`);
    ok(M.reconciles(d, wallets), `reconciles iter ${n}`);
  }
  if (fail > 10) break;
}
console.log('worst invariant drift:', worst);
// unset month
eq(M.mainRemainingOf({ income: null, priority: [], secondChoice: [] }, []), 0, 'unset main');
console.log(`money.js: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
