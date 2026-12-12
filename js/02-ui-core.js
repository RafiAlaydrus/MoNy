/* MoNy application, source file 2 of 10: Screen elements, motion, colours, formatting, dates and the undo toast.

   Not a script of its own. app.js fetches all ten files in order and runs them
   as ONE script, exactly as the single file they were cut from ran, so a
   function declared in any file can be called from any other, whichever comes
   first. The order is still the order things happen in at start-up: a file
   may use any CONSTANT or VARIABLE only from earlier files. */

/* =========================
   DOM REFERENCES (SAFE)
========================= */

const monthText = document.getElementById("current-month");

const incomeCard = document.getElementById("income-card");
const incomeDisplay = document.getElementById("total-income-display");
const incomeInput = document.getElementById("total-income-input");
const remainingMoneyEl = document.getElementById("remaining-money");
const setupMonth = document.getElementById("setup-month");
const setupIncomeBtn = document.getElementById("setup-income-btn");
const homeSummary = document.getElementById("home-summary");
const cycleSummary = document.getElementById("cycle-summary");
const recentSection = document.getElementById("recent-section");
const recentActivity = document.getElementById("recent-activity");
const recentViewAll = document.getElementById("recent-view-all");

const priorityList = document.getElementById("priority-list");
const addPriorityBtn = document.getElementById("add-priority");
const savePriorityBtn = document.getElementById("save-priority");

const priorityModal = document.getElementById("priority-modal");
const confirmPriorityBtn = document.getElementById("confirm-priority");
const cancelPriorityBtn = document.getElementById("cancel-priority");

const walletsContainer = document.getElementById("wallets-container");

const scName = document.getElementById("sc-name");
const scCategory = document.getElementById("sc-category");
const scAmount = document.getElementById("sc-amount");
const scDate = document.getElementById("sc-date");
const addMoneyBtn = document.getElementById("add-money");
const takeMoneyBtn = document.getElementById("take-money");
const scTable = document.getElementById("sc-table");

const activityQuery = document.getElementById("activity-query");
const activityType = document.getElementById("activity-type");
const activitySource = document.getElementById("activity-source");
const activityCategory = document.getElementById("activity-category");
const activityFrom = document.getElementById("activity-from");
const activityTo = document.getElementById("activity-to");
const activityClear = document.getElementById("activity-clear");
const activitySummary = document.getElementById("activity-summary");
const activityResults = document.getElementById("activity-results");
const activityModal = document.getElementById("activity-modal");
const activityToggle = document.getElementById("activity-toggle");
const activityClose = document.getElementById("activity-close");

const chartBar = document.getElementById("chart-bar");
const chartTotal = document.getElementById("chart-total");
const chartLegend = document.getElementById("chart-legend");
const chartSection = document.getElementById("chart-section");

/* =========================
   NATIVE FAST MOTION
========================= */

const MOTION_FAST_MS = 120;
const { prefersReducedMotion, playTransient, revealSurface, concealSurface } = window.MoNyUI;

/* Replaying one short class on the incoming surface keeps navigation motion
   independent from rendering. Nothing waits for it and a browser without CSS
   animation support simply shows the already-visible destination. */
function playMotion(el, className, competing = []) {
  if (!el || prefersReducedMotion()) return;
  el.classList.remove(className, ...competing);
  void el.offsetWidth;
  el.classList.add(className);
}

/* Replays a short one-shot interaction animation without accumulating timers
   or classes when the user taps quickly. Every decorative effect comes through
   this helper, so reduced-motion users keep the exact same app behaviour. */
function celebrateForm(form) {
  playTransient(form, "form-success", 380);
  const action = form?.querySelector("[data-edit='primary'], #add-priority");
  playTransient(action, "action-success", 300);
}

/* Swipe down to close, for the phone-sized modal sheets. Only starts when the
   sheet is scrolled to its top, so scrolling a long sheet still scrolls it,
   and never from inside a text field. */
