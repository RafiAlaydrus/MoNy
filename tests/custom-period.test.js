/* CUSTOM PERIOD: the third tracking mode. The user picks a last day; when the
   period ends it is saved to History and what happens next is their choice
   (same length again / monthly / endless / ask me). Recurring entries are added
   once for every month inside the period.

   Every check runs on a fixed fake clock, and every transition checks that no
   money appears or disappears: what the old record closed with is exactly what
   the new one opens with, and the books check finds nothing. */
const { chromium } = require('playwright');
const fs = require('fs');
const { serve, reporter, KEY, TMP } = require('./lib');

const at = s => new Date(s + 'T10:00:00');
const settingsSeed = (extra = {}) => ({ showChart: true, currency: 'RM', sortOrder: 'newest', budgetLimit: null, wallets: [{ id: 'w1', name: 'Groceries' }], collapsed: {}, activeTab: 'home', carryOver: true, cycleEnabled: true, monthStartDay: 1, theme: 'dark', dateOrderMigrated: true, schemaVersion: 1,
  recurring: [{ name: 'Netflix', type: 'bill', category: 'Subscription', amount: 55, dueDay: 5 }, { name: 'Gym', type: 'expense', category: 'Others', amount: 20 }],
  categories: { priority: ['Bills', 'Subscription', 'Others'], secondChoice: ['Food / Drink', 'Transport', 'Others'] }, ...extra });
const monthSeed = (extra = {}) => ({ month: '2026-11', cycleStart: '2026-11-01', cycleNext: '2026-12-01', endless: false, income: 3000, carryOver: 0, signedCarry: false, carryIn: { main: 0, wallets: {} },
  priority: [{ name: 'Rent', category: 'Bills', amount: 800, paid: true, date: '2026-11-01T04:00:00.000Z' }, { name: 'Net', category: 'Subscription', amount: 50, paid: false, date: '2026-11-01T04:00:00.000Z' }],
  priorityLocked: false, walletData: { w1: { budget: 200, items: [{ name: 'Tesco', amount: 30, type: 'take', date: '2026-11-03T04:00:00.000Z' }] } },
  secondChoice: [{ name: 'Lunch', category: 'Food / Drink', amount: 18.5, type: 'take', date: '2026-11-02T04:00:00.000Z' }], ...extra });

