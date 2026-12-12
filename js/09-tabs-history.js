/* MoNy application, source file 9 of 10: Tabs, routing and History.

   Not a script of its own. app.js fetches all ten files in order and runs them
   as ONE script, exactly as the single file they were cut from ran, so a
   function declared in any file can be called from any other, whichever comes
   first. The order is still the order things happen in at start-up: a file
   may use any CONSTANT or VARIABLE only from earlier files. */

/* =========================
   TABS
=========================
   The page used to be one long scroll: figures, bills, spending and wallets
   all stacked. They are now four panels with a fixed bottom bar, switched by
   toggling `hidden` - the same mechanism as the app/history swap, and for the
   same reason: nothing is unmounted, so every render function keeps working
   without knowing a tab exists.

   The tab bar is a sibling of both <main>s, so opening History hides it
   wholesale and History keeps its own back button. */

const tabBar = document.getElementById("tab-bar");
const tabButtons = Array.from(document.querySelectorAll(".tab-btn"));
const tabPanels = Array.from(document.querySelectorAll(".tab-panel"));
const tabMotionIndicator = document.createElement("span");
tabMotionIndicator.className = "tab-motion-indicator";
tabMotionIndicator.setAttribute("aria-hidden", "true");
tabBar.appendChild(tabMotionIndicator);

function syncTabMotionIndicator() {
  const active = tabButtons.find(btn => btn.classList.contains("is-active"));
  if (!active) return;
  const left = active.offsetLeft + (active.offsetWidth - 22) / 2;
  tabMotionIndicator.style.width = "22px";
  tabMotionIndicator.style.transform = `translateX(${Math.round(left)}px)`;
}

function playPanelEntrance(panel) {
  if (!panel || prefersReducedMotion()) return;
  const surfaces = panel.querySelectorAll(
    ".card, .second-form, #priority-list, .chart-container, .wallet-section"
  );
  surfaces.forEach((surface, index) => {
    surface.style.setProperty("--surface-delay", `${Math.min(index * 24, 144)}ms`);
    playTransient(surface, "surface-enter", 420);
  });
}

/* `scroll` is false for the restore on startup: the page already loads at the
   top, and scrolling before first paint is both pointless and, in a bare DOM
   with no window.scrollTo, a crash. */
function routeName() {
  return location.hash.replace(/^#/, "").toLowerCase();
}

function writeRoute(name, replace = false) {
  const url = `${location.pathname}${location.search}#${name}`;
  if (routeName() === name) return;
  history[replace ? "replaceState" : "pushState"]({ route: name }, "", url);
}

function showTab(name, scroll = true, updateRoute = true) {
  if (!tabPanels.some((p) => p.dataset.tab === name)) name = "home";

  const previousName = settings.activeTab;
  const previousIndex = tabPanels.findIndex((p) => p.dataset.tab === previousName);
  const nextIndex = tabPanels.findIndex((p) => p.dataset.tab === name);
  const nextPanel = tabPanels[nextIndex];

  tabPanels.forEach((panel) => {
    panel.classList.toggle("hidden", panel.dataset.tab !== name);
  });
  tabButtons.forEach((btn) => {
    const on = btn.dataset.tab === name;
    btn.classList.toggle("is-active", on);
    btn.setAttribute("aria-selected", String(on));
  });
  syncTabMotionIndicator();

  settings.activeTab = name;
  saveUiSettings();
  if (updateRoute) writeRoute(name);

  if (scroll && previousName !== name) {
    const forward = previousIndex === -1 || nextIndex > previousIndex;
    playMotion(
      nextPanel,
      forward ? "tab-enter-forward" : "tab-enter-back",
      [forward ? "tab-enter-back" : "tab-enter-forward"]
    );
    playPanelEntrance(nextPanel);
  }

  if (scroll) window.scrollTo(0, 0);
}

tabButtons.forEach((btn) => {
  btn.addEventListener("click", () => showTab(btn.dataset.tab));
  btn.addEventListener("keydown", (event) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const current = tabButtons.indexOf(btn);
    const next = event.key === "Home" ? 0
      : event.key === "End" ? tabButtons.length - 1
      : (current + (event.key === "ArrowRight" ? 1 : -1) + tabButtons.length) % tabButtons.length;
    tabButtons[next].focus();
    showTab(tabButtons[next].dataset.tab);
  });
});

syncTabBarSpace();
window.addEventListener("resize", syncTabMotionIndicator, { passive: true });

const initialTabRoute = ["home", "bills", "spending", "wallets"].includes(routeName())
  ? routeName()
  : settings.activeTab;
/* showTab no longer writes the recovery copy, which this launch used to do as a
   side effect. Keep that guarantee for a first run: a copy exists from the
   start, and is only created here when there is none. */
/* Also after a startup rollover: the snapshot no longer carries History, so
   one still describing the closed cycle could not be restored safely. */
if (bootRolledOver || localStorage.getItem(SNAPSHOT_KEY) === null) saveSnapshot();
showTab(initialTabRoute, false, false);

/* =========================
   HISTORY (ARCHIVE VIEW)
========================= */

const appView = document.getElementById("app-view");
const historyView = document.getElementById("history-view");
const historyToggle = document.getElementById("history-toggle");
const historyBack = document.getElementById("history-back");
const historyList = document.getElementById("history-list");
const historyCount = document.getElementById("history-count");
const trendStats = document.getElementById("trend-stats");
const trendCanvas = document.getElementById("trend-chart");
const trendCtx = trendCanvas ? trendCanvas.getContext("2d") : null;
const storageLine = document.getElementById("storage-line");
const deleteArchiveBtn = document.getElementById("delete-archive-btn");

// Formats a byte count for display
function fmtBytes(b) {
  // Non-breaking space: a unit must never wrap onto a line of its own.
  if (b < 1024) return `${b}\u00a0B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)}\u00a0KB`;
  return `${(b / (1024 * 1024)).toFixed(2)}\u00a0MB`;
}

// localStorage stores UTF-16, so ~2 bytes per character
function bytesOfString(str) {
  return str ? str.length * 2 : 0;
}

function bytesOfKey(key) {
  return bytesOfString(localStorage.getItem(key));
}

// "2026-7" -> "July 2026"
function monthLabel(key) {
  const [y, m] = key.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleString("default", { month: "long", year: "numeric" });
}

// "2026-7" -> "Jul"
function monthShort(key) {
  const [y, m] = key.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleString("default", { month: "short" });
}