function attachSwipeDismiss(card, canStart, onDismiss) {
  let startY = 0, startX = 0, dy = 0, tracking = false, dragging = false;
  card.addEventListener("touchstart", (e) => {
    if (e.touches.length !== 1 || card.scrollTop > 0 || !canStart()) return;
    if (e.target.closest("input, select, textarea")) return;
    startY = e.touches[0].clientY;
    startX = e.touches[0].clientX;
    dy = 0; tracking = true; dragging = false;
  }, { passive: true });
  card.addEventListener("touchmove", (e) => {
    if (!tracking) return;
    const my = e.touches[0].clientY - startY;
    const mx = e.touches[0].clientX - startX;
    if (!dragging) {
      if (my < -6 || Math.abs(mx) > Math.abs(my)) { tracking = false; return; }
      if (my < 8) return;
      dragging = true;
      card.style.transition = "none";
    }
    dy = Math.max(my, 0);
    card.style.transform = `translateY(${dy}px)`;
    e.preventDefault();
  }, { passive: false });
  card.addEventListener("touchend", () => {
    if (!tracking) return;
    tracking = false;
    if (!dragging) return;
    dragging = false;
    card.style.transition = "";
    if (dy > 90) {
      onDismiss();
      /* A dialog is hidden by its own close animation, which overrides this
         inline offset while it runs. Clear it afterwards, or the next open
         would start already pushed down the screen. */
      setTimeout(() => { card.style.transform = ""; }, 260);
    } else {
      card.style.transform = "";
    }
  }, { passive: true });
}

/* Modal/popover close animation with an immediate interaction cutoff. State
   changes happen when the user taps; only display:none waits for the final
   120ms frame, so motion can never hold up the action itself. */
/* Matches a canvas's backing store to the device's pixel density.
 *
 * Both charts are hand-drawn, and both used to draw into a fixed backing
 * store sized by the width/height ATTRIBUTES while CSS displayed them at a
 * different size. On a phone at devicePixelRatio 3 that meant every arc and
 * label was resampled twice - once by the CSS box, once by the screen - and
 * the result read as soft.
 *
 * The backing store is sized in device pixels; the context is then scaled so
 * every drawing call below can keep using plain CSS pixels and none of the
 * layout maths has to change. Returns the LOGICAL size to draw against, or
 * null when the canvas has no layout box yet (hidden chart, history view
 * closed) - there is nothing to draw in that case.
 *
 * Deliberately writes NO inline styles: style.css gives both canvases an
 * explicit width and height, so the attributes rewritten here cannot affect
 * layout and the trend chart stays fluid at `width: 100%`.
 */
function fitCanvas(canvas, ctx) {
  if (!canvas || !ctx) return null;
  const rect = canvas.getBoundingClientRect();
  const cssW = Math.round(rect.width);
  const cssH = Math.round(rect.height);
  // Zero in jsdom, and for anything inside a hidden ancestor.
  if (!cssW || !cssH) return null;

  /* Capped at 3: past that the extra pixels are invisible and the memory is
     not - a 440x190 chart at dpr 4 is a 5.3-megapixel buffer. */
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  const backingW = Math.round(cssW * dpr);
  const backingH = Math.round(cssH * dpr);

  /* Assigning width/height clears the canvas AND resets the transform, so
     only do it when the size actually changed. The setTransform below then
     runs every time, which is what keeps the scale correct on the redraws
     that did not resize. */
  if (canvas.width !== backingW || canvas.height !== backingH) {
    canvas.width = backingW;
    canvas.height = backingH;
  }

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { w: cssW, h: cssH };
}

// Only the chart and its legend use color - the rest of the app stays monochrome
/* CHART PALETTE
   Seven hues, in a fixed order, checked by script against both card surfaces
   (the dark #1c1c1e and the Warm #fffaf0) at 3:1 or better, rather than picked
   by eye. They were first validated against the old #111 surface: every adjacent pair clears the colour-blind separation
   target (worst pair 8.4, target 8) and the normal-vision floor (worst 19.3,
   floor 15), all six sit in one lightness band, and all six clear 3:1 contrast
   against the card behind them. The old set failed that last part in places
   and put green next to grey, which protanopes cannot separate.

   Colour still carries CATEGORY identity only. Money that has not been spent -
   sitting in a wallet, or still in the balance - is deliberately greyscale
   below, so the coloured part of the bar is exactly the spending. */