(async () => {
  const { server, base } = await serve(); const b = await chromium.launch(); const { check, done } = reporter();

  async function open(day, seed) {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', acceptDownloads: true });
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => d.accept());
    await p.clock.setFixedTime(at(day));
    await p.addInitScript(([s]) => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('monthly-money-tracker-onboarding', JSON.stringify({ version: 1, status: 'skipped' })); for (const [k, v] of Object.entries(s)) localStorage.setItem(k, JSON.stringify(v)); } }, [seed]);
    await p.goto(base); await p.waitForTimeout(900);
    await p.evaluate(() => document.getElementById('updated-banner')?.classList.add('hidden'));
    return { ctx, p, errs };
  }
  const seedOf = (data = monthSeed(), settings = settingsSeed(), extra = {}) => ({ [KEY.data]: data, [KEY.settings]: settings, ...extra });
  // Everything the checks look at, read from storage and the screen.
  const state = p => p.evaluate(() => {
    const read = k => JSON.parse(localStorage.getItem(k) || 'null');
    const data = read('monthly-money-tracker'), settings = read('monthly-money-tracker-settings');
    const archive = read('monthly-money-tracker-archive') || {}, endless = read('monthly-money-tracker-endless-archive') || [];
    const total = closingBalanceOf(data, settings.wallets).total;
    return { data, settings, archive, endless, total, label: document.getElementById('current-month').textContent,
      mode: document.getElementById('tracking-mode-select').value, prompt: !document.getElementById('period-prompt').classList.contains('hidden'),
      daily: !document.getElementById('daily-line').classList.contains('hidden'),
      notes: bookNotes({ data, settings, archive, endlessArchive: endless }) };
  });
  // Moves the clock on and brings the app back to the foreground.
  const goTo = async (p, day) => { await p.clock.setFixedTime(at(day)); await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await p.waitForTimeout(600); };
  async function startPeriod(p, { choice = 'today', end, after = 'repeat' }) {
    await p.click('#settings-toggle'); await p.waitForTimeout(250);
    await p.selectOption('#tracking-mode-select', 'custom'); await p.waitForTimeout(350);
    await p.check(`input[name="period-start"][value="${choice}"]`);
    await p.fill('#period-end', end); await p.selectOption('#period-after', after);
    await p.click('#confirm-period'); await p.waitForTimeout(500);
    const err = await p.evaluate(() => { const e = document.getElementById('period-error'); return e.classList.contains('hidden') ? '' : e.textContent; });
    if (!err) { await p.click('#close-settings'); await p.waitForTimeout(250); }
    return err;
  }
  const count = (list, name) => list.filter(x => x.name === name).length;

  await check('monthly -> custom period starting today: this month is saved to History, the balance carries over exactly', async () => {
    const { ctx, p, errs } = await open('2026-11-29', seedOf());
    const before = await state(p);
    const err = await startPeriod(p, { choice: 'today', end: '2027-01-31', after: 'repeat' });
    const s = await state(p); await ctx.close();
    const closed = s.archive['2026-11'];
    const ok = !err && closed && JSON.stringify(closed.data.secondChoice) === JSON.stringify(before.data.secondChoice) && JSON.stringify(closed.data.priority) === JSON.stringify(before.data.priority) &&
      closed.data.cycleNext === '2026-11-30' && s.data.cycleStart === '2026-11-29' && s.data.cycleNext === '2027-02-01' &&
      s.settings.customPeriod.end === '2027-01-31' && s.settings.customPeriod.afterEnd === 'repeat' && s.settings.schemaVersion === 3;
    const money = Math.abs(s.data.carryOver - before.total) < 1e-9;
    return !!ok && money && s.mode === 'custom' && count(s.data.priority, 'Netflix') === 1 && count(s.data.secondChoice, 'Gym') === 1 && s.data.recurringSlots === 1 && !s.notes.length && !errs.length
      ? `closed Nov with RM ${before.total}; period 29 Nov - 31 Jan opened with RM ${s.data.carryOver}; header "${s.label}"; recurring added once`
      : 'FAILED: ' + JSON.stringify({ err, closed: !!closed, cn: closed?.data.cycleNext, start: s.data.cycleStart, next: s.data.cycleNext, plan: s.settings.customPeriod, carry: s.data.carryOver, total: before.total, slots: s.data.recurringSlots, notes: s.notes, errs });
  });

  // One long-running session through a whole period and into the next.
  const run = await open('2026-11-29', seedOf());
  await startPeriod(run.p, { choice: 'today', end: '2027-01-31', after: 'repeat' });
  await check('recurring entries are added once for every month inside the period, when that month begins', async () => {
    const p = run.p;
    await goTo(p, '2026-12-28'); const s1 = await state(p);
    await goTo(p, '2026-12-29'); const s2 = await state(p);
    await goTo(p, '2027-01-29'); const s3 = await state(p);
    await goTo(p, '2027-01-31'); const s4 = await state(p);
    const nf = s => count(s.data.priority, 'Netflix'), gym = s => count(s.data.secondChoice, 'Gym');
    const dues = s4.data.priority.filter(x => x.name === 'Netflix').map(x => x.due).join(',');
    return nf(s1) === 1 && nf(s2) === 2 && nf(s3) === 3 && nf(s4) === 3 && gym(s4) === 3 && s4.data.recurringSlots === 3 && dues === '2026-12-05,2027-01-05,2027-02-05' && !s4.notes.length
      ? `29 Nov, 29 Dec, 29 Jan -> 3 times; Netflix due ${dues}` : 'FAILED: ' + JSON.stringify({ c: [nf(s1), nf(s2), nf(s3), nf(s4), gym(s4)], slots: s4.data.recurringSlots, dues, notes: s4.notes });
  });
  await check('the day after the last day: saved to History as a custom period, a new one of the same length starts, money carried exactly', async () => {
    const p = run.p; const before = await state(p);
    await goTo(p, '2027-02-01'); const s = await state(p);
    const saved = s.endless[s.endless.length - 1];
    return saved && saved.kind === 'period' && saved.startedAt === '2026-11-29' && saved.endedAt === '2027-01-31' && JSON.stringify(saved.data.secondChoice) === JSON.stringify(before.data.secondChoice) &&
      s.data.cycleStart === '2027-02-01' && s.data.cycleNext === '2027-04-06' && s.settings.customPeriod.end === '2027-04-05' &&
      Math.abs(s.data.carryOver - before.total) < 1e-9 && count(s.data.priority, 'Netflix') === 1 && s.data.recurringSlots === 1 && !s.notes.length && !run.errs.length
      ? `29 Nov - 31 Jan saved; next 1 Feb - 5 Apr (64 days) opened with RM ${s.data.carryOver}` : 'FAILED: ' + JSON.stringify({ saved: saved && [saved.kind, saved.startedAt, saved.endedAt], start: s.data.cycleStart, next: s.data.cycleNext, plan: s.settings.customPeriod, carry: s.data.carryOver, total: before.total, notes: s.notes, errs: run.errs });
  });
  await check('History lists it as "Custom period" and the trend chart counts it', async () => {
    const p = run.p; await p.click('#history-toggle'); await p.waitForTimeout(500);
    const r = await p.evaluate(() => ({ rows: [...document.querySelectorAll('#history-list .history-month')].map(e => e.textContent), count: document.getElementById('history-count').textContent, stats: document.getElementById('trend-stats').textContent.replace(/\s+/g, ' ') }));
    await p.click('#history-back'); await p.waitForTimeout(300);
    return r.rows.includes('Custom period') && r.rows.includes('November 2026') && /1 custom period/.test(r.count) && /29 Nov|Nov 29/.test(r.stats) ? `${r.rows.join(' | ')} · "${r.count}"` : 'FAILED: ' + JSON.stringify(r);
  });
  await check('changing the period: a new last day and "go back to monthly"; at the end a monthly cycle starts', async () => {
    const p = run.p;
    await p.click('#settings-toggle'); await p.waitForTimeout(250); await p.click('#edit-period-btn'); await p.waitForTimeout(350);
    await p.fill('#period-end', '2027-02-10'); await p.selectOption('#period-after', 'monthly'); await p.click('#confirm-period'); await p.waitForTimeout(400); await p.click('#close-settings');
    const mid = await state(p);
    await goTo(p, '2027-02-11'); const s = await state(p);
    return mid.data.cycleNext === '2027-02-11' && mid.settings.customPeriod.end === '2027-02-10' && !s.settings.customPeriod && s.mode === 'monthly' &&
      s.data.cycleStart === '2027-02-11' && s.data.cycleNext === '2027-03-01' && Math.abs(s.data.carryOver - mid.total) < 1e-9 && s.endless.filter(e => e.kind === 'period').length === 2 && !s.notes.length
      ? `period ended 10 Feb; monthly cycle 11 Feb - 28 Feb ("${s.label}")` : 'FAILED: ' + JSON.stringify({ mid: [mid.data.cycleNext, mid.settings.customPeriod], plan: s.settings.customPeriod, start: s.data.cycleStart, next: s.data.cycleNext, mode: s.mode, notes: s.notes });
  });
  await check('...and that monthly cycle rolls over normally on 1 Mar', async () => {
    const p = run.p; const before = await state(p); await goTo(p, '2027-03-01'); const s = await state(p);
    return s.archive['2027-2'] && s.data.cycleStart === '2027-03-01' && Math.abs(s.data.carryOver - before.total) < 1e-9 && !s.notes.length && !run.errs.length ? 'February archived, March opened' : 'FAILED: ' + JSON.stringify({ keys: Object.keys(s.archive), start: s.data.cycleStart, errs: run.errs });
  });
  await run.ctx.close();

  await check('keep the current start: nothing moves, only the last day is set; months already begun get no backdated entries', async () => {
    const { ctx, p, errs } = await open('2026-11-29', seedOf());
    const before = await state(p); const err = await startPeriod(p, { choice: 'keep', end: '2026-12-15', after: 'ask' });
    const s = await state(p); await ctx.close();
    const same = JSON.stringify({ ...before.data, cycleNext: 0 }) === JSON.stringify({ ...s.data, cycleNext: 0, recurringSlots: undefined });
    return !err && same && s.data.cycleStart === '2026-11-01' && s.data.cycleNext === '2026-12-16' && s.data.recurringSlots === 1 && !Object.keys(s.archive).length && s.label.includes('Dec 15') && !errs.length
      ? `same records; period 1 Nov - 15 Dec ("${s.label}")` : 'FAILED: ' + JSON.stringify({ err, same, start: s.data.cycleStart, next: s.data.cycleNext, slots: s.data.recurringSlots, label: s.label, errs });
  });

  await check('"ask me": after the end a new period starts with no end date, Home asks for dates, entries still count', async () => {
    const { ctx, p, errs } = await open('2026-11-29', seedOf());
    await startPeriod(p, { choice: 'keep', end: '2026-11-30', after: 'ask' });
    const before = await state(p);
    await p.clock.setFixedTime(at('2026-12-03')); await p.reload(); await p.waitForTimeout(1000);   // closed at start-up this time
    const s = await state(p);
    await p.click('.tab-btn[data-tab=spending]'); await p.fill('#sc-name', 'Taxi'); await p.locator('#sc-category + .category-picks .category-pick').nth(1).click(); await p.fill('#sc-amount', '12'); await p.click('#take-money'); await p.waitForTimeout(300); await p.click('.tab-btn[data-tab=home]');
    const added = await state(p);
    await p.click('#period-prompt-choose'); await p.waitForTimeout(350); await p.fill('#period-end', '2026-12-31'); await p.selectOption('#period-after', 'repeat'); await p.click('#confirm-period'); await p.waitForTimeout(400);
    const after = await state(p);
    await p.reload(); await p.waitForTimeout(900); const again = await state(p); await ctx.close();
    return s.data.cycleStart === '2026-12-01' && s.data.cycleNext === undefined && s.prompt && !s.daily && /no end date/.test(s.label) && Math.abs(s.data.carryOver - before.total) < 1e-9 &&
      count(added.data.secondChoice, 'Taxi') === 1 && after.data.cycleNext === '2027-01-01' && !after.prompt && after.settings.customPeriod.end === '2026-12-31' &&
      JSON.stringify(again.data) === JSON.stringify(after.data) && !errs.length && !after.notes.length
      ? `"${s.label}", prompt shown; dates chosen -> "${after.label}"` : 'FAILED: ' + JSON.stringify({ start: s.data.cycleStart, next: s.data.cycleNext, prompt: s.prompt, daily: s.daily, label: s.label, carry: [s.data.carryOver, before.total], taxi: count(added.data.secondChoice, 'Taxi'), after: [after.data.cycleNext, after.prompt], errs });
  });

  await check('"switch to endless" at the end: the period is saved, endless tracking starts with the balance', async () => {
    const { ctx, p, errs } = await open('2026-11-29', seedOf());
    await startPeriod(p, { choice: 'today', end: '2026-12-02', after: 'endless' });
    const before = await state(p); await goTo(p, '2026-12-03'); const s = await state(p); await ctx.close();
    return s.settings.cycleEnabled === false && s.data.endless === true && s.mode === 'endless' && !s.settings.customPeriod && s.settings.endlessStartedAt === '2026-12-03' &&
      s.endless.some(e => e.kind === 'period' && e.endedAt === '2026-12-02') && Math.abs(s.data.carryOver - before.total) < 1e-9 && !s.notes.length && !errs.length
      ? `endless from 3 Dec with RM ${s.data.carryOver}` : 'FAILED: ' + JSON.stringify({ ce: s.settings.cycleEnabled, endless: s.data.endless, mode: s.mode, plan: s.settings.customPeriod, carry: [s.data.carryOver, before.total], errs });
  });

  await check('"go back to monthly" when that month is already in History: no clash, it asks for dates instead and says why', async () => {
    const { ctx, p, errs } = await open('2026-11-10', seedOf(monthSeed({ month: '2026-11' })));
    await startPeriod(p, { choice: 'today', end: '2026-11-20', after: 'monthly' });   // November goes to History now
    await goTo(p, '2026-11-21'); const s = await state(p); const text = await p.textContent('#period-prompt-text'); await ctx.close();
    return s.prompt && s.data.cycleNext === undefined && s.settings.customPeriod && /already in History/.test(text) && Object.keys(s.archive).length === 1 && !s.notes.length && !errs.length
      ? 'fell back to "ask me": ' + text.slice(0, 70) + '...' : 'FAILED: ' + JSON.stringify({ prompt: s.prompt, next: s.data.cycleNext, plan: s.settings.customPeriod, text, errs });
  });

  await check('leaving a period part-way: to Monthly saves it so far and starts a month; to Endless keeps everything', async () => {
    const a = await open('2026-11-29', seedOf()); await startPeriod(a.p, { choice: 'today', end: '2027-01-31' });
    await a.p.click('.tab-btn[data-tab=spending]'); await a.p.fill('#sc-name', 'Cinema'); await a.p.locator('#sc-category + .category-picks .category-pick').nth(2).click(); await a.p.fill('#sc-amount', '15'); await a.p.click('#take-money'); await a.p.waitForTimeout(300);
    await goTo(a.p, '2026-12-10'); const before = await state(a.p);
    await a.p.click('#settings-toggle'); await a.p.selectOption('#tracking-mode-select', 'monthly'); await a.p.waitForTimeout(300); await a.p.click('#confirm-cycle-mode'); await a.p.waitForTimeout(500);
    const m = await state(a.p); await a.ctx.close();
    const b2 = await open('2026-11-29', seedOf()); await startPeriod(b2.p, { choice: 'keep', end: '2027-01-31' }); const pre = await state(b2.p);
    await b2.p.click('#settings-toggle'); await b2.p.selectOption('#tracking-mode-select', 'endless'); await b2.p.waitForTimeout(300); await b2.p.click('#confirm-cycle-mode'); await b2.p.waitForTimeout(500);
    const e = await state(b2.p); await b2.ctx.close();
    const savedM = m.endless.find(x => x.kind === 'period');
    return savedM && savedM.endedAt === '2026-12-10' && count(savedM.data.secondChoice, 'Cinema') === 1 && m.mode === 'monthly' && m.data.cycleStart === '2026-12-10' && m.data.cycleNext === '2027-01-01' && Math.abs(m.data.carryOver - before.total) < 1e-9 &&
      e.mode === 'endless' && JSON.stringify(e.data.secondChoice) === JSON.stringify(pre.data.secondChoice) && Math.abs(e.total - pre.total) < 1e-9 && !m.notes.length && !e.notes.length && !a.errs.length && !b2.errs.length
      ? 'monthly from 10 Dec with the balance; endless kept every record' : 'FAILED: ' + JSON.stringify({ saved: savedM && savedM.endedAt, m: [m.mode, m.data.cycleStart, m.data.cycleNext, m.data.carryOver, before.total], e: [e.mode, e.total, pre.total], errs: [...a.errs, ...b2.errs] });
  });

  await check('endless -> custom period, both ways of starting', async () => {
    const endlessSettings = settingsSeed({ cycleEnabled: false, endlessStartedAt: '2026-10-01' });
    const endlessData = monthSeed({ endless: true, cycleStart: '2026-10-01', cycleNext: '2026-11-01', month: '2026-10' });
    const a = await open('2026-11-29', seedOf(endlessData, endlessSettings)); const beforeA = await state(a.p);
    await startPeriod(a.p, { choice: 'keep', end: '2026-12-31' }); const sa = await state(a.p); await a.ctx.close();
    const c = await open('2026-11-29', seedOf(endlessData, endlessSettings)); const beforeC = await state(c.p);
    await startPeriod(c.p, { choice: 'today', end: '2026-12-31' }); const sc = await state(c.p); await c.ctx.close();
    return sa.mode === 'custom' && sa.data.cycleStart === '2026-10-01' && sa.data.endless === false && JSON.stringify(sa.data.secondChoice) === JSON.stringify(beforeA.data.secondChoice) && !sa.settings.endlessStartedAt &&
      sc.mode === 'custom' && sc.data.cycleStart === '2026-11-29' && sc.endless.length === 1 && !sc.endless[0].kind && Math.abs(sc.data.carryOver - beforeC.total) < 1e-9 && !sa.notes.length && !sc.notes.length && !a.errs.length && !c.errs.length
      ? 'kept from 1 Oct / endless ledger saved and a period started today' : 'FAILED: ' + JSON.stringify({ a: [sa.mode, sa.data.cycleStart, sa.data.endless], c: [sc.mode, sc.data.cycleStart, sc.endless.length, sc.data.carryOver, beforeC.total], errs: [...a.errs, ...c.errs] });
  });

  await check('the sheet refuses a last day before today, and a month already in History', async () => {
    const { ctx, p } = await open('2026-11-29', seedOf(monthSeed(), settingsSeed(), { [KEY.archive]: { '2026-11': { data: monthSeed(), wallets: [], currency: 'RM', closedAt: '2026-11-02T00:00:00.000Z' } } }));
    const e1 = await startPeriod(p, { choice: 'keep', end: '2026-11-20' });
    await p.click('#cancel-period'); await p.waitForTimeout(300); await p.click('#close-settings'); await p.waitForTimeout(250);
    const e2 = await startPeriod(p, { choice: 'today', end: '2026-12-31' });
    const s = await state(p); await ctx.close();
    return /before today/.test(e1) && /already in History/.test(e2) && s.mode === 'monthly' && s.data.cycleNext === '2026-12-01' ? `"${e1}" / "${e2.slice(0, 50)}..."` : 'FAILED: ' + JSON.stringify({ e1, e2, mode: s.mode });
  });

  await check('backup round-trip keeps the custom period; a file whose dates disagree is refused', async () => {
    const { ctx, p, errs } = await open('2026-11-29', seedOf());
    await startPeriod(p, { choice: 'today', end: '2027-01-31', after: 'ask' });
    await p.click('#settings-toggle'); const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#export-data-btn')]); const f = TMP + 'custom-period-export.json'; await dl.saveAs(f); await p.click('#close-settings');
    const exp = JSON.parse(fs.readFileSync(f, 'utf8')); const before = await state(p);
    const tryImport = async (obj, name) => { fs.writeFileSync(TMP + name, JSON.stringify(obj)); await p.click('#settings-toggle'); await p.setInputFiles('#import-file', TMP + name); await p.waitForTimeout(500); return { err: await p.evaluate(() => document.getElementById('import-error').textContent.trim()), disabled: await p.isDisabled('#confirm-import') }; };
    const bad = JSON.parse(JSON.stringify(exp)); bad.settings.customPeriod.end = '2027-03-01';
    const r1 = await tryImport(bad, 'cp-bad.json'); await p.click('#cancel-import'); await p.waitForTimeout(300); await p.click('#close-settings'); await p.waitForTimeout(250);
    const r2 = await tryImport(exp, 'cp-good.json'); await p.click('#confirm-import'); await p.waitForTimeout(1500);
    const s = await state(p); await ctx.close();
    // Same content; the export writes each entry's fields in its own order.
    const canon = v => JSON.stringify(v, (k, x) => x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [c]) => a.localeCompare(c))) : x);
    return exp.settings.customPeriod.end === '2027-01-31' && r1.disabled && /doesn't match/.test(r1.err) && !r2.disabled && canon(s.data) === canon(before.data) && JSON.stringify(s.settings.customPeriod) === JSON.stringify(before.settings.customPeriod) && !errs.length
      ? `exported, mismatch refused ("${r1.err}"), re-imported identical` : 'FAILED: ' + JSON.stringify({ plan: exp.settings.customPeriod, r1, r2, same: canon(s.data) === canon(before.data), errs });
  });

  await check('a period that ended while the app was closed for months: one record saved, no invented periods', async () => {
    const { ctx, p, errs } = await open('2026-11-29', seedOf());
    await startPeriod(p, { choice: 'today', end: '2026-12-08', after: 'repeat' });   // 10 days
    await p.clock.setFixedTime(at('2027-03-15')); await p.reload(); await p.waitForTimeout(1000);
    const s = await state(p); await ctx.close();
    // 10-day periods from 9 Dec: 19 Dec, 29 Dec, 8 Jan, 18 Jan, 28 Jan, 7 Feb, 17 Feb, 27 Feb, 9 Mar - the one containing 15 Mar
    return s.endless.filter(e => e.kind === 'period').length === 1 && s.data.cycleStart === '2027-03-09' && s.data.cycleNext === '2027-03-19' && count(s.data.priority, 'Netflix') === 1 && !s.notes.length && !errs.length
      ? `one period saved; now ${s.data.cycleStart} - 17 Mar` : 'FAILED: ' + JSON.stringify({ n: s.endless.length, start: s.data.cycleStart, next: s.data.cycleNext, errs });
  });

  const f = done(); await b.close(); server.close(); process.exit(f ? 1 : 0);
})();
