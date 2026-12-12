/* MoNy application, source file 1 of 10: Storage, saved-data safety, month setup and rollover.

   Not a script of its own. app.js fetches all ten files in order and runs them
   as ONE script, exactly as the single file they were cut from ran, so a
   function declared in any file can be called from any other, whichever comes
   first. The order is still the order things happen in at start-up: a file
   may use any CONSTANT or VARIABLE only from earlier files. */

/* =========================
   STORAGE & MONTH SETUP
========================= */

const STORAGE_KEY = "monthly-money-tracker";
const SETTINGS_KEY = "monthly-money-tracker-settings";
const BACKUP_PRIORITY_KEY = "monthly-money-tracker-priority-backup";
const ARCHIVE_KEY = "monthly-money-tracker-archive";
const ENDLESS_ARCHIVE_KEY = "monthly-money-tracker-endless-archive";
const SNAPSHOT_KEY = "monthly-money-tracker-latest-backup";
const JOURNAL_KEY = "monthly-money-tracker-pending-write";
const RECOVERY_KEY = "monthly-money-tracker-recovery-backup";
// The recovery copy before that one, kept while there is room (see keepEarlierRecovery).
const EARLIER_RECOVERY_KEY = "monthly-money-tracker-recovery-backup-2";
const ONBOARDING_KEY = "monthly-money-tracker-onboarding";
const ONBOARDING_TRIGGER_KEY = "monthly-money-tracker-onboarding-trigger";
const STATE_KEYS = [STORAGE_KEY, SETTINGS_KEY, ARCHIVE_KEY, ENDLESS_ARCHIVE_KEY, BACKUP_PRIORITY_KEY];
const TRANSACTION_KEYS = [...STATE_KEYS, RECOVERY_KEY, ONBOARDING_KEY, ONBOARDING_TRIGGER_KEY];
/* This must be captured before migrations create current-month/settings keys.
   Onboarding itself is excluded: an interrupted first run is decided by its
   own explicit state, while any pre-existing MoNy record means the person is
   an established user who must not be surprised by an automatic tutorial. */
const hadMoNyStorageAtBoot = Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index))
  .some(key => key && key.startsWith("monthly-money-tracker") &&
    key !== ONBOARDING_KEY && key !== ONBOARDING_TRIGGER_KEY);
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
// What a custom period does when it ends (see CUSTOM PERIODS below).
const PERIOD_AFTER_END = ["repeat", "monthly", "endless", "ask"];
let storageConflict = false;
let moneyBatch = false;
/* Set when a rollover could not finish ({ message }), null otherwise. Declared
   up here because the startup rollover runs long before the rest of the file.
   While it is set the global guard stops retrying on every tap - which made
   the error impossible to dismiss - and only freezes money entry. */
let rolloverBlocked = null;
/* Set when the startup rollover opened a new cycle, so the automatic snapshot
   is refreshed once the rest of the file has loaded (it cannot be earlier). */
let bootRolledOver = false;
/* The share of the storage quota in use, cached by storageUsedRatio().
   Cleared by the writes that move it by a lot: commits and History edits. */
let storageUsageCache = null;

// An interrupted multi-key save is rolled back before migrations or rollover.
function recoverPendingWrite() {
  const raw = localStorage.getItem(JOURNAL_KEY);
  if (!raw) return;
  let previous = null;
  try { previous = JSON.parse(raw); } catch (_) { /* judged unreadable just below */ }
  if (!Array.isArray(previous) || previous.some(pair => !Array.isArray(pair) ||
      !TRANSACTION_KEYS.includes(pair[0]) ||
      (pair[1] !== null && typeof pair[1] !== "string"))) {
    const error = new Error("The pending save needs recovery. Stored records have not been replaced.");
    error.unreadable = true;
    throw error;
  }
  previous.forEach(([key, value]) => {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  });
  localStorage.removeItem(JOURNAL_KEY);
}

/* A journal that cannot even be read used to stop the app from starting at
   all, with a "reload to recover" message that could never succeed. It is set
   aside instead - kept, not deleted - and the app starts with a warning to
   export. A journal that is readable but cannot be applied still throws. */
let journalProblem = false;
try {
  recoverPendingWrite();
} catch (err) {
  if (!err || err.unreadable !== true) throw err;
  journalProblem = true;
  setAsideCopy(JOURNAL_KEY, "corrupt", localStorage.getItem(JOURNAL_KEY));
  try { localStorage.removeItem(JOURNAL_KEY); } catch (_) { /* the warning below still tells the user */ }
}

/* v1.53.2 and earlier copied all of History into the automatic snapshot,
   which is rewritten after every save - a whole extra copy of the largest
   record. Slim an old one now, before the startup rollover needs the room.
   It is left whole while the live History cannot be read, because it may
   then be the only readable copy of it. */
function slimLegacySnapshot() {
  try {
    const raw = localStorage.getItem(SNAPSHOT_KEY);
    if (!raw) return;
    const snapshot = JSON.parse(raw);
    if (!snapshot || snapshot.partial === true || !("archive" in snapshot || "endlessArchive" in snapshot)) return;
    JSON.parse(localStorage.getItem(ARCHIVE_KEY) || "{}");
    JSON.parse(localStorage.getItem(ENDLESS_ARCHIVE_KEY) || "[]");
    const { archive: _archive, endlessArchive: _endless, ...slim } = snapshot;
    localStorage.setItem(SNAPSHOT_KEY, JSON.stringify({ ...slim, partial: true }));
  } catch (_) { /* unreadable either way: leave it exactly as it is */ }
}
slimLegacySnapshot();

const expectedStorage = new Map(STATE_KEYS.map(key => [key, localStorage.getItem(key)]));

function storageIsCurrent() {
  if (storageConflict) return false;
  if (STATE_KEYS.some(key => localStorage.getItem(key) !== expectedStorage.get(key))) {
    storageConflict = true;
    const message = "Your records changed in another tab. Reload this tab before editing so newer records are not overwritten.";
    if (window.MoNySession) window.MoNySession.block(message);
    else appAlert(message);
    return false;
  }
  return true;
}

window.addEventListener("storage", event => {
  if (event.key === null || STATE_KEYS.includes(event.key)) storageIsCurrent();
});

/* Persistence. Declared before anything writes, because the migrations below
   already save. A quota failure is surfaced once instead of losing data
   silently. */
let storageWarned = false;
let snapshotReady = false;

function save(key, value) {
  try {
    if (!storageIsCurrent()) return false;
    const raw = JSON.stringify(value);
    localStorage.setItem(key, raw);
    if (expectedStorage.has(key)) expectedStorage.set(key, raw);
    return true;
  } catch (err) {
    if (!storageWarned) {
      storageWarned = true;
      appAlert(
        "Couldn't save - storage for this app is full.\n\n" +
        "Export your data from Settings, then delete old months from History " +
        "to free space. Changes since this message are not saved.",
        "Storage is full"
      );
    }
    console.error("localStorage write failed", err);
    return false;
  }
}

/* One wrapper per stored key. Every write in the app goes through these three
   rather than touching localStorage directly, so a full-storage failure is
   caught in one place instead of silently dropping data at 36 call sites. */