const CHART_SERIES = [
  "#3987e5", // blue
  "#d95926", // orange
  "#199e70", // aqua
  "#b87a00", // yellow (deepened so it keeps 3:1 on the cream card too)
  "#d55181", // magenta
  "#008300", // green
  "#8478e2", // violet (likewise)
  "#c2412d", // red
  "#a65ec9", // purple
  "#0f8ea3", // teal
  "#8a8a1a", // olive
  "#b5651d", // brown
];

/* WHICH ENTITY GETS WHICH HUE

   Every named thing the chart can draw - each wallet and each category - takes
   a slot from CHART_SERIES by its position in one stable registry. Two of them
   therefore cannot land on the same hue until all seven are spent, which is
   the failure the previous scheme had: built-in categories were pinned to
   slots while wallets and custom names were hashed into the same list, so a
   wallet could and did come out the identical violet as "Food / Drink" right
   beside it.

   Registry order is wallets (creation order) then categories (settings order),
   and it moves only when the user adds, removes or reorders one of those
   lists. That is what "colour follows the entity" needs: the colour must not
   depend on the chart's own sort order, which changes every time a figure
   does. It is not immune to a settings edit - adding a category can shift the
   ones after it - which is the price of never showing two identical hues in
   one chart, and the cheaper mistake of the two.

   Past seven names the list cycles and a repeat is unavoidable; the labelled
   row under every segment is what carries identity when that happens. */
function chartNameRegistry() {
  const seen = new Set();
  const names = [];
  const add = (n) => {
    const key = String(n == null ? "" : n);
    if (!key || seen.has(key)) return;
    seen.add(key);
    names.push(key);
  };
  allWallets().forEach(w => add(w.name));
  allCategoryNames().forEach(add);
  return names;
}

function chartSlotColor(index) {
  return CHART_SERIES[index % CHART_SERIES.length];
}

/* Each wallet and category keeps the colour slot it was first given, stored in
   settings. The colour used to come from the name's position in a list, so
   adding a wallet recoloured every category after it. A slot now only changes
   when its name is removed; a new name takes the least-used slot, so no two
   names share a hue until all twelve are taken. */
function ensureChartSlots() {
  const names = chartNameRegistry();
  if (!settings.chartSlots || typeof settings.chartSlots !== "object" || Array.isArray(settings.chartSlots)) {
    settings.chartSlots = {};
  }
  const slots = settings.chartSlots;
  let changed = false;
  Object.keys(slots).forEach(name => {
    if (!names.includes(name) || !Number.isInteger(slots[name]) || slots[name] < 0 || slots[name] >= CHART_SERIES.length) {
      delete slots[name];
      changed = true;
    }
  });
  const counts = new Array(CHART_SERIES.length).fill(0);
  Object.values(slots).forEach(slot => { counts[slot]++; });
  names.forEach(name => {
    if (Object.prototype.hasOwnProperty.call(slots, name)) return;
    let best = 0;
    counts.forEach((count, slot) => { if (count < counts[best]) best = slot; });
    slots[name] = best;
    counts[best]++;
    changed = true;
  });
  if (changed) saveUiSettings();
}

// A renamed wallet or category keeps its colour.
function carryChartSlot(from, to) {
  if (!settings.chartSlots || !Object.prototype.hasOwnProperty.call(settings.chartSlots, from)) return;
  settings.chartSlots[to] = settings.chartSlots[from];
  delete settings.chartSlots[from];
}

/* Picks a colour for a category name.
 *
 * Falls back to the end of the ramp for a name the registry has never seen -
 * an archived month can hold a category since deleted from settings, and it
 * still has to draw. */