// Archive keys in chronological order
function sortedArchiveKeys() {
  return Object.keys(archive).filter(key => usableArchiveEntry(archive[key])).sort((a, b) => {
    const [ay, am] = a.split("-").map(Number);
    const [by, bm] = b.split("-").map(Number);
    return ay - by || am - bm;
  });
}

// Normalizes an archived entry (new multi-wallet shape or legacy single-wallet shape)
function normalizeArchiveEntry(entry) {
  if (entry.wallets) return entry;

  const wallets = entry.walletEnabled ? [{ id: "_legacy", name: entry.walletName || "Second Wallet" }] : [];
  const d = { ...entry.data, walletData: {} };
  if (entry.walletEnabled && (Number(entry.data.groceryBudget) > 0 || (entry.data.groceryItems || []).length > 0)) {
    d.walletData["_legacy"] = { budget: entry.data.groceryBudget, items: entry.data.groceryItems || [] };
  }
  return { data: d, wallets, currency: entry.currency, closedAt: entry.closedAt };
}

// Income, spending, remaining, and category totals for an archived month.
// Uses the same money.js formulas as the live month.
function summarizeEntry(rawEntry) {
  const entry = normalizeArchiveEntry(rawEntry);
  const b = spendingBreakdownOf(entry.data, entry.wallets);
  return {
    income: totalIncomeOf(entry.data, entry.wallets),
    spent: b.spent,
    inWallets: b.inWallets,
    remaining: mainRemainingOf(entry.data, entry.wallets),
    totals: b.categories
  };
}

// Draws the monthly spending bar chart
/* Bar chart of spending per month, drawn by hand on a canvas - no library.
   `entries` is oldest-first and its last element is the in-progress month,
   flagged `live`, which is drawn dimmed because it is not comparable to a
   finished month yet. */
function drawTrendChart(entries) {
  if (!trendCtx) return;
  /* Density-corrected logical size. Null means the canvas has no layout box
     yet - History opening, or a cold start - so retry rather than give up.
     `entries` is captured, so the retry
     redraws exactly what this call was asked to draw. */
  const box = fitCanvas(trendCanvas, trendCtx);
  if (!box) {
    retryDrawWhenMeasurable(
      "trend", trendCanvas,
      () => drawTrendChart(entries),
      () => !historyView.classList.contains("hidden")
    );
    return;
  }
  const W = box.w;
  const H = box.h;
  /* padTop leaves room for the value labels that sit above the tallest bar;
     padBottom for the month names under the axis. */
  const padTop = 22;
  const padBottom = 26;
  const padSide = 14;
  const chartH = H - padTop - padBottom;
  const baseY = H - padBottom;

  trendCtx.clearRect(0, 0, W, H);
  // The theme's own tokens, so the canvas follows light/dark like everything else.
  const rootStyle = getComputedStyle(document.documentElement);
  const tok = name => rootStyle.getPropertyValue(name).trim();

  /* Baseline. The 0.5 offset puts a 1px stroke on a whole pixel instead of
     straddling two, which would render as a soft 2px grey smear. */
  trendCtx.strokeStyle = tok("--border-strong");
  trendCtx.lineWidth = 1;
  trendCtx.beginPath();
  trendCtx.moveTo(padSide, baseY + 0.5);
  trendCtx.lineTo(W - padSide, baseY + 0.5);
  trendCtx.stroke();

  /* Axis only - nothing to plot. */
  if (entries.length === 0) return;

  /* Bars scale against the tallest month including the live one, so the
     current month is never drawn taller than the canvas. The floor of 1
     avoids dividing by zero in a month where nothing has been spent. */
  const max = Math.max(...entries.map(e => e.spent), 1);

  /* Highlighting the biggest month is judged on FINISHED months only. A
     part-way-through month should not be crowned the highest spender just
     because it happens to lead on the 3rd. */
  const maxArchived = Math.max(...entries.filter(e => !e.live).map(e => e.spent), 0);

  /* Each month gets an equal slot; the bar occupies 60% of it so there is
     always a gap. The 44px cap stops two or three months rendering as absurd
     slabs across the full width. */
  const slot = (W - padSide * 2) / entries.length;
  const barW = Math.min(slot * 0.6, 44);

  entries.forEach((e, i) => {
    const h = Math.round((e.spent / max) * chartH);
    const x = padSide + slot * i + (slot - barW) / 2;
    const y = baseY - h;

    /* Brightness carries the meaning, matching the greyscale rest of the UI:
       dim = still in progress, white = highest finished month, grey = normal.
       The maxArchived > 0 guard stops every bar going white in a history
       where nothing has been spent at all. */
    if (e.live) {
      trendCtx.fillStyle = tok("--chart-remaining");
    } else if (e.spent === maxArchived && maxArchived > 0) {
      trendCtx.fillStyle = tok("--chart-peak");
    } else {
      trendCtx.fillStyle = tok("--chart-bar");
    }
    /* Soft top corners like the rest of the UI; plain rect where roundRect
       is missing (older engines). */
    if (trendCtx.roundRect && h > 0) {
      const r = Math.min(6, h / 2, barW / 2);
      trendCtx.beginPath();
      trendCtx.roundRect(x, y, barW, h, [r, r, 0, 0]);
      trendCtx.fill();
    } else {
      trendCtx.fillRect(x, y, barW, h);
    }

    /* Month name under the axis, centred on the bar. */
    trendCtx.fillStyle = tok("--text-tertiary");
    trendCtx.font = "11px -apple-system, sans-serif";
    trendCtx.textAlign = "center";
    trendCtx.textBaseline = "top";
    trendCtx.fillText(e.label, x + barW / 2, baseY + 7);

    /* Value labels only when there is room. Past six bars the slots are
       narrower than the text and the numbers collide into a grey smudge. */
    if (entries.length <= 6) {
      trendCtx.fillStyle = tok("--text-tertiary");
      trendCtx.font = "10px -apple-system, sans-serif";
      trendCtx.textBaseline = "bottom";
      trendCtx.fillText(fmtWhole(e.spent), x + barW / 2, y - 4);
    }
  });
}

// Renders the trends card (chart + stats)
/* "29 Nov" - the label of a custom period's bar. */
function periodShort(ymd) {
  return new Date(ymd + "T00:00:00").toLocaleString("default", { day: "numeric", month: "short" });
}