function saveData() { if (moneyBatch) return true; const ok = save(STORAGE_KEY, data); if (ok && snapshotReady) saveSnapshot(); if (ok) requestPersistence(); return ok; }

/* DURABLE STORAGE
   Everything MoNy keeps lives in this browser, and a browser is allowed to
   clear a site's storage on its own when the device runs low on space or the
   site has not been visited for a while. `navigator.storage.persist()` asks it
   not to. It is asked once records exist (never for an empty app), at most once
   a day, and the answer is shown in Settings. A refusal changes nothing: the
   data is stored exactly as before. */
const PERSIST_ASKED_KEY = "mony-persist-asked";
let persistRequested = false;

function renderPersistStatus(state) {
  const el = document.getElementById("persist-status");
  if (!el) return;
  el.textContent = state === "yes" ? "Protected" : state === "no" ? "Not protected" : "Not available";
  el.dataset.state = state;
}

async function refreshPersistStatus() {
  try {
    if (!navigator.storage || typeof navigator.storage.persisted !== "function") { renderPersistStatus("na"); return; }
    renderPersistStatus(await navigator.storage.persisted() ? "yes" : "no");
  } catch (_) { renderPersistStatus("na"); }
}

async function requestPersistence() {
  if (persistRequested || !data || monthIsUnset(data)) return;
  persistRequested = true;
  try {
    if (!navigator.storage || typeof navigator.storage.persist !== "function") { renderPersistStatus("na"); return; }
    if (typeof navigator.storage.persisted === "function" && await navigator.storage.persisted()) { renderPersistStatus("yes"); return; }
    const last = Number(localStorage.getItem(PERSIST_ASKED_KEY)) || 0;
    if (Date.now() - last < 24 * 60 * 60 * 1000) { await refreshPersistStatus(); return; }
    localStorage.setItem(PERSIST_ASKED_KEY, String(Date.now()));
    renderPersistStatus(await navigator.storage.persist() ? "yes" : "no");
  } catch (_) { renderPersistStatus("na"); }
}
function saveSettings() { if (moneyBatch) return true; const ok = save(SETTINGS_KEY, settings); if (ok && snapshotReady) saveSnapshot(); return ok; }
/* For view preferences only (open tab, collapsed tables). Nothing the recovery
   copy exists to protect has changed, so it is not rewritten - a tab tap or an
   app launch used to re-serialise the whole archive for nothing. */
function saveUiSettings() { if (moneyBatch) return true; return save(SETTINGS_KEY, settings); }
function saveArchive() { const ok = save(ARCHIVE_KEY, archive); storageUsageCache = null; if (ok && snapshotReady) saveSnapshot(); return ok; }

function commitStateChanges(changes) {
  if (!storageIsCurrent()) return { ok: false, message: "Reload this tab before editing. Your records changed in another tab." };
  /* A key whose value is not changing is left out entirely. The journal holds
     the previous value of every key it covers, and on a large install that is
     a whole copy of History each time - for nothing, if History is untouched. */
  const entries = Object.entries(changes)
    .map(([key, value]) => [key, value === undefined ? null : JSON.stringify(value)])
    .filter(([key, value]) => localStorage.getItem(key) !== value);
  if (!entries.length) return { ok: true };
  const previous = entries.map(([key]) => [key, localStorage.getItem(key)]);
  try {
    localStorage.setItem(JOURNAL_KEY, JSON.stringify(previous));
    entries.forEach(([key, value]) => {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    });
    localStorage.removeItem(JOURNAL_KEY);
    entries.forEach(([key, value]) => { if (expectedStorage.has(key)) expectedStorage.set(key, value); });
    storageUsageCache = null;
    return { ok: true };
  } catch (_) {
    try {
      recoverPendingWrite();
      return { ok: false, message: "Couldn't save this change. Your existing data is unchanged. Free some browser storage and try again." };
    } catch (_) {
      storageConflict = true;
      const message = "Couldn't finish saving. Close other MoNy tabs and reload to recover the interrupted save. Do not clear browser data.";
      if (window.MoNySession) window.MoNySession.block(message);
      return { ok: false, message };
    }
  }
}

/* =========================
   APP DIALOG

   The app's own replacement for alert() and confirm(), which render as the
   browser's unstyled system box. Messages queue, so two problems reported in
   the same tick are shown one after the other rather than one overwriting the
   other. Everything is looked up lazily: this can be called during the boot
   migrations, before the rest of the file has run.
========================= */
function showAppDialog({ title = "Couldn't finish that", message = "", confirmLabel = "OK", cancelLabel = null } = {}) {
  return new Promise(resolve => {
    const queue = showAppDialog.queue || (showAppDialog.queue = []);
    queue.push({ title, message, confirmLabel, cancelLabel, resolve });
    // Also presents when the dialog is hidden with messages still queued, so
    // a dialog closed by any other route can never strand the ones after it.
    if (queue.length === 1 || document.getElementById("app-dialog").classList.contains("hidden")) presentAppDialog();
  });
}

function presentAppDialog() {
  const next = (showAppDialog.queue || [])[0];
  if (!next) return;
  const modal = document.getElementById("app-dialog");
  document.getElementById("app-dialog-title").textContent = next.title;
  document.getElementById("app-dialog-message").textContent = next.message;
  const cancel = document.getElementById("cancel-app-dialog");
  cancel.textContent = next.cancelLabel || "Cancel";
  cancel.classList.toggle("hidden", !next.cancelLabel);
  document.getElementById("confirm-app-dialog").textContent = next.confirmLabel;
  window.MoNyUI.revealSurface(modal);
}

function settleAppDialog(confirmed) {
  const queue = showAppDialog.queue || [];
  const current = queue.shift();
  if (!current) return;
  window.MoNyUI.concealSurface(document.getElementById("app-dialog"));
  current.resolve(confirmed);
  if (queue.length) setTimeout(presentAppDialog, 140);
}

// Closes the dialog and answers everything still waiting as cancelled - used
// when the month changes underneath it.
function dismissAppDialogs() {
  const queue = showAppDialog.queue || [];
  showAppDialog.queue = [];
  queue.forEach(item => item.resolve(false));
  window.MoNyUI.concealSurface(document.getElementById("app-dialog"), true);
}

document.getElementById("confirm-app-dialog").addEventListener("click", () => settleAppDialog(true));
document.getElementById("cancel-app-dialog").addEventListener("click", () => settleAppDialog(false));

function appAlert(message, title) {
  showAppDialog({ title, message });
}

// Resolves true only when the user picks the confirm button.
function appConfirm(message, { title = "Are you sure?", confirmLabel = "Confirm" } = {}) {
  return showAppDialog({ title, message, confirmLabel, cancelLabel: "Cancel" });
}

/* Today as "YYYY-MM-DD". Built in LOCAL time - toISOString would give the
   previous day in negative-offset timezones and roll the cycle over early.

   A FUNCTION, not a captured constant, because an installed PWA is not a page
   load: it stays resident in memory for days, so anything that captured the
   date at startup keeps reporting the day the app was opened. That is what
   used to strand entries in an already-archived month after midnight. */
