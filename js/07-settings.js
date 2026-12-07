/* MoNy application, source file 7 of 10: The Settings panel, wallets and categories.

   Not a script of its own. app.js fetches all ten files in order and runs them
   as ONE script, exactly as the single file they were cut from ran, so a
   function declared in any file can be called from any other, whichever comes
   first. The order is still the order things happen in at start-up: a file
   may use any CONSTANT or VARIABLE only from earlier files. */

/* =========================
   SETTINGS PANEL
========================= */

const settingsToggle = document.getElementById("settings-toggle");
const settingsPanel = document.getElementById("settings-panel");

/* A fixed modal nested inside the header inherits that header's stacking and
   touch context on Safari. Put it at the document root before wiring events,
   like the other full-screen overlays, so its controls always receive taps. */
document.body.appendChild(settingsPanel);

settingsToggle.addEventListener("click", () => {
  if (settingsPanel.classList.contains("hidden") || settingsPanel.classList.contains("is-closing")) {
    revealSurface(settingsPanel);
    requestAnimationFrame(() => document.getElementById("tracking-mode-select").focus());
  } else {
    concealSurface(settingsPanel);
  }
});

/* Settings is a utility sheet, not a destructive confirmation. Close it in
   the same tap rather than leaving an invisible closing layer over the app. */
function closeSettings(event) {
  if (event) event.preventDefault();
  settingsPanel.classList.add("hidden");
  settingsPanel.classList.remove("is-closing");
  settingsPanel.setAttribute("aria-hidden", "true");
  settingsToggle.focus();
}
const settingsCloseControls = [document.getElementById("close-settings"), document.getElementById("close-settings-top")];
settingsCloseControls.forEach(control => {
  control.addEventListener("click", closeSettings);
  control.addEventListener("pointerup", closeSettings);
});
settingsPanel.addEventListener("pointerdown", event => { if (event.target === settingsPanel) closeSettings(event); });

const chartToggle = document.getElementById("chart-toggle");

chartToggle.checked = settings.showChart;

chartToggle.addEventListener("change", () => {
  settings.showChart = chartToggle.checked;
  saveSettings();
  calculateRemaining();
});

/* Haptics: on unless switched off here. The buzz itself lives in ui-helpers.js. */
const hapticsToggle = document.getElementById("haptics-toggle");
hapticsToggle.checked = settings.haptics !== false;
window.MoNyUI?.setHapticsEnabled(settings.haptics !== false);
hapticsToggle.addEventListener("change", () => {
  if (hapticsToggle.checked) delete settings.haptics;
  else settings.haptics = false;
  if (!saveSettings()) {
    if (hapticsToggle.checked) settings.haptics = false; else delete settings.haptics;
    hapticsToggle.checked = settings.haptics !== false;
  }
  window.MoNyUI?.setHapticsEnabled(settings.haptics !== false);
  // Turning it on answers with a buzz, so you feel what you switched on.
  if (settings.haptics !== false) haptic("medium");
});

/* Savings goals can be switched off. Off only hides the Goals card: every
   goal and the money in it stays exactly as it is, and switching it back on
   shows them again. Unset means on, so existing installs are not changed. */
const goalsToggle = document.getElementById("goals-toggle");
function renderGoalsToggle() {
  const on = settings.goalsEnabled !== false;
  goalsToggle.checked = on;
  const held = (Array.isArray(settings.goals) ? settings.goals : []).reduce((sum, g) => sum + moneyCents(g.saved), 0) / 100;
  const note = document.getElementById("goals-toggle-note");
  note.textContent = on ? "" : held > 0
    ? `Hidden. Your goals and the ${cur()} ${fmt(held)} in them are kept. Turn this on to see them again.`
    : "Hidden. Any goals you have are kept. Turn this on to see them again.";
  note.classList.toggle("hidden", on);
}
renderGoalsToggle();
goalsToggle.addEventListener("change", () => {
  if (goalsToggle.checked) delete settings.goalsEnabled;
  else settings.goalsEnabled = false;
  if (!saveSettings()) {
    if (goalsToggle.checked) settings.goalsEnabled = false; else delete settings.goalsEnabled;
  }
  renderGoalsToggle();
  calculateRemaining();
});