/* Every finished month and custom period, oldest first. A period sorts by the
   day it started, a month by its own start (or the 1st, for months saved before
   cycles had dates). Endless periods are not comparable and stay out. */
function finishedSpendRecords(keys) {
  const months = keys.map(key => {
    const [y, m] = key.split("-").map(Number);
    const start = normalizeArchiveEntry(archive[key]).data.cycleStart || `${y}-${String(m).padStart(2, "0")}-01`;
    return { key, label: monthShort(key), start, spent: summarizeEntry(archive[key]).spent };
  });
  const periods = endlessArchive.filter(entry => usableEndlessEntry(entry) && entry.kind === "period" && isValidYmd(entry.startedAt))
    .map(entry => ({ key: entry.startedAt, label: periodShort(entry.startedAt), start: entry.startedAt, spent: summarizeEntry(entry).spent }));
  return [...months, ...periods].sort((a, b) => a.start.localeCompare(b.start));
}

function renderTrends(keys) {
  const finished = finishedSpendRecords(keys);
  const archivedEntries = finished.slice(-11).map(record => ({ ...record, live: false }));

  const liveSpent = spendingBreakdownOf(data, allWallets()).spent;
  const liveLabel = customPeriodActive() ? periodShort(data.cycleStart) : monthShort(currentMonthKey);
  const entries = [...archivedEntries, { key: currentMonthKey, label: liveLabel, spent: liveSpent, live: true }];

  drawTrendChart(entries);

  if (finished.length === 0) {
    trendStats.innerHTML = endlessArchive.length
      ? '<p class="trend-empty">Monthly trends appear after a cycle ends. Endless periods are listed below, separately from this chart.</p>'
      : '<p class="trend-empty">History appears after your first month ends. The dim bar is this month so far.</p>';
    return;
  }

  const spents = finished;
  const avg = spents.reduce((s, e) => s + e.spent, 0) / spents.length;
  const lowest = spents.reduce((a, b) => (b.spent < a.spent ? b : a));
  const highest = spents.reduce((a, b) => (b.spent > a.spent ? b : a));

  trendStats.innerHTML = `
    <div class="stat-cell">
      <span class="stat-label">Avg Spent</span>
      <span class="stat-value">${esc(cur())} ${fmtWhole(avg)}</span>
    </div>
    <div class="stat-cell">
      <span class="stat-label">Lowest</span>
      <span class="stat-value">${esc(cur())} ${fmtWhole(lowest.spent)}</span>
      <span class="stat-sub">${esc(lowest.label)}</span>
    </div>
    <div class="stat-cell">
      <span class="stat-label">Highest</span>
      <span class="stat-value">${esc(cur())} ${fmtWhole(highest.spent)}</span>
      <span class="stat-sub">${esc(highest.label)}</span>
    </div>
  `;
}

// Builds one archived month row (summary + expandable detail)
function buildHistoryRow(key) {
  const rawEntry = archive[key];
  const entry = normalizeArchiveEntry(rawEntry);
  const s = summarizeEntry(rawEntry);
  const c = entry.currency || cur();
  const size = fmtBytes(bytesOfString(JSON.stringify(rawEntry)));
  const d = entry.data;

  const row = document.createElement("div");
  row.className = "history-row";

  const incomeText = s.income !== null ? `${esc(c)} ${fmtWhole(s.income)} in` : "no income set";

  const walletColorMap = {};
  entry.wallets.forEach(w => { walletColorMap[w.name] = categoryColor(w.name); });

  const detailRows = Object.entries(s.totals)
    .sort((a, b) => b[1] - a[1])
    .map(([label, amount]) => {
      const color = walletColorMap[label] || categoryColor(label);
      return `
        <div class="legend-item">
          <div class="legend-left">
            <span class="legend-dot" style="background:${color}"></span>
            <span>${esc(label)}</span>
          </div>
          <span class="legend-amount">${esc(c)} ${fmt(amount, c)}</span>
        </div>
      `;
    })
    .join("");

  const inWalletsRow = s.inWallets > 0 ? `
    <div class="legend-item">
      <div class="legend-left">
        <span class="legend-dot" style="background:${CHART_IN_WALLETS_COLOR}"></span>
        <span>In wallets</span>
      </div>
      <span class="legend-amount">${esc(c)} ${fmt(s.inWallets, c)}</span>
    </div>
  ` : "";

  const remainingRow = s.income !== null ? `
    <div class="legend-item">
      <div class="legend-left">
        <span class="legend-dot" style="background:${CHART_REMAINING_COLOR}"></span>
        <span>Available</span>
      </div>
      <span class="legend-amount">${esc(c)} ${fmt(s.remaining, c)}</span>
    </div>
  ` : "";

  const walletItemCount = Object.values(d.walletData || {}).reduce((n, wd) => n + (wd.items || []).length, 0);
  const counts = `${(d.priority || []).length} bills · ${walletItemCount} wallet items · ${(d.secondChoice || []).length} transactions`;

  /* The days this month actually covered. Read from the record's own
     cycleStart/cycleNext rather than recomputed from the current setting, so
     history keeps telling the truth about months that ran on a different
     start day - including the odd-length one produced when the day changes.

     Absent on months archived before cycles existed; those all ran 1st to
     1st, and the month name already says so, so the line is simply omitted
     rather than guessing a span. */
  const spanLine = d.cycleStart && d.cycleNext
    ? `<span class="history-meta">${esc(dayRangeLabel(d.cycleStart, d.cycleNext))}</span>`
    : "";

  row.innerHTML = `
    <div class="history-row-main">
      <div>
        <div class="history-month">${monthLabel(key)}</div>
        <div class="history-sub">${incomeText} · ${esc(c)} ${fmtWhole(s.spent)} spent · ${size}</div>
      </div>
      <div class="history-right">
        <strong class="history-remaining">${esc(c)} ${fmtWhole(s.remaining)}</strong>
        <button class="history-delete" aria-label="Delete ${monthLabel(key)}">✕</button>
      </div>
    </div>
    <div class="history-detail hidden">
      ${detailRows || '<span class="history-sub">No spending recorded.</span>'}
      ${inWalletsRow}
      ${remainingRow}
      ${spanLine}
      <span class="history-meta">${counts}</span>
    </div>
  `;

  row.querySelector(".history-row-main").addEventListener("click", (e) => {
    if (e.target.closest(".history-delete")) return;
    row.querySelector(".history-detail").classList.toggle("hidden");
  });

  row.querySelector(".history-delete").addEventListener("click", () => {
    appConfirm(`Delete ${monthLabel(key)} from History? You can undo it for a few seconds afterwards, but not after that.`,
      { title: "Delete this month?", confirmLabel: "Delete" })
      .then(ok => { if (ok) deleteArchivedMonth(key); });
  });

  return row;
}