function categoryColor(name) {
  const key = String(name == null ? "" : name);
  let slots = settings.chartSlots;
  if (!slots || !Object.prototype.hasOwnProperty.call(slots, key)) {
    if (!chartNameRegistry().includes(key)) return CHART_SERIES[CHART_SERIES.length - 1];
    ensureChartSlots();
    slots = settings.chartSlots;
  }
  return chartSlotColor(slots[key]);
}

/* Every category currently offered, both lists together, lowercased. Wallet
   names are checked against this: a wallet sharing a category's name would
   merge into that slice, since the chart keys slices by name. */
function allCategoryNames() {
  return [
    ...(settings.categories.priority || []),
    ...(settings.categories.secondChoice || [])
  ];
}

/* Fills a <select> with the categories for one list, preserving the disabled
   prompt that is the only option in the markup. `keep` re-selects a value
   that may no longer be offered - an entry being edited can hold a category
   the user has since removed, and silently reassigning it would rewrite
   history the user did not ask to change. */
function renderCategoryOptions(select, list, keep) {
  if (!select) return;
  const names = settings.categories[list] || [];
  const prompt = select.querySelector('option[value=""]');
  select.innerHTML = "";
  if (prompt) select.appendChild(prompt);

  names.forEach(name => {
    const opt = document.createElement("option");
    opt.value = name;
    opt.textContent = name;
    select.appendChild(opt);
  });

  if (keep && !names.includes(keep)) {
    const opt = document.createElement("option");
    opt.value = keep;
    opt.textContent = `${keep} (removed)`;
    select.appendChild(opt);
  }
  if (keep) select.value = keep;
  else select.selectedIndex = 0;
  renderCategoryChips(select);
}

/* The category is picked from buttons, three to a row, instead of a dropdown.
   The <select> stays as the hidden holder of the value, so saving, editing
   and validation read it exactly as before. Each button carries the colour
   the chart gives that category. */
function renderCategoryChips(select) {
  let grid = select.nextElementSibling;
  if (!grid || !grid.classList.contains("category-picks")) {
    grid = document.createElement("div");
    grid.className = "category-picks";
    grid.setAttribute("role", "radiogroup");
    grid.setAttribute("aria-label", "Category");
    select.after(grid);
    select.classList.add("category-select");
    select.tabIndex = -1;
    select.setAttribute("aria-hidden", "true");
    // Validation marks the select; show that on the buttons too.
    new MutationObserver(() => syncCategoryChips(select))
      .observe(select, { attributes: true, attributeFilter: ["class"] });
    grid.addEventListener("click", e => {
      const chip = e.target.closest(".category-pick");
      if (!chip) return;
      select.value = chip.dataset.value;
      select.classList.remove("input-error");
      select.dispatchEvent(new Event("change", { bubbles: true }));
      syncCategoryChips(select);
    });
  }
  grid.innerHTML = "";
  [...select.options].filter(o => o.value).forEach(o => {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "category-pick";
    chip.dataset.value = o.value;
    chip.setAttribute("role", "radio");
    chip.style.setProperty("--pick-color", categoryColor(o.value));
    chip.innerHTML = `<span class="category-pick-dot" aria-hidden="true"></span><span class="category-pick-name">${esc(o.textContent)}</span>`;
    grid.appendChild(chip);
  });
  syncCategoryChips(select);
}

// Marks the button that matches the select's current value.
function syncCategoryChips(select) {
  const grid = select && select.nextElementSibling;
  if (!grid || !grid.classList.contains("category-picks")) return;
  grid.classList.toggle("input-error", select.classList.contains("input-error"));
  grid.querySelectorAll(".category-pick").forEach(chip => {
    const on = chip.dataset.value === select.value;
    chip.classList.toggle("is-selected", on);
    chip.setAttribute("aria-checked", on ? "true" : "false");
  });
}

// Rebuilds both category dropdowns from settings.
function renderAllCategoryOptions() {
  renderCategoryOptions(document.getElementById("pb-category"), "priority");
  renderCategoryOptions(document.getElementById("sc-category"), "secondChoice");
}

