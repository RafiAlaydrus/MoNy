/* MoNy application, source file 6 of 10: Home figures, the spending chart, due dates and the first render.

   Not a script of its own. app.js fetches all ten files in order and runs them
   as ONE script, exactly as the single file they were cut from ran, so a
   function declared in any file can be called from any other, whichever comes
   first. The order is still the order things happen in at start-up: a file
   may use any CONSTANT or VARIABLE only from earlier files. */

/* =========================
   CALCULATION
========================= */

// Returns the main remaining balance
function getMainRemaining() {
  return mainRemainingOf(data, allWallets());
}

// Counts a money figure to its new value and pulses the card it sits in, so a
// change reads as movement rather than a snap. The previous value and a
// cancellation token live on the element, so any number of cards can use this
// independently - a freshly rendered element simply has no previous value and
// is set instantly.
/* A big figure with its cents set small: "RM 2,060<small>.70</small>". Only
   elements marked data-fig get this; its textContent is exactly what the plain
   write would have produced, so nothing that reads the text can tell. */
function moneyFigureHtml(value) {
  const text = fmt(value);
  const dot = text.lastIndexOf(".");
  return dot === -1
    ? `${esc(cur())} ${text}`
    : `${esc(cur())} ${text.slice(0, dot)}<small>${text.slice(dot)}</small>`;
}

function setMoneyText(el, value) {
  if (el.hasAttribute("data-fig")) {
    el.innerHTML = moneyFigureHtml(value);
    // Long sums step down in size (see style.css) so an eight-digit figure
    // still fits the screen instead of pushing the page sideways.
    const length = el.textContent.length;
    el.dataset.size = length > 16 ? "xlong" : length > 12 ? "long" : "";
  } else el.textContent = `${cur()} ${fmt(value)}`;
}