// Deletes one archived month with undo
function deleteArchivedMonth(key) {
  const removed = archive[key];
  if (!removed) return;
  delete archive[key];
  if (!saveArchive()) {
    archive[key] = removed;
    renderHistory();
    return;
  }
  renderHistory();

  showUndo(`${monthLabel(key)} deleted`, () => {
    if (!archive[key]) {
      archive[key] = removed;
      saveArchive();
    }
    renderHistory();
    return true;
  });

  /* A stuck rollover may have been waiting for exactly this - the duplicate
     month, or the space it took. Its notice replaces the undo, which could
     not put the month back under a key the new archive now uses anyway. */
  if (rolloverBlocked) checkCycleRollover();
}

/* Everything this origin has stored, because the ~5 MB limit is shared by all
   of it: the recovery copy, the pre-import/reset copy and any set-aside corrupt
   value take real space even though they are not live records. Counting only
   the live keys made the figure under-report. */
function totalStorageBytes() {
  let total = 0;
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key !== null) total += bytesOfString(key) + bytesOfKey(key);
  }
  return total;
}

function buildEndlessHistoryRow(entry, index) {
  const s = summarizeEntry(entry);
  const c = entry.currency || cur();
  const row = document.createElement("div");
  row.className = "history-row";
  /* A plain day ("2026-11-29") is read as that local date - a custom period
     stores both ends that way, and an endless period stores its start that
     way. new Date("2026-02-01") alone is UTC midnight, which is still 31 Jan
     west of UTC. A full timestamp (an endless period's end) is a moment. */
  const isPeriod = entry.kind === "period";
  const asDate = value => isValidYmd(value) ? new Date(value + "T00:00:00") : new Date(value);
  const started = asDate(entry.startedAt).toLocaleDateString("default", { day: "numeric", month: "short", year: "numeric" });
  const ended = asDate(entry.endedAt).toLocaleDateString("default", { day: "numeric", month: "short", year: "numeric" });
  const title = isPeriod ? "Custom period" : "Endless period";
  const counts = `${entry.data.priority.length} bills · ${entry.data.secondChoice.length} transactions · ${Object.values(entry.data.walletData || {}).reduce((n, wd) => n + (wd.items || []).length, 0)} wallet items`;
  row.innerHTML = `<div class="history-row-main" role="button" tabindex="0" aria-expanded="false" aria-label="${title} from ${esc(started)} to ${esc(ended)}"><div><div class="history-month">${title}</div><div class="history-sub">${esc(started)} – ${esc(ended)} · ${esc(c)} ${fmtWhole(s.spent)} spent</div></div><div class="history-right"><strong class="history-remaining">${esc(c)} ${fmtWhole(s.remaining)}</strong></div></div><div class="history-detail hidden"><span class="history-meta">${esc(counts)}</span><span class="history-meta">${esc(c)} ${fmt(s.inWallets, c)} in wallets · ${esc(c)} ${fmt(s.remaining, c)} in main</span><div class="endless-entry-list"></div></div>`;
  const records = [
    ...entry.data.priority.map(bill => ({ name: bill.name, type: bill.paid ? "Paid bill" : "Unpaid bill", amount: bill.amount, date: bill.date, day: entryDay(bill), direction: bill.paid ? -1 : 0 })),
    ...entry.data.secondChoice.map(item => ({ name: item.name, type: isTransferEntry(item) ? "Transfer" : isReimbursement(item) ? "Money back" : item.type === "add" ? "Money in" : "Expense", amount: item.amount, date: item.date, day: entryDay(item), direction: item.type === "add" ? 1 : -1 })),
    ...entry.wallets.flatMap(wallet => (entry.data.walletData?.[wallet.id]?.items || []).map(item => ({ name: item.name, type: wallet.name, amount: item.amount, date: item.date, day: entryDay(item), direction: isWalletInflow(item) ? 1 : -1 })))
  ].sort((a, b) => entrySortKey(b).localeCompare(entrySortKey(a)));
  const head = row.querySelector(".history-row-main");
  const detail = row.querySelector(".history-detail");
  const open = () => {
    const expanded = head.getAttribute("aria-expanded") !== "true";
    head.setAttribute("aria-expanded", String(expanded));
    detail.classList.toggle("hidden", !expanded);
    if (expanded && !row._recordsBuilt) {
      row._recordsBuilt = true;
      const list = detail.querySelector(".endless-entry-list");
      if (!records.length) { list.innerHTML = '<span class="history-meta">No entries recorded.</span>'; return; }
      renderPagedRecords(list, `endless:${index}`, records, record => {
        const item = document.createElement("div");
        item.className = "legend-item";
        const day = entryDay(record);
        const date = day
          ? new Date(day + "T00:00:00").toLocaleDateString("default", { day: "numeric", month: "short", year: "numeric" }) : "Undated";
        item.innerHTML = `<div class="legend-left"><span>${esc(record.name)}</span><small class="history-sub">${esc(record.type)} · ${esc(date)}</small></div><span class="legend-amount">${record.direction < 0 ? "−" : record.direction > 0 ? "+" : ""} ${esc(c)} ${fmt(record.amount, c)}</span>`;
        return item;
      });
    }
  };
  head.addEventListener("click", open);
  head.addEventListener("keydown", event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); open(); } });
  return row;
}

// Renders the whole history view
function renderHistory() {
  const keys = sortedArchiveKeys();

  const customCount = endlessArchive.filter(entry => entry && entry.kind === "period").length;
  const endlessCount = endlessArchive.length - customCount;
  historyCount.textContent = `${keys.length} archived ${keys.length === 1 ? "month" : "months"}` +
    (customCount ? ` · ${customCount} custom ${customCount === 1 ? "period" : "periods"}` : "") +
    ` · ${endlessCount} endless ${endlessCount === 1 ? "period" : "periods"}`;

  renderTrends(keys);

  historyList.innerHTML = "";
  if (keys.length === 0 && endlessArchive.length === 0) {
    historyList.innerHTML = '<div class="empty-state-rich"><strong>No completed cycles yet</strong><p>Your first cycle will appear here automatically when its end date is reached.</p></div>';
  } else {
    [...endlessArchive].reverse().forEach((entry, index) => { if (usableEndlessEntry(entry)) historyList.appendChild(buildEndlessHistoryRow(entry, index)); });
    if (keys.length) renderPagedRecords(historyList, "archive", [...keys].reverse(), buildHistoryRow);
  }

  deleteArchiveBtn.classList.toggle("hidden", keys.length === 0 && endlessArchive.length === 0);
  const bytes = totalStorageBytes();
  storageLine.textContent = `Storage used: ${Math.round((bytes / STORAGE_LIMIT_BYTES) * 100)}% (${fmtBytes(bytes)} of about 5 MB)`;
}