/* Neither of these is a category, and neither is spending: one is money moved
   into a wallet, the other is money still in the balance. They are greys so
   that the bar reads as "the coloured part is what you spent" - the old chart
   gave Remaining a full blue slice inside a ring captioned "total spent",
   which is two different questions answered in one mark. */
const CHART_IN_WALLETS_COLOR = "var(--chart-in-wallets)";
const CHART_REMAINING_COLOR = "var(--chart-remaining)";

// A status, not a series - it gets a colour of its own that no category uses.
const CHART_OVERSPENT_COLOR = "#e66767";

/* Wallet segment colours come from the same registry, so a wallet and a
   category can never collide while there are slots left. The UI is otherwise
   greyscale; the chart is the one place colour is allowed, because same-shade
   segments are indistinguishable. */
function walletColor(index) {
  const wallet = allWallets()[index];
  return wallet ? categoryColor(wallet.name) : chartSlotColor(index);
}

// Returns the current currency symbol
function cur() { return settings.currency; }

// Monetary decisions are made in whole cents: moneyCents comes from money.js
// (a global loaded before this script). JavaScript stores decimals such as
// 0.3 - 0.1 as 0.19999999999999998, which must not turn an exact payment into
// a shortfall or surface as "-0.00".
function moneyValue(value) { return moneyCents(value) / 100; }

/* An amount typed into a field, rounded to cents - the only precision the app
   can show. Storing 12.345 while displaying 12.35 let totals drift a cent at
   a time from what was on screen. Empty or unreadable input is NaN, which
   every isValidAmount check rejects. */
/* A plain number: digits with at most one decimal separator. A comma and a
   dot are the same separator - "12,50" is 12.50 - because many phones offer
   only one of them on the decimal keypad. "1e3" is a valid JavaScript number
   (1000), but nobody means that when typing an amount, and "1,234.50" or
   "1.2.3" are refused rather than guessed at. The fields are type="text"
   (with inputmode="decimal") so this sees exactly what was typed: a
   type="number" field hands back "1250" for "12,50". */
const PLAIN_NUMBER_RE = /^-?(\d+([.,]\d*)?|[.,]\d+)$/;

/* The typed text, read as a number, and how many decimals it had. Decimal
   places are counted in the text, not with float arithmetic, which refused
   one valid amount in ten above 134,217,728. Returns null for anything that
   is not a plain number. A function, not a top-level const, so it can run
   during start-up. */
function parseAmountText(el) {
  const raw = String(el?.value ?? "").trim();
  if (!raw || !PLAIN_NUMBER_RE.test(raw)) return null;
  const text = raw.replace(",", ".");
  const n = Number(text);
  if (!Number.isFinite(n)) return null;
  const dot = text.indexOf(".");
  return { n, decimals: dot === -1 ? 0 : text.length - dot - 1 };
}

/* An amount typed into a field. Storing 12.345 while displaying 12.35 let
   totals drift a cent at a time from what was on screen, so more than two
   decimals is rejected, not silently rounded. Empty or unreadable input is
   NaN, which every isValidAmount check rejects. */
function inputAmount(el) {
  const parsed = parseAmountText(el);
  if (!parsed || parsed.n > MAX_AMOUNT || parsed.decimals > 2) return NaN;
  return moneyValue(parsed.n);
}

/* A stored amount as text for an amount field. Float residue an old version
   may have stored (33.300000000000004) is dropped, or the field would show it
   and then refuse it as too many decimals; a real third decimal is kept.
   Only the field's text is affected; the stored figure is not touched. */
function amountFieldText(value) {
  if (value === null || value === undefined || value === "") return "";
  const n = Number(value);
  return Number.isFinite(n) ? String(Number(n.toPrecision(15))) : "";
}

/* Why an amount field was refused, in words. Empty is not a complaint - the
   field simply is not filled in yet, and the red outline says enough. */