function todayString() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// The startup snapshot. Migrations below are one-shot and settle before the
// app can outlive a day, so they read this rather than re-deriving it.
const todayStr = todayString();

/* Reads a stored key, surviving a corrupt one.
 *
 * Every load used to be a bare JSON.parse. One malformed byte - a write
 * interrupted by a full disk, a browser bug, a hand-edited value - threw
 * before a single pixel rendered, and the app died to a blank screen with the
 * user's data sitting intact but unreachable.
 *
 * A corrupt value is now kept, not overwritten: it is moved aside under a
 * `-corrupt` key so it can still be recovered by hand, and the app carries on
 * with the fallback. Overwriting would destroy the only copy of whatever was
 * in there.
 *
 * The names of the damaged keys are collected so the UI can say what happened
 * rather than silently pretending the data never existed. */
const corruptKeys = [];

/* Keeps a copy of text that could not be used, without ever losing an earlier
   one. The newest copy lives under `key-suffix`, the one before it under
   `key-suffix-2`, then `-3`; a fourth pushes out only the oldest. The same text
   seen again is not stored twice. Nothing here can throw: if storage is full
   the original is still in place under its own key. */
function setAsideCopy(key, suffix, raw) {
  // Declared here, not at the top level: the start-up journal check calls this
  // before the rest of the file has run, when a top-level constant would not
  // exist yet.
  const KEPT_COPIES = 3;
  if (typeof raw !== "string") return;
  const slot = n => n === 1 ? `${key}-${suffix}` : `${key}-${suffix}-${n}`;
  try {
    for (let n = 1; n <= KEPT_COPIES; n++) if (localStorage.getItem(slot(n)) === raw) return;
    for (let n = KEPT_COPIES; n > 1; n--) {
      const older = localStorage.getItem(slot(n - 1));
      if (older !== null) localStorage.setItem(slot(n), older);
      else localStorage.removeItem(slot(n));
    }
    localStorage.setItem(slot(1), raw);
  } catch (_) { /* quota: the original is still where it was */ }
}

function load(key, fallback) {
  const raw = localStorage.getItem(key);
  if (raw === null) return fallback;
  try {
    const parsed = JSON.parse(raw);
    // `null` parses fine but is not a usable object; treat it as absent.
    return parsed === null ? fallback : parsed;
  } catch (err) {
    console.error(`Corrupt storage in ${key} - set aside, continuing without it`, err);
    corruptKeys.push(key);
    // If storage is full, the original is still in place under its own key.
    setAsideCopy(key, "corrupt", raw);
    return fallback;
  }
}

/* DATA THAT PARSES BUT IS THE WRONG SHAPE

   load() above handles text that is not JSON. This handles JSON that is the
   wrong kind of thing - a settings record that is a string, a bill list that
   is an object - which used to throw somewhere during start-up and leave the
   app unable to open at all.

   Nothing here touches data that is fine. A record of the wrong kind is
   treated like unreadable text: set aside under its key + "-corrupt" and
   replaced by the default. A record of the right kind with a wrong-shaped
   FIELD has just that field put right in memory. Either way the original text
   is copied aside first, and the person is told. */
const repairedKeys = [];

function noteRepair(key) {
  if (repairedKeys.includes(key)) return;
  repairedKeys.push(key);
  setAsideCopy(key, "invalid", localStorage.getItem(key));
}

// Like load(), but the value must be a plain record (not a string, array or number).
function loadRecord(key, fallback) {
  const value = load(key, fallback);
  if (value === fallback || isRecord(value)) return value;
  corruptKeys.push(key);
  setAsideCopy(key, "corrupt", localStorage.getItem(key));
  return fallback;
}

function repairSettingsShape(s) {
  let changed = false;
  if (s.wallets !== undefined && s.wallets !== null) {
    if (!Array.isArray(s.wallets)) { s.wallets = []; changed = true; }
    else {
      const good = s.wallets.filter(w => isRecord(w) && isNonEmptyString(w.id) && isNonEmptyString(w.name));
      if (good.length !== s.wallets.length) { s.wallets = good; changed = true; }
    }
  }
  if (s.collapsed !== undefined && !isRecord(s.collapsed)) { s.collapsed = {}; changed = true; }
  if (Array.isArray(s.recurring)) {
    const good = s.recurring.filter(isRecord);
    if (good.length !== s.recurring.length) { s.recurring = good; changed = true; }
  }
  if (s.currency !== undefined && !isNonEmptyString(s.currency)) { s.currency = "RM"; changed = true; }
  if (s.sortOrder !== undefined && !["oldest", "newest"].includes(s.sortOrder)) { s.sortOrder = "oldest"; changed = true; }
  if (s.monthStartDay !== undefined && !(Number.isInteger(Number(s.monthStartDay)) && Number(s.monthStartDay) >= 1 && Number(s.monthStartDay) <= 31)) {
    s.monthStartDay = 1; changed = true;
  }
  if (s.budgetLimit !== undefined && s.budgetLimit !== null && !(s.budgetLimit !== "" && Number.isFinite(Number(s.budgetLimit)) && Number(s.budgetLimit) > 0)) {
    s.budgetLimit = null; changed = true;
  }
  /* A custom period that cannot be read becomes an "ask me" period with no end
     date: nothing closes by surprise, and Home asks for the dates. */
  if (s.customPeriod !== undefined) {
    if (!isRecord(s.customPeriod) || s.cycleEnabled === false) { delete s.customPeriod; changed = true; }
    else {
      if (!PERIOD_AFTER_END.includes(s.customPeriod.afterEnd)) { s.customPeriod.afterEnd = "ask"; changed = true; }
      if (s.customPeriod.end !== null && !isValidYmd(s.customPeriod.end)) { s.customPeriod.end = null; changed = true; }
    }
  }
  /* A goal that cannot be read is dropped from the list rather than shown
     with a made-up balance; a bad target date is only cleared. */
  if (s.goalsEnabled !== undefined && typeof s.goalsEnabled !== "boolean") { delete s.goalsEnabled; changed = true; }
  if (s.goals !== undefined) {
    if (!Array.isArray(s.goals)) { s.goals = []; changed = true; }
    else {
      const good = s.goals.filter(g => isRecord(g) && isNonEmptyString(g.id) && isNonEmptyString(g.name) &&
        Number.isFinite(Number(g.target)) && Number(g.target) > 0 && Number.isFinite(Number(g.saved)) && Number(g.saved) >= 0);
      if (good.length !== s.goals.length) { s.goals = good; changed = true; }
      good.forEach(g => { if (g.by !== undefined && g.by !== null && !isValidYmd(g.by)) { g.by = null; changed = true; } });
    }
  }
  if (changed) noteRepair(SETTINGS_KEY);
  return s;
}