/* =========================
   CURRENCY SETTING
========================= */

/* =========================
   MONTH START DAY
========================= */

/* The dropdown of 1-31. A dropdown rather than a number field because this is
   used on a phone and a mistyped "3" instead of "31" would silently move the
   whole budget cycle. */
const monthStartSelect = document.getElementById("month-start-select");
const monthStartNote = document.getElementById("month-start-note");

/* Ordinal suffix - 1st, 2nd, 3rd, 21st. The 11-13 exception is why this is
   not just a lookup on the last digit. */
function ordinal(n) {
  const rem100 = n % 100;
  if (rem100 >= 11 && rem100 <= 13) return `${n}th`;
  return `${n}${["th", "st", "nd", "rd"][n % 10] || "th"}`;
}

/* The first boundary for a newly chosen start day that is still in the
   future. The obvious candidate is that day in the calendar month after the
   cycle began. If it has already arrived, using it would end the active cycle
   retroactively and the next foreground check would archive the month at
   once. Walk forward instead, preserving the promise that this month is
   unchanged.

   todayString() is intentionally read at interaction time. An installed PWA
   can stay alive across midnight; the startup snapshot `todayStr` may be days
   old by the time the user changes this setting. */
/* A cycle must also not be left absurdly short. A cycle's next start has to
   fall in a LATER calendar month than its own (that keeps archive keys
   unique), so choosing the 1st on 28 Oct, in a cycle that began 25 Oct, would
   end it on 31 Oct: seven days, when the README promises a change never cuts
   the current cycle short. Anything under this waits one more month; the
   rule depends only on the cycle's start, the chosen day and today, so
   picking the old day again restores the old boundary. */
const MIN_CYCLE_DAYS = 15;

function startDayTakesEffect(chosenDay) {
  const today = todayString();
  const length = next => dayIndex(next) - dayIndex(data.cycleStart);
  let next = nextCycleStartOf(data.cycleStart, chosenDay);
  while (next <= today || length(next) < MIN_CYCLE_DAYS) next = nextCycleStartOf(next, chosenDay);
  return next;
}


function renderMonthStartNote() {
  if (!monthStartNote || !data.cycleStart) return;
  if (settings.cycleEnabled === false || customPeriodActive()) { monthStartNote.classList.add("hidden"); return; }
  const { y, m, d } = (() => {
    const [yy, mm, dd] = data.cycleStart.split("-").map(Number);
    return { y: yy, m: mm, d: dd };
  })();
  const effectiveNow = clampStartDay(y, m, settings.monthStartDay);

  if (d === effectiveNow) {
    monthStartNote.classList.add("hidden");
    return;
  }

  const from = new Date(data.cycleNext + "T00:00:00");
  const days = dayIndex(data.cycleNext) - dayIndex(data.cycleStart);
  monthStartNote.textContent =
    `This cycle now runs ${days} days. ` +
    `Next cycle begins ${from.toLocaleString("default", { day: "numeric", month: "short", year: "numeric" })}.`;
  monthStartNote.classList.remove("hidden");
}

renderMonthStartNote();

