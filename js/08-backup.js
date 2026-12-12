/* MoNy application, source file 8 of 10: Recurring entries, import, export and the backup reminder.

   Not a script of its own. app.js fetches all ten files in order and runs them
   as ONE script, exactly as the single file they were cut from ran, so a
   function declared in any file can be called from any other, whichever comes
   first. The order is still the order things happen in at start-up: a file
   may use any CONSTANT or VARIABLE only from earlier files. */

/* =========================
   RECURRING & LOCAL BACKUP
========================= */
const recurringModal = document.getElementById("recurring-modal");
const recurringList = document.getElementById("recurring-list");
/* The category is chosen from the app's own lists - bill categories for a
   bill, spending categories otherwise - so a recurring entry can never invent
   a stray category (and chart colour) through a typo. */
function renderRecurringCategoryOptions() {
  const type = document.getElementById("recurring-type");
  const select = document.getElementById("recurring-category");
  if (!type || !select) return;
  const keep = select.value;
  const list = type.value === "bill" ? "priority" : "secondChoice";
  renderCategoryOptions(select, list, (settings.categories[list] || []).includes(keep) ? keep : undefined);
  // A due day only means something for a bill.
  document.getElementById("recurring-due").classList.toggle("hidden", type.value !== "bill");
}

function renderRecurring() {
  renderRecurringCategoryOptions();
  recurringList.innerHTML = settings.recurring.length
    ? settings.recurring.map((item, index) => `<div class="wallet-settings-row"><span>${esc(item.name)}<small>${esc(item.type)} · ${esc(item.category || "Others")} · ${esc(cur())} ${fmt(item.amount)}${item.dueDay ? ` · due day ${esc(item.dueDay)}` : ""}</small></span><button data-recurring-delete="${index}" aria-label="Remove ${esc(item.name)}">✕</button></div>`).join("")
    : '<p class="setting-note">No recurring transactions yet.</p>';
  recurringList.querySelectorAll("[data-recurring-delete]").forEach(btn => btn.addEventListener("click", () => {
    const index = Number(btn.dataset.recurringDelete);
    const [removed] = settings.recurring.splice(index, 1);
    if (!removed) return;
    saveSettings();
    renderRecurring();
    // Saved already, like every other deletion; undo puts back this one.
    showUndo(`"${removed.name}" removed from recurring`, () => {
      if (settings.recurring.includes(removed)) return true;
      settings.recurring.splice(Math.min(index, settings.recurring.length), 0, removed);
      saveSettings();
      renderRecurring();
      return true;
    });
  }));
}
document.getElementById("open-recurring-panel-btn").addEventListener("click", () => {
  if (settings.cycleEnabled === false) return;
  renderRecurring(); revealSurface(recurringModal);
});
document.getElementById("close-recurring").addEventListener("click", () => concealSurface(recurringModal));
document.getElementById("recurring-type").addEventListener("change", renderRecurringCategoryOptions);

document.getElementById("add-recurring").addEventListener("click", () => {
  const name = document.getElementById("recurring-name");
  const type = document.getElementById("recurring-type");
  const category = document.getElementById("recurring-category");
  const amount = document.getElementById("recurring-amount");
  const dueInput = document.getElementById("recurring-due");
  // Optional, bills only. When given it must be a whole day of the month.
  const dueDay = type.value === "bill" && dueInput.value.trim() !== "" ? Number(dueInput.value) : undefined;
  const dueBad = dueDay !== undefined && !(Number.isInteger(dueDay) && dueDay >= 1 && dueDay <= 31);
  dueInput.classList.toggle("input-error", dueBad);
  if (!name.value.trim() || !isValidAmount(inputAmount(amount)) || dueBad) {
    name.classList.toggle("input-error", !name.value.trim());
    amount.classList.toggle("input-error", !isValidAmount(inputAmount(amount)));
    notifyAmountProblem(amount);
    return;
  }
  const template = { name: name.value.trim(), type: type.value, category: category.value || "Others", amount: inputAmount(amount) };
  if (dueDay !== undefined) template.dueDay = dueDay;
  settings.recurring.push(template);
  saveSettings(); name.value = amount.value = dueInput.value = ""; renderRecurring();
});

const backupStatus = document.getElementById("backup-status");
const dataControlFeedback = document.getElementById("data-control-feedback");
function setDataControlError(element, message = "") {
  element.textContent = message;
  element.classList.toggle("hidden", !message);
}
function latestRecoveryBackup() {
  return load(RECOVERY_KEY, null) || load(SNAPSHOT_KEY, null);
}
function renderBackupStatus() {
  if (!backupStatus) return;
  const snapshot = latestRecoveryBackup();
  const validStamp = snapshot && Number.isFinite(Date.parse(snapshot.savedAt));
  backupStatus.textContent = validStamp
    ? `${snapshot.reason ? `Before ${snapshot.reason} · ` : "Saved "}${new Date(snapshot.savedAt).toLocaleDateString("default", { day: "numeric", month: "short" })}`
    : "Not saved yet";
  document.getElementById("restore-backup-btn").textContent = "Restore browser recovery";
}
const restoreBackupModal = document.getElementById("restore-backup-modal");
const restoreBackupError = document.getElementById("restore-backup-error");
let pendingRestore = null;
// The earlier recovery copy, if one is kept and it could be restored.
function earlierRecoveryBackup() {
  const copy = load(EARLIER_RECOVERY_KEY, null);
  return copy && !validateImport(copy) && !partialRestoreProblem(copy) ? copy : null;
}

function showRestoreCopy(snapshot, earlier) {
  pendingRestore = snapshot;
  setDataControlError(restoreBackupError);
  document.getElementById("restore-backup-title").textContent = earlier ? "Restore the earlier copy?" : "Restore latest backup?";
  document.getElementById("restore-backup-text").textContent =
    `Replace your current data with this local backup?${snapshot.partial === true ? " Your History is kept as it is." : ""} Your current data will be kept as the next recovery copy.${backupTimestamp(snapshot.savedAt, "Saved")}${snapshot.reason ? ` Made before ${snapshot.reason}.` : ""}`;
  renderBackupPreview(document.getElementById("restore-backup-preview"), snapshot);
  const switcher = document.getElementById("restore-switch-copy");
  const other = earlier ? latestRecoveryBackup() : earlierRecoveryBackup();
  switcher.classList.toggle("hidden", !other);
  switcher.textContent = earlier ? "Use the latest copy instead" : "Use the earlier copy instead";
  switcher.onclick = () => showRestoreCopy(other, !earlier);
}