function repairDataShape(d) {
  if (!isRecord(d)) return d;
  let changed = false;
  for (const field of ["priority", "secondChoice"]) {
    if (!Array.isArray(d[field])) {
      if (d[field] !== undefined) { d[field] = []; changed = true; }
    } else {
      const good = d[field].filter(isRecord);
      if (good.length !== d[field].length) { d[field] = good; changed = true; }
    }
  }
  if (d.goalMoves !== undefined) {
    if (!Array.isArray(d.goalMoves)) { d.goalMoves = []; changed = true; }
    else {
      const good = d.goalMoves.filter(m => isRecord(m) && ["in", "out"].includes(m.type) && isValidAmount(m.amount));
      if (good.length !== d.goalMoves.length) { d.goalMoves = good; changed = true; }
    }
  }
  if (d.walletData !== undefined && d.walletData !== null) {
    if (!isRecord(d.walletData)) { d.walletData = {}; changed = true; }
    else {
      for (const id of Object.keys(d.walletData)) {
        let wd = d.walletData[id];
        if (!isRecord(wd)) { wd = d.walletData[id] = { budget: null, items: [] }; changed = true; }
        if (!Array.isArray(wd.items)) { wd.items = []; changed = true; }
        else {
          const good = wd.items.filter(isRecord);
          if (good.length !== wd.items.length) { wd.items = good; changed = true; }
        }
      }
    }
  }
  /* An entry's `day` (and a paid bill's `paidDay`) is optional: when it is
     not a real YYYY-MM-DD it is dropped, and the entry falls back to the day
     of its `date` as it did before the field existed. Valid ones, and entries
     without one, are not touched. */
  const dropBadDays = list => (Array.isArray(list) ? list : []).forEach(entry => {
    if (!isRecord(entry)) return;
    for (const field of ["day", "paidDay"]) {
      if (field in entry && !isValidYmd(entry[field])) { delete entry[field]; changed = true; }
    }
  });
  dropBadDays(d.priority);
  dropBadDays(d.secondChoice);
  dropBadDays(d.goalMoves);
  if (isRecord(d.walletData)) Object.values(d.walletData).forEach(wd => { if (isRecord(wd)) dropBadDays(wd.items); });
  if (changed) noteRepair(STORAGE_KEY);
  return d;
}

// An archived month that cannot be read is left in storage but not listed.
function usableArchiveEntry(entry) {
  return isRecord(entry) && isRecord(entry.data);
}

function usableEndlessEntry(entry) {
  return isRecord(entry) && isRecord(entry.data) && Array.isArray(entry.data.priority) &&
    Array.isArray(entry.data.secondChoice) && Array.isArray(entry.wallets);
}

/* DATA FORMAT VERSION
   Stored in settings.schemaVersion. Every change to the SHAPE of what is saved
   - a field renamed, split or given a new meaning - bumps this number and adds
   a step to the upgrade code below, instead of the app guessing from which
   fields happen to exist. Adding an optional field needs no bump.

   Data with no version is from before this existed and is treated as version 1:
   nothing about it changes, it is only labelled. Data labelled NEWER than this
   code understands is never opened for editing - an older app rewriting a newer
   app's records is how data gets lost - and the app asks for a reload to fetch
   the current version instead.

   2 (v1.54.0): custom periods. A month record's cycleNext can now be a date
   the user chose rather than the next start day, and an "ask me" period has
   no cycleNext at all. An older app would treat such a period as a month -
   rolling it into the monthly History, or moving its end when the start day
   changes - so it must not open this data. Nothing stored is rewritten: a
   version 1 record means exactly the same thing in version 2.

   3 (v1.55.0): savings goals. Settings can hold goals with money in them, and
   a month can record money moved into or out of a goal. An older app would
   ignore both and show that money as gone from Available with nothing to
   account for it, and could drop the goals when it saved settings. Nothing
   stored is rewritten: a version 2 record means the same in version 3. */
const SCHEMA_VERSION = 3;

let settings = loadRecord(SETTINGS_KEY, null) || {
  showChart: true,
  currency: "RM",
  sortOrder: "newest",
  budgetLimit: null,
  wallets: [],
  /* A brand-new install has no old unordered entries to migrate, so it keeps
     the newest-first order chosen here. Without this the one-time migration
     below ran for it too and switched it to oldest-first on first launch. */
  dateOrderMigrated: true
};
if (Number.isInteger(settings.schemaVersion) && settings.schemaVersion > SCHEMA_VERSION) {
  const message = "Your records were saved by a newer version of MoNy than this one. " +
    "Reload to get the latest version - when you are online it downloads automatically. " +
    "Nothing has been changed, and your records stay on this device. Do not clear browser data.";
  if (window.MoNySession && window.MoNySession.halt) window.MoNySession.halt(message, true);
  throw new Error(message);
}
repairSettingsShape(settings);
// Default missing settings
if (!settings.currency) settings.currency = "RM";
if (!settings.sortOrder) settings.sortOrder = "oldest";
if (settings.showChart === undefined) settings.showChart = true;
if (settings.budgetLimit === undefined) settings.budgetLimit = null;
if (!settings.collapsed) settings.collapsed = {};
/* Which bottom tab was open when the app was last closed. Remembered so a
   reopen lands where the user left off rather than always on Home. */
if (!settings.activeTab) settings.activeTab = "home";
/* Carry the closing balance into the next month. Defaults ON, including for
   existing installs, because the alternative is money silently disappearing
   on the 1st - which is what it did before this existed. Set to false for a
   clean slate each month. */
if (settings.carryOver === undefined) settings.carryOver = true;
if (settings.cycleEnabled === undefined) settings.cycleEnabled = true;
/* The day a budget cycle begins. 1 is the calendar month and the default;
   someone paid on the 25th sets 25 and their month runs 25th to 24th. Days
   longer than a short month clamp to its last day, so 31 starts February on
   the 28th. */
if (settings.monthStartDay === undefined) settings.monthStartDay = 1;
if (!['system', 'dark', 'light'].includes(settings.theme)) settings.theme = 'system';
if (!Array.isArray(settings.recurring)) settings.recurring = [];

/* The categories offered by the two entry forms.
 *
 * These were hardcoded as <option> markup until v1.22.0, which capped
 * everyday spending at three labels and made the spending chart far less
 * informative than it could be. They live in settings now so they can be
 * edited, and the markup holds none of them.
 *
 * MIGRATION: an install predating this has no `categories`, and is seeded
 * with exactly the list that used to be in the HTML - so nothing an existing
 * user sees changes, and no stored entry is left pointing at a category that
 * has stopped existing. */
const DEFAULT_CATEGORIES = {
  priority: ["Bills", "Subscription", "Others"],
  secondChoice: ["Food / Drink", "Transport", "Others"]
};
/* "Others" is where monthTotalsOf files anything with no category of its own,
   so it has to exist in both lists and cannot be removed. */
const FALLBACK_CATEGORY = "Others";

/* Names the app uses internally and a user therefore cannot take.
 *
 * "Transfer" is the dangerous one. isTransferEntry() treats
 * `category === "Transfer"` as a wallet transfer returning to main - a legacy
 * fallback for entries written before the `transfer` flag shipped in v1.13.0.
 * That was safe while categories were hardcoded, because nobody could create
 * the name. Making them editable in v1.22.0 quietly removed that protection:
 * a category called "Transfer" made genuine income read as returned money, so
 * totalIncome stopped rising while mainRemaining did, and the books stopped
 * balancing. See section 12 of PROGRESS.md. */