if (monthStartSelect) {
  for (let d = 1; d <= 31; d++) {
    const opt = document.createElement("option");
    opt.value = String(d);
    opt.textContent = ordinal(d);
    monthStartSelect.appendChild(opt);
  }
  monthStartSelect.value = String(settings.monthStartDay);

  monthStartSelect.addEventListener("change", () => {
    // A custom period's end is its own; the start day only shapes monthly cycles.
    if (settings.cycleEnabled === false || customPeriodActive()) { monthStartSelect.value = String(settings.monthStartDay); return; }
    const chosen = Number(monthStartSelect.value);
    const effective = startDayTakesEffect(chosen);

    /* The cycle on screen keeps the start date it was created with; only the
       date it ends on moves. That is the whole reason cycleStart is stored
       rather than recomputed - the month being looked at can never be
       re-cut underneath the user. */
    const nextSettings = { ...settings, monthStartDay: chosen };
    const nextData = { ...data, cycleNext: effective };
    const result = commitStateChanges({ [SETTINGS_KEY]: nextSettings, [STORAGE_KEY]: nextData });
    if (!result.ok) {
      monthStartSelect.value = String(settings.monthStartDay);
      appAlert(result.message);
      return;
    }
    settings.monthStartDay = chosen;
    data.cycleNext = effective;
    saveSnapshot();

    renderMonthLabel();
    renderMonthStartNote();
    // The days left, the daily line and the month rail all depend on where the
    // cycle ends, which just moved. They used to keep the old end until reload.
    calculateRemaining();
  });
}

/* Carry balance forward. Takes effect at the NEXT rollover - switching it off
   does not claw back money already carried into the month on screen, which
   would delete a balance the user can see. */
const carryOverToggle = document.getElementById("carry-over-toggle");
if (carryOverToggle) {
  carryOverToggle.checked = settings.carryOver !== false;
  carryOverToggle.addEventListener("change", () => {
    if (settings.cycleEnabled === false) { carryOverToggle.checked = settings.carryOver !== false; return; }
    settings.carryOver = carryOverToggle.checked;
    saveSettings();
  });
}

const currencySelect = document.getElementById("currency-select");
currencySelect.value = settings.currency;

currencySelect.addEventListener("change", () => {
  settings.currency = currencySelect.value;
  saveSettings();
  renderCurrencyPlaceholders();
  renderIncome();
  renderPriority();
  renderWallets();
  renderSecondChoice();
  calculateRemaining();
});

const themeSelect = document.getElementById("theme-select");
const systemTheme = typeof matchMedia === "function" ? matchMedia("(prefers-color-scheme: light)") : null;
function applyTheme() {
  const theme = settings.theme === "system" ? (systemTheme?.matches ? "light" : "dark") : settings.theme;
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]').content = theme === "light" ? "#f6f1e7" : "#000000";
  document.querySelector('meta[name="color-scheme"]').content = theme;
}
themeSelect.value = settings.theme;
applyTheme();
function saveThemeSelection() {
  settings.theme = themeSelect.value;
  saveSettings();
  applyTheme();
  if (!historyView.classList.contains("hidden")) renderHistory();
}
/* iOS keeps its native select sheet open after a choice. `change` can wait
   until that sheet closes, so also listen to input and update the page while
   the chosen row is still visible. */
themeSelect.addEventListener("input", saveThemeSelection);
themeSelect.addEventListener("change", saveThemeSelection);
systemTheme?.addEventListener("change", () => {
  if (settings.theme === "system") {
    applyTheme();
    if (!historyView.classList.contains("hidden")) renderHistory();
  }
});

/* =========================
   SORT SETTING
========================= */

const sortSelect = document.getElementById("sort-select");
sortSelect.value = settings.sortOrder;

sortSelect.addEventListener("change", () => {
  settings.sortOrder = sortSelect.value;
  saveSettings();
  renderWallets();
  renderSecondChoice();
});

/* =========================
   BUDGET LIMIT SETTING
========================= */

const budgetLimitInput = document.getElementById("budget-limit-input");
budgetLimitInput.value = settings.budgetLimit || "";

budgetLimitInput.addEventListener("change", () => {
  const val = inputAmount(budgetLimitInput);
  if (budgetLimitInput.value.trim() && !(val > 0)) {
    notifyAmountProblem(budgetLimitInput);
    budgetLimitInput.value = settings.budgetLimit || "";
    return;
  }
  settings.budgetLimit = val > 0 ? val : null;
  if (!val) budgetLimitInput.value = "";
  saveSettings();
  calculateRemaining(true);
});

