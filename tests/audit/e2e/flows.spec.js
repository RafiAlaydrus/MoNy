/* Phase 8 — end-to-end user flows. Run on desktop Chromium, iPhone 14
   (Chromium) and iPhone 14 (WebKit, when installed). Clock fixed at
   10 March 2026, 10:00 in Kuala Lumpur. */
const path = require('path');
const { test, expect, KEY, settings, month, openApp, tab, pickCategory, setIncome, expense, moneyIn, openSettings, closeSettings,
  walletSection, figures, notice, stored, exportBackup, importBackup, RESULTS } = require('./support');

const T0 = new Date('2026-03-10T10:00:00+08:00');

test.describe('Phase 8 flows', () => {
  test('1. first launch with empty data: onboarding, empty states, no errors', async ({ page, consoleLog }) => {
    await openApp(page, { time: T0, onboarding: true });
    await expect(page.locator('#onboarding-skip')).toBeVisible();
    await page.locator('#onboarding-skip').click(); await page.waitForTimeout(400);
    await expect(page.locator('#setup-month')).toBeVisible();
    await tab(page, 'spending');
    await expect(page.locator('#sc-table')).toContainText('No spending activity yet');
    await tab(page, 'bills');
    const f = await figures(page);
    expect([f.income, f.spent, f.available]).toEqual([null, 0, 0]);
    void consoleLog;
  });

  test('2+3. add an expense and money in: list and totals update', async ({ page, consoleLog }) => {
    await openApp(page, { time: T0, seed: { [KEY.settings]: settings() } });
    await setIncome(page, '3000');
    await expense(page, 'Lunch', 'Food / Drink', '18.50');
    await expect(page.locator('#sc-table')).toContainText('Lunch');
    await expect(page.locator('#sc-table')).toContainText('18.50');
    let f = await figures(page);
    expect([f.income, f.spent, f.available]).toEqual([3000, 18.5, 2981.5]);
    await moneyIn(page, 'Freelance', 'Others', '250.25', true);
    f = await figures(page);
    expect([f.income, f.spent, f.available]).toEqual([3250.25, 18.5, 3231.75]);
    await tab(page, 'home');
    expect(f.screen.available).toBe('RM 3,231.75');
    expect(f.screen.income).toContain('3,250.25');
    expect(f.screen.spent).toBe('RM 18.50');
    void consoleLog;
  });

  test('4. edit a transaction: list and totals update; Cancel changes nothing', async ({ page, consoleLog }) => {
    await openApp(page, { time: T0, seed: { [KEY.settings]: settings(), [KEY.data]: month(2026, 3, { income: 1000, secondChoice: [
      { name: 'Taxi', category: 'Transport', amount: 20, type: 'take', date: '2026-03-09T02:00:00.000Z' }] }) } });
    await tab(page, 'spending');
    // cancel path
    await page.locator('#sc-table tr', { hasText: 'Taxi' }).click();
    await page.fill('#sc-amount', '999');
    await page.locator('#cancel-sc-edit').click(); await page.waitForTimeout(300);
    let f = await figures(page);
    expect([f.spent, f.available]).toEqual([20, 980]);
    // save path
    await page.locator('#sc-table tr', { hasText: 'Taxi' }).click();
    await page.fill('#sc-amount', '35.40');
    await page.locator('#add-money').click(); await page.waitForTimeout(400);
    f = await figures(page);
    expect([f.spent, f.available, f.rows]).toEqual([35.4, 964.6, 1]);
    await expect(page.locator('#sc-table')).toContainText('35.40');
    void consoleLog;
  });

  test('5. delete a transaction, then undo', async ({ page, consoleLog }) => {
    await openApp(page, { time: T0, seed: { [KEY.settings]: settings(), [KEY.data]: month(2026, 3, { income: 1000, secondChoice: [
      { name: 'Taxi', category: 'Transport', amount: 20, type: 'take', date: '2026-03-09T02:00:00.000Z' },
      { name: 'Coffee', category: 'Food / Drink', amount: 9.9, type: 'take', date: '2026-03-09T03:00:00.000Z' }] }) } });
    await tab(page, 'spending');
    await page.locator('#sc-table tr', { hasText: 'Coffee' }).click();
    await page.locator('#second-choice-form [data-edit=delete]').click(); await page.waitForTimeout(400);
    let f = await figures(page);
    expect([f.spent, f.available, f.rows]).toEqual([20, 980, 1]);
    expect((await stored(page)).secondChoice.map(i => i.name)).toEqual(['Taxi']);
    await page.locator('#undo-btn').click(); await page.waitForTimeout(400);
    f = await figures(page);
    expect([f.spent, f.available, f.rows]).toEqual([29.9, 970.1, 2]);
    expect((await stored(page)).secondChoice.length).toBe(2);
    void consoleLog;
  });

  test('6. create, rename, delete a category', async ({ page, consoleLog }) => {
    await openApp(page, { time: T0, seed: { [KEY.settings]: settings(), [KEY.data]: month(2026, 3, { income: 500 }) } });
    await openSettings(page);
    await page.locator('#open-category-panel-btn').click(); await page.waitForTimeout(300);
    await page.locator('#add-cat-secondChoice-btn').click();
    await page.fill('#add-category-name', 'Gym'); await page.locator('#confirm-add-category').click(); await page.waitForTimeout(300);
    expect((await stored(page, KEY.settings)).categories.secondChoice).toContain('Gym');
    await page.locator('#close-category-panel').click(); await closeSettings(page);
    await expense(page, 'Membership', 'Gym', '120');
    // rename
    await openSettings(page); await page.locator('#open-category-panel-btn').click(); await page.waitForTimeout(300);
    const input = page.locator('#cat-secondChoice-list input[aria-label="Rename Gym"]');
    await input.fill('Fitness'); await input.press('Enter'); await page.waitForTimeout(300);
    let st = await stored(page);
    expect(st.secondChoice[0].category).toBe('Fitness');
    // delete: the entry keeps its name and still counts
    await page.locator('#cat-secondChoice-list button[aria-label="Remove Fitness"]').click(); await page.waitForTimeout(200);
    await page.locator('#confirm-delete-category').click(); await page.waitForTimeout(300);
    expect((await stored(page, KEY.settings)).categories.secondChoice).not.toContain('Fitness');
    const f = await figures(page);
    expect(f.categories).toEqual({ Fitness: 120 });
    expect(f.spent).toBe(120);
    void consoleLog;
  });

  test('7. transfer between wallets and back to main: net worth unchanged', async ({ page, consoleLog }) => {
    await openApp(page, { time: T0, seed: {
      [KEY.settings]: settings({ wallets: [{ id: 'food', name: 'Food' }, { id: 'fun', name: 'Fun' }] }),
      [KEY.data]: month(2026, 3, { income: 3000, walletData: { food: { budget: 500, items: [] }, fun: { budget: 300, items: [] } } }) } });
    const before = await figures(page);
    const s = walletSection(page, 'Food');
    await tab(page, 'wallets');
    await s.locator('[data-role=item-name]').fill('Move'); await s.locator('[data-role=item-amount]').fill('150');
    await s.locator('[data-role=transfer-btn]').click(); await page.waitForTimeout(300);
    await page.locator('#transfer-destinations button', { hasText: 'Fun' }).click(); await page.waitForTimeout(400);
    let f = await figures(page);
    expect([f.wallets.Food, f.wallets.Fun, f.inWallets, f.available, f.spent, f.income]).toEqual([350, 450, 800, 2200, 0, 3000]);
    await s.locator('[data-role=item-name]').fill('Back'); await s.locator('[data-role=item-amount]').fill('100');
    await s.locator('[data-role=transfer-btn]').click(); await page.waitForTimeout(300);
    await page.locator('#transfer-destinations button', { hasText: 'Main balance' }).click(); await page.waitForTimeout(400);
    f = await figures(page);
    expect([f.wallets.Food, f.available, f.income, f.spent]).toEqual([250, 2300, 3000, 0]);
    expect(f.available + f.inWallets).toBe(before.available + before.inWallets);
    void consoleLog;
  });

  test('8. filter by category, search and date: correct results', async ({ page, consoleLog }) => {
    await openApp(page, { time: T0, seed: { [KEY.settings]: settings(), [KEY.data]: month(2026, 3, { income: 1000, secondChoice: [
      { name: 'Taxi home', category: 'Transport', amount: 20, type: 'take', date: '2026-03-02T02:00:00.000Z' },
      { name: 'Bus', category: 'Transport', amount: 2.5, type: 'take', date: '2026-03-08T02:00:00.000Z' },
      { name: 'Nasi lemak', category: 'Food / Drink', amount: 8.9, type: 'take', date: '2026-03-08T03:00:00.000Z' }] }) } });
    await page.locator('#activity-toggle').click(); await page.waitForTimeout(300);
    await page.selectOption('#activity-category', 'Transport'); await page.waitForTimeout(200);
    await expect(page.locator('#activity-summary')).toHaveText('2 results from 3 records');
    await page.selectOption('#activity-category', 'all');
    await page.fill('#activity-query', 'nasi'); await page.waitForTimeout(200);
    await expect(page.locator('#activity-summary')).toHaveText('1 result from 3 records');
    await page.fill('#activity-query', '');
    await page.fill('#activity-from', '2026-03-05'); await page.fill('#activity-to', '2026-03-08'); await page.waitForTimeout(200);
    await expect(page.locator('#activity-summary')).toHaveText('2 results from 3 records');
    await page.fill('#activity-from', '2026-03-09'); await page.waitForTimeout(200);
    await expect(page.locator('#activity-summary')).toContainText('start date must be on or before');
    void consoleLog;
  });

  test('9. budget limit: spending below it shows the warning; overspending shows "Overspent"', async ({ page, consoleLog }) => {
    await openApp(page, { time: T0, seed: { [KEY.settings]: settings({ budgetLimit: 200 }), [KEY.data]: month(2026, 3, { income: 1000 }) } });
    await expense(page, 'TV', 'Others', '850');
    let f = await figures(page);
    expect(f.screen.warning).toBe('Warning: Available is below RM 200.00');
    await expense(page, 'Sofa', 'Others', '300');
    // overspend prompt: record anyway
    const anyway = page.locator('#overspend-options button', { hasText: /anyway|Record/i }).first();
    if (await anyway.isVisible()) { await anyway.click(); await page.waitForTimeout(400); }
    f = await figures(page);
    expect([f.available, f.screen.warning]).toEqual([-150, 'Overspent by RM 150.00']);
    void consoleLog;
  });

  test('10. recurring expense: advancing the clock into the next month adds it once', async ({ page, consoleLog }) => {
    await openApp(page, { time: new Date('2026-03-31T23:58:00+08:00'), seed: {
      [KEY.settings]: settings({ recurring: [{ name: 'Netflix', type: 'expense', category: 'Others', amount: 54.9 }, { name: 'Rent', type: 'bill', category: 'Bills', amount: 1200, dueDay: 31 }] }),
      [KEY.data]: month(2026, 3, { income: 1000 }) } });
    expect((await stored(page)).secondChoice.length).toBe(0);
    await page.clock.runFor(5 * 60 * 1000); // past midnight into 1 April
    await page.locator('.tab-btn[data-tab=home]').click(); await page.waitForTimeout(800);
    const st = await stored(page);
    expect(st.month).toBe('2026-4');
    expect(st.secondChoice.map(i => [i.name, i.amount, i.type])).toEqual([['Netflix', 54.9, 'take']]);
    expect(st.priority.map(b => [b.name, b.due])).toEqual([['Rent', '2026-04-30']]);
    const archive = await stored(page, KEY.archive);
    expect(Object.keys(archive)).toEqual(['2026-3']);
    // a second clock jump inside April adds nothing more
    await page.clock.runFor(24 * 3600 * 1000); await page.locator('.tab-btn[data-tab=home]').click(); await page.waitForTimeout(500);
    expect((await stored(page)).secondChoice.length).toBe(1);
    void consoleLog;
  });

  test('11. export then import into a fresh browser: identical totals', async ({ page, browser, consoleLog }, testInfo) => {
    await openApp(page, { time: T0, seed: {
      [KEY.settings]: settings({ wallets: [{ id: 'food', name: 'Food' }] }),
      [KEY.data]: month(2026, 3, { income: 2500.75, priority: [{ name: 'Rent', category: 'Bills', amount: 900, paid: true, date: '2026-03-01T04:00:00.000Z' }],
        walletData: { food: { budget: 300, items: [{ name: 'Veg', amount: 45.6, type: 'take', date: '2026-03-03T04:00:00.000Z' }] } },
        secondChoice: [{ name: 'Gift <b>ü</b> 🎁', category: 'Others', amount: 0.01, type: 'take', date: '2026-03-05T04:00:00.000Z' }] }) } });
    const before = await figures(page);
    const file = path.join(RESULTS, `export-${testInfo.project.name}.json`);
    const exported = await exportBackup(page, file);
    expect(exported.data.secondChoice[0].name).toBe('Gift <b>ü</b> 🎁');
    const ctx2 = await browser.newContext({ ...testInfo.project.use, serviceWorkers: 'block' });
    const p2 = await ctx2.newPage();
    await openApp(p2, { time: T0 });
    const preview = await importBackup(p2, file);
    expect(preview.err).toBe('');
    const after = await figures(p2);
    expect({ ...after, screen: undefined }).toEqual({ ...before, screen: undefined });
    await ctx2.close();
    void consoleLog;
  });

  test('12. reload in the middle: saved entries survive, nothing duplicated', async ({ page, consoleLog }) => {
    await openApp(page, { time: T0, seed: { [KEY.settings]: settings(), [KEY.data]: month(2026, 3, { income: 1000 }) } });
    await expense(page, 'A', 'Others', '10');
    await tab(page, 'spending'); await page.fill('#sc-name', 'Half typed'); await page.fill('#sc-amount', '5');
    await page.reload(); await page.waitForTimeout(1200);
    const f = await figures(page);
    expect([f.rows, f.spent, f.available]).toEqual([1, 10, 990]);
    void consoleLog;
  });
});