function amountProblem(el, allowZero = false) {
  const raw = String(el?.value ?? "").trim();
  if (!raw) return "";
  const parsed = parseAmountText(el);
  if (!parsed) return "Type the amount as a plain number, like 12.50.";
  const n = parsed.n;
  if (n < 0 || (!allowZero && n === 0)) return allowZero ? "The amount can't be negative." : "The amount must be more than zero.";
  if (n > MAX_AMOUNT) return `The amount is too large. The most MoNy accepts is ${fmt(MAX_AMOUNT)}.`;
  if (parsed.decimals > 2) return "Use at most two decimal places.";
  if (!allowZero && moneyCents(n) === 0) return "The amount must be at least 0.01.";
  return "";
}

function notifyAmountProblem(el, allowZero = false) {
  const message = amountProblem(el, allowZero);
  if (message) showNotice(message);
}

function hasEnough(available, amount) {
  return moneyCents(available) >= moneyCents(amount);
}

/* Currencies with no minor unit. They drop ".00" from a whole amount - "¥ 1,000"
   rather than "¥ 1,000.00" - but a stored amount that really has cents is still
   shown with them, so the screen never rounds to a figure that is not in the
   books. Everything else keeps two decimals. */
const ZERO_DECIMAL_CURRENCIES = new Set(["¥", "₩", "Rp"]);

// Formats a number with 2 decimals (none for a whole amount in a no-cents currency)
function fmt(n, currency = cur()) {
  const value = moneyValue(n);
  const whole = ZERO_DECIMAL_CURRENCIES.has(currency) && Number.isInteger(value);
  // A real minus sign (−), the one the lists already use, not a hyphen.
  return value.toLocaleString("en", { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 }).replace(/^-/, "\u2212");
}

// Rounds to a whole number, for compact summaries where cents would be noise
function fmtWhole(n) { return Math.round(Number(n)).toLocaleString("en"); }