/* =========================
   WALLETS SETTING
========================= */

/* Was a hardcoded list of the five built-in categories. Now derived, because
   categories are user-editable: a wallet must not take the name of ANY
   category currently offered, including one the user just added, or the two
   would merge into a single chart slice. */
function reservedCategoryNames() {
  return allCategoryNames().map(c => c.trim().toLowerCase());
}

const walletsSettingsList = document.getElementById("wallets-settings-list");
const walletsCountEl = document.getElementById("wallets-count");
const addWalletBtn = document.getElementById("add-wallet-btn");

const addWalletModal = document.getElementById("add-wallet-modal");
const addWalletNameInput = document.getElementById("add-wallet-name");
const addWalletError = document.getElementById("add-wallet-error");
const confirmAddWalletBtn = document.getElementById("confirm-add-wallet");
const cancelAddWalletBtn = document.getElementById("cancel-add-wallet");

const deleteWalletModal = document.getElementById("delete-wallet-modal");
const deleteWalletText = document.getElementById("delete-wallet-text");
const confirmDeleteWalletBtn = document.getElementById("confirm-delete-wallet");
const cancelDeleteWalletBtn = document.getElementById("cancel-delete-wallet");
let walletPendingDelete = null;

// Checks a candidate wallet name against reserved category names and existing wallets
function walletNameConflict(name, excludeId) {
  const norm = name.trim().toLowerCase();
  if (!norm) return "empty";
  if (reservedCategoryNames().includes(norm)) return "reserved";
  if (activeWallets().some(w => w.id !== excludeId && w.name.trim().toLowerCase() === norm)) return "duplicate";
  return null;
}

// Renders the wallet list inside settings
function renderWalletsSettings() {
  const shown = activeWallets();
  walletsCountEl.textContent = shown.length === 1 ? "1 wallet" : `${shown.length} wallets`;

  walletsSettingsList.innerHTML = "";
  if (shown.length === 0) {
    walletsSettingsList.innerHTML = '<p class="wallets-empty">No wallets yet.</p>';
    return;
  }

  shown.forEach(wallet => {
    const row = document.createElement("div");
    row.className = "wallet-setting-row";
    row.innerHTML = `
      <input type="text" class="setting-input-wide wallet-name-input" value="${esc(wallet.name)}" />
      <button class="wallet-delete-btn" aria-label="Delete ${esc(wallet.name)}">✕</button>
    `;

    const input = row.querySelector(".wallet-name-input");
    input.addEventListener("input", () => input.classList.remove("input-error"));
    input.addEventListener("blur", () => {
      const newName = input.value.trim();
      if (!newName || newName === wallet.name) {
        input.value = wallet.name;
        return;
      }
      if (walletNameConflict(newName, wallet.id)) {
        input.classList.add("input-error");
        input.value = wallet.name;
        return;
      }
      carryChartSlot(wallet.name, newName);
      wallet.name = newName;
      saveSettings();
      renderWallets();
      renderChart();
    });
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") input.blur(); });

    row.querySelector(".wallet-delete-btn").addEventListener("click", () => {
      walletPendingDelete = wallet;
      const leftover = getWalletBalance(wallet.id);
      const spent = walletTakenOf(data.walletData[wallet.id]);

      const parts = [`Close "${wallet.name}"?`];
      if (leftover > 0) parts.push(`Its remaining ${cur()} ${fmt(leftover)} returns to your main balance.`);
      if (spent > 0) parts.push(`The ${cur()} ${fmt(spent)} already spent from it stays in this month's totals.`);
      parts.push("It disappears from this screen and cannot be reopened.");

      deleteWalletText.textContent = parts.join(" ");
      revealSurface(deleteWalletModal);
    });

    walletsSettingsList.appendChild(row);
  });
}