document.getElementById("restore-backup-btn").addEventListener("click", () => {
  pendingRestore = null;
  setDataControlError(dataControlFeedback);
  const snapshot = latestRecoveryBackup();
  if (!snapshot) {
    setDataControlError(dataControlFeedback, "There is no browser recovery copy yet. You can import an external backup file instead.");
    return;
  }
  const problem = validateImport(snapshot) || partialRestoreProblem(snapshot);
  if (problem) {
    // The latest copy cannot be used, but an earlier one may still be fine.
    const earlier = earlierRecoveryBackup();
    if (!earlier) {
      setDataControlError(dataControlFeedback, `This local backup cannot be restored. ${problem}`);
      return;
    }
    showRestoreCopy(earlier, true);
    revealSurface(restoreBackupModal);
    return;
  }
  showRestoreCopy(snapshot, false);
  revealSurface(restoreBackupModal);
});
document.getElementById("cancel-restore-backup").addEventListener("click", () => {
  pendingRestore = null;
  concealSurface(restoreBackupModal);
});
document.getElementById("confirm-restore-backup").addEventListener("click", () => {
  if (!pendingRestore) return;
  const result = replaceBackupData(pendingRestore, "restore");
  if (!result.ok) { setDataControlError(restoreBackupError, result.message); return; }
  pendingRestore = null;
  location.reload();
});
renderBackupStatus();
refreshPersistStatus();

/* =========================
   IMPORT DATA
========================= */

const importBtn = document.getElementById("import-data-btn");
const importFile = document.getElementById("import-file");
const importModal = document.getElementById("import-modal");
const importModalText = document.getElementById("import-modal-text");
const importPreview = document.getElementById("import-preview");
const importError = document.getElementById("import-error");
const confirmImportBtn = document.getElementById("confirm-import");
const cancelImportBtn = document.getElementById("cancel-import");
let pendingImport = null;
let importReadId = 0;

// Accepts only files that really look like one of our exports, so a wrong
// pick can't quietly replace a month with nonsense.
/* Import is the only place arbitrary data enters the app, so it is the only
   place that has to distrust what it is given.
 *
 * The month KEY matters as much as the contents. `data.month` is split and
 * parsed by the cycle migration, and a missing or malformed one produces a
 * cycleStart of "NaN-NaN-01" - a state no migration can repair, because every
 * later run reads it as already migrated. Rejecting it here is the only
 * chance to stop that.
 *
 * Anything checked here is checked because getting it wrong corrupts the books
 * or wedges the app, not merely because it looks untidy. Optional fields that
 * the app can safely default are left alone - carryOver and carryIn are
 * normalised by carryOverOf/carryInOf, and a missing cycleStart is filled in
 * by the migration, so none of those need to be present. */
const MONTH_KEY_RE = /^\d{4}-([1-9]|1[0-2])$/;

