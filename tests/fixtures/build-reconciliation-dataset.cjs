/* Builds tests/fixtures/reconciliation-dataset.json: ~200 realistic FAKE
   transactions over January-March 2026, written as a MoNy backup file so it
   can be loaded through the app's real Import.

   January and February are closed months (History); March is the open month.
   Carry-over is on, so each month opens with what the previous one closed
   with. The carried figures are worked out HERE in integer cents (not with the
   app's functions), the same way the reconciliation test recomputes them.

   Run: node tests/fixtures/build-reconciliation-dataset.cjs */
const fs = require('fs');
const path = require('path');

let seed = 20260101;
const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const pick = a => a[Math.floor(rnd() * a.length)];
const cents = (lo, hi) => lo + Math.floor(rnd() * (hi - lo + 1));
// Local noon in Kuala Lumpur (UTC+8) on that day, as the app stores it.
const at = (y, m, d) => new Date(Date.UTC(y, m - 1, d, 4, cents(0, 59))).toISOString();
const ymd = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

const WALLETS = [{ id: 'w-groc', name: 'Grocery' }, { id: 'w-fuel', name: 'Fuel' }];
const FOOD = ['Nasi lemak', 'Roti canai', 'Teh tarik', 'Mamak dinner', 'Chicken rice', 'Coffee', 'Laksa', 'Bubble tea'];
const TRANSPORT = ['Grab', 'LRT reload', 'Parking', 'Toll', 'Bus'];
const GROCERY = ['Tesco', 'Jaya Grocer', 'Pasar malam', 'Mydin', 'NSK'];
const FUEL = ['Petronas RON95', 'Shell V-Power', 'Caltex'];

function buildMonth(y, m, carry, opts) {
  const salary = opts.salary;
  const priority = [
    { name: 'Rent', category: 'Bills', amount: 1350, paid: true, date: at(y, m, 1), due: ymd(y, m, 1), dueDay: 1, paidAt: at(y, m, 1) },
    { name: 'Netflix', category: 'Subscription', amount: 54.9, paid: true, date: at(y, m, 1), paidAt: at(y, m, 3) },
    { name: 'Electricity', category: 'Bills', amount: opts.electric / 100, paid: true, date: at(y, m, 1), paidAt: at(y, m, 12) },
    { name: 'Phone', category: 'Bills', amount: 88, paid: !opts.phoneUnpaid, date: at(y, m, 1), ...(opts.phoneUnpaid ? {} : { paidAt: at(y, m, 15) }) },
  ];
  const secondChoice = [];
  for (let i = 0; i < 26; i++) secondChoice.push({ name: pick(FOOD), category: 'Food / Drink', amount: cents(350, 4800) / 100, type: 'take', date: at(y, m, 1 + (i % 27)) });
  for (let i = 0; i < 9; i++) secondChoice.push({ name: pick(TRANSPORT), category: 'Transport', amount: cents(120, 3500) / 100, type: 'take', date: at(y, m, 2 + i * 3) });
  secondChoice.push({ name: 'Freelance logo', category: 'Others', amount: opts.freelance / 100, type: 'add', newMoney: true, date: at(y, m, 20) });
  (opts.extraSc || []).forEach(e => secondChoice.push({ ...e, date: at(y, m, e.day) }));
  const walletData = {};
  const groc = { budget: carry.wallets['w-groc'] ? carry.wallets['w-groc'] / 100 : null, items: [] };
  const fuel = { budget: carry.wallets['w-fuel'] ? carry.wallets['w-fuel'] / 100 : null, items: [] };
  groc.items.push({ name: 'Monthly grocery money', amount: opts.grocTopUp / 100, type: 'add', date: at(y, m, 1) });
  fuel.items.push({ name: 'Monthly fuel money', amount: opts.fuelTopUp / 100, type: 'add', date: at(y, m, 1) });
  for (let i = 0; i < 14; i++) groc.items.push({ name: pick(GROCERY), amount: cents(800, 3800) / 100, type: 'take', date: at(y, m, 2 + i * 2) });
  for (let i = 0; i < 7; i++) fuel.items.push({ name: pick(FUEL), amount: cents(2500, 3200) / 100, type: 'take', date: at(y, m, 3 + i * 4) });
  (opts.walletExtra || []).forEach(fn => fn(groc, fuel, secondChoice));
  walletData['w-groc'] = groc; walletData['w-fuel'] = fuel;
  const cycleNext = m === 12 ? ymd(y + 1, 1, 1) : ymd(y, m + 1, 1);
  return { month: `${y}-${m}`, cycleStart: ymd(y, m, 1), cycleNext, endless: false, income: salary / 100,
    carryOver: carry.total / 100, signedCarry: false, carryIn: { main: carry.main / 100, wallets: Object.fromEntries(Object.entries(carry.wallets).map(([k, v]) => [k, v / 100])) },
    priority, priorityLocked: true, walletData, secondChoice };
}