// The Wallets tab's empty state offers the same flow rather than duplicating
// it, so there is only ever one add-wallet path to keep working.
const walletsEmptyAdd = document.getElementById("wallets-empty-add");
if (walletsEmptyAdd) {
  walletsEmptyAdd.addEventListener("click", () => addWalletBtn.click());
}

addWalletBtn.addEventListener("click", () => {
  addWalletNameInput.value = "";
  addWalletNameInput.classList.remove("input-error");
  addWalletError.classList.add("hidden");
  revealSurface(addWalletModal);
  addWalletNameInput.focus();
});

function confirmAddWallet() {
  const name = addWalletNameInput.value.trim();
  const conflict = walletNameConflict(name);

  if (conflict === "empty") {
    addWalletNameInput.classList.add("input-error");
    return;
  }
  if (conflict === "duplicate") {
    addWalletError.textContent = `A wallet named "${name}" already exists.`;
    addWalletError.classList.remove("hidden");
    addWalletNameInput.classList.add("input-error");
    return;
  }
  if (conflict === "reserved") {
    addWalletError.textContent = `"${name}" is a reserved category name. Choose another.`;
    addWalletError.classList.remove("hidden");
    addWalletNameInput.classList.add("input-error");
    return;
  }

  settings.wallets.push({ id: genWalletId(), name });
  saveSettings();
  concealSurface(addWalletModal);
  renderWallets();
  renderWalletsSettings();
  calculateRemaining();
}

confirmAddWalletBtn.addEventListener("click", confirmAddWallet);
addWalletNameInput.addEventListener("keydown", (e) => { if (e.key === "Enter") confirmAddWallet(); });
addWalletNameInput.addEventListener("input", () => {
  addWalletNameInput.classList.remove("input-error");
  addWalletError.classList.add("hidden");
});
cancelAddWalletBtn.addEventListener("click", () => concealSurface(addWalletModal));

/* =========================
   CATEGORY SETTINGS

   Two editable lists, one per entry form. Adding is the common case; removing
   only takes a category out of the dropdown and deliberately leaves every
   entry already filed under it untouched, because rewriting them would change
   figures the user has already checked - including in archived months, which
   are supposed to be a record of what happened.
========================= */

/* The two lists, named exactly as the sections they feed. "Bills"/"Spending"
   read as invented jargon next to a screen labelled Priority and Second
   choice - and "Bills" was worse than vague, since it is also the name of a
   category INSIDE that list. */
const CATEGORY_LIST_LABELS = { priority: "Bills", secondChoice: "Spending" };

const addCategoryModal = document.getElementById("add-category-modal");
const addCategoryTitle = document.getElementById("add-category-title");
const addCategoryNameInput = document.getElementById("add-category-name");
const addCategoryError = document.getElementById("add-category-error");
const confirmAddCategoryBtn = document.getElementById("confirm-add-category");
const cancelAddCategoryBtn = document.getElementById("cancel-add-category");

const deleteCategoryModal = document.getElementById("delete-category-modal");
const deleteCategoryText = document.getElementById("delete-category-text");
const confirmDeleteCategoryBtn = document.getElementById("confirm-delete-category");
const cancelDeleteCategoryBtn = document.getElementById("cancel-delete-category");

let categoryPendingDelete = null;   // { list, name }
let addCategoryTarget = "priority"; // which list the add modal is serving

/* Why a name cannot be used: empty, already in this list, or taken by a
   wallet. The wallet check mirrors walletNameConflict from the other
   direction - whichever is created second is the one refused. */
/* `exclude` is the name being renamed away from, so re-saving a row without
   really changing it is not reported as a duplicate of itself. */
function categoryNameConflict(list, name, exclude) {
  const norm = name.trim().toLowerCase();
  if (!norm) return "empty";
  if (RESERVED_BY_APP.includes(norm)) return "reserved";
  const skip = exclude ? exclude.trim().toLowerCase() : null;
  if ((settings.categories[list] || [])
      .some(c => c.trim().toLowerCase() === norm && c.trim().toLowerCase() !== skip)) return "duplicate";
  /* allWallets(), not activeWallets(): a CLOSED wallet's spending stays on the
     books filed under its name, so a category taking that name would merge
     into its slice. The closed wallet is purged at the next rollover, which
     frees the name again. */
  if (allWallets().some(w => w.name.trim().toLowerCase() === norm)) return "wallet";
  return null;
}