function openHistory(updateRoute = true) {
  if (settings.cycleEnabled === false) {
    if (updateRoute || routeName() === "history") writeRoute(settings.activeTab || "home", true);
    return;
  }
  /* Swap the views BEFORE rendering. Rendering first meant the trend chart
     was drawn while this view was still hidden, so its canvas measured zero
     and fitCanvas correctly declined - leaving History permanently chartless.
     The retry inside drawTrendChart covers it either way now, but drawing
     into a laid-out view is one less thing to recover from. */
  appView.classList.add("hidden");
  historyView.classList.remove("hidden");
  tabBar.classList.add("hidden");
  playMotion(historyView, "view-enter-forward", ["view-enter-back"]);
  renderHistory();
  if (updateRoute) writeRoute("history");
  window.scrollTo(0, 0);
}

function closeHistory(updateRoute = true) {
  historyView.classList.add("hidden");
  appView.classList.remove("hidden");
  tabBar.classList.remove("hidden");
  playMotion(appView, "view-enter-back", ["view-enter-forward"]);
  if (updateRoute) writeRoute(settings.activeTab || "home");
  window.scrollTo(0, 0);
}

function syncRouteFromLocation() {
  const route = routeName();
  if (route === "history" && settings.cycleEnabled !== false) {
    openHistory(false);
    return;
  }
  const tab = ["home", "bills", "spending", "wallets"].includes(route) ? route : "home";
  if (!historyView.classList.contains("hidden")) closeHistory(false);
  showTab(tab, true, false);
}

historyToggle.addEventListener("click", () => openHistory());

historyBack.addEventListener("click", () => {
  if (routeName() === "history" && history.length > 1) {
    closeHistory(false);
    history.back();
  } else closeHistory();
});

window.addEventListener("popstate", syncRouteFromLocation);
if (routeName() === "history" && settings.cycleEnabled !== false) openHistory(false);
else writeRoute(initialTabRoute, true);

const trackingSelect = document.getElementById("tracking-mode-select");
const cycleModeModal = document.getElementById("cycle-mode-modal");
const cycleModeError = document.getElementById("cycle-mode-error");
// The mode the confirmation sheet is asking about: "monthly" or "endless".
let pendingCycleMode = null;

function trackingMode() {
  return settings.cycleEnabled === false ? "endless" : customPeriodActive() ? "custom" : "monthly";
}

const PERIOD_AFTER_TEXT = {
  repeat: "a new one of the same length starts",
  monthly: "monthly tracking starts",
  endless: "endless tracking starts",
  ask: "MoNy asks you what's next"
};

function periodDaysText(n) { return `${n} ${n === 1 ? "day" : "days"}`; }

// The line under "Change period" in Settings.
function periodNoteText() {
  if (!data.cycleNext) return `Started ${periodShort(data.cycleStart)}, no end date yet.`;
  const last = addDaysYmd(data.cycleNext, -1);
  const days = dayIndex(data.cycleNext) - dayIndex(data.cycleStart);
  const left = Math.max(0, dayIndex(data.cycleNext) - dayIndex(todayString()));
  const after = PERIOD_AFTER_TEXT[settings.customPeriod.afterEnd] || PERIOD_AFTER_TEXT.ask;
  return `${cycleLabel(data.cycleStart, last)} · ${periodDaysText(days)}, ${left} left. When it ends it is saved to History and ${after}.`;
}

/* The Home card for a period that ended on "Ask me" and is waiting for the
   dates of the next one. */
function renderPeriodPrompt() {
  const card = document.getElementById("period-prompt");
  if (!card) return;
  const waiting = customPeriodActive() && !data.cycleNext;
  card.classList.toggle("hidden", !waiting);
  if (!waiting) return;
  document.getElementById("period-prompt-text").textContent = settings.customPeriod.notice ||
    `Your last period was saved to History. This one started on ${periodShort(data.cycleStart)} and has no end date yet - everything you add counts toward it.`;
}

function renderCycleModeUI() {
  const mode = trackingMode();
  const cycles = mode !== "endless";
  trackingSelect.value = mode;
  historyToggle.classList.toggle("hidden", !cycles);
  for (const id of ["carry-over-row", "budget-limit-row", "open-recurring-panel-btn"]) {
    document.getElementById(id).classList.toggle("hidden", !cycles);
  }
  document.getElementById("monthly-start-row").classList.toggle("hidden", mode !== "monthly");
  document.getElementById("custom-period-row").classList.toggle("hidden", mode !== "custom");
  if (mode === "custom") document.getElementById("custom-period-note").textContent = periodNoteText();
  document.getElementById("tracking-mode-note").textContent = {
    monthly: "A new cycle starts every month on your start day.",
    custom: "You choose the dates. When the period ends it is saved to History.",
    endless: "One continuous ledger, with no rollover or statements."
  }[mode];
  renderMonthStartNote();
  const word = mode === "custom" ? "period" : "month";
  document.getElementById("reset-month-btn").textContent = cycles ? `Reset current ${word}` : "Reset current tracking";
  document.getElementById("reset-month-note").textContent = cycles
    ? `Clears this ${word}'s income, bills, spending, and balances. Your settings and archived ${mode === "custom" ? "records" : "months"} stay.`
    : "Clears the current endless ledger and balances. Archived records and settings stay.";
  document.querySelector("#setup-month .section-eyebrow").textContent = mode === "custom" ? "Start this period" : cycles ? "Start this cycle" : "Start tracking";
  document.getElementById("setup-month-title").textContent = cycles ? `Set up this ${word}` : "Set up your balance";
  document.querySelector("#setup-month p").textContent = cycles
    ? "Add your income to get started. Your existing settings, bills, and wallets stay exactly as they are."
    : "Add the money you have available to begin continuous tracking.";
  cycleSummary.setAttribute("aria-label", mode === "custom" ? "Current period summary" : cycles ? "Current cycle summary" : "All-time summary");
  renderMonthLabel();
  updateCopyLastBtn();
  renderPeriodPrompt();
  if (routeName() === "history" && !cycles) {
    syncRouteFromLocation();
    writeRoute(settings.activeTab || "home", true);
  }
}