function animateMoneyTo(el, to) {
  const from = el._shownValue;
  el._shownValue = to;

  if (from === undefined || from === null || from === to || prefersReducedMotion()) {
    setMoneyText(el, to);
    return;
  }

  const card = el.closest(".card");
  if (card) {
    card.classList.remove("card-pulse");
    void card.offsetWidth;
    card.classList.add("card-pulse");
  }

  const token = (el._animToken || 0) + 1;
  el._animToken = token;

  const start = performance.now();
  const duration = 180;
  function tick(now) {
    if (el._animToken !== token) return;
    const p = Math.min((now - start) / duration, 1);
    const eased = 1 - Math.pow(1 - p, 3);
    let frame = from + (to - from) * eased;
    // Counting through fractions would flicker ".xx" on a currency with no cents.
    if (ZERO_DECIMAL_CURRENCIES.has(cur()) && Number.isInteger(moneyValue(from)) && Number.isInteger(moneyValue(to))) {
      frame = Math.round(frame);
    }
    setMoneyText(el, frame);
    if (p < 1) requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
}

/* The bar brightens as more is spent rather than turning red. The three steps
   are colours per theme in style.css - a fixed white here vanished against
   the light theme's pale track once 75% was spent. */
function setSpendLevel(fill, label, pct) {
  fill.dataset.level = pct < 50 ? "low" : pct < 75 ? "mid" : "high";
  label.classList.toggle("is-high", pct >= 75);
}

// Animates the remaining balance toward a new value and pulses the card
function updateRemainingDisplay(to) {
  animateMoneyTo(remainingMoneyEl, to);
}

// Recalculates and renders the remaining balance, bars, and warnings
function daysRemainingInCycle() {
  // Calendar days, not elapsed milliseconds: a cycle containing a clock
  // change is an hour longer or shorter, which rounded up to a whole extra day.
  return Math.max(1, dayIndex(data.cycleNext) - dayIndex(todayString()));
}

function activityIndex() {
  const records = [];
  (data.secondChoice || []).forEach(item => records.push({
    name: item.name, category: item.category || "Others", amount: Number(item.amount) || 0,
    date: item.date, source: "main", sourceLabel: "Main balance",
    /* Money coming back is not income - it cancels earlier spending - so it
       is its own kind rather than green "income". */
    type: isTransferEntry(item) ? "transfer" : isReimbursement(item) ? "returned"
      : item.type === "add" ? "income" : "expense",
    direction: item.type === "add" ? 1 : -1, txId: item.txId
  }));

  allWallets().forEach(wallet => {
    const wd = data.walletData && data.walletData[wallet.id];
    (wd && wd.items || []).forEach(item => records.push({
      name: item.name, category: wallet.name, amount: Number(item.amount) || 0,
      date: item.date, source: wallet.id, sourceLabel: wallet.name,
      /* An "add" is money moved in from the main balance - a transfer, like
         "in"/"out" between wallets. None of them is new income. */
      type: isTransferEntry(item) || item.type === "add" || item.type === "in" || item.type === "out"
        ? "transfer" : "expense",
      direction: isWalletInflow(item) ? 1 : -1, txId: item.txId
    }));
  });

  // Money set aside in a savings goal, or brought back from one.
  (Array.isArray(data.goalMoves) ? data.goalMoves : []).forEach(move => {
    const name = (goalById(move.goalId) || {}).name || move.goalName || "Savings goal";
    records.push({
      name: move.type === "in" ? `Saved to ${name}` : `Taken from ${name}`, category: name,
      amount: Number(move.amount) || 0, date: move.date, source: "main", sourceLabel: "Main balance",
      type: "saving", direction: move.type === "in" ? -1 : 1
    });
  });

  (data.priority || []).filter(bill => bill.paid).forEach(bill => records.push({
    name: bill.name, category: bill.category || "Bills", amount: Number(bill.amount) || 0,
    date: bill.paidAt || bill.date, source: "main", sourceLabel: "Main balance", type: "bill", direction: -1
  }));
  return records.sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
}

function recentDateLabel(value) {
  if (!value) return settings.cycleEnabled === false ? "All time" : "This cycle";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return settings.cycleEnabled === false ? "All time" : "This cycle";
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const then = new Date(date);
  then.setHours(0, 0, 0, 0);
  const days = Math.round((today - then) / 86400000);
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  return entryDateLabel(value).text || (settings.cycleEnabled === false ? "All time" : "This cycle");
}

// Green is for new income only. A transfer only moved between your own
// balances, and money coming back only undoes spending, so both stay neutral.
function activityAmountClass(record) {
  return record.type === "income" ? "amount-in" : "amount-out";
}

function activityTypeLabel(type) {
  return type === "bill" ? "Paid bill" : type === "returned" ? "money back" : type === "saving" ? "savings goal" : type;
}

/* Recent means what has already happened. An entry dated after today is
   allowed, but it is listed after everything up to today rather than pinned
   above it for weeks. */
function recentOrder(records) {
  const end = new Date();
  end.setHours(23, 59, 59, 999);
  const future = record => {
    const time = new Date(record.date).getTime();
    return Number.isFinite(time) && time > end.getTime();
  };
  return [...records.filter(r => !future(r)), ...records.filter(future)];
}

function renderRecentActivity() {
  if (!recentActivity) return;
  const seenTransfers = new Set();
  const records = recentOrder(activityIndex()).filter(record => {
    if (!record.txId) return true;
    if (seenTransfers.has(record.txId)) return false;
    seenTransfers.add(record.txId);
    return true;
  }).slice(0, 5);
  if (!records.length) {
    recentActivity.innerHTML = '<div class="empty-state-rich"><strong>No transactions yet</strong><p>Open Spending to record money in or your first expense.</p><button class="empty-action" type="button">Go to Spending</button></div>';
    recentActivity.querySelector("button").addEventListener("click", () => showTab("spending"));
    recentViewAll.classList.add("hidden");
    return;
  }
  recentViewAll.classList.remove("hidden");
  recentActivity.innerHTML = records.map(record => `
    <div class="recent-row">
      <div class="recent-main"><strong>${esc(record.name)}</strong><span>${esc(record.category)} · ${esc(activityTypeLabel(record.type))}</span></div>
      <div class="recent-side"><strong class="${activityAmountClass(record)}">${record.direction > 0 ? "+" : "−"} ${esc(cur())} ${fmt(record.amount)}</strong><span>${esc(recentDateLabel(record.date))}</span></div>
    </div>`).join("");
}

function activityDateValue(date) {
  const d = new Date(date);
  if (isNaN(d)) return "";
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function renderActivityFinder() {
  if (!activityResults) return;
  const records = activityIndex();
  const wallets = allWallets();
  const sourceValue = activitySource.value;
  activitySource.innerHTML = '<option value="all">All sources</option><option value="main">Main balance</option>' +
    wallets.map(w => `<option value="${esc(w.id)}">${esc(w.name)}</option>`).join("");
  activitySource.value = [...activitySource.options].some(o => o.value === sourceValue) ? sourceValue : "all";

  const categoryValue = activityCategory.value;
  const categories = [...new Set(records.map(r => r.category).filter(Boolean))].sort();
  activityCategory.innerHTML = '<option value="all">All categories</option>' +
    categories.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join("");
  activityCategory.value = categories.includes(categoryValue) ? categoryValue : "all";

  const query = activityQuery.value.trim().toLowerCase();
  const active = activityShowAll || !!query || activityType.value !== "all" || activitySource.value !== "all" ||
    activityCategory.value !== "all" || !!activityFrom.value || !!activityTo.value;
  activityClear.classList.toggle("hidden", !active);
  const invalidDates = !!activityFrom.value && !!activityTo.value && activityFrom.value > activityTo.value;
  activityFrom.setAttribute("aria-invalid", String(invalidDates));
  activityTo.setAttribute("aria-invalid", String(invalidDates));

  if (invalidDates) {
    activitySummary.textContent = "The start date must be on or before the end date.";
    activityResults.innerHTML = '<div class="empty-state-rich"><strong>Check the date range</strong><p>Choose an end date after the start date to see your activity.</p></div>';
    historyPages.delete("activity");
    return;
  }

  if (!active) {
    activitySummary.textContent = settings.cycleEnabled === false
      ? "Use search or a filter to find activity across all time."
      : "Use search or a filter to find activity across this cycle.";
    activityResults.innerHTML = records.length
      ? '<div class="empty-state-rich"><strong>Find your activity</strong><p>Search a name or choose a filter to find expenses, income, wallet transfers, and paid bills.</p></div>'
      : '<div class="empty-state-rich"><strong>Your activity starts here</strong><p>Record an expense, add money, or pay a bill. You can find it here whenever you need it.</p></div>';
    historyPages.delete("activity");
    return;
  }

  const scope = JSON.stringify([query, activityType.value, activitySource.value, activityCategory.value,
    activityFrom.value, activityTo.value]);
  const filtered = records.filter(record => {
    const date = activityFrom.value || activityTo.value ? activityDateValue(record.date) : "";
    return (!query || `${record.name} ${record.category} ${record.sourceLabel}`.toLowerCase().includes(query)) &&
      (activityType.value === "all" || record.type === activityType.value) &&
      (activitySource.value === "all" || record.source === activitySource.value) &&
      (activityCategory.value === "all" || record.category === activityCategory.value) &&
      (!activityFrom.value || date >= activityFrom.value) && (!activityTo.value || date <= activityTo.value);
  });

  activitySummary.textContent = `${filtered.length} ${filtered.length === 1 ? "result" : "results"} from ${records.length} records`;
  if (!filtered.length) {
    activityResults.innerHTML = '<div class="empty-state-rich"><strong>No matching activity</strong><p>Try a broader search or clear one of the filters.</p></div>';
    historyPages.delete("activity");
    return;
  }
  activityResults.innerHTML = "";
  renderPagedRecords(activityResults, "activity", filtered, record => {
    const result = document.createElement("div");
    result.className = "activity-result";
    result.innerHTML = `
      <div class="activity-result-main">
        <div class="activity-result-name">${esc(record.name)}</div>
        <div class="activity-result-meta">${esc(record.category)} · ${esc(record.sourceLabel)}</div>
      </div>
      <div class="activity-result-amount ${activityAmountClass(record)}">${record.direction > 0 ? "+" : "−"} ${esc(cur())} ${fmt(record.amount)}</div>
      <div class="activity-result-meta">${esc(activityTypeLabel(record.type))}</div>
      <div class="activity-result-date">${esc(entryDateLabel(record.date).text)}</div>`;
    return result;
  }, 0, scope);
}

let activityShowAll = false;

if (activityResults) {
  [activityQuery, activityType, activitySource, activityCategory, activityFrom, activityTo].forEach(control => {
    control.addEventListener(control === activityQuery ? "input" : "change", renderActivityFinder);
  });
  activityClear.addEventListener("click", () => {
    activityShowAll = false;
    activityQuery.value = ""; activityType.value = "all"; activitySource.value = "all";
    activityCategory.value = "all"; activityFrom.value = ""; activityTo.value = "";
    renderActivityFinder(); activityQuery.focus();
  });

  function openActivityFinder(showAll = false) {
    activityShowAll = showAll;
    renderActivityFinder();
    revealSurface(activityModal);
    requestAnimationFrame(() => activityQuery.focus());
  }
  activityToggle.addEventListener("click", () => openActivityFinder(false));
  recentViewAll.addEventListener("click", () => openActivityFinder(true));
  activityClose.addEventListener("click", () => {
    concealSurface(activityModal);
    activityToggle.focus();
  });
  activityModal.addEventListener("click", event => {
    if (event.target === activityModal) {
      concealSurface(activityModal);
      activityToggle.focus();
    }
  });
}

/* Balance now against balance once every outstanding bill is ticked, plus the
   dim bar segment that shows the same thing.

   Hidden entirely when nothing is owed, because the two figures are then
   identical and repeating them says nothing. It reappears the moment a bill
   is unticked.

   Nothing here moves money. The projection is a forecast, so the real bar and
   the real figure above are left exactly as they are and the projection is
   drawn behind them. */
function renderProjection() {
  const line = document.getElementById("projection-line");
  const bar = document.getElementById("spend-bar-projected");
  if (!line || !bar) return;

  const owed = moneyValue(unpaidPriorityOf(data));
  if (monthIsUnset(data) || owed <= 0) {
    line.classList.add("hidden");
    bar.classList.add("hidden");
    return;
  }

  const projected = moneyValue(projectedRemainingOf(data, allWallets()));

  /* Only the forecast. The balance it starts from is the hero figure directly
     above, so repeating it here would print the same number twice. */
  line.textContent = projected < 0
    ? `After bills: overspent by ${cur()} ${fmt(-projected)}`
    : `After bills: ${cur()} ${fmt(projected)}`;
  line.classList.remove("hidden");

  /* The dim segment reaches the point the bar WILL sit at once the bills are
     paid, measured on the same scale as the real fill so the two line up.
     Clamped to 100%: a projection past the income has nowhere further to go
     on the bar, and the figure beside it already says overspent. */
  const income = totalIncomeOf(data, allWallets());
  if (!income || income <= 0) {
    bar.classList.add("hidden");
    return;
  }
  // Spending once the bills are paid - wallet money excluded, like the bar.
  const reserved = Math.max(spendingBreakdownOf(data, allWallets()).inWallets, 0);
  const projectedPct = Math.min(Math.max(((income - projected - reserved) / income) * 100, 0), 100);
  bar.style.width = `${projectedPct}%`;
  bar.classList.remove("hidden");
}

function calculateRemaining(skipChart = false) {
  renderIncome();
  renderBackupReminder();
  updateBillsProgress();
  renderProjection();
  renderDailyLine();
  renderRail();
  renderDueSoon();
  renderUnpaidCarry();
  renderRolloverBlocked();
  renderActivityFinder();
  renderRecentActivity();

  const incomeTotal = totalIncomeOf(data, allWallets());
  // Any set income counts, zero included - a spending-only cycle is started.
  const hasIncome = incomeTotal !== null;
  renderGoals(hasIncome);
  setupMonth.classList.toggle("hidden", hasIncome);
  homeSummary.classList.toggle("hidden", !hasIncome && incomeInput.classList.contains("hidden"));
  cycleSummary.classList.toggle("hidden", !hasIncome);
  recentSection.classList.toggle("hidden", !hasIncome);

  /* monthIsUnset rather than a bare income check: on the 1st, income is null
     while carry-over is not, and that month has a real balance to show. A
     plain `income === null` test here would blank the card and make the
     carried money look like it had vanished all over again. */
  if (!hasIncome) {
    remainingMoneyEl._shownValue = 0;
    setMoneyText(remainingMoneyEl, 0);
    chartSection?.classList.add("hidden");
    return;
  }

  let remaining = moneyValue(getMainRemaining());

  updateRemainingDisplay(remaining);

  const income = moneyValue(totalIncomeOf(data, allWallets()));
  const breakdown = spendingBreakdownOf(data, allWallets());
  const reserved = moneyValue(Math.max(breakdown.inWallets, 0));
  document.getElementById("summary-spent").textContent = `${cur()} ${fmt(breakdown.spent)}`;
  document.getElementById("summary-bills").textContent = `${cur()} ${fmt(unpaidPriorityOf(data))}`;
  /* In MoNy: everything MoNy says you still hold - Available, what is left in
     wallets and what sits in savings goals - so it can be checked against a
     bank balance. Added in whole cents. */
  const inMonyCents = moneyCents(getMainRemaining()) + moneyCents(breakdown.inWallets) +
    goalsList().reduce((sum, g) => sum + moneyCents(g.saved), 0);
  /* Same form as Available ("RM −150.00"), so a negative never reads two ways. */
  document.getElementById("summary-in-mony").textContent = `${cur()} ${fmt(inMonyCents / 100)}`;
  /* Real spending only. Money moved into a wallet has left the Available
     figure but has not been spent, so counting it here made the bar read
     "40% spent" beside a Spent figure of RM 12. */
  /* With no income there is no percentage to give: any spending at all is
     the whole of it, and the label says the amount instead of "0% spent". */
  const pct = income > 0
    ? Math.min(Math.max((breakdown.spent / income) * 100, 0), 100)
    : breakdown.spent > 0 ? 100 : 0;
  const fill = document.getElementById("spend-bar-fill");
  const label = document.getElementById("spend-bar-label");
  const limitMark = document.getElementById("spend-bar-limit");

  fill.style.width = `${pct}%`;
  label.textContent = income > 0 ? `${Math.round(pct)}% spent` : `${cur()} ${fmt(breakdown.spent)} spent`;

  setSpendLevel(fill, label, pct);

  if (settings.cycleEnabled !== false && settings.budgetLimit && income > 0) {
    // The spending at which Available would reach the limit, given what is
    // already set aside in wallets.
    const limitSpendPct = ((income - reserved - settings.budgetLimit) / income) * 100;
    limitMark.style.left = `${Math.min(Math.max(limitSpendPct, 0), 100)}%`;
    limitMark.classList.remove("hidden");
  } else {
    limitMark.classList.add("hidden");
  }

  const warningEl = document.getElementById("budget-warning");
  if (warningEl) {
    // Being overspent is the more serious state, so it takes precedence over
    // the budget-limit warning
    if (remaining < 0) {
      warningEl.textContent = `Overspent by ${cur()} ${fmt(-remaining)}`;
      warningEl.classList.remove("hidden");
    } else if (settings.cycleEnabled !== false && settings.budgetLimit && remaining <= settings.budgetLimit) {
      warningEl.textContent = `Warning: Available is below ${cur()} ${fmt(settings.budgetLimit)}`;
      warningEl.classList.remove("hidden");
    } else {
      warningEl.classList.add("hidden");
    }
  }
  const showChart = settings.showChart && income > 0 && breakdown.spent > 0;
  chartSection.classList.toggle("hidden", !showChart);
  if (!skipChart && showChart) renderChart();
}


/* =========================
   CHART
========================= */

/* Canvases with a retry currently armed, keyed by name. A canvas that failed
   to measure arms exactly one retry, not one per failed draw. */
const canvasRetries = new Set();

/* Draws `draw()` as soon as `canvas` actually has a layout box.
 *
 * fitCanvas() declines to draw into a zero-sized box, which is correct. What
 * was missing is that nothing tried again, so a single bad measurement left a
 * chart blank for the life of the page. The trend chart in History is what
 * hits this now - it is opened and drawn in the same tick. (The summary chart
 * used to as well, until it stopped being a canvas.)
 *
 * `wanted()` is re-checked each tick so a retry stands down when whatever it
 * was drawing for has gone away - the chart switched off, History closed -
 * rather than polling on and eventually drawing into a hidden view.
 */
function retryDrawWhenMeasurable(key, canvas, draw, wanted) {
  if (!canvas || canvasRetries.has(key)) return;
  canvasRetries.add(key);

  /* ~3 seconds at 100ms. Bounded, so a canvas that genuinely never gets a box
     stops asking instead of polling for the life of the page. */
  let triesLeft = 30;
  let observer = null;
  let timer = null;

  const done = () => {
    canvasRetries.delete(key);
    if (observer) { observer.disconnect(); observer = null; }
    if (timer) { clearTimeout(timer); timer = null; }
  };

  const attempt = () => {
    if (!canvasRetries.has(key)) return true;
    if (!wanted()) { done(); return true; }
    const r = canvas.getBoundingClientRect();
    if (!Math.round(r.width) || !Math.round(r.height)) return false;
    done();
    draw();
    return true;
  };

  /* setTimeout rather than requestAnimationFrame, deliberately. rAF does not
     fire while the document is hidden - and an installed PWA cold-starting
     behind its splash screen is exactly the case this exists to rescue, so a
     paint-driven retry would sit there un-fired for the whole launch.
     Re-armed rather than tried once, because the box can arrive ticks late. */
  const tick = () => {
    timer = null;
    if (attempt()) return;
    if (--triesLeft <= 0) { done(); return; }
    timer = setTimeout(tick, 100);
  };
  timer = setTimeout(tick, 0);

  /* A ResizeObserver alongside, for a box that arrives after the budget: a
     canvas going from zero to a real size IS a resize. Whichever gets there
     first disconnects the other. */
  if (typeof ResizeObserver === "function") {
    observer = new ResizeObserver(() => { attempt(); });
    observer.observe(canvas);
  }
}

/* Builds the spending breakdown: one horizontal stacked bar, and a row per
   segment underneath carrying the exact figure.

   It is plain DOM, not a canvas. The donut this replaced needed the canvas
   sized in CSS, its backing store rewritten for the device pixel ratio, a
   retry for the case where it was measured before it had a layout box, and a
   redraw whenever any of that changed. A stack of divs has none of those
   failure modes, reflows on its own, and is sharp at any pixel ratio. */
function renderChart() {
  if (!settings.showChart || !chartBar || !chartLegend || !chartTotal) return;

  const income = totalIncomeOf(data, allWallets()) || 0;

  if (income === 0) {
    animateMoneyTo(chartTotal, 0);
    chartBar.innerHTML = '<div class="chart-bar-empty"></div>';
    chartBar.setAttribute("aria-label", "No spending data yet");
    chartLegend.innerHTML =
      '<p class="chart-empty">Set your income to get started.</p>';
    return;
  }

  /* allWallets() rather than activeWallets(): a closed wallet's spending is
     still spending, and dropping it here would shrink the bar below the income
     it is dividing up. */
  const breakdown = spendingBreakdownOf(data, allWallets());

  /* Wallet segments are keyed by NAME, because that is how monthTotalsOf files
     them under categories. The consequence is that closing a wallet and making
     a new one with the same name merges the two here. */
  const walletColorMap = {};
  allWallets().forEach((w, i) => { walletColorMap[w.name] = walletColor(i); });

  const spent = breakdown.spent;
  const inWallets = Math.max(breakdown.inWallets, 0);

  /* rawRemaining keeps its sign for the overspend check; `remaining` is the
     clamped version used for the segment, since a negative width would make
     the bar's proportions meaningless. */
  const rawRemaining = moneyValue(getMainRemaining());
  const remaining = Math.max(rawRemaining, 0);

  // Biggest first, so the bar reads left to right in order of size and the
  // rows underneath rank the month's spending without the eye having to sort.
  const segments = Object.entries(breakdown.categories)
    .sort((a, b) => b[1] - a[1])
    .map(([label, amount]) => ({
      label,
      amount,
      color: walletColorMap[label] || categoryColor(label),
    }));

  const spentCount = segments.length;

  // Money budgeted to a wallet has left the main balance but is not spent yet.
  if (inWallets > 0) {
    segments.push({ label: "In wallets", amount: inWallets, color: CHART_IN_WALLETS_COLOR });
  }

  if (remaining > 0) {
    segments.push({ label: "Available", amount: remaining, color: CHART_REMAINING_COLOR });
  }

  /* An overspend gets no segment - it is not a share of income - but the rows
     have to say so, otherwise the bar silently looks like a full division of
     money that was never there. */
  const overspentBy = rawRemaining < 0 ? -rawRemaining : 0;

  // Income set but nothing moved yet: one full Remaining segment, rather than
  // dividing by a total of zero below.
  if (segments.length === 0) {
    segments.push({ label: "Available", amount: income, color: CHART_REMAINING_COLOR });
  }

  /* Widths are shares of the segments' own sum, NOT of income. The two are
     equal in a balanced month, and when overspent the overspend is
     deliberately absent from `segments` - so dividing by income would leave
     the bar short of full. */
  const total = segments.reduce((sum, s) => sum + s.amount, 0);

  animateMoneyTo(chartTotal, spent);

  /* flex-grow rather than a width percentage, so the 2px gaps between segments
     come out of the track instead of pushing the last one off the end.
     min-width keeps a very small category visible as a sliver: it is the whole
     reason this is a bar and not a donut, where a 1% category was a third of a
     degree and simply could not be drawn. */
  chartBar.innerHTML = segments.map((s, index) => `
    <span class="chart-bar-seg chart-segment-enter"
          style="--chart-delay:${Math.min(index * 32, 160)}ms;flex-grow:${(s.amount / total) * 1000};background:${s.color}"></span>
  `).join("");

  chartBar.setAttribute("aria-label",
    `Spending breakdown: ${segments.map(s => `${s.label} ${cur()} ${fmt(s.amount)}`).join(", ")}` +
    (overspentBy > 0 ? `, overspent by ${cur()} ${fmt(overspentBy)}` : ""));

  /* The rows are the readable half of this chart, so every segment gets its
     exact figure - this is a table, not a label on every point in a plot.
     `spentCount` marks where the spending ends and the greyscale
     not-yet-spent rows begin. */
  chartLegend.innerHTML = segments.map((s, i) => `
    <div class="legend-item chart-legend-enter${i === spentCount && spentCount > 0 ? " legend-divide" : ""}" style="--chart-delay:${Math.min((i + 1) * 32, 190)}ms">
      <div class="legend-left">
        <span class="legend-dot" style="background:${s.color}"></span>
        <span>${esc(s.label)}</span>
      </div>
      <span class="legend-amount">${esc(cur())} ${fmt(s.amount)}</span>
    </div>
  `).join("") + (overspentBy > 0 ? `
    <div class="legend-item legend-overspent">
      <div class="legend-left">
        <span class="legend-dot" style="background:${CHART_OVERSPENT_COLOR}"></span>
        <span>Overspent</span>
      </div>
      <span class="legend-amount">${esc(cur())} ${fmt(overspentBy)}</span>
    </div>
  ` : "");
}


/* =========================
   DUE DATES, DAILY LINE, UNPAID CARRY

   Three read-mostly features that never move money: a due date is a label on a
   bill, the daily figure is a forecast, and carrying an unpaid bill forward
   adds an UNPAID bill (no balance changes until it is ticked). They sit before
   INITIAL RENDER because calculateRemaining() first runs there, so the
   constants below must already exist.
========================= */

const DUE_SOON_DAYS = 7;
const DUE_SOON_MAX = 3;
const UNPAID_DISMISSED_KEY = "mony-unpaid-dismissed";

// Whole days since 1970 for a YYYY-MM-DD string. UTC, so a daylight-saving
// change can never make a day 23 or 25 hours long.
function dayIndex(ymd) {
  const [y, m, d] = ymd.split("-").map(Number);
  return Date.UTC(y, m - 1, d) / 86400000;
}

/* How a bill's due date reads today. Unpaid bills count down and then turn
   "Overdue"; a paid bill just shows its date, because it is no longer owed. */
function dueInfo(due, paid) {
  if (!isValidYmd(due)) return null;
  const today = todayString();
  const days = dayIndex(due) - dayIndex(today);
  const [y, m, d] = due.split("-").map(Number);
  const date = new Date(y, m - 1, d).toLocaleDateString("en-GB",
    y === Number(today.slice(0, 4))
      ? { day: "numeric", month: "short" }
      : { day: "numeric", month: "short", year: "numeric" });
  if (paid) return { text: `Due ${date}`, overdue: false, days };
  if (days < 0) return { text: `Overdue ${-days} ${days === -1 ? "day" : "days"}`, overdue: true, days };
  if (days === 0) return { text: "Due today", overdue: false, days };
  if (days === 1) return { text: "Due tomorrow", overdue: false, days };
  if (days < 7) return { text: `Due in ${days} days`, overdue: false, days };
  return { text: `Due ${date}`, overdue: false, days };
}

/* Where a due DAY (1-31) falls inside the cycle that starts on `cycleStart`:
   that day of the start month if it has not passed yet, otherwise of the next
   month. Both helpers come from money.js and already clamp, so a due day of 31
   becomes the 28th in February. */
function dueDateInCycle(cycleStart, day) {
  const [y, m] = cycleStart.split("-").map(Number);
  const inStartMonth = cycleStartInMonth(y, m, day);
  return inStartMonth >= cycleStart ? inStartMonth : nextCycleStartOf(cycleStart, day);
}

/* The day of the month a bill is MEANT for, 1-31. Stored beside the date
   because a date cannot say it: a bill due on the 31st shows the 28th in
   February, and reading the day back out of that date made it the 28th in
   every cycle after. A bill saved before this existed has no stored day and
   falls back to the day in its date. */
function billDueDay(bill) {
  const stored = bill.dueDay;
  if (Number.isInteger(stored) && stored >= 1 && stored <= 31) return stored;
  return isValidYmd(bill.due) ? Number(bill.due.slice(8, 10)) : undefined;
}

/* Sets or clears a bill's due date together with its day. A save that leaves
   the date as it was keeps the stored day, since the date may be a clamped
   version of it. */
function setBillDue(bill, due) {
  if (!due) { delete bill.due; delete bill.dueDay; return; }
  if (due !== bill.due || !Number.isInteger(bill.dueDay)) bill.dueDay = Number(due.slice(8, 10));
  bill.due = due;
}

// A bill copied into a new cycle keeps its due DAY, not last cycle's date.
function carriedDue(bill, cycleStart) {
  const day = billDueDay(bill);
  return day === undefined ? undefined : dueDateInCycle(cycleStart, day);
}

// A bill's due fields for a copy of it in a new cycle.
function carriedDueFields(bill, cycleStart) {
  const due = carriedDue(bill, cycleStart);
  return due ? { due, dueDay: billDueDay(bill) } : {};
}

/* Safe to spend per day: what is left once every unpaid bill is covered, spread
   over the days that remain, today included. Rounded DOWN, so it can only ever
   understate. Hidden when there is nothing safe to show - no cycle end in
   endless mode, no income yet, or nothing left after bills (the overspent
   warnings already say that). */
function renderDailyLine() {
  const line = document.getElementById("daily-line");
  if (!line) return;
  /* Past the cycle's end (a rollover that is still stuck) there is no day
     left to budget for; "last day" would be false. */
  if (settings.cycleEnabled === false || !data.cycleNext || monthIsUnset(data) || todayString() >= data.cycleNext) {
    line.classList.add("hidden");
    return;
  }
  const projected = moneyValue(projectedRemainingOf(data, allWallets()));
  const days = daysRemainingInCycle();
  const perDay = ZERO_DECIMAL_CURRENCIES.has(cur())
    ? Math.floor(projected / days)
    : Math.floor(moneyCents(projected) / days) / 100;
  if (projected <= 0 || perDay <= 0) {
    line.classList.add("hidden");
    return;
  }
  line.textContent = days === 1
    ? `${cur()} ${fmt(projected)} left today · last day`
    : `${cur()} ${fmt(perDay)} a day · ${days} days left`;
  line.classList.remove("hidden");
}

// Unpaid bills due within a week (or already overdue), soonest first.
function renderDueSoon() {
  const section = document.getElementById("due-soon-section");
  const list = document.getElementById("due-soon-list");
  if (!section || !list) return;
  const limit = dayIndex(todayString()) + DUE_SOON_DAYS;
  const bills = (data.priority || [])
    .filter(b => !b.paid && isValidYmd(b.due) && dayIndex(b.due) <= limit)
    .sort((a, b) => a.due.localeCompare(b.due))
    .slice(0, DUE_SOON_MAX);
  // Same rule as Recent Activity: nothing on Home until the month has income.
  const show = bills.length > 0 && !monthIsUnset(data);
  section.classList.toggle("hidden", !show);
  if (!show) { list.innerHTML = ""; return; }
  list.innerHTML = bills.map(bill => {
    const info = dueInfo(bill.due, false);
    return `
    <div class="recent-row">
      <div class="recent-main"><strong>${esc(bill.name)}</strong><span>${esc(bill.category)}</span></div>
      <div class="recent-side"><strong>${esc(cur())} ${fmt(bill.amount)}</strong><span class="${info.overdue ? "is-overdue" : ""}">${esc(info.text)}</span></div>
    </div>`;
  }).join("");
}

const dueSoonViewAll = document.getElementById("due-soon-view-all");
if (dueSoonViewAll) dueSoonViewAll.addEventListener("click", () => showTab("bills"));

/* Bills that were still unpaid when the newest archived cycle closed, minus any
   whose name is already on this cycle's list - so a recurring bill, or "Copy
   last cycle's bills", never produces a duplicate or a pointless card. Null
   when there is nothing to offer. */
function unpaidCarryCandidates() {
  if (settings.cycleEnabled === false) return null;
  const keys = sortedArchiveKeys();
  if (!keys.length) return null;
  const key = keys[keys.length - 1];
  let dismissed = "";
  try { dismissed = localStorage.getItem(UNPAID_DISMISSED_KEY) || ""; } catch (_) { /* a notice only */ }
  if (dismissed === key) return null;
  const closed = normalizeArchiveEntry(archive[key]);
  const have = new Set((data.priority || []).map(b => String(b.name).trim().toLowerCase()));
  const missing = ((closed.data && closed.data.priority) || [])
    .filter(b => !b.paid && !have.has(String(b.name).trim().toLowerCase()));
  return missing.length ? { key, missing } : null;
}

function rememberUnpaidDismissed(key) {
  try { localStorage.setItem(UNPAID_DISMISSED_KEY, key); } catch (_) { /* a notice only */ }
}

function renderUnpaidCarry() {
  const card = document.getElementById("unpaid-carry");
  if (!card) return;
  const found = unpaidCarryCandidates();
  card.classList.toggle("hidden", !found);
  if (!found) return;
  const { key, missing } = found;
  const total = moneyValue(missing.reduce((sum, b) => sum + Number(b.amount), 0));
  const names = missing.slice(0, 3).map(b => b.name).join(", ") + (missing.length > 3 ? ` and ${missing.length - 3} more` : "");
  document.getElementById("unpaid-carry-title").textContent =
    `${missing.length} unpaid ${missing.length === 1 ? "bill" : "bills"} last cycle`;
  document.getElementById("unpaid-carry-text").textContent =
    `${names} ${missing.length === 1 ? "was" : "were"} not paid when ${monthLabel(key)} closed (${cur()} ${fmt(total)}).` +
    (data.priorityLocked ? " Unlock Bills to add them to this cycle." : "");
  // A locked list is never bypassed: the lock exists to stop unplanned edits.
  document.getElementById("unpaid-carry-add").classList.toggle("hidden", !!data.priorityLocked);
}

document.getElementById("unpaid-carry-dismiss").addEventListener("click", () => {
  const found = unpaidCarryCandidates();
  if (found) rememberUnpaidDismissed(found.key);
  renderUnpaidCarry();
});

document.getElementById("unpaid-carry-add").addEventListener("click", () => {
  const found = unpaidCarryCandidates();
  if (!found || data.priorityLocked) return;
  const added = found.missing.map(b => {
    const bill = { name: b.name, category: b.category, amount: b.amount, paid: false, date: new Date().toISOString() };
    return Object.assign(bill, carriedDueFields(b, data.cycleStart));
  });
  data.priority.push(...added);
  if (!saveData()) { data.priority.splice(-added.length); return; }
  rememberUnpaidDismissed(found.key);
  renderPriority();
  updateCopyLastBtn();
  calculateRemaining();
  showNotice(`${added.length} ${added.length === 1 ? "bill" : "bills"} added to this cycle`);
});

/* A cycle that ended but could not be closed. Shown on Home for as long as the
   rollover stays stuck, with a retry and the way out that always works:
   exporting a backup. Reuses the backup reminder's card. */
function renderRolloverBlocked() {
  const card = document.getElementById("rollover-blocked");
  if (!card) return;
  const stuck = !!rolloverBlocked && settings.cycleEnabled !== false && todayString() >= data.cycleNext;
  card.classList.toggle("hidden", !stuck);
  if (stuck) document.getElementById("rollover-blocked-text").textContent = rolloverBlocked.message;
}

document.getElementById("rollover-retry").addEventListener("click", () => {
  if (checkCycleRollover()) return;
  if (rolloverBlocked) showNotice("Still couldn't close this cycle.");
});
document.getElementById("rollover-export").addEventListener("click", () => {
  document.getElementById("export-data-btn").click();
});

/* The month rail: one tick per day of this cycle, today in the accent, and a
   dot under each tick that has an unpaid bill due. A picture of the calendar
   and the bills' due dates, nothing more - it keeps no state of its own.

   The ticks are only rebuilt when the cycle or today changes (so the rise-in
   plays once, not on every edit); the dots are cheap and redrawn every time. */
function renderRail() {
  const rail = document.getElementById("month-rail");
  if (!rail) return;
  if (settings.cycleEnabled === false || !data.cycleStart || !data.cycleNext || monthIsUnset(data)) {
    rail.classList.add("hidden");
    return;
  }
  const first = dayIndex(data.cycleStart);
  const days = dayIndex(data.cycleNext) - first;
  if (!(days >= 2)) { rail.classList.add("hidden"); return; }

  const today = dayIndex(todayString());
  const todayAt = Math.min(Math.max(today - first, 0), days - 1);
  const ticks = document.getElementById("rail-ticks");
  const key = `${data.cycleStart}|${days}|${todayAt}`;
  if (ticks._key !== key) {
    ticks._key = key;
    let html = "";
    for (let i = 0; i < days; i++) {
      html += `<i class="${i < todayAt ? "past" : i === todayAt ? "today" : ""}" style="--i:${i}"></i>`;
    }
    ticks.innerHTML = html;
  }

  // One dot per day with an unpaid bill; red when any of that day's bills is overdue.
  const marks = new Map();
  (data.priority || []).forEach(bill => {
    if (bill.paid || !isValidYmd(bill.due)) return;
    const at = dayIndex(bill.due) - first;
    if (at < 0 || at >= days) return;
    marks.set(at, marks.get(at) || dayIndex(bill.due) < today);
  });
  document.getElementById("rail-dots").innerHTML = [...marks].map(([at, late]) =>
    `<b class="${late ? "late" : ""}" style="left:calc(${at} * (100% - 2px) / ${days - 1} + 1px)"></b>`).join("");

  const label = date => date.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  const end = new Date(`${data.cycleNext}T00:00:00`);
  end.setDate(end.getDate() - 1);
  document.getElementById("rail-start").textContent = label(new Date(`${data.cycleStart}T00:00:00`));
  document.getElementById("rail-end").textContent = label(end);
  rail.setAttribute("aria-label", `Day ${todayAt + 1} of ${days} in this cycle`);
  rail.classList.remove("hidden");
}

/* What changes with the calendar alone. Run when the app returns to the
   foreground, so a phone left open overnight does not keep yesterday's "due in
   3 days" or yesterday's days-left count. Narrow on purpose - it rebuilds none
   of the lists and so cannot disturb anything half typed. */
function refreshDateDriven() {
  renderDailyLine();
  renderRail();
  renderDueSoon();
  priorityList.querySelectorAll("li").forEach(li => {
    if (li._bill) li.querySelector(".bill-meta").innerHTML = billMetaHtml(li._bill);
  });
}

/* =========================
   INITIAL RENDER
========================= */

wireDateInput(scDate);
applyDateLimits(scDate);
wireDateInput(document.getElementById("pb-due"));
renderCurrencyPlaceholders();

const scTableEl = scTable.closest("table");
scTableEl.parentNode.insertBefore(buildTableToggle("secondChoice", scTableEl), scTableEl);

renderIncome();
renderPriority();
renderWallets();
renderSecondChoice();
updatePriorityLockUI();
calculateRemaining();

const appLoading = document.getElementById("app-loading");
if (appLoading) {
  requestAnimationFrame(() => {
    appLoading.classList.add("is-ready");
    setTimeout(() => appLoading.remove(), MOTION_FAST_MS);
  });
}

/* =========================
   SAVINGS GOALS

   A goal is a name, a target and an optional date. Its balance (goal.saved)
   lives in settings, outside the month, so goal money survives every
   rollover whatever "Carry balance forward" says. Moving money in or out is
   also written to this month's goalMoves, which is how the month's own books
   still add up: income = spent + in wallets + into goals + available.
   Both writes go through runMoneyAction, so they are saved together or not at
   all.
========================= */

const goalsSection = document.getElementById("goals-section");
const goalsListEl = document.getElementById("goals-list");
const goalModal = document.getElementById("goal-modal");
const goalSheet = document.getElementById("goal-sheet");
const goalDone = document.getElementById("goal-done");
const goalAmountInput = document.getElementById("goal-amount");
// A function, not a const: renderGoals can run before this file has finished loading.
function maxGoals() { return 20; }
let editingGoalId = null;   // null while creating, the goal's id while editing
let openGoalId = null;      // the goal shown in the sheet

function goalsList() { return Array.isArray(settings.goals) ? settings.goals : []; }
function goalById(id) { return goalsList().find(g => g.id === id) || null; }
function goalPct(g) {
  const target = moneyCents(g.target);
  return target > 0 ? Math.min(100, Math.floor(moneyCents(g.saved) * 100 / target)) : 0;
}
function goalMonthYear(ymd) {
  return new Date(ymd + "T00:00:00").toLocaleString("en", { month: "short", year: "numeric" });
}

/* What it takes to get there. With a date, the amount to put away each month,
   counting this month and the target's month; without one, what is left. */
function goalHint(g, today = todayString()) {
  const left = moneyCents(g.target) - moneyCents(g.saved);
  if (left <= 0) return "Goal reached";
  const togo = `${cur()} ${fmt(left / 100)} to go`;
  if (!g.by) return togo;
  if (g.by < today) return `${togo} · the target date has passed`;
  const [ty, tm] = today.split("-").map(Number);
  const [by, bm] = g.by.split("-").map(Number);
  const months = (by * 12 + bm) - (ty * 12 + tm) + 1;
  if (months <= 1) return `${cur()} ${fmt(left / 100)} more by ${periodShort(g.by)}`;
  return `${cur()} ${fmt(Math.ceil(left / months) / 100)} a month to reach it by ${goalMonthYear(g.by)}`;
}

/* ---- Coin jars ----
   Each goal is a glass jar holding a stack of coins: the stack's height is
   how much of the target is saved. Purely a picture of goal.saved - nothing
   here reads or writes money. */
/* Function declarations only, no top-level const: renderGoals runs during
   startup before this file's consts exist, and touching one there throws. */
function jarMaxCoins(large) { return large ? 16 : 14; }
function jarJitter(i, large) { return (((i * 37) % 7) - 3) * (large ? 1.4 : 1); }
function jarCoinCount(g, large) {
  const max = jarMaxCoins(large);
  const saved = moneyCents(g.saved), target = moneyCents(g.target);
  if (saved <= 0 || target <= 0) return 0;
  if (saved >= target) return max;
  // Any money shows at least one coin; short of the target never looks full.
  return Math.min(max - 1, Math.max(1, Math.round(saved / target * max)));
}
function jarCoinHtml(i, large) {
  const step = large ? 8 : 6;
  const jitter = jarJitter(i, large);
  return `<i class="goal-coin" style="bottom:${i * step}px;--jx:${jitter}px"></i>`;
}
function goalJarHtml(g, large, id) {
  const n = jarCoinCount(g, large);
  const full = n >= jarMaxCoins(large);
  let coins = "";
  for (let i = 0; i < n; i++) coins += jarCoinHtml(i, large);
  return `<div${id ? ` id="${id}"` : ""} class="goal-jar${large ? " goal-jar-large" : ""}${full ? " goal-jar-full" : ""}" data-coins="${n}" aria-hidden="true">` +
    `<span class="goal-jar-lid"></span><span class="goal-jar-glass"><span class="goal-jar-stack">${coins}</span></span>` +
    (full ? '<span class="goal-jar-badge">FULL</span>' : "") + `</div>`;
}
/* Coins drop in (money added) or lift out (money taken) between two counts.
   The jar is already drawn at the new count. Returns how long it runs. */
function animateGoalJar(jar, from, to) {
  if (!jar || from === to || prefersReducedMotion() || typeof jar.animate !== "function") return 0;
  const large = jar.classList.contains("goal-jar-large");
  const step = large ? 8 : 6;
  const height = jar.offsetHeight || 100;
  const stack = jar.querySelector(".goal-jar-stack");
  const coins = stack.querySelectorAll(".goal-coin");
  const gap = 150, fall = 620;
  if (to > from) {
    const first = Math.max(from, to - 5);   // at most five coins fall; any more are just there
    for (let i = first; i < to; i++) {
      const k = i - first, x = jarJitter(i, large) + "px";
      coins[i]?.animate([
        { transform: `translate(${x}, ${-(height - i * step) - 12}px) rotateX(70deg) rotate(-18deg)`, opacity: 1 },
        { transform: `translate(${x}, 0) rotateX(0) rotate(0)`, offset: .75 },
        { transform: `translate(${x}, -5px)`, offset: .87 },
        { transform: `translate(${x}, 0)` }
      ], { duration: fall, delay: k * gap, easing: "cubic-bezier(.5,0,.75,0)", fill: "backwards" });
    }
    return (to - first - 1) * gap + fall;
  }
  const lifted = Math.min(from - to, 5);
  for (let k = 0; k < lifted; k++) {
    const i = from - 1 - k, x = jarJitter(i, large) + "px";
    stack.insertAdjacentHTML("beforeend", jarCoinHtml(i, large));
    const ghost = stack.lastElementChild;
    ghost.animate([
      { transform: `translate(${x}, 0)`, opacity: 1 },
      { transform: `translate(${x}, ${-(height - i * step) - 12}px) rotate(14deg)`, opacity: 0 }
    ], { duration: 520, delay: k * 110, easing: "cubic-bezier(.25,.6,.4,1)", fill: "both" }).finished
      .then(() => ghost.remove(), () => ghost.remove());
  }
  return (lifted - 1) * 110 + 520;
}

function renderGoals(monthStarted) {
  // Looked up here rather than through the consts above, which may not exist yet.
  const goalsSection = document.getElementById("goals-section");
  const goalsListEl = document.getElementById("goals-list");
  if (!goalsSection || !goalsListEl) return;
  // Switched off in Settings: hidden only, nothing about the goals changes.
  if (settings.goalsEnabled === false) { goalsSection.classList.add("hidden"); return; }
  const goals = goalsList();
  goalsSection.classList.toggle("hidden", !goals.length && !monthStarted);
  const net = goalNetOf(data);
  const monthLine = document.getElementById("goals-month");
  const held = goals.reduce((sum, g) => sum + moneyCents(g.saved), 0) / 100;
  const parts = [];
  if (goals.length) parts.push(`${cur()} ${fmt(held)} saved in goals`);
  if (moneyCents(net) > 0) parts.push(`${cur()} ${fmt(net)} put away ${settings.cycleEnabled === false ? "so far" : "this cycle"}`);
  else if (moneyCents(net) < 0) parts.push(`${cur()} ${fmt(-net)} taken out ${settings.cycleEnabled === false ? "so far" : "this cycle"}`);
  monthLine.textContent = parts.join(" · ");
  monthLine.classList.toggle("hidden", !parts.length);
  document.getElementById("add-goal-btn").classList.toggle("hidden", goals.length >= maxGoals());
  if (!goals.length) {
    goalsListEl.innerHTML = '<div class="empty-state-rich"><strong>Save for something</strong><p>Set a goal, like a trip or an emergency fund, and move money into it. It stays put when the month changes.</p><button class="empty-action" type="button">Start a goal</button></div>';
    goalsListEl.querySelector("button").addEventListener("click", () => openGoalModal(null));
    return;
  }
  goalsListEl.innerHTML = goals.map(g => `
    <button type="button" class="goal-row goal-tile" data-goal-id="${esc(g.id)}" aria-label="${esc(g.name)}: ${esc(cur())} ${fmt(g.saved)} of ${esc(cur())} ${fmt(g.target)}, ${goalPct(g)}%">
      ${goalJarHtml(g, false)}
      <span class="goal-row-main">
        <strong>${esc(g.name)}</strong>
        <span>${esc(cur())} ${fmt(g.saved)} of ${esc(cur())} ${fmt(g.target)}</span>
        <small>${esc(goalHint(g))}</small>
      </span>
    </button>`).join("");
}

document.getElementById("in-mony-info")?.addEventListener("click", () => {
  appAlert("All the money MoNy says you still have: Available, plus what's left in your wallets, plus your savings goals. It should match your bank balance. If it doesn't, an entry may be missing or recorded twice.", "In MoNy");
});

goalsListEl?.addEventListener("click", event => {
  const row = event.target.closest(".goal-row");
  if (row) openGoalSheet(row.dataset.goalId);
});

/* ---- New / edit ---- */
function showGoalModalError(message) {
  const el = document.getElementById("goal-modal-error");
  el.textContent = message;
  el.classList.toggle("hidden", !message);
}
function openGoalModal(id) {
  const goal = id ? goalById(id) : null;
  if (id && !goal) return;
  if (!goal && goalsList().length >= maxGoals()) { appAlert(`You can have up to ${maxGoals()} goals.`); return; }
  editingGoalId = goal ? goal.id : null;
  document.getElementById("goal-modal-title").textContent = goal ? "Edit goal" : "New goal";
  document.getElementById("confirm-goal").textContent = goal ? "Save" : "Create goal";
  document.getElementById("goal-target-label").textContent = `Target amount (${cur()})`;
  document.getElementById("goal-name").value = goal ? goal.name : "";
  document.getElementById("goal-target").value = goal ? amountFieldText(goal.target) : "";
  const by = document.getElementById("goal-by");
  by.value = goal && goal.by ? goal.by : "";
  by.min = todayString();
  document.getElementById("goal-modal-hint").textContent = "With a date, MoNy works out how much to put away each month.";
  showGoalModalError("");
  revealSurface(goalModal);
}
function closeGoalModal() {
  editingGoalId = null;
  concealSurface(goalModal);
}
document.getElementById("add-goal-btn")?.addEventListener("click", () => openGoalModal(null));
document.getElementById("cancel-goal")?.addEventListener("click", closeGoalModal);
document.getElementById("confirm-goal")?.addEventListener("click", () => {
  const goal = editingGoalId ? goalById(editingGoalId) : null;
  const name = document.getElementById("goal-name").value.trim().replace(/\s+/g, " ");
  const targetEl = document.getElementById("goal-target");
  const target = inputAmount(targetEl);
  const by = document.getElementById("goal-by").value || null;
  if (!name) { showGoalModalError("Give the goal a name."); return; }
  if (goalsList().some(g => g.id !== editingGoalId && g.name.toLowerCase() === name.toLowerCase())) {
    showGoalModalError("You already have a goal with that name."); return;
  }
  if (!isValidAmount(target)) { showGoalModalError(amountProblem(targetEl) || "Enter the amount you want to save."); return; }
  if (by && !isValidYmd(by)) { showGoalModalError("Choose a real date, or leave it empty."); return; }
  if (by && by < todayString() && by !== (goal && goal.by)) { showGoalModalError("The target date can't be in the past."); return; }
  const ok = runMoneyAction(() => {
    if (!Array.isArray(settings.goals)) settings.goals = [];
    if (goal) {
      const live = goalById(goal.id);
      live.name = name; live.target = target; live.by = by;
      if (moneyCents(live.saved) < moneyCents(target)) delete live.reachedAt;
    } else {
      settings.goals.push({ id: "g" + genWalletId().slice(1), name, target, by, saved: 0, createdAt: new Date().toISOString() });
    }
  });
  if (!ok) { showGoalModalError("Couldn't save the goal. Your records are unchanged."); return; }
  const wasEditing = !!goal;
  closeGoalModal();
  calculateRemaining(true);
  if (wasEditing && openGoalId) renderGoalSheet();
  showNotice(wasEditing ? "Goal updated" : `Goal "${name}" created`);
});

/* ---- The goal sheet ---- */
function showGoalSheetError(message) {
  const el = document.getElementById("goal-sheet-error");
  el.textContent = message;
  el.classList.toggle("hidden", !message);
}
function renderGoalSheet() {
  const g = goalById(openGoalId);
  if (!g) return;
  document.getElementById("goal-sheet-jar").outerHTML = goalJarHtml(g, true, "goal-sheet-jar");
  document.getElementById("goal-sheet-name").textContent = g.name;
  document.getElementById("goal-sheet-figures").textContent =
    `${cur()} ${fmt(g.saved)} of ${cur()} ${fmt(g.target)}` + (g.by ? ` · by ${periodShort(g.by)} ${g.by.slice(0, 4)}` : "");
  document.getElementById("goal-sheet-hint").textContent = goalHint(g);
  const main = getMainRemaining();
  document.getElementById("goal-sheet-available").textContent = `Available to add: ${cur()} ${fmt(Math.max(main, 0))}`;
  document.getElementById("goal-amount").placeholder = `0.00 (${cur()})`;
  document.getElementById("goal-take-out").disabled = moneyCents(g.saved) <= 0;
}
function openGoalSheet(id) {
  if (!goalById(id)) return;
  openGoalId = id;
  goalAmountInput.value = "";
  showGoalSheetError("");
  renderGoalSheet();
  revealSurface(goalSheet);
}
function closeGoalSheet() {
  openGoalId = null;
  concealSurface(goalSheet);
}
document.getElementById("goal-close")?.addEventListener("click", closeGoalSheet);
goalSheet?.addEventListener("click", event => { if (event.target === goalSheet) closeGoalSheet(); });
goalModal?.addEventListener("click", event => { if (event.target === goalModal) closeGoalModal(); });

function moveGoalMoney(type) {
  const g = goalById(openGoalId);
  if (!g) return;
  const amount = inputAmount(goalAmountInput);
  if (!isValidAmount(amount)) { showGoalSheetError(amountProblem(goalAmountInput) || "Enter an amount."); return; }
  if (type === "in" && !hasEnough(getMainRemaining(), amount)) {
    showGoalSheetError(`Only ${cur()} ${fmt(Math.max(getMainRemaining(), 0))} is available.`); return;
  }
  if (type === "out" && !hasEnough(g.saved, amount)) {
    showGoalSheetError(`This goal holds ${cur()} ${fmt(g.saved)}.`); return;
  }
  const wasReached = moneyCents(g.saved) >= moneyCents(g.target);
  const before = { large: jarCoinCount(g, true), small: jarCoinCount(g, false) };
  const ok = runMoneyAction(() => {
    const live = goalById(g.id);
    if (!Array.isArray(data.goalMoves)) data.goalMoves = [];
    data.goalMoves.push({ goalId: live.id, goalName: live.name, type, amount, date: new Date().toISOString() });
    live.saved = (moneyCents(live.saved) + (type === "in" ? moneyCents(amount) : -moneyCents(amount))) / 100;
    if (moneyCents(live.saved) >= moneyCents(live.target)) { if (!live.reachedAt) live.reachedAt = new Date().toISOString(); }
    else delete live.reachedAt;
  });
  if (!ok) { showGoalSheetError("Couldn't save that. Your records are unchanged."); return; }
  goalAmountInput.value = "";
  showGoalSheetError("");
  calculateRemaining();
  renderGoalSheet();
  const now = goalById(g.id);
  const tile = document.querySelector(`#goals-list .goal-tile[data-goal-id="${CSS.escape(now.id)}"] .goal-jar`);
  const took = Math.max(
    animateGoalJar(document.getElementById("goal-sheet-jar"), before.large, jarCoinCount(now, true)),
    animateGoalJar(tile, before.small, jarCoinCount(now, false)));
  if (type === "in" && !wasReached && moneyCents(now.saved) >= moneyCents(now.target)) {
    // Let the last coin land and the lid light up before the celebration.
    const id = now.id;
    setTimeout(() => {
      if (openGoalId === id) closeGoalSheet();
      const reached = goalById(id);
      if (reached) celebrateGoal(reached);
    }, took ? took + 350 : 0);
  } else {
    showNotice(type === "in" ? `${cur()} ${fmt(amount)} added to ${now.name}` : `${cur()} ${fmt(amount)} back in Available`);
  }
}
document.getElementById("goal-add-money")?.addEventListener("click", () => moveGoalMoney("in"));
document.getElementById("goal-take-out")?.addEventListener("click", () => moveGoalMoney("out"));
document.getElementById("goal-edit")?.addEventListener("click", () => { if (openGoalId) openGoalModal(openGoalId); });

/* Deleting never loses money: whatever the goal holds goes back to Available
   first, recorded like any other take-out, in the same save. */
document.getElementById("goal-delete")?.addEventListener("click", async () => {
  const g = goalById(openGoalId);
  if (!g) return;
  const holds = moneyCents(g.saved) > 0;
  const confirmed = await appConfirm(holds
    ? `Delete "${g.name}"? The ${cur()} ${fmt(g.saved)} it holds goes back to Available.`
    : `Delete "${g.name}"?`, { title: "Delete goal?", confirmLabel: "Delete" });
  if (!confirmed || !goalById(g.id)) return;
  const ok = runMoneyAction(() => {
    const live = goalById(g.id);
    if (moneyCents(live.saved) > 0) {
      if (!Array.isArray(data.goalMoves)) data.goalMoves = [];
      data.goalMoves.push({ goalId: live.id, goalName: live.name, type: "out", amount: moneyValue(live.saved), date: new Date().toISOString() });
    }
    settings.goals = settings.goals.filter(x => x.id !== live.id);
  });
  if (!ok) { showGoalSheetError("Couldn't delete the goal. Your records are unchanged."); return; }
  closeGoalSheet();
  calculateRemaining();
  showNotice(holds ? `Goal deleted - ${cur()} ${fmt(g.saved)} back in Available` : "Goal deleted");
});

function celebrateGoal(g) {
  document.getElementById("goal-done-title").textContent = "Goal reached!";
  document.getElementById("goal-done-text").textContent = `You saved ${cur()} ${fmt(g.saved)} for ${g.name}. Well done.`;
  goalDone.classList.remove("goal-done-play");
  revealSurface(goalDone);
  requestAnimationFrame(() => goalDone.classList.add("goal-done-play"));
}
document.getElementById("goal-done-ok")?.addEventListener("click", () => concealSurface(goalDone));