// How many entries in the live month still reference a category.
function categoryUsageCount(list, name) {
  if (list === "priority") {
    return (data.priority || []).filter(b => b.category === name).length;
  }
  return (data.secondChoice || []).filter(i => i.category === name).length;
}

/* Renames a category and re-files this month's entries under the new name.
 *
 * Categories are raw strings, not ids - the chart keys its slices by name and
 * every entry stores the name it was given. So a rename that only touched the
 * settings list would orphan every entry already filed under the old one:
 * they would keep counting, under a label no dropdown offers any more.
 *
 * The LIVE month is rewritten; the archive deliberately is not. Archived
 * months already snapshot wallet names and the currency as they were at
 * close, and a past month is a record of what happened - it was called that
 * at the time. No figure moves either way: a rename changes a label, never an
 * amount, so the invariant is untouched in both.
 *
 * Returns the number of entries re-filed, for the confirmation message.
 */
/* Recurring templates whose category comes from a given list: bills from the
   bill categories, expenses and income from the spending ones. */
function recurringUsing(list, name) {
  return (settings.recurring || []).filter(t =>
    t && t.category === name && (t.type === "bill" ? "priority" : "secondChoice") === list);
}

function renameCategory(list, from, to) {
  if (from === to) return 0;
  let moved = 0;

  const arr = settings.categories[list] || [];
  const at = arr.indexOf(from);
  if (at === -1) return 0;
  arr[at] = to;
  carryChartSlot(from, to);

  const entries = list === "priority" ? (data.priority || []) : (data.secondChoice || []);
  entries.forEach(e => {
    if (e.category === from) { e.category = to; moved++; }
  });
  // Recurring entries follow, or next cycle would re-create the old name.
  recurringUsing(list, from).forEach(t => { t.category = to; });

  saveSettings();
  if (moved) saveData();
  return moved;
}

function renderCategorySettings(list) {
  const listEl = document.getElementById(`cat-${list}-list`);
  const countEl = document.getElementById(`cat-${list}-count`);
  if (!listEl) return;

  const names = settings.categories[list] || [];
  if (countEl) countEl.textContent = String(names.length);

  listEl.innerHTML = "";
  names.forEach(name => {
    const row = document.createElement("div");
    row.className = "wallet-setting-row";
    const isFallback = name.toLowerCase() === FALLBACK_CATEGORY.toLowerCase();

    /* The colour chip shows exactly the colour the chart will use, so this
       list doubles as the chart's key. The name is an input rather than a
       label: renaming in place is the same gesture the wallet list uses, and
       it keeps the editor to one screen. The fallback is not renameable -
       monthTotalsOf files uncategorised entries under its literal name. */
    row.innerHTML = `
      <span class="category-chip" style="background:${esc(categoryColor(name))}"></span>
      ${isFallback
        ? `<span class="category-name">${esc(name)}</span>
           <span class="category-locked" title="Entries with no category are filed here">default</span>`
        : `<input type="text" class="setting-input-wide category-name-input" value="${esc(name)}" aria-label="Rename ${esc(name)}" />
           <button class="wallet-delete-btn" aria-label="Remove ${esc(name)}">✕</button>`}
    `;

    const input = row.querySelector(".category-name-input");
    if (input) {
      input.addEventListener("input", () => input.classList.remove("input-error"));
      input.addEventListener("blur", () => {
        const next = input.value.trim();
        if (!next || next === name) { input.value = name; return; }

        /* Checked against everything except itself, so re-saving an unchanged
           name is not reported as a duplicate of itself. */
        if (categoryNameConflict(list, next, name)) {
          input.classList.add("input-error");
          input.value = name;
          return;
        }

        const moved = renameCategory(list, name, next);
        renderAllCategoryOptions();
        renderCategorySettings(list);
        renderPriority();
        renderSecondChoice();
        calculateRemaining();
        if (moved) {
          showNotice(`Renamed to "${next}" - ${moved} ${moved === 1 ? "entry" : "entries"} updated`);
        }
      });
      input.addEventListener("keydown", (e) => { if (e.key === "Enter") input.blur(); });
    }

    const del = row.querySelector(".wallet-delete-btn");
    if (del) {
      del.addEventListener("click", () => {
        categoryPendingDelete = { list, name };
        const used = categoryUsageCount(list, name);
        const parts = [`Remove "${name}" from the ${CATEGORY_LIST_LABELS[list].toLowerCase()} categories?`];
        if (used > 0) {
          // Verb agreement matters here - the count is often 1, and "1 entry
          // stay filed" is the sort of thing that reads as a broken app.
          const one = used === 1;
          parts.push(
            `${used} ${one ? "entry" : "entries"} this month ${one ? "stays" : "stay"} filed under it and ` +
            `${one ? "keeps" : "keep"} counting - only the dropdown loses it. ` +
            `Rename it instead if you want ${one ? "it" : "them"} moved.`
          );
        }
        parts.push("You can add it back at any time.");
        deleteCategoryText.textContent = parts.join(" ");
        revealSurface(deleteCategoryModal);
      });
    }

    listEl.appendChild(row);
  });
}