/* What every mode change does once the records are written: the month on
   screen is a different record now, so no undo may reach back, half-typed
   edits are dropped, and everything is drawn again. */
function afterModeChange() {
  cancelEdit();
  incomeInput.value = "";
  incomeInput.classList.add("hidden");
  currentMonthKey = data.month;
  backupPriority = load(BACKUP_PRIORITY_KEY, null);
  clearUndoStack();
  saveSnapshot();
  renderCycleModeUI();
  renderIncome(); renderPriority(); updatePriorityLockUI(); renderWallets(); renderSecondChoice(); calculateRemaining();
}

/* Closing balances of an endless ledger, for starting a dated cycle from it.
   Refuses a negative or stranded wallet balance, as the switch to monthly
   always has. */
function endlessClosing() {
  const wallets = settings.wallets.filter(wallet => !wallet.deleted);
  const balances = {};
  for (const wallet of settings.wallets) {
    const balance = moneyValue(walletBalanceOf(data.walletData?.[wallet.id]));
    if (balance < 0) return { ok: false, message: `The ${wallet.name} wallet has a negative balance. Correct it before starting a new cycle.` };
    if (wallet.deleted && balance !== 0) return { ok: false, message: `The closed ${wallet.name} wallet still has money. Restore or transfer it before starting a new cycle.` };
    if (balance > 0) balances[wallet.id] = balance;
  }
  const main = moneyValue(mainRemainingOf(data, settings.wallets));
  const carry = { main, wallets: balances, total: moneyValue(main + Object.values(balances).reduce((sum, value) => sum + value, 0)) };
  const entry = {
    data: JSON.parse(JSON.stringify(data)),
    wallets: settings.wallets.map(wallet => ({ id: wallet.id, name: wallet.name })),
    currency: settings.currency,
    startedAt: settings.endlessStartedAt || data.cycleStart || todayString(),
    endedAt: new Date().toISOString()
  };
  return { ok: true, wallets, carry, entry };
}

function switchCycleMode(enable) {
  if (enable === (settings.cycleEnabled !== false)) return { ok: true };
  if (!enable) {
    const nextSettings = { ...settings, cycleEnabled: false,
      endlessStartedAt: settings.endlessStartedAt || data.cycleStart || todayString() };
    const nextData = { ...data, endless: true, income: data.income === null ? 0 : data.income };
    const result = commitStoredChanges({ [SETTINGS_KEY]: nextSettings, [STORAGE_KEY]: nextData }, "tracking mode change");
    if (!result.ok) return result;
    Object.assign(settings, nextSettings);
    Object.assign(data, nextData);
  } else {
    const wallets = settings.wallets.filter(wallet => !wallet.deleted);
    const balances = {};
    for (const wallet of settings.wallets) {
      const balance = moneyValue(walletBalanceOf(data.walletData?.[wallet.id]));
      if (balance < 0) return { ok: false, message: `The ${wallet.name} wallet has a negative balance. Correct it before starting a new cycle.` };
      if (wallet.deleted && balance !== 0) return { ok: false, message: `The closed ${wallet.name} wallet still has money. Restore or transfer it before starting a new cycle.` };
      if (balance > 0) balances[wallet.id] = balance;
    }
    const main = moneyValue(mainRemainingOf(data, settings.wallets));
    const carry = { main, wallets: balances,
      total: moneyValue(main + Object.values(balances).reduce((sum, value) => sum + value, 0)) };
    const start = todayString();
    const fresh = freshMonthData(carry, start);
    if (archive[fresh.month]) return { ok: false, message: "A monthly record for this period already exists in History. Export a backup before resolving the duplicate." };
    const nextEndlessArchive = [...endlessArchive, {
      data: JSON.parse(JSON.stringify(data)),
      wallets: settings.wallets.map(wallet => ({ id: wallet.id, name: wallet.name })),
      currency: settings.currency,
      startedAt: settings.endlessStartedAt || data.cycleStart || start,
      endedAt: new Date().toISOString()
    }];
    const nextSettings = { ...settings, cycleEnabled: true, wallets };
    delete nextSettings.endlessStartedAt;
    const result = commitStoredChanges({
      [ENDLESS_ARCHIVE_KEY]: nextEndlessArchive,
      [SETTINGS_KEY]: nextSettings,
      [STORAGE_KEY]: fresh
    }, "tracking mode change");
    if (!result.ok) return result;
    cancelEdit();
    incomeInput.value = "";
    incomeInput.classList.add("hidden");
    endlessArchive = nextEndlessArchive;
    Object.assign(settings, nextSettings);
    delete settings.endlessStartedAt;
    restoreInPlace(data, fresh);
    currentMonthKey = fresh.month;
  }
  // The month on screen is a different record now; no undo may reach back.
  clearUndoStack();
  saveSnapshot();
  renderCycleModeUI();
  renderIncome(); renderPriority(); updatePriorityLockUI(); renderWallets(); renderSecondChoice(); calculateRemaining();
  return { ok: true };
}


/* =========================
   CUSTOM PERIOD
========================= */

/* Starts a custom period from Monthly or Endless.
   "keep": the record on screen simply gets the chosen last day.
   "today": the record on screen is saved to History first (a month into the
   monthly History, an endless ledger into the endless list) and the period
   starts today with the balance carried forward. */