// Closing balance in cents, computed independently of the app.
function close(d) {
  const C = x => Math.round(Number(x || 0) * 100);
  let main = C(d.income) + C(d.carryOver);
  d.priority.forEach(b => { if (b.paid) main -= C(b.amount); });
  const wallets = {};
  WALLETS.forEach(w => {
    const wd = d.walletData[w.id]; if (!wd) return;
    main -= C(wd.budget);
    let bal = C(wd.budget);
    wd.items.forEach(i => { if (i.type === 'add') main -= C(i.amount); bal += (i.type === 'add' || i.type === 'in') ? C(i.amount) : -C(i.amount); });
    if (bal > 0) wallets[w.id] = bal;
  });
  d.secondChoice.forEach(i => { main += i.type === 'add' ? C(i.amount) : -C(i.amount); });
  main = Math.max(main, 0);
  return { main, wallets, total: main + Object.values(wallets).reduce((a, b) => a + b, 0) };
}

const zero = { main: 0, wallets: {}, total: 0 };
const jan = buildMonth(2026, 1, zero, { salary: 485000, electric: 18740, freelance: 60000, grocTopUp: 60000, fuelTopUp: 25000,
  extraSc: [{ name: 'Rounding test', category: 'Others', amount: 0.01, type: 'take', day: 9 }] });
const janClose = close(jan);
const feb = buildMonth(2026, 2, janClose, { salary: 485000, electric: 20315, freelance: 45050, grocTopUp: 55000, fuelTopUp: 22000,
  extraSc: [
    { name: 'Shoe refund', category: 'Others', amount: 129, type: 'take', day: 4 },
    { name: 'Shoe refund back', category: 'Others', amount: 129, type: 'add', newMoney: false, day: 11 },
    { name: 'Odd cent', category: 'Others', amount: 0.01, type: 'take', day: 14 },
  ],
  walletExtra: [(groc, fuel) => {
    groc.items.push({ name: 'Move to fuel', amount: 40, type: 'out', toId: 'w-fuel', toName: 'Fuel', date: at(2026, 2, 18), txId: 'tfeb1' });
    fuel.items.push({ name: 'Move to fuel', amount: 40, type: 'in', fromId: 'w-groc', fromName: 'Grocery', date: at(2026, 2, 18), txId: 'tfeb1' });
  }] });
const febClose = close(feb);
const mar = buildMonth(2026, 3, febClose, { salary: 512035, electric: 19999, freelance: 1000000, grocTopUp: 50000, fuelTopUp: 20000, phoneUnpaid: true,
  extraSc: [
    { name: 'Laptop', category: 'Others', amount: 9999.99, type: 'take', day: 21 },
    { name: 'Dinner refund (split)', category: 'Food / Drink', amount: 12.4, type: 'add', newMoney: false, day: 22 },
  ],
  walletExtra: [(groc, fuel, sc) => {
    fuel.items.push({ name: 'Fuel money back', amount: 25, type: 'out', toId: 'main', toName: 'Main balance', date: at(2026, 3, 25), txId: 'tmar1' });
    sc.push({ name: 'Fuel money back', category: 'Transfer', amount: 25, type: 'add', date: at(2026, 3, 25), txId: 'tmar1', transfer: true });
  }] });

const wallets = WALLETS.map(w => ({ ...w }));
const settings = { showChart: true, currency: 'RM', sortOrder: 'newest', budgetLimit: null, wallets, collapsed: {}, activeTab: 'home', carryOver: true,
  cycleEnabled: true, monthStartDay: 1, theme: 'dark', recurring: [{ name: 'Netflix', type: 'bill', category: 'Subscription', amount: 54.9 }],
  dateOrderMigrated: true, schemaVersion: 3,
  categories: { priority: ['Bills', 'Subscription', 'Others'], secondChoice: ['Food / Drink', 'Transport', 'Others'] } };
const backup = {
  app: 'monthly-money-tracker', formatVersion: 2, exportedAt: '2026-03-28T04:00:00.000Z',
  data: mar, settings,
  archive: {
    '2026-1': { data: jan, wallets: wallets.map(w => ({ id: w.id, name: w.name })), currency: 'RM', closedAt: '2026-01-31T16:00:00.000Z' },
    '2026-2': { data: feb, wallets: wallets.map(w => ({ id: w.id, name: w.name })), currency: 'RM', closedAt: '2026-02-28T16:00:00.000Z' },
  },
  endlessArchive: [], priorityBackup: feb.priority,
};
const count = [jan, feb, mar].reduce((n, d) => n + d.priority.length + d.secondChoice.length + Object.values(d.walletData).reduce((a, w) => a + w.items.length, 0), 0);
fs.writeFileSync(path.join(__dirname, 'reconciliation-dataset.json'), JSON.stringify(backup, null, 2) + '\n');
console.log(`wrote reconciliation-dataset.json with ${count} transactions`);