function renderAllCategorySettings() {
  renderCategorySettings("priority");
  renderCategorySettings("secondChoice");

  // The summary on the Settings row, so the count is visible without opening
  // the panel. Counts both lists together.
  const totalEl = document.getElementById("category-count");
  if (totalEl) {
    const n = allCategoryNames().length;
    totalEl.textContent = n === 1 ? "1 category" : `${n} categories`;
  }
}

/* The panel itself. Opened from Settings rather than living inline: two
   editable lists with rename fields is more than a settings row can hold. */
const categoryPanel = document.getElementById("category-panel");
const openCategoryPanelBtn = document.getElementById("open-category-panel-btn");
const closeCategoryPanelBtn = document.getElementById("close-category-panel");

if (openCategoryPanelBtn) {
  openCategoryPanelBtn.addEventListener("click", () => {
    renderAllCategorySettings();
    revealSurface(categoryPanel);
  });
}

function closeCategoryPanel() {
  /* Commit whichever rename field still has focus. Without this, typing a new
     name and tapping Done straight away would discard it - blur would fire
     after the panel had already gone. */
  if (document.activeElement && document.activeElement.classList.contains("category-name-input")) {
    document.activeElement.blur();
  }
  concealSurface(categoryPanel);
}

if (closeCategoryPanelBtn) {
  closeCategoryPanelBtn.addEventListener("click", closeCategoryPanel);
}
// Tapping the backdrop closes it too, like the other panels.
if (categoryPanel) {
  categoryPanel.addEventListener("click", (e) => {
    if (e.target === categoryPanel) closeCategoryPanel();
  });
}

["priority", "secondChoice"].forEach(list => {
  const btn = document.getElementById(`add-cat-${list}-btn`);
  if (!btn) return;
  btn.addEventListener("click", () => {
    addCategoryTarget = list;
    addCategoryTitle.textContent = `Add to ${CATEGORY_LIST_LABELS[list]}`;
    addCategoryNameInput.value = "";
    addCategoryNameInput.classList.remove("input-error");
    addCategoryError.classList.add("hidden");
    revealSurface(addCategoryModal);
    addCategoryNameInput.focus();
  });
});