function startCustomPeriod(choice, end, afterEnd) {
  const today = todayString();
  const plan = { end, afterEnd };
  const fromEndless = settings.cycleEnabled === false;
  if (choice === "keep") {
    const start = fromEndless ? (settings.endlessStartedAt || data.cycleStart) : data.cycleStart;
    const nextData = { ...data, cycleStart: start, month: cycleKeyOf(start), cycleNext: addDaysYmd(end, 1), endless: false };
    // Months that have already begun keep the entries they had; nothing is backdated.
    nextData.recurringSlots = periodSlotsThrough(nextData, today);
    const nextSettings = { ...settings, cycleEnabled: true, customPeriod: plan };
    delete nextSettings.endlessStartedAt;
    const result = commitStoredChanges({ [SETTINGS_KEY]: nextSettings, [STORAGE_KEY]: nextData }, "tracking mode change");
    if (!result.ok) return result;
    replaceSettings(nextSettings);
    restoreInPlace(data, nextData);
    return { ok: true };
  }

  const changes = {};
  let nextSettings, carry;
  if (fromEndless) {
    const closing = endlessClosing();
    if (!closing.ok) return closing;
    carry = closing.carry;
    changes[ENDLESS_ARCHIVE_KEY] = [...endlessArchive, closing.entry];
    nextSettings = { ...settings, cycleEnabled: true, wallets: closing.wallets, customPeriod: plan };
    delete nextSettings.endlessStartedAt;
  } else {
    const nextArchive = { ...archive };
    if (monthHasContent(data)) {
      if (archive[data.month]) {
        return { ok: false, message: `${monthLabel(data.month)} is already in History, so this month can't be saved there. Choose "Keep the current start" instead, or delete that month from History first.` };
      }
      // It ran until today; the period takes over from here.
      const closed = JSON.parse(JSON.stringify(data));
      closed.cycleNext = addDaysYmd(today, 1);
      nextArchive[data.month] = {
        data: closed,
        wallets: settings.wallets.map(w => ({ id: w.id, name: w.name })),
        currency: settings.currency,
        closedAt: new Date().toISOString()
      };
    }
    changes[ARCHIVE_KEY] = nextArchive;
    nextSettings = { ...settings, wallets: settings.wallets.filter(w => !w.deleted), customPeriod: plan };
    carry = periodCarryOf(data, nextSettings);
  }
  const fresh = freshMonthData(carry, today);
  fresh.cycleNext = addDaysYmd(end, 1);
  fresh.recurringSlots = 0;
  applyDueRecurringSlots(fresh, today);
  changes[SETTINGS_KEY] = nextSettings;
  changes[STORAGE_KEY] = fresh;
  if ((data.priority || []).length > 0) changes[BACKUP_PRIORITY_KEY] = data.priority;
  const result = commitStoredChanges(changes, "tracking mode change");
  if (!result.ok) return result;
  if (changes[ARCHIVE_KEY]) Object.assign(archive, changes[ARCHIVE_KEY]);
  if (changes[ENDLESS_ARCHIVE_KEY]) endlessArchive = changes[ENDLESS_ARCHIVE_KEY];
  replaceSettings(nextSettings);
  restoreInPlace(data, fresh);
  return { ok: true };
}

// A new last day or a new "when it ends" for the period on screen.
function editCustomPeriod(end, afterEnd) {
  const nextData = { ...data, cycleNext: addDaysYmd(end, 1) };
  if (!Number.isInteger(nextData.recurringSlots)) nextData.recurringSlots = periodSlotsThrough(nextData, todayString());
  const nextSettings = { ...settings, customPeriod: { end, afterEnd } };
  const result = commitStateChanges({ [SETTINGS_KEY]: nextSettings, [STORAGE_KEY]: nextData });
  if (!result.ok) return result;
  replaceSettings(nextSettings);
  restoreInPlace(data, nextData);
  return { ok: true };
}

/* Leaves a custom period for Monthly or Endless part-way through.
   Endless keeps everything on screen and only drops the end date. Monthly
   saves the period so far to History and starts a month today. */
function leaveCustomPeriod(to) {
  const today = todayString();
  if (to === "endless") {
    const nextSettings = { ...settings, cycleEnabled: false, endlessStartedAt: data.cycleStart };
    delete nextSettings.customPeriod;
    const nextData = { ...data, endless: true, income: data.income === null ? 0 : data.income };
    const result = commitStoredChanges({ [SETTINGS_KEY]: nextSettings, [STORAGE_KEY]: nextData }, "tracking mode change");
    if (!result.ok) return result;
    replaceSettings(nextSettings);
    restoreInPlace(data, nextData);
    return { ok: true };
  }
  const nextSettings = { ...settings, wallets: settings.wallets.filter(w => !w.deleted) };
  delete nextSettings.customPeriod;
  const carry = periodCarryOf(data, nextSettings);
  const fresh = freshMonthData(carry, today);
  if (archive[fresh.month]) return { ok: false, message: "A monthly record for this period already exists in History. Export a backup before resolving the duplicate." };
  const nextEndless = [...endlessArchive];
  if (monthHasContent(data)) nextEndless.push(periodHistoryEntry(data, today));
  const changes = { [ENDLESS_ARCHIVE_KEY]: nextEndless, [SETTINGS_KEY]: nextSettings, [STORAGE_KEY]: fresh };
  if ((data.priority || []).length > 0) changes[BACKUP_PRIORITY_KEY] = data.priority;
  const result = commitStoredChanges(changes, "tracking mode change");
  if (!result.ok) return result;
  endlessArchive = nextEndless;
  replaceSettings(nextSettings);
  restoreInPlace(data, fresh);
  return { ok: true };
}

const periodModal = document.getElementById("period-modal");
const periodEndInput = document.getElementById("period-end");
const periodAfterSelect = document.getElementById("period-after");
const periodError = document.getElementById("period-error");
const periodSummary = document.getElementById("period-summary");
// "start" when starting a period, "edit" when changing the one on screen.
let periodModalMode = null;

function periodStartChoice() {
  if (periodModalMode === "edit") return "keep";
  return document.querySelector('input[name="period-start"]:checked')?.value || "today";
}
function periodStartDate() {
  if (periodStartChoice() === "today") return todayString();
  return settings.cycleEnabled === false ? (settings.endlessStartedAt || data.cycleStart) : data.cycleStart;
}
function periodProblem(start, end) {
  if (!isValidYmd(end)) return "Choose the last day of the period.";
  if (end < todayString()) return "The last day can't be before today.";
  if (end < start) return "The last day can't be before the period starts.";
  return "";
}
function showPeriodError(message) {
  periodError.textContent = message;
  periodError.classList.toggle("hidden", !message);
}
function updatePeriodSummary() {
  const start = periodStartDate();
  const end = periodEndInput.value;
  periodEndInput.min = todayString();
  showPeriodError("");
  if (periodProblem(start, end)) { periodSummary.textContent = "Pick the last day of the period."; return; }
  const days = dayIndex(end) - dayIndex(start) + 1;
  const after = periodAfterSelect.value;
  periodSummary.textContent = `${cycleLabel(start, end)} · ${periodDaysText(days)}. Then it is saved to History and ` +
    (after === "repeat" ? `a new ${days}-day period starts on ${periodShort(addDaysYmd(end, 1))}.` : `${PERIOD_AFTER_TEXT[after]}.`);
}