function isRecord(value) {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function isNonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

/* Amounts in a backup must be JSON numbers. No version of MoNy has written
   one as text, and Number("7.50") used to let a hand-edited "7.50" (or " 7 ")
   through. More than two decimals is NOT refused: versions before v1.53.6
   stored amounts as typed (12.345), the app keeps such figures unchanged, and
   an export from those books - or a browser recovery copy of them - must
   still import and restore. */
function isFiniteAmount(value, allowZero = false) {
  return typeof value === "number" && Number.isFinite(value) &&
    (allowZero ? value >= 0 : value > 0) && value <= MAX_AMOUNT;
}

/* A plainer reason for a refused amount, naming the entry, when the trouble
   is that the amount was written as text. Empty when that is not the cause. */
function amountTextNote(entry, scope) {
  if (!isRecord(entry) || typeof entry.amount !== "string") return "";
  const label = isNonEmptyString(entry.name) ? `"${entry.name}"` : "an entry";
  return `${scope} has ${label} with its amount written as text (${JSON.stringify(entry.amount)}) instead of a number.`;
}
function isSignedAmount(value) {
  return value !== null && value !== "" && Number.isFinite(Number(value));
}

/* The regexp alone accepts impossible dates such as 2026-99-99. Rebuild the
   date in UTC and compare every part so an import cannot install a boundary
   the rollover will never reach. */
function isValidYmd(value) {
  if (typeof value !== "string" || !ISO_DATE_RE.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const parsed = new Date(Date.UTC(y, m - 1, d));
  return parsed.getUTCFullYear() === y &&
    parsed.getUTCMonth() + 1 === m &&
    parsed.getUTCDate() === d;
}

// Transaction dates were optional in early versions. If present, they must
// stay strings because the sort path calls localeCompare on them.
function isValidStoredDate(value) {
  return value === undefined || value === null || value === "" ||
    (typeof value === "string" && Number.isFinite(Date.parse(value)));
}

/* An entry's optional calendar day (see entryDay). Backups from before it
   existed have none and stay valid; one that is present must be a real
   YYYY-MM-DD, or the entry would show on a made-up day. */
function hasBadDay(entry, field = "day") {
  return isRecord(entry) && entry[field] !== undefined && !isValidYmd(entry[field]);
}
function badDayMessage(list, scope, what) {
  return Array.isArray(list) && list.some(entry => hasBadDay(entry) || hasBadDay(entry, "paidDay"))
    ? `${scope}'s ${what} has an entry whose day isn't a valid date like 2026-08-01.` : null;
}

function validateBillList(list, scope) {
  if (!Array.isArray(list)) return `${scope} is missing the priority bills list.`;
  const bad = list.find(b =>
    !isRecord(b) || !isNonEmptyString(b.name) ||
    !isNonEmptyString(b.category) || !isFiniteAmount(b.amount) ||
    (b.paid !== undefined && typeof b.paid !== "boolean") ||
    (b.due !== undefined && !isValidYmd(b.due)) ||
    (b.dueDay !== undefined && !(Number.isInteger(b.dueDay) && b.dueDay >= 1 && b.dueDay <= 31)) ||
    !isValidStoredDate(b.date) ||
    (b.paidAt !== undefined && !isValidStoredDate(b.paidAt))
  );
  if (bad !== undefined) return amountTextNote(bad, scope) || `${scope}'s priority bills contain a malformed entry.`;
  return badDayMessage(list, scope, "priority bills list");
}

function validateSecondChoiceList(list, scope) {
  if (!Array.isArray(list)) return `${scope} is missing the spending list.`;
  const bad = list.find(item =>
    !isRecord(item) || !isNonEmptyString(item.name) ||
    !isNonEmptyString(item.category) || !isFiniteAmount(item.amount) ||
    !["add", "take"].includes(item.type) ||
    (item.newMoney !== undefined && typeof item.newMoney !== "boolean") ||
    (item.transfer !== undefined && typeof item.transfer !== "boolean") ||
    (item.txId !== undefined && !isNonEmptyString(item.txId)) ||
    !isValidStoredDate(item.date)
  );
  if (bad !== undefined) return amountTextNote(bad, scope) || `${scope}'s spending list contains a malformed entry.`;
  return badDayMessage(list, scope, "spending list");
}

function validateWalletItems(items, scope) {
  if (!Array.isArray(items)) return `${scope} has a malformed items list.`;
  const bad = items.find(item =>
    !isRecord(item) || !isNonEmptyString(item.name) ||
    !isFiniteAmount(item.amount) ||
    !["add", "take", "in", "out"].includes(item.type) ||
    (item.txId !== undefined && !isNonEmptyString(item.txId)) ||
    (item.toId !== undefined && !isNonEmptyString(item.toId)) ||
    (item.fromId !== undefined && !isNonEmptyString(item.fromId)) ||
    !isValidStoredDate(item.date)
  );
  if (bad !== undefined) return amountTextNote(bad, scope) || `${scope} contains a malformed item.`;
  return badDayMessage(items, scope, "item list");
}

function validateWalletData(walletData, scope) {
  // Absent/null is the pre-multi-wallet shape and is migrated after import.
  if (walletData === undefined || walletData === null) return null;
  if (!isRecord(walletData)) return `${scope}'s wallet data is malformed.`;

  for (const [id, wd] of Object.entries(walletData)) {
    if (!id || !isRecord(wd)) return `${scope}'s wallet data is malformed.`;
    if (wd.budget !== undefined && wd.budget !== null && !isFiniteAmount(wd.budget, true)) {
      return `${scope}'s wallet data has an invalid budget.`;
    }
    const problem = validateWalletItems(wd.items, `${scope}'s wallet "${id}"`);
    if (problem) return problem;
  }
  return null;
}

function validateWalletDefinitions(wallets, scope) {
  if (!Array.isArray(wallets)) return `${scope} is malformed.`;
  const ids = new Set();
  for (const wallet of wallets) {
    if (!isRecord(wallet) || !isNonEmptyString(wallet.id) ||
        !isNonEmptyString(wallet.name) ||
        (wallet.deleted !== undefined && typeof wallet.deleted !== "boolean") ||
        ids.has(wallet.id)) {
      return `${scope} contains a malformed wallet.`;
    }
    ids.add(wallet.id);
  }
  return null;
}

function validateCarryIn(carryIn, scope) {
  if (carryIn === undefined || carryIn === null) return null;
  if (!isRecord(carryIn)) return `${scope}'s carry-in breakdown is malformed.`;
  if (carryIn.main !== undefined && !isSignedAmount(carryIn.main)) {
    return `${scope}'s carry-in main balance is invalid.`;
  }
  if (carryIn.wallets !== undefined) {
    if (!isRecord(carryIn.wallets) ||
        Object.values(carryIn.wallets).some(v => !isFiniteAmount(v, true))) {
      return `${scope}'s carry-in wallet balances are malformed.`;
    }
  }
  return null;
}

function validateMonthData(d, scope) {
  if (!isRecord(d)) return `${scope} has no month data in it.`;

  if (!("month" in d)) return `${scope}'s month is missing.`;
  if (!MONTH_KEY_RE.test(String(d.month))) {
    return `${scope}'s month ("${d.month}") isn't a valid month like 2026-8.`;
  }

  if (!("income" in d)) return `${scope} is missing the income field.`;
  if (d.income !== null && !Number.isFinite(Number(d.income))) {
    return `${scope}'s income isn't a number.`;
  }
  if (d.income !== null && Number(d.income) < 0) return `${scope}'s income cannot be negative.`;

  let problem = validateBillList(d.priority, scope);
  if (problem) return problem;
  problem = validateSecondChoiceList(d.secondChoice, scope);
  if (problem) return problem;
  problem = validateWalletData(d.walletData, scope);
  if (problem) return problem;

  /* Legacy single-wallet exports use groceryBudget/groceryItems instead of
     walletData. Validate them too before the migration consumes them. */
  if (d.groceryBudget !== undefined && d.groceryBudget !== null &&
      !isFiniteAmount(d.groceryBudget, true)) {
    return `${scope}'s legacy wallet budget is invalid.`;
  }
  if (d.groceryItems !== undefined) {
    problem = validateWalletItems(d.groceryItems, `${scope}'s legacy wallet`);
    if (problem) return problem;
  }

  if (d.priorityLocked !== undefined && typeof d.priorityLocked !== "boolean") {
    return `${scope}'s priority lock is malformed.`;
  }
  if (d.endless !== undefined && typeof d.endless !== "boolean") return `${scope}'s tracking mode is malformed.`;
  if (d.carryOver !== undefined && d.carryOver !== null &&
      !(d.signedCarry === true ? isSignedAmount(d.carryOver) : isFiniteAmount(d.carryOver, true))) {
    return `${scope}'s carried balance is invalid.`;
  }
  if (d.signedCarry !== undefined && typeof d.signedCarry !== "boolean") return `${scope}'s carried balance marker is malformed.`;
  if (d.carryIn?.main < 0 && d.signedCarry !== true) return `${scope}'s carry-in main balance is invalid.`;
  problem = validateCarryIn(d.carryIn, scope);
  if (problem) return problem;

  /* Cycle dates are optional - a file from before v1.18.0 has none, and the
     migration fills them in. Present dates must be both formatted and real. */
  for (const field of ["cycleStart", "cycleNext"]) {
    if (d[field] !== undefined && !isValidYmd(d[field])) {
      return `${scope}'s ${field} isn't a valid date like 2026-08-01.`;
    }
  }
  if (d.cycleStart && d.cycleNext && d.cycleNext <= d.cycleStart) {
    return `${scope}'s month ends before it starts.`;
  }
  if (d.recurringSlots !== undefined && !(Number.isInteger(d.recurringSlots) && d.recurringSlots >= 0)) {
    return `${scope}'s recurring entry count is invalid.`;
  }
  if (d.goalMoves !== undefined && (!Array.isArray(d.goalMoves) || d.goalMoves.some(m =>
    !isRecord(m) || !["in", "out"].includes(m.type) || !isFiniteAmount(m.amount) ||
    !isNonEmptyString(m.goalId) || !isNonEmptyString(m.goalName) || !isValidStoredDate(m.date)))) {
    return `${scope}'s savings goal entries are malformed.`;
  }
  const goalDays = badDayMessage(d.goalMoves, scope, "savings goal list");
  if (goalDays) return goalDays;
  return null;
}

function validateSettings(settings) {
  if (settings === undefined || settings === null) return null;
  if (!isRecord(settings)) return "That file's settings are malformed.";

  if (settings.wallets !== undefined) {
    const problem = validateWalletDefinitions(settings.wallets, "That file's wallet list");
    if (problem) return problem;
  }
  if (settings.categories !== undefined) {
    if (!isRecord(settings.categories)) return "That file's category settings are malformed.";
    for (const list of ["priority", "secondChoice"]) {
      const values = settings.categories[list];
      if (values !== undefined && (!Array.isArray(values) || values.some(v => !isNonEmptyString(v)))) {
        return `That file's ${list} categories are malformed.`;
      }
    }
  }
  if (settings.collapsed !== undefined && !isRecord(settings.collapsed)) {
    return "That file's collapsed-table settings are malformed.";
  }
  if (settings.monthStartDay !== undefined) {
    const day = Number(settings.monthStartDay);
    if (!Number.isInteger(day) || day < 1 || day > 31) return "That file's month start day is invalid.";
  }
  if (settings.endlessStartedAt !== undefined && !isValidYmd(settings.endlessStartedAt)) {
    return "That file's endless tracking start date is invalid.";
  }
  if (settings.customPeriod !== undefined) {
    const plan = settings.customPeriod;
    if (!isRecord(plan) || settings.cycleEnabled === false || !PERIOD_AFTER_END.includes(plan.afterEnd) ||
        !(plan.end === null || isValidYmd(plan.end)) || (plan.notice !== undefined && typeof plan.notice !== "string")) {
      return "That file's custom period is malformed.";
    }
  }
  if (settings.goals !== undefined) {
    if (!Array.isArray(settings.goals) || settings.goals.some(g =>
      !isRecord(g) || !isNonEmptyString(g.id) || !isNonEmptyString(g.name) || !isFiniteAmount(g.target) ||
      !isFiniteAmount(g.saved, true) || !(g.by === undefined || g.by === null || isValidYmd(g.by)))) {
      return "That file's savings goals are malformed.";
    }
    if (new Set(settings.goals.map(g => g.id)).size !== settings.goals.length) return "That file's savings goals are malformed.";
  }
  if (settings.sortOrder !== undefined && !["oldest", "newest"].includes(settings.sortOrder)) {
    return "That file's transaction sort order is invalid.";
  }
  if (settings.activeTab !== undefined && !["home", "bills", "spending", "wallets"].includes(settings.activeTab)) {
    return "That file's active tab is invalid.";
  }
  if (settings.theme !== undefined && !["system", "dark", "light"].includes(settings.theme)) {
    return "That file's appearance setting is invalid.";
  }
  if (settings.recurring !== undefined && (!Array.isArray(settings.recurring) || settings.recurring.some(item =>
    !isRecord(item) || !isNonEmptyString(item.name) ||
    !["bill", "expense", "income"].includes(item.type) || !isFiniteAmount(item.amount) ||
    (item.dueDay !== undefined && !(Number.isInteger(item.dueDay) && item.dueDay >= 1 && item.dueDay <= 31)) ||
    (item.category !== undefined && !isNonEmptyString(item.category))
  ))) {
    return "That file's recurring transactions are malformed.";
  }
  if (settings.currency !== undefined && !isNonEmptyString(settings.currency)) {
    return "That file's currency is invalid.";
  }
  if (settings.schemaVersion !== undefined) {
    if (!Number.isInteger(settings.schemaVersion) || settings.schemaVersion < 1) {
      return "That file's data format version is invalid.";
    }
    if (settings.schemaVersion > SCHEMA_VERSION) {
      return "This backup was made by a newer version of MoNy. Update MoNy, then import it again.";
    }
  }
  if (settings.budgetLimit !== undefined && settings.budgetLimit !== null &&
      !isFiniteAmount(settings.budgetLimit)) {
    return "That file's budget limit is invalid.";
  }
  for (const field of ["showChart", "carryOver", "cycleEnabled", "dateOrderMigrated", "goalsEnabled"]) {
    if (settings[field] !== undefined && typeof settings[field] !== "boolean") {
      return `That file's ${field} setting is malformed.`;
    }
  }
  return null;
}

function validateImport(obj) {
  if (!isRecord(obj)) return "That file isn't valid JSON data.";
  if (obj.app !== undefined && obj.app !== "monthly-money-tracker") {
    return "Choose a backup exported from MoNy.";
  }
  if (obj.formatVersion !== undefined && ![1, 2].includes(obj.formatVersion)) {
    return "This backup format is not supported by this version of MoNy.";
  }

  let problem = validateMonthData(obj.data, "That file");
  if (problem) return problem;
  problem = validateSettings(obj.settings);
  if (problem) return problem;
  /* A custom period's last day and its month record must agree, or the
     period would end on a different day than the one Settings shows. */
  if (obj.settings?.customPeriod && isRecord(obj.data)) {
    const end = obj.settings.customPeriod.end;
    if (end === null ? obj.data.cycleNext !== undefined : obj.data.cycleNext !== addDaysYmd(end, 1)) {
      return "That file's custom period doesn't match its dates.";
    }
  }

  if (obj.archive !== undefined && obj.archive !== null && !isRecord(obj.archive)) {
    return "That file's history is malformed.";
  }
  /* Every archive key is fed to monthLabel and the chronological sort. One bad
     key renders as "Invalid Date" and sorts unpredictably. */
  if (obj.archive) {
    const badKey = Object.keys(obj.archive).find(k => !MONTH_KEY_RE.test(k));
    if (badKey !== undefined) return `That file's history has an invalid month ("${badKey}").`;
    for (const [key, entry] of Object.entries(obj.archive)) {
      if (!isRecord(entry) || !isRecord(entry.data)) {
        return `That file's history entry for ${key} is malformed.`;
      }
      problem = validateMonthData(entry.data, `That file's history entry for ${key}`);
      if (problem) return problem;
      if (entry.wallets !== undefined) {
        problem = validateWalletDefinitions(entry.wallets, `That file's history wallet list for ${key}`);
        if (problem) return problem;
      }
      if (entry.currency !== undefined && !isNonEmptyString(entry.currency)) {
        return `That file's history currency for ${key} is malformed.`;
      }
      if (!isValidStoredDate(entry.closedAt)) {
        return `That file's history close date for ${key} is malformed.`;
      }
    }
  }

  if (obj.endlessArchive !== undefined) {
    if (!Array.isArray(obj.endlessArchive)) return "That file's endless periods are malformed.";
    for (const [index, entry] of obj.endlessArchive.entries()) {
      const scope = `That file's endless period ${index + 1}`;
      if (!isRecord(entry) || !isRecord(entry.data)) return `${scope} is malformed.`;
      problem = validateMonthData(entry.data, scope);
      if (problem) return problem;
      problem = validateWalletDefinitions(entry.wallets, `${scope} wallets`);
      if (problem) return problem;
      if (entry.kind !== undefined && entry.kind !== "period") return `${scope} is of an unknown kind.`;
      if (entry.kind === "period" && !(isValidYmd(entry.startedAt) && isValidYmd(entry.endedAt))) {
        return `${scope} has invalid dates.`;
      }
      if (!isNonEmptyString(entry.currency) || typeof entry.startedAt !== "string" ||
          !Number.isFinite(Date.parse(entry.startedAt)) || typeof entry.endedAt !== "string" ||
          !Number.isFinite(Date.parse(entry.endedAt)) || entry.endedAt < entry.startedAt) {
        return `${scope} has invalid dates or currency.`;
      }
    }
  }

  if (obj.priorityBackup !== undefined && obj.priorityBackup !== null) {
    problem = validateBillList(obj.priorityBackup, "That file's saved priority bills");
    if (problem) return "That file's saved priority bills are malformed.";
  }
  return null;
}

function backupTimestamp(value, label) {
  if (!value || !Number.isFinite(Date.parse(value))) return "";
  return ` ${label} ${new Date(value).toLocaleString("default", { dateStyle: "medium", timeStyle: "short" })}.`;
}

/* A look at a backup's books before it replaces anything. It only ever WARNS:
   an old backup of someone's own records must always be restorable, even if it
   has a quirk, so nothing here blocks the Replace button. Three things are
   checked in each month: no wallet below zero, every transfer has exactly its
   two halves, and the totals add up. */
function bookNotesFor(d, wallets, scope, currency) {
  const notes = [];
  if (!isRecord(d)) return notes;
  const list = Array.isArray(wallets) ? wallets : [];
  list.forEach(w => {
    const wd = (d.walletData || {})[w.id];
    if (!wd) return;
    const balance = walletBalanceOf(wd);
    if (moneyCents(balance) < 0) notes.push(`${scope}: the wallet "${w.name}" is below zero (${currency} ${fmt(balance, currency)}).`);
  });
  const groups = {};
  const tally = (item, role) => {
    const g = groups[item.txId] || (groups[item.txId] = { out: 0, in: 0, main: 0, name: item.name });
    g[role]++;
  };
  Object.values(d.walletData || {}).forEach(wd => {
    ((wd && wd.items) || []).forEach(item => {
      if (!item || !item.txId) return;
      if (item.type === "out") tally(item, "out");
      else if (item.type === "in") tally(item, "in");
    });
  });
  (d.secondChoice || []).forEach(item => {
    if (item && item.txId && item.type === "add" && isTransferEntry(item)) tally(item, "main");
  });
  Object.values(groups).forEach(g => {
    if (!(g.out === 1 && g.in + g.main === 1)) {
      notes.push(`${scope}: the transfer "${g.name}" is missing its other half or was recorded twice.`);
    }
  });
  if (!reconciles(d, list)) notes.push(`${scope}: the totals do not add up.`);
  return notes;
}

function bookNotes(backup) {
  const notes = [];
  // A wallet sharing a category's name: the app refuses that when it is typed,
  // because the chart adds the two together, but a backup file can carry it.
  const fileSettings = backup.settings || {};
  const categoryNames = new Set(["priority", "secondChoice"].flatMap(list =>
    (fileSettings.categories && Array.isArray(fileSettings.categories[list]) ? fileSettings.categories[list] : DEFAULT_CATEGORIES[list])
      .filter(name => typeof name === "string").map(name => name.trim().toLowerCase())));
  (Array.isArray(fileSettings.wallets) ? fileSettings.wallets : []).forEach(w => {
    if (w && !w.deleted && typeof w.name === "string" && categoryNames.has(w.name.trim().toLowerCase())) {
      notes.push(`The wallet "${w.name}" has the same name as a category, so the chart adds the two together. Rename one of them after restoring.`);
    }
  });
  const currency = (backup.settings && backup.settings.currency) || cur();
  notes.push(...bookNotesFor(backup.data, backup.settings && backup.settings.wallets, "This month", currency));
  Object.keys(backup.archive || {}).forEach(key => {
    const entry = backup.archive[key];
    if (!usableArchiveEntry(entry)) return;
    const normal = normalizeArchiveEntry(entry);
    notes.push(...bookNotesFor(normal.data, normal.wallets, monthLabel(key), normal.currency || currency));
  });
  (backup.endlessArchive || []).forEach((entry, index) => {
    if (!usableEndlessEntry(entry)) return;
    const label = entry.kind === "period" ? `Custom period from ${entry.startedAt}` : `Endless period ${index + 1}`;
    notes.push(...bookNotesFor(entry.data, entry.wallets, label, entry.currency || currency));
  });
  return notes;
}

function renderBackupPreview(element, backup) {
  const month = backup.data;
  const wallets = backup.settings && Array.isArray(backup.settings.wallets)
    ? backup.settings.wallets.filter(wallet => !wallet.deleted).length
    : month.groceryBudget !== undefined || month.groceryItems !== undefined ? 1 : 0;
  const walletEntries = Object.values(month.walletData || {}).reduce((sum, wallet) => sum + wallet.items.length, 0)
    + (month.groceryItems || []).length;
  const rows = [
    ["Current month", backup.settings?.cycleEnabled === false ? "Endless tracking" : backup.settings?.customPeriod ? "Custom period" : monthLabel(month.month)],
    ["Cycle", backup.settings?.cycleEnabled === false ? "No rollover"
      : backup.settings?.customPeriod ? (month.cycleNext ? `${month.cycleStart} to ${addDaysYmd(month.cycleNext, -1)} (last day)` : `From ${month.cycleStart}, no end date yet`)
      : month.cycleStart && month.cycleNext ? `${month.cycleStart} to ${month.cycleNext} (next cycle starts)` : "Calendar month"],
    ["Bills", month.priority.length],
    ["Spending / income entries", month.secondChoice.length],
    ["Wallets / wallet entries", `${wallets} / ${walletEntries}`],
    ["Archived months", backup.partial === true ? "Kept as it is" : Object.keys(backup.archive || {}).length],
    ["Saved bills", (backup.priorityBackup || []).length]
  ];
  if (backup.settings?.cycleEnabled === false) rows.unshift(["Tracking mode", "Endless"]);
  const customSaved = (backup.endlessArchive || []).filter(entry => entry && entry.kind === "period").length;
  const endlessSaved = (backup.endlessArchive || []).length - customSaved;
  if (customSaved) rows.push(["Custom periods", customSaved]);
  if (endlessSaved) rows.push(["Endless periods", endlessSaved]);
  const fileGoals = Array.isArray(backup.settings?.goals) ? backup.settings.goals : [];
  if (fileGoals.length) {
    const held = fileGoals.reduce((sum, g) => sum + moneyCents(g.saved), 0) / 100;
    rows.push(["Savings goals", `${fileGoals.length} · ${backup.settings.currency || cur()} ${fmt(held, backup.settings.currency || cur())}`]);
  }
  element.innerHTML = rows.map(([label, value]) =>
    `<div class="setting-row"><span>${esc(label)}</span><strong>${esc(value)}</strong></div>`
  ).join("");
  let notes = [];
  try { notes = bookNotes(backup); } catch (err) { console.error("book check failed", err); }
  if (notes.length) {
    const shown = notes.slice(0, 4).map(note => `<li>${esc(note)}</li>`).join("");
    const more = notes.length > 4 ? `<li>…and ${notes.length - 4} more.</li>` : "";
    element.insertAdjacentHTML("beforeend",
      `<div class="preview-notes" role="note"><strong>Heads-up</strong>` +
      `<p>These records look unusual. You can still restore them - nothing is blocked - but it is worth checking afterwards.</p>` +
      `<ul>${shown}${more}</ul></div>`);
  }
}

/* Saves a complete copy of the records as they are now, then makes the change.

   The copy is written on its own first, not as part of the change. Inside the
   change, the save journal had to hold the PREVIOUS recovery copy too - a
   whole extra copy of History at the moment storage was fullest, which is
   what made large imports fail. If the change then fails, the previous copy
   is put back, so a failed restore never costs the copy being restored. */
function commitStoredChanges(changes, reason) {
  if (!storageIsCurrent()) return { ok: false, message: "Reload this tab before editing. Your records changed in another tab." };
  const recovery = { savedAt: new Date().toISOString(), reason, data, settings, archive, endlessArchive,
    priorityBackup: load(BACKUP_PRIORITY_KEY, null) || [] };
  const previousRecovery = localStorage.getItem(RECOVERY_KEY);
  try {
    localStorage.setItem(RECOVERY_KEY, JSON.stringify(recovery));
  } catch (_) {
    return { ok: false, message: "Couldn't save a recovery copy first, so your existing data is unchanged. Free some browser storage and try again." };
  }
  const result = commitStateChanges(changes);
  if (!result.ok) {
    try {
      if (previousRecovery === null) localStorage.removeItem(RECOVERY_KEY);
      else localStorage.setItem(RECOVERY_KEY, previousRecovery);
    } catch (_) { /* the new copy holds the unchanged records, which is still safe */ }
  } else {
    keepEarlierRecovery(previousRecovery);
  }
  return result;
}

/* The recovery copy that was just replaced is kept as an EARLIER copy, so a
   second import, restore or mode switch no longer wipes out the way back from
   the first. It is only kept while storage has plenty of room: a full copy of
   History is large, and space is what the next cycle needs to open. Written
   only after the change itself has saved, so it can never make that fail. */
const EARLIER_RECOVERY_MAX_RATIO = 0.6;
function keepEarlierRecovery(raw) {
  try {
    if (raw === null) return;
    const withIt = totalStorageBytes() - bytesOfKey(EARLIER_RECOVERY_KEY) + bytesOfString(raw);
    if (withIt / STORAGE_LIMIT_BYTES > EARLIER_RECOVERY_MAX_RATIO) localStorage.removeItem(EARLIER_RECOVERY_KEY);
    else localStorage.setItem(EARLIER_RECOVERY_KEY, raw);
  } catch (_) {
    try { localStorage.removeItem(EARLIER_RECOVERY_KEY); } catch (__) { /* nothing else to do */ }
  }
  storageUsageCache = null;
}

/* A partial copy (the automatic snapshot) carries no History. Restoring one
   from a cycle that has since been closed would put back a month History
   already holds, and the next rollover would refuse to archive it again. */
function partialRestoreProblem(backup) {
  /* Two custom periods can start in the same calendar month, so the start day
     is compared too; a record from before cycle dates has none to compare. */
  if (!backup || backup.partial !== true || !backup.data ||
      (backup.data.month === data.month && (!backup.data.cycleStart || !data.cycleStart || backup.data.cycleStart === data.cycleStart))) return null;
  return "This recovery copy is from a cycle that has since been closed, so it can't be restored without its History. Import an exported backup file instead.";
}

function replaceBackupData(backup, reason) {
  const problem = partialRestoreProblem(backup);
  if (problem) return { ok: false, message: problem };
  const changes = {
    [STORAGE_KEY]: backup.data,
    [SETTINGS_KEY]: backup.settings || undefined,
    [BACKUP_PRIORITY_KEY]: Array.isArray(backup.priorityBackup) && backup.priorityBackup.length ? backup.priorityBackup : undefined
  };
  // A complete backup replaces History too; a partial one leaves it alone.
  if (backup.partial !== true) {
    changes[ARCHIVE_KEY] = backup.archive && Object.keys(backup.archive).length ? backup.archive : undefined;
    changes[ENDLESS_ARCHIVE_KEY] = Array.isArray(backup.endlessArchive) && backup.endlessArchive.length ? backup.endlessArchive : undefined;
  }
  return commitStoredChanges(changes, reason);
}

importBtn.addEventListener("click", () => {
  setDataControlError(dataControlFeedback);
  importFile.click();
});

importFile.addEventListener("change", () => {
  const file = importFile.files && importFile.files[0];
  if (!file) return;
  const readId = ++importReadId;
  pendingImport = null;
  confirmImportBtn.disabled = true;
  setDataControlError(importError);
  importPreview.innerHTML = "";
  importModalText.textContent = `Checking ${file.name}…`;
  revealSurface(importModal);
  const reader = new FileReader();
  reader.onload = () => {
    if (readId !== importReadId) return;
    importFile.value = "";
    let parsed;
    try {
      parsed = JSON.parse(reader.result);
    } catch (err) {
      importModalText.textContent = "This file could not be imported. Your current data has not changed.";
      setDataControlError(importError, "Choose a JSON backup exported from MoNy. This file is not valid JSON.");
      return;
    }

    const problem = validateImport(parsed);
    if (problem) {
      importModalText.textContent = "This backup could not be imported. Your current data has not changed.";
      setDataControlError(importError, problem);
      return;
    }

    pendingImport = parsed;
    confirmImportBtn.disabled = false;
    renderBackupPreview(importPreview, parsed);
    importModalText.textContent =
      `Replace your data with ${file.name}? Data and settings missing from the file will be cleared. Your current data will be kept as a local recovery copy.${backupTimestamp(parsed.exportedAt, "Exported")}`;
  };
  reader.onerror = () => {
    if (readId !== importReadId) return;
    importModalText.textContent = "Your current data has not changed.";
    setDataControlError(importError, "Couldn't read this file. Close this preview and choose the backup again.");
    importFile.value = "";
  };
  reader.readAsText(file);
});

cancelImportBtn.addEventListener("click", () => {
  importReadId++;
  concealSurface(importModal);
  pendingImport = null;
  confirmImportBtn.disabled = true;
});

confirmImportBtn.addEventListener("click", () => {
  if (!pendingImport) return;
  const result = replaceBackupData(pendingImport, "import");
  if (!result.ok) { setDataControlError(importError, result.message); return; }
  pendingImport = null;
  confirmImportBtn.disabled = true;
  concealSurface(importModal, true);
  location.reload();
});

/* =========================
   EXPORT DATA
========================= */

document.getElementById("export-data-btn").addEventListener("click", async () => {
  // Everything the app persists, so an import can rebuild it exactly. The
  // priority backup is included too - it is what "Copy Last Priority" reads.
  const exportObj = {
    app: "monthly-money-tracker",
    formatVersion: 2,
    exportedAt: new Date().toISOString(),
    data,
    settings,
    archive,
    endlessArchive,
    priorityBackup: load(BACKUP_PRIORITY_KEY, null) || []
  };
  /* The time is part of the name. Two backups in one month used to share a
     name, so the second overwrote or sat beside the first as "(1)" - and on a
     phone it is the time that tells them apart. */
  const stamp = backupStamp();
  const filename = settings.cycleEnabled === false
    ? `mony-endless-${stamp}.json`
    : `money-tracker-${stamp}.json`;
  /* The export is the only copy of the records outside this device, so the
     "last backup" time is only recorded once the file was really handed to
     the browser. A failure used to be recorded anyway and silenced the
     reminder for 30 days. */
  let outcome;
  try {
    outcome = await deliverBackup(JSON.stringify(exportObj, null, 2), filename);
  } catch (err) {
    console.error("export failed", err);
    const message = "The backup file could not be created. Nothing was saved. Free some memory or close other apps, then try again.";
    setDataControlError(dataControlFeedback, message);
    // The Home reminder's button runs this too, where that line is not on screen.
    appAlert(message, "Backup not saved");
    return;
  }
  if (outcome === "cancelled") {
    // Closing the share sheet without choosing where to save is not a backup.
    setDataControlError(dataControlFeedback);
    showNotice("Backup cancelled - nothing was saved.");
    return;
  }
  setDataControlError(dataControlFeedback);
  writeReminderTime(LAST_EXPORT_KEY, Date.now());
  renderBackupReminder();
});

// 2026-11-19-143005: the date, then hours, minutes and seconds.
function backupStamp() {
  const d = new Date();
  const two = n => String(n).padStart(2, "0");
  return `${todayString()}-${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}`;
}

/* An installed iPhone or iPad app cannot be trusted to download a generated
   file - the download can vanish or open as unreadable text - but it can hand
   the file to the share sheet ("Save to Files", AirDrop, Mail). That is only
   used there: everywhere else a normal download is the better experience. */
function shouldUseShareSheet() {
  try {
    const standalone = navigator.standalone === true ||
      (typeof window.matchMedia === "function" && window.matchMedia("(display-mode: standalone)").matches);
    const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
      (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
    return standalone && apple && typeof navigator.share === "function" && typeof navigator.canShare === "function";
  } catch (_) {
    return false;
  }
}

/* Delivers a backup file: "shared" or "downloaded" when it was handed over,
   "cancelled" when the person closed the share sheet, and a thrown error when
   no file could be made. If sharing fails for any reason except being
   cancelled it falls back to the ordinary download, so a backup is never lost
   to a share sheet that would not open. */
async function deliverBackup(json, filename) {
  if (shouldUseShareSheet()) {
    try {
      const file = new File([json], filename, { type: "application/json" });
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: "MoNy backup" });
        return "shared";
      }
    } catch (err) {
      if (err && err.name === "AbortError") return "cancelled";
      console.warn("share sheet failed, downloading instead", err);
    }
  }
  downloadBackup(json, filename);
  return "downloaded";
}

