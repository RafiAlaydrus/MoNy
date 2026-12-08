/* Savings goals: money moved into a goal leaves Available without counting as
   spending, the books still add up (income = spent + wallets + goals +
   available), goal money survives a rollover even with carry-forward off,
   deleting a goal hands its money back, and backups carry goals. */
const { chromium } = require('playwright');
const money = require('../money.js');
const { serve, reporter, openApp, KEY, baseSettings, baseMonth, ymd, today } = require('./lib');

(async () => {
  const { server, base } = await serve(); const b = await chromium.launch(); const { check, done } = reporter();

  // ---- pure maths, no browser ----
  await check('maths: money into a goal leaves main, is not spending, and the books balance', async () => {
    const d = baseMonth({ goalMoves: [{ goalId: 'g1', goalName: 'Trip', type: 'in', amount: 400.1, date: today.toISOString() }, { goalId: 'g1', goalName: 'Trip', type: 'out', amount: 0.1, date: today.toISOString() }] });
    const t = money.monthTotalsOf(d, []);
    const ok = t.inGoals === 400 && t.spent === 818.5 && t.mainRemaining === 1781.5 && t.totalIncome === 3000 && money.reconciles(d, []);
    return ok ? `inGoals ${t.inGoals}, spent ${t.spent}, main ${t.mainRemaining}` : 'FAILED: ' + JSON.stringify(t);
  });
  await check('maths: taking out more than went in this month adds to main and still balances', async () => {
    const d = baseMonth({ income: null, priority: [], secondChoice: [], goalMoves: [{ goalId: 'g1', goalName: 'Trip', type: 'out', amount: 250, date: today.toISOString() }] });
    const t = money.monthTotalsOf(d, []);
    return t.mainRemaining === 250 && t.inGoals === -250 && money.reconciles(d, []) && !money.monthIsUnset(d) ? 'main 250, goals -250' : 'FAILED: ' + JSON.stringify(t);
  });
  await check('maths: a month with no goal entries is exactly as before', async () => {
    const d = baseMonth(); const t = money.monthTotalsOf(d, []);
    return t.inGoals === 0 && t.mainRemaining === 2181.5 && money.reconciles(d, []) ? 'unchanged' : 'FAILED: ' + JSON.stringify(t);
  });

  // ---- in the app ----
  const by = ymd(new Date(today.getFullYear(), today.getMonth() + 5, 15));
  const { ctx, p, errs } = await openApp(b, base, { seed: { [KEY.data]: baseMonth(), [KEY.settings]: baseSettings({ schemaVersion: 2 }) } });
  const stored = () => p.evaluate(k => ({ d: JSON.parse(localStorage.getItem(k.data)), s: JSON.parse(localStorage.getItem(k.settings)) }), KEY);
  const avail = () => p.evaluate(() => mainRemainingOf(data, allWallets()));
  const books = () => p.evaluate(() => reconciles(data, allWallets()));

  await check('Home shows the Goals card with a way to start one', async () => {
    const shown = await p.isVisible('#goals-section'); const empty = await p.isVisible('#goals-list .empty-action');
    return shown && empty ? 'shown, empty state' : `FAILED: shown ${shown}, empty ${empty}`;
  });
  await check('existing data is untouched by opening the new version (only the format number changes)', async () => {
    const { d, s } = await stored(); const before = baseMonth();
    return JSON.stringify(d) === JSON.stringify(before) && s.goals === undefined && s.schemaVersion === 3 ? 'same month record, no goals added, version 3' : 'FAILED: ' + JSON.stringify({ d, s }).slice(0, 300);
  });
  await check('create a goal with a target date: the row shows the monthly hint', async () => {
    await p.click('#add-goal-btn'); await p.fill('#goal-name', 'Japan trip'); await p.fill('#goal-target', '1000'); await p.fill('#goal-by', by);
    await p.click('#confirm-goal'); await p.waitForTimeout(300);
    const row = await p.textContent('.goal-row'); const { s } = await stored();
    return /Japan trip/.test(row) && /a month to reach it by/.test(row) && s.goals.length === 1 && s.goals[0].saved === 0 && s.goals[0].by === by ? row.replace(/\s+/g, ' ').trim() : 'FAILED: ' + row;
  });
  await check('a second goal with the same name is refused', async () => {
    // let the previous Create finish closing the sheet before opening it again (slow CI runners)
    await p.waitForFunction(() => document.getElementById('goal-modal').classList.contains('hidden'));
    await p.click('#add-goal-btn'); await p.waitForFunction(() => !document.getElementById('goal-modal').classList.contains('hidden') && document.getElementById('goal-name').value === '');
    await p.fill('#goal-name', 'japan TRIP'); await p.fill('#goal-target', '50'); await p.click('#confirm-goal');
    await p.waitForFunction(() => document.getElementById('goal-modal-error').textContent.trim() !== '', null, { timeout: 3000 }).catch(() => {});
    const err = await p.textContent('#goal-modal-error'); await p.click('#cancel-goal'); await p.waitForTimeout(200);
    if (/already have/.test(err) && (await stored()).s.goals.length === 1) return err;
    const dbg = await p.evaluate(() => ({ name: document.getElementById('goal-name').value, target: document.getElementById('goal-target').value, goals: goalsList().map(g => g.name), open: !document.getElementById('goal-modal').classList.contains('hidden') }));
    return 'FAILED: ' + err + ' ' + JSON.stringify(dbg);
  });
  await check('Add money 400: Available drops 400, Spent does not move, books balance', async () => {
    const a0 = await avail(); const spent0 = await p.textContent('#summary-spent');
    await p.click('.goal-row'); await p.waitForTimeout(250); await p.fill('#goal-amount', '400'); await p.click('#goal-add-money'); await p.waitForTimeout(400);
    const a1 = await avail(); const spent1 = await p.textContent('#summary-spent'); const { d, s } = await stored();
    const ok = a0 - a1 === 400 && spent0 === spent1 && s.goals[0].saved === 400 && d.goalMoves.length === 1 && d.goalMoves[0].type === 'in' && await books();
    return ok ? `available ${a0} -> ${a1}, spent ${spent1}` : 'FAILED: ' + JSON.stringify({ a0, a1, spent0, spent1, s: s.goals, m: d.goalMoves });
  });
  await check('adding more than Available is refused with the amount available', async () => {
    await p.fill('#goal-amount', '99999'); await p.click('#goal-add-money'); await p.waitForTimeout(200);
    const err = await p.textContent('#goal-sheet-error'); const { s } = await stored();
    return /Only RM 1,781.50 is available/.test(err) && s.goals[0].saved === 400 ? err : 'FAILED: ' + err;
  });
  await check('Take out 100: back in Available, books balance', async () => {
    const a0 = await avail(); await p.fill('#goal-amount', '100'); await p.click('#goal-take-out'); await p.waitForTimeout(400);
    const a1 = await avail(); const { s } = await stored();
    return a1 - a0 === 100 && s.goals[0].saved === 300 && await books() ? `available ${a0} -> ${a1}, goal 300` : 'FAILED: ' + JSON.stringify({ a0, a1, g: s.goals });
  });
  await check('taking out more than the goal holds is refused', async () => {
    await p.fill('#goal-amount', '301'); await p.click('#goal-take-out'); await p.waitForTimeout(200);
    const err = await p.textContent('#goal-sheet-error'); return /holds RM 300.00/.test(err) ? err : 'FAILED: ' + err;
  });
  await check('reaching the target shows the celebration', async () => {
    await p.fill('#goal-amount', '700'); await p.click('#goal-add-money'); await p.waitForSelector('#goal-done:not(.hidden)', { timeout: 5000 }).catch(() => {}); await p.waitForTimeout(300);
    const shown = await p.isVisible('#goal-done'); const text = await p.textContent('#goal-done-text'); const { s } = await stored();
    await p.click('#goal-done-ok'); await p.waitForTimeout(250);
    return shown && /RM 1,000.00 for Japan trip/.test(text) && s.goals[0].reachedAt ? text : 'FAILED: ' + JSON.stringify({ shown, text });
  });
  await check('Recent Activity lists the goal entries', async () => {
    const t = await p.textContent('#recent-activity'); return /Saved to Japan trip/.test(t) && /Taken from Japan trip/.test(t) ? 'listed' : 'FAILED: ' + t.slice(0, 200);
  });
  await check('everything is still there after a reload', async () => {
    await p.reload(); await p.waitForTimeout(1000);
    const row = await p.textContent('.goal-row'); return /RM 1,000.00 of RM 1,000.00/.test(row) && await books() && /saved in goals/.test(await p.textContent('#goals-month')) ? row.replace(/\s+/g, ' ').trim() : 'FAILED: ' + row;
  });
  await check('Settings switch off: the Goals card hides, the goal and its money stay exactly as they were', async () => {
    const before = await stored(); const a0 = await avail();
    await p.click('#settings-toggle'); await p.waitForTimeout(300);
    await p.locator('#goals-toggle').evaluate(el => el.click()); await p.waitForTimeout(300);
    const note = await p.textContent('#goals-toggle-note'); await p.click('#close-settings'); await p.waitForTimeout(300);
    const hidden = !(await p.isVisible('#goals-section')); await p.reload(); await p.waitForTimeout(1000);
    const stillHidden = !(await p.isVisible('#goals-section')); const after = await stored(); const a1 = await avail();
    const same = JSON.stringify(after.s.goals) === JSON.stringify(before.s.goals) && JSON.stringify(after.d) === JSON.stringify(before.d) && after.s.goalsEnabled === false;
    return hidden && stillHidden && same && a0 === a1 && /RM 1,000.00 in them are kept/.test(note) ? note : 'FAILED: ' + JSON.stringify({ hidden, stillHidden, same, a0, a1, note });
  });
  await check('...and switching it back on shows the goal again', async () => {
    await p.click('#settings-toggle'); await p.waitForTimeout(300);
    await p.locator('#goals-toggle').evaluate(el => el.click()); await p.waitForTimeout(300); await p.click('#close-settings'); await p.waitForTimeout(300);
    const row = await p.textContent('.goal-row').catch(() => ''); const { s } = await stored();
    return /Japan trip/.test(row) && s.goalsEnabled === undefined ? 'shown again' : 'FAILED: ' + JSON.stringify({ row, en: s.goalsEnabled });
  });
  await check('Delete a goal that holds money: the money goes back to Available', async () => {
    const a0 = await avail(); await p.click('.goal-row'); await p.waitForTimeout(250); await p.click('#goal-delete'); await p.waitForTimeout(250);
    const msg = await p.textContent('#app-dialog'); await p.click('#app-dialog-confirm').catch(async () => { await p.locator('#app-dialog button').last().click(); }); await p.waitForTimeout(400);
    const a1 = await avail(); const { s, d } = await stored();
    return /goes back to Available/.test(msg) && a1 - a0 === 1000 && s.goals.length === 0 && d.goalMoves.at(-1).type === 'out' && await books() ? `available ${a0} -> ${a1}` : 'FAILED: ' + JSON.stringify({ msg, a0, a1, g: s.goals });
  });
  await check('no page errors', async () => errs.length ? 'FAILED: ' + errs[0] : 'none');
  await ctx.close();

  // ---- rollover with carry-forward OFF: goal money must survive ----
  await check('a cycle ends with carry-forward off: the goal keeps its money, last month is filed and balances', async () => {
    const prevStart = ymd(new Date(today.getFullYear(), today.getMonth() - 1, 1)), start = ymd(new Date(today.getFullYear(), today.getMonth(), 1));
    const old = baseMonth({ month: `${new Date(prevStart).getFullYear()}-${Number(prevStart.slice(5, 7))}`, cycleStart: prevStart, cycleNext: start,
      goalMoves: [{ goalId: 'g9', goalName: 'Car', type: 'in', amount: 500, date: new Date(prevStart + 'T12:00:00').toISOString() }] });
    const goals = [{ id: 'g9', name: 'Car', target: 5000, by: null, saved: 500, createdAt: new Date().toISOString() }];
    const r = await openApp(b, base, { seed: { [KEY.data]: old, [KEY.settings]: baseSettings({ schemaVersion: 3, carryOver: false, goals }) } });
    await r.p.waitForTimeout(600);
    const out = await r.p.evaluate(k => {
      const d = JSON.parse(localStorage.getItem(k.data)), s = JSON.parse(localStorage.getItem(k.settings)), a = JSON.parse(localStorage.getItem(k.archive) || '{}');
      const filed = Object.values(a)[0]; return { cycle: d.cycleStart, moves: d.goalMoves, saved: s.goals[0].saved, filed: !!filed, ok: filed ? reconciles(filed.data || filed, filed.wallets || []) : false, row: document.querySelector('.goal-row')?.textContent };
    }, KEY);
    await r.ctx.close();
    return out.cycle === start && !out.moves && out.saved === 500 && out.filed && out.ok && /RM 500.00 of RM 5,000.00/.test(out.row) && !r.errs.length ? 'goal still RM 500, archive balances' : 'FAILED: ' + JSON.stringify({ ...out, errs: r.errs });
  });

  // ---- backups ----
  await check('backup check: goals are accepted, malformed goals are refused', async () => {
    const r = await openApp(b, base, { seed: { [KEY.data]: baseMonth(), [KEY.settings]: baseSettings() } });
    const res = await r.p.evaluate(() => {
      const d = JSON.parse(localStorage.getItem('monthly-money-tracker')); const s = JSON.parse(localStorage.getItem('monthly-money-tracker-settings'));
      const good = { ...s, goals: [{ id: 'g1', name: 'Trip', target: 100, saved: 40, by: null }] };
      const dm = { ...d, goalMoves: [{ goalId: 'g1', goalName: 'Trip', type: 'in', amount: 40, date: new Date().toISOString() }] };
      return {
        ok: validateImport({ app: 'monthly-money-tracker', data: dm, settings: good, archive: {} }),
        badGoal: validateImport({ app: 'monthly-money-tracker', data: dm, settings: { ...s, goals: [{ id: 'g1', name: 'Trip', target: -1, saved: 0 }] }, archive: {} }),
        badMove: validateImport({ app: 'monthly-money-tracker', data: { ...d, goalMoves: [{ type: 'sideways', amount: 1 }] }, settings: good, archive: {} }),
        newer: validateImport({ app: 'monthly-money-tracker', data: d, settings: { ...s, schemaVersion: 4 }, archive: {} })
      };
    });
    await r.ctx.close();
    return res.ok === null && /goals are malformed/.test(res.badGoal) && /goal entries are malformed/.test(res.badMove) && /newer version/.test(res.newer) ? 'accepted / refused as expected' : 'FAILED: ' + JSON.stringify(res);
  });

  const f = done(); await b.close(); server.close(); process.exit(f ? 1 : 0);
})();