function openPeriodModal(mode) {
  periodModalMode = mode;
  const today = todayString();
  const starting = mode === "start";
  document.getElementById("period-start-choice").classList.toggle("hidden", !starting);
  document.getElementById("period-start-fixed").classList.toggle("hidden", starting);
  document.getElementById("period-title").textContent = starting ? "Start a custom period" : "Change period";
  document.getElementById("confirm-period").textContent = starting ? "Start period" : "Save";
  if (starting) {
    const keep = settings.cycleEnabled === false ? (settings.endlessStartedAt || data.cycleStart) : data.cycleStart;
    document.getElementById("period-today-note").textContent = settings.cycleEnabled === false
      ? `Your endless ledger is saved to History, and the period starts today (${periodShort(today)}) with your balances.`
      : `What's on screen now is saved to History, and the period starts today (${periodShort(today)})${settings.carryOver === false ? "." : " with your balance carried forward."}`;
    document.getElementById("period-keep-title").textContent = `Keep the current start (${periodShort(keep)})`;
    document.getElementById("period-keep-note").textContent = "Everything on screen stays in this period. Only its last day is set.";
    document.querySelector('input[name="period-start"][value="today"]').checked = true;
    // A month from today, as a starting point to change.
    periodEndInput.value = addDaysYmd(periodSlotStart(today, 1), -1);
    periodAfterSelect.value = "repeat";
  } else {
    document.getElementById("period-start-fixed").textContent = `This period started on ${periodShort(data.cycleStart)}. Choose its last day.`;
    const monthOn = addDaysYmd(periodSlotStart(data.cycleStart, 1), -1);
    periodEndInput.value = data.cycleNext ? addDaysYmd(data.cycleNext, -1) : monthOn < today ? today : monthOn;
    periodAfterSelect.value = PERIOD_AFTER_END.includes(settings.customPeriod?.afterEnd) ? settings.customPeriod.afterEnd : "repeat";
  }
  updatePeriodSummary();
  revealSurface(periodModal);
}

periodEndInput.addEventListener("input", updatePeriodSummary);
periodEndInput.addEventListener("change", updatePeriodSummary);
periodAfterSelect.addEventListener("change", updatePeriodSummary);
document.querySelectorAll('input[name="period-start"]').forEach(radio => radio.addEventListener("change", updatePeriodSummary));

document.getElementById("cancel-period").addEventListener("click", () => {
  periodModalMode = null;
  concealSurface(periodModal);
  trackingSelect.value = trackingMode();
});
document.getElementById("confirm-period").addEventListener("click", () => {
  if (!periodModalMode) return;
  const end = periodEndInput.value;
  const problem = periodProblem(periodStartDate(), end);
  if (problem) { showPeriodError(problem); return; }
  const starting = periodModalMode === "start";
  const result = starting
    ? startCustomPeriod(periodStartChoice(), end, periodAfterSelect.value)
    : editCustomPeriod(end, periodAfterSelect.value);
  if (!result.ok) { showPeriodError(result.message); return; }
  periodModalMode = null;
  concealSurface(periodModal);
  afterModeChange();
  showNotice(starting ? `Custom period started - ends ${periodShort(end)}` : `Period now ends ${periodShort(end)}`);
});
document.getElementById("edit-period-btn").addEventListener("click", () => openPeriodModal("edit"));
document.getElementById("period-prompt-choose").addEventListener("click", () => openPeriodModal("edit"));

trackingSelect.addEventListener("change", () => {
  const chosen = trackingSelect.value;
  const current = trackingMode();
  trackingSelect.value = current;
  if (chosen === current) return;
  if (chosen === "custom") { openPeriodModal("start"); return; }
  pendingCycleMode = chosen;
  cycleModeError.textContent = "";
  cycleModeError.classList.add("hidden");
  const toMonthly = chosen === "monthly";
  document.getElementById("cycle-mode-title").textContent = toMonthly
    ? (current === "custom" ? "Go back to monthly?" : "Turn monthly cycles back on?")
    : (current === "custom" ? "Switch to endless tracking?" : "Turn monthly cycles off?");
  let description;
  if (current === "custom" && toMonthly) {
    description = `This period so far is saved to History. A monthly cycle starts today${settings.carryOver === false ? "" : " with your balance carried forward"}. Its first boundary is ${nextCycleStartOf(todayString(), settings.monthStartDay)}.`;
  } else if (current === "custom") {
    description = "Your period's records and balances continue in one ledger with no end date. Rollover, statements, History, carry-forward, and recurring entries pause. Previous records stay safe.";
  } else if (toMonthly) {
    description = `The endless ledger will become a read-only History record. A new cycle starts today with your exact main and wallet balances, without recording them as new income. Its first boundary is ${nextCycleStartOf(todayString(), settings.monthStartDay)} so no two cycles share one History month. Monthly controls will return.`;
  } else {
    description = "Your current records and balances will continue in one ledger. Monthly rollover, statements, History, carry-forward, and recurring cycle entries will pause. Previous archived months stay safe.";
  }
  document.getElementById("cycle-mode-description").textContent = description;
  document.getElementById("confirm-cycle-mode").textContent = toMonthly ? "Start monthly cycle" : "Use endless tracking";
  revealSurface(cycleModeModal);
});
document.getElementById("cancel-cycle-mode").addEventListener("click", () => {
  pendingCycleMode = null;
  concealSurface(cycleModeModal);
  trackingSelect.focus();
});
document.getElementById("confirm-cycle-mode").addEventListener("click", () => {
  if (pendingCycleMode === null) return;
  const fromCustom = trackingMode() === "custom";
  const result = fromCustom
    ? leaveCustomPeriod(pendingCycleMode)
    : switchCycleMode(pendingCycleMode === "monthly");
  if (!result.ok) {
    cycleModeError.textContent = result.message;
    cycleModeError.classList.remove("hidden");
    return;
  }
  if (fromCustom) afterModeChange();
  pendingCycleMode = null;
  concealSurface(cycleModeModal);
  trackingSelect.focus();
});
renderCycleModeUI();