function confirmAddCategory() {
  const list = addCategoryTarget;
  const name = addCategoryNameInput.value.trim();
  const conflict = categoryNameConflict(list, name);

  if (conflict === "empty") {
    addCategoryNameInput.classList.add("input-error");
    return;
  }
  if (conflict === "duplicate") {
    addCategoryError.textContent = `"${name}" is already in this list.`;
    addCategoryError.classList.remove("hidden");
    addCategoryNameInput.classList.add("input-error");
    return;
  }
  if (conflict === "reserved") {
    addCategoryError.textContent = `"${name}" is used internally to tag wallet transfers. Pick another name.`;
    addCategoryError.classList.remove("hidden");
    addCategoryNameInput.classList.add("input-error");
    return;
  }
  if (conflict === "wallet") {
    addCategoryError.textContent = `"${name}" is a wallet name. Its spending already has its own slice.`;
    addCategoryError.classList.remove("hidden");
    addCategoryNameInput.classList.add("input-error");
    return;
  }

  /* Inserted before the fallback so "Others" stays last, where a catch-all
     reads correctly, no matter how many are added. */
  const arr = settings.categories[list];
  const fallbackAt = arr.findIndex(c => c.toLowerCase() === FALLBACK_CATEGORY.toLowerCase());
  if (fallbackAt === -1) arr.push(name);
  else arr.splice(fallbackAt, 0, name);

  saveSettings();
  concealSurface(addCategoryModal);
  renderAllCategoryOptions();
  renderCategorySettings(list);
}

confirmAddCategoryBtn.addEventListener("click", confirmAddCategory);
addCategoryNameInput.addEventListener("keydown", (e) => { if (e.key === "Enter") confirmAddCategory(); });
addCategoryNameInput.addEventListener("input", () => {
  addCategoryNameInput.classList.remove("input-error");
  addCategoryError.classList.add("hidden");
});
cancelAddCategoryBtn.addEventListener("click", () => concealSurface(addCategoryModal));

cancelDeleteCategoryBtn.addEventListener("click", () => {
  concealSurface(deleteCategoryModal);
  categoryPendingDelete = null;
});

confirmDeleteCategoryBtn.addEventListener("click", () => {
  if (!categoryPendingDelete) return;
  const { list, name } = categoryPendingDelete;

  settings.categories[list] = (settings.categories[list] || [])
    .filter(c => c !== name);
  /* Entries already recorded keep their category, but a recurring entry would
     keep adding new ones under the removed name every cycle - move it to the
     default category instead. */
  const fallback = settings.categories[list].find(c => c.toLowerCase() === FALLBACK_CATEGORY.toLowerCase()) || FALLBACK_CATEGORY;
  recurringUsing(list, name).forEach(t => { t.category = fallback; });
  saveSettings();

  concealSurface(deleteCategoryModal);
  categoryPendingDelete = null;
  renderAllCategoryOptions();
  renderCategorySettings(list);
  /* The chart is unchanged - removing a category from a dropdown moves no
     money - but the settings list it mirrors has, so redraw for consistency. */
  renderChart();
});

cancelDeleteWalletBtn.addEventListener("click", () => {
  concealSurface(deleteWalletModal);
  walletPendingDelete = null;
});

confirmDeleteWalletBtn.addEventListener("click", () => {
  if (!walletPendingDelete) return;
  const wallet = settings.wallets.find(w => w.id === walletPendingDelete.id);
  if (!wallet || wallet.deleted) return;

  if (!runMoneyAction(() => {
    const leftover = getWalletBalance(wallet.id);
    if (leftover > 0 && !executeTransfer(wallet, "main", `${wallet.name} closed`, leftover, new Date().toISOString())) return false;
    // Keep this month's history; rollover purges the closed wallet later.
    wallet.deleted = true;
  })) return;
  // An undo could otherwise put money back into the closed wallet.
  clearUndoStack();
  concealSurface(deleteWalletModal);
  walletPendingDelete = null;
  renderWallets();
  renderWalletsSettings();
  calculateRemaining();
});

renderWalletsSettings();
// The two entry dropdowns hold no options in the markup - build them now.
renderAllCategoryOptions();
renderAllCategorySettings();