/* Hands a file to the browser's download. The link is attached to the page
   for the click (some browsers ignore a detached one), and the file URL is
   revoked well afterwards - revoking it in the same tick as the click can
   cancel the download before it starts. */
function downloadBackup(json, filename) {
  const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.hidden = true;
  document.body.appendChild(a);
  try {
    a.click();
  } finally {
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
}

/* =========================
   BACKUP REMINDER

   Kept in its own small localStorage keys, outside every financial record, so
   it can never affect a balance, an import, or the "records changed in
   another tab" check. A person who has never exported is counted from the day
   this version first ran, so an existing user is not nagged on the spot.
========================= */
const LAST_EXPORT_KEY = "mony-last-export";
const FIRST_SEEN_KEY = "mony-first-seen";
const BACKUP_SNOOZE_KEY = "mony-backup-snooze";
const DAY_MS = 24 * 60 * 60 * 1000;
const BACKUP_REMINDER_DAYS = 30;
const BACKUP_SNOOZE_DAYS = 7;

/* Storage is measured against 5 MB counted as UTF-16, two bytes a character -
   the smallest limit a current browser gives a site, so the figure errs early.
   Big changes (a rollover, an import) briefly need room for about twice the
   History, so half full is when to start freeing space. */
const STORAGE_LIMIT_BYTES = 5 * 1024 * 1024;
const STORAGE_WARN_RATIO = 0.5;

/* Reading every stored value is not free once History is large, and this runs
   on each render, so the figure is cached for a minute. Commits and History
   edits clear the cache, since those are what move it by a lot. */
function storageUsedRatio() {
  const now = Date.now();
  if (!storageUsageCache || now - storageUsageCache.at > 60 * 1000) {
    storageUsageCache = { at: now, ratio: totalStorageBytes() / STORAGE_LIMIT_BYTES };
  }
  return storageUsageCache.ratio;
}

function readReminderTime(key) {
  try {
    const value = Number(localStorage.getItem(key));
    return Number.isFinite(value) && value > 0 ? value : 0;
  } catch (_) { return 0; }
}

function writeReminderTime(key, value) {
  try { localStorage.setItem(key, String(value)); } catch (_) { /* a reminder only */ }
}

if (!readReminderTime(FIRST_SEEN_KEY)) writeReminderTime(FIRST_SEEN_KEY, Date.now());

function renderBackupReminder() {
  // calculateRemaining runs during boot, before the constants above exist.
  if (!renderBackupReminder.ready) return;
  const card = document.getElementById("backup-reminder");
  if (!card) return;
  if (snapshotWarningDue()) {
    card.classList.remove("hidden");
    document.getElementById("backup-reminder-title").textContent = "Recovery copy not updated";
    document.getElementById("backup-reminder-text").textContent =
      "Your automatic recovery copy couldn't be updated because storage is almost full. Export a backup now.";
    return;
  }
  const lastExport = readReminderTime(LAST_EXPORT_KEY);
  const since = lastExport || readReminderTime(FIRST_SEEN_KEY) || Date.now();
  const hasRecords = !monthIsUnset(data) || Object.keys(archive).length > 0;
  const snoozed = Date.now() < readReminderTime(BACKUP_SNOOZE_KEY);
  /* Filling storage is said whatever the 30-day timer says - a recent export
     does not make room - but "Later" still snoozes it. */
  const ratio = storageUsedRatio();
  const filling = ratio >= STORAGE_WARN_RATIO;
  const due = !snoozed && (filling || (hasRecords && Date.now() - since >= BACKUP_REMINDER_DAYS * DAY_MS));
  card.classList.toggle("hidden", !due);
  if (!due) return;
  document.getElementById("backup-reminder-title").textContent = filling ? "Storage is filling up" : "Time for a backup";
  if (filling) {
    document.getElementById("backup-reminder-text").textContent =
      `MoNy is using about ${Math.round(ratio * 100)}% of the space this browser gives it. Export a backup, then delete old months in History to make room - a new cycle needs space to open.`;
    return;
  }
  const days = Math.floor((Date.now() - lastExport) / DAY_MS);
  document.getElementById("backup-reminder-text").textContent =
    (lastExport ? `Your last backup was ${days} days ago. ` : "You haven't exported a backup yet. ") +
    "Your records are only on this device - a backup file keeps them safe if it is lost or its browser data is cleared.";
}

renderBackupReminder.ready = true;

document.getElementById("backup-reminder-export").addEventListener("click", () => {
  document.getElementById("export-data-btn").click();
});
document.getElementById("backup-reminder-later").addEventListener("click", () => {
  writeReminderTime(BACKUP_SNOOZE_KEY, Date.now() + BACKUP_SNOOZE_DAYS * DAY_MS);
  renderBackupReminder();
});
renderBackupReminder();

/* Reserves exactly as much room at the foot of the app view as the fixed tab
   bar occupies. Measured rather than hard-coded: the bar's height depends on
   the safe-area inset, which differs per device and is not known here.

   A padding larger than the bar is not harmless - it is content-free page that
   still counts towards scroll height, and it was what kept Home scrolling by a
   few pixels after the chart had already shrunk to fit. */
function syncTabBarSpace() {
  const bar = document.getElementById("tab-bar");
  if (!bar) return;
  const rect = bar.getBoundingClientRect();
  if (!rect.height) return;
  /* The bar floats above the bottom edge, so what the page has to clear is the
     distance from the bar's TOP to the bottom of the screen, not the bar's own
     height - that distance already includes the gap and the safe-area inset. */
  document.documentElement.style.setProperty("--tab-bar-space", `${Math.round(window.innerHeight - rect.top + 12)}px`);
}