// Escapes text before it goes into innerHTML. Names are free text, so an
// unescaped quote or angle bracket would otherwise corrupt the markup.
function esc(s) {
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// Every wallet, including closed ones. Closed wallets stay in the money math
// so the spending they already recorded is not silently un-spent.
function allWallets() { return settings.wallets; }

// Wallets the user should still see and be able to use.
function activeWallets() { return settings.wallets.filter(w => !w.deleted); }

// Turns an optional YYYY-MM-DD picker value into a stored timestamp. Empty
// means now; a picked day keeps the current time of day so several entries
// backdated to the same day still order by when they were added. The date is
// built in local time so it renders as the day the user actually picked.
/* How far from today a picked date may be. Back-dating a few days is the point
   of the field; a year either way is generous. Beyond that is a typo - 2099 or
   1990 used to be accepted and sat in this cycle's totals. */
const DATE_PICK_LIMIT_DAYS = 366;

function dateLimitValue(offsetDays) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function applyDateLimits(el) {
  if (!el) return;
  el.min = dateLimitValue(-DATE_PICK_LIMIT_DAYS);
  el.max = dateLimitValue(DATE_PICK_LIMIT_DAYS);
}

// Empty means "today" and is always fine. Otherwise "" when acceptable, or why not.
function datePickProblem(value) {
  if (!value) return "";
  if (!isValidYmd(value)) return "Choose a valid date.";
  const away = Math.abs(dayIndex(value) - dayIndex(todayString()));
  return away > DATE_PICK_LIMIT_DAYS ? "Pick a date within a year of today." : "";
}

function resolveDate(value) {
  const now = new Date();
  if (!value) return now.toISOString();

  const [y, m, d] = value.split("-").map(Number);
  if (!y || !m || !d) return now.toISOString();

  return new Date(
    y, m - 1, d,
    now.getHours(), now.getMinutes(), now.getSeconds(), now.getMilliseconds()
  ).toISOString();
}

/* THE CALENDAR DAY OF AN ENTRY

   `date` is an instant (ISO, UTC). Turning it back into a day with the
   CURRENT time zone moved entries after travelling: 07:00 on 1 Mar in Kuala
   Lumpur is 28 Feb in UTC and Los Angeles, so the row read 28 Feb and was
   marked outside the month. Entries created or re-dated since v1.57.x also
   carry `day` - the local YYYY-MM-DD the user meant, fixed when it was
   recorded - next to the unchanged `date`, which every total still uses.

   entryDay() is the one place a day is read from an entry: its `day` when
   that is a valid date, else the local day of `date` - exactly what older
   versions showed, so entries without `day` look as they always did. It
   also accepts a bare ISO string. Old entries are never rewritten. */
function localYmd(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function isoDay(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : localYmd(d);
}

function entryDay(entry) {
  if (entry && typeof entry === "object") return isValidYmd(entry.day) ? entry.day : isoDay(entry.date);
  return isoDay(entry);
}

// The stored fields of a new entry dated at `iso`: the instant, and the local
// day it falls on here and now.
function entryStamp(iso) {
  const day = isoDay(iso);
  return day ? { date: iso, day } : { date: iso };
}

/* Sort key for date order: the calendar day first, then the instant within
   it. For an entry without `day` this orders exactly as the timestamp did,
   and an undated entry still sorts first. */
function entrySortKey(entry) {
  const date = String(entry && entry.date || "");
  const day = entryDay(entry);
  return day ? `${day}|${date}` : date;
}

/* The date shown on a transaction row.
 *
 * Rows used to render a bare "15 Jun" with no year, which hid two genuinely
 * confusing cases: an entry back-dated into a previous cycle, and one dated in
 * another year entirely - a 2027 entry was indistinguishable from this year's.
 *
 * Both still count toward the month they were entered in, which is deliberate:
 * a cycle's books are what was recorded during it, and silently moving money
 * between months to match a typed date would change totals the user has
 * already checked. So rather than block or move them, the row says so - the
 * year appears, and `outside` marks it for a tooltip and dimmer styling.
 */
function entryDateLabel(entry) {
  const day = entryDay(entry);
  if (!day) return { text: "", outside: false };
  const d = new Date(day + "T00:00:00");

  const outside = settings.cycleEnabled !== false && !!(data.cycleStart && data.cycleNext)
    && (day < data.cycleStart || day >= data.cycleNext);

  return {
    text: d.toLocaleDateString("en-GB", outside || settings.cycleEnabled === false
      ? { day: "numeric", month: "short", year: "numeric" }
      : { day: "numeric", month: "short" }),
    outside
  };
}

// The cell markup for a row's date, shared by both transaction tables.
function dateCellHtml(entry) {
  const { text, outside } = entryDateLabel(entry);
  if (!outside) return `<td class="date-stamp">${esc(text)}</td>`;
  return `<td class="date-stamp is-outside" title="Dated outside this month, but counted in it">${esc(text)}</td>`;
}

// Greys out a date input while it is empty so it reads as a placeholder
function wireDateInput(el) {
  const sync = () => el.classList.toggle("is-empty", !el.value);
  el.addEventListener("input", sync);
  el.addEventListener("change", sync);
  sync();
}

// Builds the bar that shows or hides a transaction table, remembering the choice
function buildTableToggle(key, table) {
  const bar = document.createElement("button");
  bar.className = "table-toggle";
  bar.innerHTML = `
    <span>History</span>
    <svg class="chev" width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
      <path d="M3.5 5.25 7 8.75l3.5-3.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>
  `;

  function apply() {
    const collapsed = !!settings.collapsed[key];
    table.classList.toggle("hidden", collapsed);
    bar.classList.toggle("collapsed", collapsed);
    bar.setAttribute("aria-expanded", String(!collapsed));
    bar.setAttribute("aria-label", collapsed ? "Show history" : "Hide history");
  }

  bar.addEventListener("click", () => {
    settings.collapsed[key] = !settings.collapsed[key];
    saveUiSettings();
    apply();
  });

  apply();
  return bar;
}

/* =========================
   UNDO TOAST
========================= */

const undoToast = document.getElementById("undo-toast");
const undoText = document.getElementById("undo-text");
const undoBtn = document.getElementById("undo-btn");
const undoBar = document.getElementById("undo-bar");
let undoTimeout = null;
/* The notice toast's own timer. Tracked so showTopUndo can cancel it - both
   share one toast element, and an untracked notice timer used to hide an undo
   that had since taken it over. */
let noticeTimeout = null;

/* Undoable actions, oldest first.

   Every deletion is SAVED the moment it happens; an entry here only knows how
   to put back exactly what that deletion took out. Two older designs are why
   it works this way:

   - Deletions used to be staged and written only when the 5-second bar ran
     out, so closing the app inside that window quietly brought the entry
     back.
   - Undo used to restore a whole-month snapshot taken before the deletion,
     which also wiped out anything added or edited after it, and replaced the
     object an open edit form was pointing at.

   It is a stack, so a run of mistaken deletions can be walked back one at a
   time. Entries are tied to the month they were made in, and anything that
   replaces the month (a new cycle, a mode switch, deleting all history,
   closing a wallet) clears the stack, so an undo can never write into
   records it no longer belongs to. */
let undoStack = [];

// Past this, the oldest is dropped - the stack covers a burst of quick mistakes.
const UNDO_STACK_LIMIT = 10;

// Which month an undo belongs to. An undo made in another month is dropped.
function undoToken() {
  return `${data.month}|${data.cycleStart}|${settings.cycleEnabled === false ? "endless" : "monthly"}`;
}

// Drops every pending undo and hides the toast if it was offering one.
function clearUndoStack() {
  undoStack = [];
  if (undoTimeout) { clearTimeout(undoTimeout); undoTimeout = null; }
  if (!undoToast.classList.contains("hidden") && !undoBtn.classList.contains("hidden")) {
    undoToast.classList.add("hidden");
    undoToast.classList.remove("fading");
  }
}

// Paints the toast for whatever is currently on top and restarts the timer.
function showTopUndo() {
  const top = undoStack[undoStack.length - 1];
  if (!top) return;

  if (undoTimeout) { clearTimeout(undoTimeout); undoTimeout = null; }
  // A notice may still be counting down on the same element - stop it, or it
  // would hide this toast partway through the undo window.
  if (noticeTimeout) { clearTimeout(noticeTimeout); noticeTimeout = null; }

  undoText.textContent = top.message;
  undoBtn.classList.remove("hidden");
  undoToast.classList.remove("hidden", "fading");
  playTransient(undoToast, "toast-pop", 300);

  undoBar.style.transition = "none";
  undoBar.style.width = "100%";
  requestAnimationFrame(() => {
    undoBar.style.transition = "width 5s linear";
    undoBar.style.width = "0%";
  });

  undoTimeout = setTimeout(() => {
    undoToast.classList.add("fading");
    setTimeout(() => {
      undoToast.classList.add("hidden");
      undoToast.classList.remove("fading");
      undoTimeout = null;
      // The window has closed. The deletions are already saved, so nothing
      // is left to write - the offers simply expire.
      undoStack = [];
    }, MOTION_FAST_MS);
  }, 5000);
}

/* Registers an undoable action that has ALREADY been saved, and shows the
   toast. `onUndo` puts it back; it may return false when that is no longer
   possible, and says why itself. */
function showUndo(message, onUndo) {
  undoStack.push({ message, onUndo, token: undoToken() });
  while (undoStack.length > UNDO_STACK_LIMIT) undoStack.shift();
  showTopUndo();
}

// Hides the undo toast
function hideUndo() {
  undoToast.classList.add("fading");
  setTimeout(() => {
    undoToast.classList.add("hidden");
    undoToast.classList.remove("fading");
  }, MOTION_FAST_MS);
}

undoBtn.addEventListener("click", () => {
  if (undoTimeout) { clearTimeout(undoTimeout); undoTimeout = null; }

  const entry = undoStack.pop();
  if (entry && entry.token === undoToken() && typeof entry.onUndo === "function") entry.onUndo();

  /* Re-offer the previous action rather than dropping it, so a run of
     deletions can be walked back one at a time. */
  if (undoStack.length > 0) showTopUndo();
  else hideUndo();
});
