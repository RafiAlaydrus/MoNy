/* Accessibility fixes from the external audit (BUG-012): every Settings
   control has a name that matches its visible label, the bills list has real
   list items, buttons whose name differs from their text say their text
   first, and the two small targets (the In MoNy "i" and the bill tick) take
   taps across 44x44px while looking as small as before. Pinch zoom stays off
   on purpose. Reading the page never changes the records. */
const { chromium } = require('playwright');
const { serve, reporter, openApp, KEY, baseSettings, baseMonth } = require('./lib');

(async () => {
  const { server, base } = await serve(); const b = await chromium.launch(); const { check, done } = reporter();
  const month = baseMonth(), settings = baseSettings({ schemaVersion: 3 });
  const { ctx, p, errs } = await openApp(b, base, { seed: { [KEY.data]: month, [KEY.settings]: settings } });

  /* Measures the tap area with document.elementFromPoint: how far, through
     the visual centre, taps still land on the control - across and down - and
     that the points 20px either side of the centre that are inside it do. */
  const hitArea = sel => p.evaluate(sel => {
    const el = document.querySelector(sel); el.scrollIntoView({ block: 'center' });
    const r = el.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const on = (x, y) => { const hit = document.elementFromPoint(x, y); return hit === el || el.contains(hit); };
    const span = (dx, dy) => { let a = 0, z = 0; while (a < 60 && on(cx - (a + 1) * dx, cy - (a + 1) * dy)) a++; while (z < 60 && on(cx + (z + 1) * dx, cy + (z + 1) * dy)) z++; return { before: a, after: z, total: a + z + 1 }; };
    const across = span(1, 0), down = span(0, 1);
    return { w: Math.round(r.width), h: Math.round(r.height), across: across.total, down: down.total, left: across.before, right: across.after, up: down.before, below: down.after,
      at20: [[20, 0], [0, 20], [0, -20], [-20, 0]].filter(([dx, dy]) => (dx < 0 ? across.before : dx > 0 ? across.after : dy < 0 ? down.before : down.after) >= 20).length };
  }, sel);

  await check('viewport still has pinch zoom off (owner decision)', async () => {
    const c = await p.getAttribute('meta[name=viewport]', 'content');
    return /user-scalable=no/.test(c) ? c : 'FAILED: ' + c;
  });

  await check('income card: accessible name starts with its visible text', async () => {
    // textContent: the label is uppercased by CSS only.
    const visible = (await p.textContent('#income-card-label')).trim() + ' ' + (await p.textContent('#total-income-display')).trim();
    const named = p.getByRole('button', { name: new RegExp('^' + visible.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) });
    const ok = await p.locator('#income-card').and(named).count();
    return /Total income/.test(visible) && ok === 1 ? `"${visible}" (+ edit)` : 'FAILED: ' + visible;
  });

  await check('In MoNy "i": still <=16px, tap area >= 44px, not clipped', async () => {
    const r = await hitArea('#in-mony-info');
    return r.w <= 16 && r.h <= 16 && r.across >= 44 && r.down >= 44 && r.at20 === 4 ? `${r.w}x${r.h}px visible, ${r.across}x${r.down}px tap area, centred` : 'FAILED: ' + JSON.stringify(r);
  });

  await p.click('.tab-btn[data-tab=bills]'); await p.waitForTimeout(300);

  await check('bills list: every child of #priority-list is a list item', async () => {
    const r = await p.evaluate(() => [...document.getElementById('priority-list').children].map(c => c.tagName === 'LI' ? (c.getAttribute('role') || 'li') : c.getAttribute('role')));
    const items = await p.locator('#priority-list').getByRole('listitem').filter({ has: p.locator('.bill-check') }).count();
    return r.length === 2 && r.every(x => x === 'li' || x === 'listitem') && items >= 2 ? `${r.length} items: ${r.join(', ')}` : 'FAILED: ' + JSON.stringify({ r, items });
  });

  await check('bills list: no <li> sits outside a list', async () => {
    const bad = await p.evaluate(() => [...document.querySelectorAll('#priority-list li')].filter(li => {
      const role = li.getAttribute('role'); if (role && role !== 'listitem') return false;
      const parent = li.parentElement; return !(parent.tagName === 'UL' || parent.tagName === 'OL' || parent.getAttribute('role') === 'list');
    }).length);
    return bad === 0 ? 'none' : 'FAILED: ' + bad;
  });

  await check('bill tick: still 26px, tap area >= 44px', async () => {
    const r = await hitArea('#priority-list .bill-check');
    // The row's swipe wrapper clips at the tick's left edge, so the area grows
    // to the right: 20px up, down and right of the centre all land on it.
    return r.w <= 30 && r.h <= 30 && r.across >= 44 && r.down >= 44 && r.at20 >= 3 ? `${r.w}x${r.h}px visible, ${r.across}x${r.down}px tap area` : 'FAILED: ' + JSON.stringify(r);
  });

  await check('tapping 20px off the tick centre ticks the bill (and does not open edit)', async () => {
    const before = await p.evaluate(() => data.priority.find(b => b.name === 'Net').paid);
    const box = await p.locator('#priority-list li', { hasText: 'Net' }).locator('.bill-check').boundingBox();
    await p.mouse.click(box.x + box.width / 2 + 18, box.y + box.height / 2); await p.waitForTimeout(400);
    const r = await p.evaluate(() => ({ paid: data.priority.find(b => b.name === 'Net').paid, editing: !!document.querySelector('#priority-form .edit-delete:not(.hidden)') }));
    await p.keyboard.press('Escape'); await p.waitForTimeout(200);
    return before === false && r.paid === true && !r.editing ? 'ticked' : 'FAILED: ' + JSON.stringify({ before, ...r });
  });

  await check('#save-priority: accessible name contains its visible text', async () => {
    const visible = (await p.innerText('#save-priority')).trim(), label = await p.getAttribute('#save-priority', 'aria-label');
    return label.toLowerCase().startsWith(visible.toLowerCase()) ? `"${label}"` : 'FAILED: ' + JSON.stringify({ visible, label });
  });

  await p.click('#settings-toggle'); await p.waitForTimeout(400);
  const panel = p.locator('#settings-panel');

  for (const role of ['combobox', 'checkbox']) {
    await check(`Settings: every ${role === 'combobox' ? 'select' : 'checkbox'} is named by its visible label`, async () => {
      const ids = await p.evaluate(sel => [...document.querySelectorAll('#settings-panel ' + sel)].map(e => e.id), role === 'combobox' ? 'select' : 'input[type=checkbox]');
      const bad = [];
      for (const id of ids) {
        const visible = await p.evaluate(id => document.getElementById(id).closest('.setting-row')?.querySelector(':scope > span')?.textContent.trim(), id);
        const n = visible ? await panel.locator('#' + id).and(panel.getByRole(role, { name: visible, exact: true, includeHidden: true })).count() : 0;
        if (n !== 1) bad.push(id);
      }
      return ids.length >= (role === 'combobox' ? 5 : 3) && !bad.length ? `${ids.length}: ${ids.join(', ')}` : 'FAILED: ' + JSON.stringify({ ids, bad });
    });
  }

  await check('no page errors', async () => errs.length ? 'FAILED: ' + errs[0] : 'none');
  await ctx.close();

  await check('opening the app leaves the records exactly as they were', async () => {
    const r = await openApp(b, base, { seed: { [KEY.data]: month, [KEY.settings]: settings } });
    const d = await r.p.evaluate(k => localStorage.getItem(k), KEY.data); await r.ctx.close();
    return d === JSON.stringify(month) ? 'unchanged' : 'FAILED';
  });
  const f = done(); await b.close(); server.close(); process.exit(f ? 1 : 0);
})();