const RESERVED_BY_APP = ["transfer"];

if (!settings.categories || typeof settings.categories !== "object") {
  settings.categories = {
    priority: [...DEFAULT_CATEGORIES.priority],
    secondChoice: [...DEFAULT_CATEGORIES.secondChoice]
  };
  saveSettings();
}
/* Repair a half-written or hand-edited shape rather than throwing later.
   Each list must be an array of non-empty strings and must contain the
   fallback, since an entry saved with no category is filed under it. */
let reservedCategoryRemoved = false;
["priority", "secondChoice"].forEach(list => {
  const seen = new Set();
  const cleaned = (Array.isArray(settings.categories[list]) ? settings.categories[list] : [])
    .filter(c => typeof c === "string" && c.trim())
    .map(c => c.trim())
    /* MIGRATION: drop a name the app reserves. Only reachable on an install
       that created one during the window between v1.22.0 and v1.23.2, when
       nothing stopped it.

       The LIST is repaired; entries already filed under it are deliberately
       left alone. A user's "Transfer" entry and a genuine pre-v1.13.0
       untagged transfer are byte-for-byte identical - both carry only
       `category: "Transfer"`, with no txId and no flag - so there is no way
       to tell them apart, and guessing would either strand a real transfer
       in income or hand back money that never left. Removing the name stops
       any MORE being created, which is the part that can be fixed safely. */
    .filter(c => {
      if (!RESERVED_BY_APP.includes(c.toLowerCase())) return true;
      reservedCategoryRemoved = true;
      return false;
    })
    .filter(c => {
      const key = c.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  /* Emptiness is decided BEFORE the fallback is added, or a list that survived
     cleaning with nothing left would end up as a lone "Others" - technically
     valid, useless in practice, and impossible to tell apart from a list the
     user had deliberately pared down. */
  if (!cleaned.length) {
    settings.categories[list] = [...DEFAULT_CATEGORIES[list]];
    return;
  }
  if (!cleaned.some(c => c.toLowerCase() === FALLBACK_CATEGORY.toLowerCase())) {
    cleaned.push(FALLBACK_CATEGORY);
  }
  settings.categories[list] = cleaned;
});
if (reservedCategoryRemoved) saveSettings();
// Backdating made date order meaningful, so switch existing installs to
// oldest-first once. The Sort transactions setting still overrides it.
if (!settings.dateOrderMigrated) {
  settings.sortOrder = "oldest";
  settings.dateOrderMigrated = true;
  saveSettings();
}
// The archive replaced the old keep-data option
if ("keepData" in settings) {
  delete settings.keepData;
  saveSettings();
}

// Label the records with the format version they are in (see SCHEMA_VERSION).
if (settings.schemaVersion !== SCHEMA_VERSION) {
  settings.schemaVersion = SCHEMA_VERSION;
  saveSettings();
}

let archive = loadRecord(ARCHIVE_KEY, null) || {};

function genWalletId() {
  return "w" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

/* A new month. `carry` is the closing balance of the month just ended, from
   closingBalanceOf() - main plus every wallet.

   Wallet money is restored as each wallet's opening BUDGET, not as extra main
   balance, because mainRemainingOf already subtracts budgets. carryOver holds
   the whole figure, main and wallets together, so the money is counted exactly
   once. Get this pairing wrong in either direction and the month either
   invents money or loses it. */
function freshMonthData(carry, cycleStart) {
  const walletData = {};
  if (carry && carry.wallets) {
    Object.keys(carry.wallets).forEach(id => {
      walletData[id] = { budget: carry.wallets[id], items: [] };
    });
  }
  const start = cycleStart || cycleStartForDate(todayString(), settings.monthStartDay);
  return {
    month: cycleKeyOf(start),
    /* When this cycle began, and when the next one does. Both are STORED
       rather than recomputed from today, and that is the whole safety
       argument for this feature: the month's identity is fixed the moment it
       is created, so changing the start day later can only ever move
       cycleNext. Recomputing the key from today would let a settings change
       decide we are in a cycle that has already been archived, and the
       rollover would then try to recreate a month that exists. */
    cycleStart: start,
    cycleNext: nextCycleStartOf(start, settings.monthStartDay),
    endless: false,
    income: null,
    carryOver: carry ? carry.total : 0,
    signedCarry: !!(carry && carry.main < 0),
    /* The same money as carryOver, split by where it landed. carryOver stays
       the figure every calculation uses; this exists only so each history can
       show the part that arrived there. Kept as a record of what WAS carried,
       so it stays accurate after a wallet budget is edited by hand - which is
       exactly what makes carried money indistinguishable otherwise. */
    carryIn: carry ? { main: carry.main, wallets: { ...carry.wallets } } : { main: 0, wallets: {} },
    priority: [],
    priorityLocked: false,
    walletData,
    secondChoice: []
  };
}

// Number of wallet transactions in a month (new or legacy shape)
function walletItemsCount(d) {
  if (d.walletData) {
    return Object.values(d.walletData).reduce((n, wd) => n + (wd.items || []).length, 0);
  }
  return (d.groceryItems || []).length;
}

// Returns true if a month holds anything worth archiving
function monthHasContent(d) {
  const hasBudgets = d.walletData
    ? Object.values(d.walletData).some(wd => Number(wd.budget) > 0)
    : Number(d.groceryBudget) > 0;
  /* Carry-over counts as content. A month where you spent nothing but were
     holding money brought forward is still a real month, and skipping it here
     would leave a hole in the history for a month that genuinely happened. */
  return d.income !== null ||
    carryOverOf(d) !== 0 ||
    (d.priority || []).length > 0 ||
    walletItemsCount(d) > 0 ||
    hasBudgets ||
    (d.goalMoves || []).length > 0 ||
    (d.secondChoice || []).length > 0;
}

let data = repairDataShape(loadRecord(STORAGE_KEY, null));
if (data?.endless === true && settings.cycleEnabled !== false) {
  settings.cycleEnabled = false;
  saveSettings();
}

// Migrate the old single Second Wallet into the wallets list
if (!settings.wallets) {
  settings.wallets = [];
  const hadWalletData = data &&
    (Number(data.groceryBudget) > 0 || (data.groceryItems || []).length > 0);
  if (settings.secondWalletEnabled !== false || hadWalletData) {
    settings.wallets.push({ id: genWalletId(), name: settings.secondWalletName || "Second Wallet" });
  }
  delete settings.secondWalletEnabled;
  delete settings.secondWalletName;
  saveSettings();
}

if (data && !data.walletData) {
  data.walletData = {};
  const first = settings.wallets[0];
  if (first && (Number(data.groceryBudget) > 0 || (data.groceryItems || []).length > 0)) {
    data.walletData[first.id] = {
      budget: data.groceryBudget !== undefined ? data.groceryBudget : null,
      items: data.groceryItems || []
    };
  }
  delete data.groceryBudget;
  delete data.groceryItems;
  saveData();
}

/* MIGRATION: months stored before cycles existed have no cycleStart. Every
   one of them ran 1st to 1st, so that is what they are stamped with - the
   inferred dates describe exactly what those months already meant, and
   nothing is reinterpreted. Runs once; afterwards cycleStart is always
   present. */
if (data && !data.cycleStart) {
  const [y, m] = String(data.month).split("-").map(Number);
  data.cycleStart = `${y}-${String(m).padStart(2, "0")}-01`;
  data.cycleNext = nextCycleStartOf(data.cycleStart, settings.monthStartDay);
  saveData();
}

/* Finished endless and custom periods. Loaded before the startup rollover
   below, because closing a custom period adds to it. */
let endlessArchive = load(ENDLESS_ARCHIVE_KEY, []);
if (!Array.isArray(endlessArchive)) endlessArchive = [];

if (!data) {
  data = freshMonthData();
  /* Persist immediately rather than waiting for the first edit.

     This matters after a corrupt read: the damaged value is still sitting
     under the real key, since load() copies it aside rather than destroying
     it. Leaving it there would warn the user again on every single load and
     leave the app unsaved until they happened to change something. Writing
     the fresh month now settles the state, and the copy under `-corrupt`
     remains the recovery path. */
  saveData();
} else if (settings.cycleEnabled !== false && todayStr >= data.cycleNext) {
  if (performRollover(todayStr)) bootRolledOver = true;
  else if (rolloverBlocked) appAlert(rolloverBlocked.message, "Couldn't start the new cycle");
}

/* Records why the rollover stopped. The caller decides whether to say so:
   only the first failure raises a dialog, later retries update the Home card. */
function blockRollover(message) {
  rolloverBlocked = { message };
  return false;
}

/* Closes the month on screen and opens the one containing `today`.
 *
 * Extracted from the startup path so the exact same code can run later
 * without a reload - see checkCycleRollover at the bottom of this file.
 * `data` is mutated IN PLACE rather than reassigned, the same reason
 * an undo does: by the time this runs live, closures and cached
 * nodes already exist, and swapping the object out from under them would
 * leave them writing into a month that is no longer on screen. */
function performRollover(today) {
  if (settings.cycleEnabled === false || !storageIsCurrent() || !data.cycleNext || today < data.cycleNext) return false;
  if (customPeriodActive()) return closeCustomPeriod(today);
  if (!isValidYmd(data.cycleStart) || !isValidYmd(data.cycleNext) || data.cycleNext <= data.cycleStart) {
    return blockRollover("This cycle has invalid dates, so it was not closed. Export a backup before correcting it.");
  }
  const nextArchive = { ...archive };
  if (monthHasContent(data)) {
    if (archive[data.month]) {
      return blockRollover("This cycle is already in History, so it was not closed again. Open History, delete or export that month, then try again.");
    }
    nextArchive[data.month] = {
      data: JSON.parse(JSON.stringify(data)),
      wallets: settings.wallets.map(w => ({ id: w.id, name: w.name })),
      currency: settings.currency,
      closedAt: new Date().toISOString()
    };
  }
  /* What the closing month leaves behind, measured BEFORE closed wallets are
     purged below - a wallet closed during the month has already returned its
     balance to main, but reading after the purge would risk missing anything
     that had not. */
  const carry = settings.carryOver === false
    ? null
    : closingBalanceOf(data, settings.wallets || []);

  // Closed wallets only needed to survive the month they were closed in;
  // their figures are in the archive now.
  const nextSettings = { ...settings, wallets: settings.wallets.filter(w => !w.deleted) };

  /* Only carry balances for wallets that still exist. A wallet closed in the
     old month must not reappear holding money in the new one. */
  if (carry) {
    const live = new Set(nextSettings.wallets.map(w => w.id));
    Object.keys(carry.wallets).forEach(id => {
      if (!live.has(id)) delete carry.wallets[id];
    });
    carry.total = moneyValue(carry.main + Object.values(carry.wallets).reduce((a, b) => a + b, 0));
  }

  /* The new cycle begins where the old one said it would - cycleNext, not a
     figure recomputed from today. If the app was not opened for a while it
     may already be several cycles stale, so this walks forward until the
     start it lands on actually contains today. Unopened cycles are not
     fabricated, and their recurring expenses are not charged retroactively. */
  let nextStart = data.cycleNext;
  while (today >= nextCycleStartOf(nextStart, settings.monthStartDay)) {
    nextStart = nextCycleStartOf(nextStart, settings.monthStartDay);
  }

  const fresh = freshMonthData(carry, nextStart);
  if (archive[fresh.month]) {
    return blockRollover(`The next cycle (${fresh.month}) is already in History, so it was not opened again. Open History, delete or export that month, then try again.`);
  }
  applyRecurringTransactions(fresh);
  const changes = { [ARCHIVE_KEY]: nextArchive, [SETTINGS_KEY]: nextSettings, [STORAGE_KEY]: fresh };
  if ((data.priority || []).length > 0) changes[BACKUP_PRIORITY_KEY] = data.priority;
  const result = commitStateChanges(changes);
  if (!result.ok) {
    // A conflict means another tab or a broken save; freeing space won't help.
    return blockRollover(storageConflict ? result.message : `${result.message} Delete old months in History to free space.`);
  }
  Object.assign(archive, nextArchive);
  Object.assign(settings, nextSettings);
  Object.keys(data).forEach(k => { delete data[k]; });
  Object.assign(data, fresh);
  rolloverBlocked = null;
  if (snapshotReady) saveSnapshot();
  return true;
}

/* =========================
   CUSTOM PERIODS
========================= */

/* A custom period is a cycle whose end the user picked: the month record keeps
   cycleStart, and cycleNext is the day after the chosen last day. Every cycle
   feature (days left, the daily line, carry-forward, bill templates, the
   rollover itself) therefore works unchanged. What is different lives in
   settings.customPeriod: { end, afterEnd }, plus `notice` when Home has
   something to say about how the last one ended.

   An "ask me" period that has not been given dates yet has end: null and NO
   cycleNext - it runs until the user chooses, and nothing closes it.

   A finished period goes into the same list as endless periods, marked
   kind: "period", so it can never collide with a month's History key. */

function customPeriodActive() {
  return settings.cycleEnabled !== false && isRecord(settings.customPeriod);
}

// "2026-11-29" plus n days, in local calendar days.
function addDaysYmd(ymd, n) {
  const [y, m, d] = ymd.split("-").map(Number);
  const t = new Date(y, m - 1, d + n, 12);
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
}

/* The first day of month number k inside a period that starts on `start`:
   the same day of the month, k months on, clamped to short months - 31 Jan
   gives 28 Feb. k = 0 is the start itself. */
function periodSlotStart(start, k) {
  const [y, m, d] = start.split("-").map(Number);
  const index = m - 1 + k;
  return cycleStartInMonth(y + Math.floor(index / 12), (index % 12) + 1, d);
}

// How many of a period's months have begun by `today`.
function periodSlotsThrough(target, today) {
  let k = 0;
  while (k < 1200) {
    const at = periodSlotStart(target.cycleStart, k);
    if (at > today || (target.cycleNext && at >= target.cycleNext)) break;
    k++;
  }
  return k;
}

/* Adds the recurring entries of every month of the period that has begun but
   not been given them yet. `recurringSlots` counts the months already done.
   A record without it (imported, or older) is treated as up to date, so
   nothing is ever charged twice or backdated. */
function applyDueRecurringSlots(target, today) {
  if (!isValidYmd(target.cycleStart)) return false;
  if (!Number.isInteger(target.recurringSlots) || target.recurringSlots < 0) {
    target.recurringSlots = periodSlotsThrough(target, today);
    return false;
  }
  const due = periodSlotsThrough(target, today);
  let applied = false;
  for (let k = target.recurringSlots; k < due; k++) {
    applyRecurringTransactions(target, periodSlotStart(target.cycleStart, k));
    applied = true;
  }
  if (due > target.recurringSlots) target.recurringSlots = due;
  return applied;
}

// The History record for a finished (or switched-away-from) custom period.
function periodHistoryEntry(d, lastDay) {
  return {
    kind: "period",
    data: JSON.parse(JSON.stringify(d)),
    wallets: settings.wallets.map(w => ({ id: w.id, name: w.name })),
    currency: settings.currency,
    startedAt: d.cycleStart,
    endedAt: lastDay,
    closedAt: new Date().toISOString()
  };
}

/* What a closing period leaves for the next one: the closing balance (if
   carry-forward is on) of wallets that still exist. Shared with the manual
   switch out of a period. */
function periodCarryOf(d, nextSettings) {
  const carry = settings.carryOver === false ? null : closingBalanceOf(d, settings.wallets || []);
  if (carry) {
    const live = new Set(nextSettings.wallets.map(w => w.id));
    Object.keys(carry.wallets).forEach(id => { if (!live.has(id)) delete carry.wallets[id]; });
    carry.total = moneyValue(carry.main + Object.values(carry.wallets).reduce((a, b) => a + b, 0));
  }
  return carry;
}

// Replaces the live settings with `next`, removing keys `next` dropped.
function replaceSettings(next) {
  Object.keys(settings).forEach(k => { if (!(k in next)) delete settings[k]; });
  Object.assign(settings, next);
}

/* Ends the custom period on screen, the day after its last day. It is always
   saved to History first; what starts next is the user's choice. */
function closeCustomPeriod(today) {
  if (!isValidYmd(data.cycleStart) || !isValidYmd(data.cycleNext) || data.cycleNext <= data.cycleStart) {
    return blockRollover("This period has invalid dates, so it was not closed. Export a backup before correcting it.");
  }
  const plan = settings.customPeriod;
  const nextEndless = [...endlessArchive];
  if (monthHasContent(data)) nextEndless.push(periodHistoryEntry(data, addDaysYmd(data.cycleNext, -1)));
  const nextSettings = { ...settings, wallets: settings.wallets.filter(w => !w.deleted) };
  const carry = periodCarryOf(data, nextSettings);
  const length = dayIndex(data.cycleNext) - dayIndex(data.cycleStart);

  let after = PERIOD_AFTER_END.includes(plan.afterEnd) ? plan.afterEnd : "ask";
  let notice = null;
  let fresh = null;
  if (after === "monthly") {
    // Months line up with the start day, so the first one may be short.
    let start = data.cycleNext;
    while (today >= nextCycleStartOf(start, settings.monthStartDay)) start = nextCycleStartOf(start, settings.monthStartDay);
    fresh = freshMonthData(carry, start);
    if (archive[fresh.month]) {
      notice = `Monthly tracking couldn't start because ${monthLabel(fresh.month)} is already in History. Choose dates for this period, or change Tracking in Settings.`;
      after = "ask";
    } else {
      delete nextSettings.customPeriod;
      applyRecurringTransactions(fresh);
    }
  }
  if (after === "repeat") {
    // Periods nobody opened are not invented: skip straight to the one containing today.
    let start = data.cycleNext;
    while (today >= addDaysYmd(start, length)) start = addDaysYmd(start, length);
    fresh = freshMonthData(carry, start);
    fresh.cycleNext = addDaysYmd(start, length);
    fresh.recurringSlots = 0;
    applyDueRecurringSlots(fresh, today);
    nextSettings.customPeriod = { end: addDaysYmd(fresh.cycleNext, -1), afterEnd: plan.afterEnd };
  } else if (after === "endless") {
    fresh = freshMonthData(carry, data.cycleNext);
    fresh.endless = true;
    nextSettings.cycleEnabled = false;
    nextSettings.endlessStartedAt = data.cycleNext;
    delete nextSettings.customPeriod;
  } else if (after === "ask") {
    fresh = freshMonthData(carry, data.cycleNext);
    delete fresh.cycleNext;
    fresh.recurringSlots = 0;
    applyDueRecurringSlots(fresh, today);
    nextSettings.customPeriod = { end: null, afterEnd: plan.afterEnd };
    if (notice) nextSettings.customPeriod.notice = notice;
  }

  const changes = { [ENDLESS_ARCHIVE_KEY]: nextEndless, [SETTINGS_KEY]: nextSettings, [STORAGE_KEY]: fresh };
  if ((data.priority || []).length > 0) changes[BACKUP_PRIORITY_KEY] = data.priority;
  const result = commitStateChanges(changes);
  if (!result.ok) {
    return blockRollover(storageConflict ? result.message : `${result.message} Delete old records in History to free space.`);
  }
  endlessArchive = nextEndless;
  replaceSettings(nextSettings);
  Object.keys(data).forEach(k => { delete data[k]; });
  Object.assign(data, fresh);
  rolloverBlocked = null;
  if (snapshotReady) saveSnapshot();
  return true;
}

/* The cycle on screen, as an archive key. Derived from the month record that
   the rollover above has just settled, NOT recomputed from today - which is
   what keeps it stable when the start day changes.

   `let`, not `const`: a live rollover moves the app to a new cycle without a
   reload, and everything keyed by this (the export filename, the trend
   chart's live bar, resetData) has to follow it. */
let currentMonthKey = data.month;
let checkingCycle = false;

/* A single local recovery copy is updated after successful writes. It never
   leaves this device and is intentionally separate from Export: a mistaken
   import can be rolled back without needing a downloaded file.

   `partial`: it holds the current month, settings and saved bills, but not
   History. History only changes at rollover or a deletion, and copying it on
   every tap doubled the space the records took - which is what filled the
   storage quota. Restoring a partial copy leaves History as it is; the
   pre-change recovery copy (commitStoredChanges) stays complete. */
function saveSnapshot() {
  try {
    localStorage.setItem(SNAPSHOT_KEY, JSON.stringify({
      savedAt: new Date().toISOString(), partial: true, data, settings,
      priorityBackup: load(BACKUP_PRIORITY_KEY, null) || []
    }));
    renderBackupStatus();
    if (saveSnapshot.failed) {
      saveSnapshot.failed = false;
      renderBackupReminder();
    }
  } catch (_) {
    /* The regular write can succeed while this larger copy does not fit, so
       its own failure is not reported by save(). Remembered in memory only
       (no new stored key) and said once per session on the Home backup
       card; saving itself carries on regardless. */
    if (!saveSnapshot.failed) {
      saveSnapshot.failed = true;
      renderBackupReminder();
    }
  }
}

/* Properties of the hoisted function rather than top-level lets, so any code
   that runs during start-up can read them. `failed` clears on the next
   successful copy; `noticeDismissed` keeps the warning to once per session. */
saveSnapshot.failed = saveSnapshot.failed || false;
saveSnapshot.noticeDismissed = false;

/* True while the Home backup card should be telling the user that the
   recovery copy could not be updated. Read by renderBackupReminder. */
function snapshotWarningDue() {
  return !!saveSnapshot.failed && !saveSnapshot.noticeDismissed;
}

/* Dismissing (or acting on) the recovery-copy warning hides it for this
   session only. It must not snooze the ordinary 30-day reminder, so "Later"
   is handled here, ahead of the regular handler registered in the backup
   code, and stops there while this warning is the one on show. */
(function () {
  const later = document.getElementById("backup-reminder-later");
  const exportBtn = document.getElementById("backup-reminder-export");
  if (later) later.addEventListener("click", event => {
    if (!snapshotWarningDue()) return;
    saveSnapshot.noticeDismissed = true;
    event.stopImmediatePropagation();
    renderBackupReminder();
  });
  if (exportBtn) exportBtn.addEventListener("click", () => {
    if (!snapshotWarningDue()) return;
    saveSnapshot.noticeDismissed = true;
    setTimeout(renderBackupReminder, 0);
  });
})();

/* `at` is the day the entries are dated: the cycle's first day, or for a
   custom period the first day of the month inside it that they belong to. */
function applyRecurringTransactions(target, at = target.cycleStart) {
  (settings.recurring || []).forEach(template => {
    if (!template || !template.name || !(Number(template.amount) > 0)) return;
    /* Local noon on the cycle's first day. A fixed UTC noon is already the next
       day from UTC+12 eastwards, which put the entry outside its own cycle. */
    const [startY, startM, startD] = at.split("-").map(Number);
    const item = { name: template.name, category: template.category || "Others", amount: Number(template.amount),
      date: new Date(startY, startM - 1, startD, 12).toISOString() };
    // The calendar day it belongs to, whatever time zone it is later read in.
    if (isValidYmd(at)) item.day = at;
    if (template.type === "bill") {
      const bill = { ...item, paid: false };
      const day = Number(template.dueDay);
      if (Number.isInteger(day) && day >= 1 && day <= 31) {
        bill.due = dueDateInCycle(at, day);
        bill.dueDay = day;
      }
      target.priority.push(bill);
    }
    else target.secondChoice.push({ ...item, type: template.type === "income" ? "add" : "take", newMoney: template.type === "income" });
  });
}

snapshotReady = true;

/* A custom period gets its recurring entries once for every month inside it,
   on the day each of those months begins. Catch up on any that came due while
   the app was closed. */
if (customPeriodActive() && storageIsCurrent()) {
  const slotsBefore = data.recurringSlots;
  applyDueRecurringSlots(data, todayStr);
  if (data.recurringSlots !== slotsBefore) saveData();
}

/* MIGRATION: back-fill carry-over for a month that already rolled over.

   Carry-over shipped after some months had already started, so the month on
   screen can be missing the balance the previous one left behind. This runs
   once for such a month and reads the figure straight out of the archive.

   Three guards make it safe to run on every load:

   - `carryOver` being ABSENT is what marks a month as not yet back-filled.
     It is written as a number afterwards, even when that number is 0, so this
     never applies twice and never keeps re-adding money.
   - Only the immediately preceding month counts. Reopening the app after
     skipping a month must not resurrect a balance from further back.
   - A wallet is only re-opened if it is untouched this month (no budget, no
     items). Anything already entered wins, and only the wallets actually
     seeded are counted into the total - so a budget set by hand is never
     overwritten and never double counted. */
if (data && data.carryOver === undefined) {
  let restored = null;

  if (settings.carryOver !== false) {
    const [y, m] = currentMonthKey.split("-").map(Number);
    const prevKey = m === 1 ? `${y - 1}-12` : `${y}-${m - 1}`;
    const prev = archive[prevKey];

    if (prev) {
      const prevEntry = normalizeArchiveEntry(prev);
      const closing = closingBalanceOf(prevEntry.data, prevEntry.wallets || []);
      const live = new Set((settings.wallets || []).map(w => w.id));
      const seeded = {};

      Object.keys(closing.wallets).forEach(id => {
        if (!live.has(id)) return;
        const wd = data.walletData && data.walletData[id];
        const untouched = !wd || (!wd.budget && (wd.items || []).length === 0);
        if (untouched) seeded[id] = closing.wallets[id];
      });

      const walletTotal = Object.values(seeded).reduce((a, b) => a + b, 0);
      if (closing.main > 0 || walletTotal > 0) {
        restored = { main: closing.main, wallets: seeded, total: closing.main + walletTotal };
      }
    }
  }

  if (restored) {
    data.walletData = data.walletData || {};
    Object.keys(restored.wallets).forEach(id => {
      data.walletData[id] = data.walletData[id] || { budget: null, items: [] };
      data.walletData[id].budget = restored.wallets[id];
    });
    data.carryOver = restored.total;
    data.carryIn = { main: restored.main, wallets: { ...restored.wallets } };
  } else {
    // Nothing to restore, but stamp the fields so this never runs again.
    data.carryOver = 0;
    data.carryIn = { main: 0, wallets: {} };
  }
  saveData();
}

/* MIGRATION: back-fill the carry-in SPLIT for a month that was carried before
   the breakdown was stored.

   Such a month has a carryOver total but no idea how it divided between main
   and the wallets, so it would show no history rows at all. The split is read
   back out of the previous month's closing balance in the archive.

   Only fills the split - carryOver itself is left exactly as it is, so the
   totals on screen cannot shift. If the reconstructed parts do not add up to
   the stored total the month has been edited since, and it is left alone
   rather than shown a breakdown that contradicts its own total. */
if (data && carryOverOf(data) > 0 && !data.carryIn) {
  const [y, m] = String(data.month).split("-").map(Number);
  const prevKey = m === 1 ? `${y - 1}-12` : `${y}-${m - 1}`;
  const prev = archive[prevKey];
  let split = null;

  if (prev) {
    const prevEntry = normalizeArchiveEntry(prev);
    const closing = closingBalanceOf(prevEntry.data, prevEntry.wallets || []);
    const live = new Set((settings.wallets || []).map(w => w.id));
    const wallets = {};
    Object.keys(closing.wallets).forEach(id => {
      if (live.has(id)) wallets[id] = closing.wallets[id];
    });
    const total = closing.main + Object.values(wallets).reduce((a, b) => a + b, 0);
    if (Math.abs(total - carryOverOf(data)) < 1e-6) {
      split = { main: closing.main, wallets };
    }
  }

  data.carryIn = split || { main: 0, wallets: {} };
  saveData();
}
