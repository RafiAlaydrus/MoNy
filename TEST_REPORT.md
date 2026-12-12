# MoNy — Test Report

Date: 2026-12-12 · Branch: `testing/full-audit` · App code changed: none

## 1. Summary

**Verdict: Needs fixes.**

The money maths is sound. Every total is worked out in whole cents, 10,000 random entries sum exactly, all 26 figures in the 199-entry reconciliation dataset match a separate calculation to the cent, and 10 of 11 property tests held for 1,000 random runs each. Two things stop it being "Ready": amounts are stored as floating-point numbers (Critical by your rule, though no wrong total came from it), and in Chromium typing `12,50` silently saves **RM 1,250.00**. A phone that changes time zone also shows entries on the wrong day.

| | Count |
|---|---|
| Tests written | 139 (68 unit, 17 date, 11 property, 43 browser) |
| Test runs (dates run in 3 time zones, browser tests on 2 devices) | 189 |
| Passed | 171 |
| Failed | 18 (all of them are bug findings below, written to fail while the bug is there) |
| Skipped | 0 run, but the iPhone WebKit project could not run at all (see 8) |

| Severity | Bugs |
|---|---|
| Critical | 2 |
| High | 1 |
| Medium | 6 |
| Low | 3 |

## 2. App Overview

MoNy is an offline, single-user monthly budgeting PWA: plain HTML/CSS/JS with no build step and no backend. `app.js` loads `js/01-…10-*.js` as one script, and `money.js` holds the pure money maths (UMD, also used by the tests). Everything lives in `localStorage`: the current month (`monthly-money-tracker`), settings, a History archive keyed `YYYY-M`, recovery copies, and a write journal (`-pending-write`) that commits several keys at once. A month holds income, carry-over, Bills (`priority`), Spending (`secondChoice`: expenses, money in, refunds where `newMoney:false`, transfers), wallets with their own entries, and goal moves. Amounts are JS numbers such as `18.5`, and every sum converts each one to integer cents first. Entry dates are ISO UTC timestamps; cycle dates are local `YYYY-MM-DD`. Export and import are JSON only (format 2). Currency is a label with no conversion. There are no split transactions, no week view, no CSV and no server, so the phases that test those were skipped as N/A.

## 3. Bugs Found

### BUG-001 — Amounts are stored as floating-point numbers
- **Severity:** Critical (your rule: floats = Critical even with no visible bug)
- **Phase:** 2
- **Steps:** Add an expense of 18.50, then read `localStorage['monthly-money-tracker']`.
- **Input:** `18.50`
- **Expected:** Integer cents (`1850`) or an exact decimal string.
- **Actual:** `"amount": 18.5`, a binary float. Every calculation does `Math.round(x * 100)` before adding, so no wrong total turned up in 10,000 random sums, 11 properties or the reconciliation. Exactness rests on that one conversion being used everywhere. It is defined twice (`money.js:48` and `js/02-ui-core.js:426`), and bugs 005 and 007 come from the float form.
- **Root cause:** `money.js:48-53` (`moneyCents`), `js/02-ui-core.js:443-449` (`inputAmount` returns a float, which is saved as is).
- **Suggested fix (not applied):** Store integer cents (`amountCents`) with a schema migration, convert once on input and once for display, and keep a single `moneyCents`.
- **Test that catches it:** `tests/audit/unit/money-representation.test.mjs:141` documents where float cents stop being exact (about 90,000 maximum-size entries in one cycle). No test fails, because no wrong figure was found.

### BUG-002 — Typing a decimal comma saves 100× the amount, with no warning
- **Severity:** Critical (wrong money total)
- **Phase:** 2 / 6
- **Steps:** Spending → Expense → amount field, type `1`,`2`,`,`,`5`,`0` key by key → pick a category → Expense.
- **Input:** `12,50`. Also `1.2.3`.
- **Expected:** Refused with "Type the amount as a plain number, like 12.50." This is what the app's own parser says when it sees the raw text (unit test, `money-representation.test.mjs:71`).
- **Actual:** Chromium's `type="number"` field turns `12,50` into `1250` and the app saves **RM 1,250.00**. `1.2.3` becomes `1.23`. There is no message either time.
- **Root cause:** `index.html:561` (`#sc-amount`), and likewise `:515`, `:384`, `:216`, `:814`, `:836`, `:1031`, use `type="number"`. The browser rewrites the text before `inputAmount` (`js/02-ui-core.js:443`) reads `el.value`, so `PLAIN_NUMBER_RE` never sees the comma.
- **Suggested fix (not applied):** Use `type="text" inputmode="decimal"` so the existing `PLAIN_NUMBER_RE` check sees exactly what was typed.
- **Test that catches it:** `tests/audit/e2e/integration.spec.js:37` ("what each typed amount becomes"). This was seen in desktop Chromium. iOS Safari could not be tested (see 8).

### BUG-003 — After a time-zone change, entries show on the wrong day and are marked "outside this month"
- **Severity:** High (wrong date/month grouping)
- **Phase:** 5
- **Steps:** With the phone set to Kuala Lumpur, add an expense at 07:00 on 1 March 2026 (cycle 1 Mar – 1 Apr). Change the phone to Los Angeles and open Spending.
- **Input:** Expense RM 12, entered 2026-03-01 07:00 +08:00, stored as `2026-02-28T23:00:00.000Z`.
- **Expected:** The row still says 1 Mar.
- **Actual:** In Los Angeles the row says **"28 Feb 2026"** with the grey "Dated outside this month" mark, and the edit form's date reads 2026-02-28. The same thing happens in UTC. Spent stays 12, because entries belong to the month record they were added to, so only the date shown and the outside-month mark are wrong.
- **Root cause:** `js/02-ui-core.js:540-550` (`resolveDate`) stores a UTC instant. `js/02-ui-core.js:565-578` (`entryDateLabel`) and `dateInputValue` turn it back into a day with the *current* zone.
- **Suggested fix (not applied):** Store the calendar day the user picked (`YYYY-MM-DD`, plus time separately if wanted), as cycle dates already do.
- **Test that catches it:** `tests/audit/unit/dates.test.mjs` "TRAVEL…" (fails under TZ=UTC and America/Los_Angeles); `tests/audit/e2e/integration.spec.js:86`.

### BUG-004 — An endless period's start date shows one day early west of UTC
- **Severity:** Medium
- **Phase:** 5
- **Steps:** With TZ America/Los_Angeles, have an endless period that started 2026-02-01, close it, then open History.
- **Input:** `endlessStartedAt: "2026-02-01"`
- **Expected:** "1 Feb 2026 – …"
- **Actual:** "**31 Jan 2026** – 1 Mar 2026"
- **Root cause:** `js/09-tabs-history.js:522`. `asDate` only treats `YYYY-MM-DD` as local when `isPeriod` is true; for an endless row it runs `new Date("2026-02-01")`, which is UTC midnight. The value is written as `YYYY-MM-DD` at `js/09-tabs-history.js:746` and `:781`.
- **Suggested fix (not applied):** Use the `isValidYmd(value) ? new Date(value + "T00:00:00")` branch whatever `isPeriod` is.
- **Test that catches it:** `tests/audit/unit/dates.test.mjs` "endless-period History rows…" (LA); `tests/audit/e2e/integration.spec.js:109`.

### BUG-005 — About 10% of valid amounts from 134,217,728 upward are refused
- **Severity:** Medium (bad validation)
- **Phase:** 2
- **Steps:** Set income or add an expense of `134567879.30`.
- **Input:** `134567879.30` (also `200000000.10`; 851 of a sampled sweep)
- **Expected:** Accepted. The limit is 999,999,999.99.
- **Actual:** "Use at most two decimal places." 0% of values below 100,000,000 are refused, and about 10% between 135M and 990M are.
- **Root cause:** `js/02-ui-core.js:449` and `:462`. `Math.abs(n*100 - Math.round(n*100)) > 1e-6`: above 2^27 the float error in `n*100` is larger than 1e-6.
- **Suggested fix (not applied):** Check the text with a regex (`/^\d+(\.\d{1,2})?$/`) instead of float arithmetic, or scale the tolerance.
- **Test that catches it:** `tests/audit/unit/money-representation.test.mjs:77` and `:89`; `tests/audit/e2e/integration.spec.js:37`.

### BUG-006 — How a refund that spills over is split across categories depends on entry order
- **Severity:** Medium
- **Phase:** 3 / 4
- **Steps:** Income 100. Expenses Food 10 and Transport 5. Two "money coming back" (not new money) entries in "Others", 8 and 4.
- **Input:** Order A: refund 8 then 4. Order B: refund 4 then 8.
- **Expected:** The same category breakdown either way.
- **Actual:** A gives `{Food 2, Transport 1}`, B gives `{Transport 3}`. Spent is 3 both times. The property test also found ties, where a shuffle flips which category is reduced: `Food / Drink 32035.32` vs `32035.33` (seed 1304287656, shrunk 117 times).
- **Root cause:** `money.js:353-371`. Each refund reduces "the largest other category" at that moment, sorted with `sort((a,b) => categories[b] - categories[a])`, so earlier refunds change the order for later ones, and ties fall back to key order.
- **Suggested fix (not applied):** Pool the spill-over amounts and apply them once, with a fixed tie-break (by name).
- **Test that catches it:** `tests/audit/unit/calculations.test.mjs:250`; `tests/audit/property/invariants.test.mjs` P2.

### BUG-007 — Import accepts amounts with more than 2 decimals, below a cent, or as text, and rounds them inconsistently
- **Severity:** Medium (bad validation)
- **Phase:** 2 / 7
- **Steps:** Import a backup with an expense `amount` of `1.005`, `2.675`, `0.004` or `"7.50"`.
- **Expected:** Refused, or rounded the same way every time.
- **Actual:** All accepted. `1.005` counts as 1.00 and `2.675` as 2.68 (float half-cents). `0.004` is accepted as a valid entry worth 0.00. `"7.50"` (a string) passes the import check.
- **Root cause:** `js/08-backup.js:197-201` (`isFiniteAmount` uses `Number(value)` and checks neither decimals nor type).
- **Suggested fix (not applied):** Require `typeof value === "number"` and at most 2 decimals (the same rule as `amountProblem`).
- **Test that catches it:** `tests/audit/unit/money-representation.test.mjs:149` and `:155`; `tests/audit/e2e/integration.spec.js:325` (string-amount case recorded).

### BUG-008 — The automatic recovery copy silently stops updating once storage is close to full
- **Severity:** Medium
- **Phase:** 7 / 10
- **Steps:** A month with 25,000 entries (5.19 MB). Add one entry.
- **Expected:** The recovery copy updates, or the user is told it can't.
- **Actual:** The entry saves, the recovery copy stays stale (`recoverySnapshotCurrent: false`), and nothing is shown.
- **Root cause:** `js/01-storage.js:1070-1077`. `saveSnapshot` has `catch (_) { /* The regular write already reports quota failures. */ }`, but here the regular write succeeded.
- **Suggested fix (not applied):** Note a failed snapshot and show the existing backup reminder.
- **Test that catches it:** `tests/audit/e2e/perf.spec.js` (records `recoverySnapshotCurrent` per size in `audit/results/perf.json`; recorded, not asserted).

### BUG-009 — 50,000 transactions cannot be stored; about 25,000 in one month fills storage
- **Severity:** Medium (capacity / performance)
- **Phase:** 10
- **Steps:** Seed a single month with 50,000 entries.
- **Expected:** The app holds and handles 50k (the size the guideline asks for).
- **Actual:** `QuotaExceededError`: the record is 10.39 MB against the browser's roughly 5 MB `localStorage`. 25,000 entries (5.19 MB) still work.
- **Root cause:** Everything is in `localStorage` (`js/08-backup.js:928`, `STORAGE_LIMIT_BYTES = 5 MB`).
- **Suggested fix (not applied):** Move entries to IndexedDB, or warn earlier with a clear limit.
- **Test that catches it:** `tests/audit/e2e/perf.spec.js` (50000 case).

### BUG-010 — Negative amounts are formatted two different ways
- **Severity:** Low
- **Phase:** 2 / 8
- **Steps:** Income 1,000, expense 1,150.
- **Expected:** One style everywhere.
- **Actual:** Available shows `RM −150.00` (Unicode minus after the symbol), In MoNy shows `-RM 150.00` (hyphen before the symbol), and a row shows `− RM 250.00`.
- **Root cause:** `js/06-home.js:410` builds its own string instead of using `fmt`.
- **Suggested fix (not applied):** Use the same formatter as Available.
- **Test that catches it:** `tests/audit/e2e/integration.spec.js:63`.

### BUG-011 — A second notice shown soon after the first disappears early
- **Severity:** Low
- **Phase:** 8
- **Steps:** Trigger a notice, then another about 2.5 s later.
- **Expected:** The second stays up its full time.
- **Actual:** It is hidden about 1.5 s after it appears, when the first one's timer fires.
- **Root cause:** `js/10-lifecycle.js:716`. `showNotice` sets `noticeTimeout` without clearing the previous one (only `showTopUndo`, `js/02-ui-core.js:686`, clears it).
- **Suggested fix (not applied):** `clearTimeout(noticeTimeout)` before setting it.
- **Test that catches it:** `tests/audit/e2e/integration.spec.js:75`.

### BUG-012 — Accessibility problems (axe serious/critical, zoom disabled, small tap targets)
- **Severity:** Low (accessibility)
- **Phase:** 11
- **Details:** See section 9.
- **Root cause:** `index.html:21`, `:212`, `:214`, `:215`, `:375`, `:531`, `:540`.
- **Test that catches it:** `tests/audit/e2e/a11y.spec.js:22` (axe), `:41` (manual checks, recorded).

## 4. Property-Based Testing Results

All at 1,000 runs (P7 at 300, because it rebuilds the search index on every run). Reference figures are computed separately in integer cents.

| Property | Runs | Result | Shrunk counterexample |
|---|---|---|---|
| P1 Available = income + in − out | 1000 | Pass | — |
| P2 Shuffling entries changes no total or category | 1000 | **Fail** | Totals always equal; category split differs. Seed 1304287656, shrunk 117×: Food take 0.01, Food refund 0.01, Food take 32,035.33, Rent refund 0.01, Grocery wallet takes 25,882.36 + 6,152.98 → Food 32,035.32 vs 32,035.33 (BUG-006). |
| P3 Add then delete = no change | 1000 | Pass | — |
| P4 Edit A→B moves Available by A−B | 1000 | Pass | — |
| P5 Categories sum to spent; months sum to all-time | 1000 | Pass | — |
| P6 Transfers between own wallets/main change nothing | 1000 | Pass | — |
| P7 Search: filtered + excluded = all | 300 | Pass | — |
| P8 Export → import keeps identical totals | 1000 | Pass | — |
| P9 JSON save → load keeps every field | 1000 | Pass | — |
| P10 Daily allowance × days ≤ left; goal monthly × months ≥ left | 1000 | Pass | — |
| P11 Month close = next month open | 1000 | Pass | — |

## 5. Date/Timezone Test Results

| Scenario | TZ | Expected | Actual | Pass/Fail |
|---|---|---|---|---|
| 23:59:59 on last day stays in that month | KL / UTC / LA | same month | same month | Pass ×3 |
| 00:00:00 on the 1st is the new month | KL / UTC / LA | new month | new month | Pass ×3 |
| Year boundary Dec 31 → Jan 1 | KL / UTC / LA | correct cycles | correct | Pass ×3 |
| Days in month 28/29/30/31 (2028-02-29) | KL / UTC / LA | correct | correct | Pass ×3 |
| Start day 31 → Feb 28/29, Apr 30, no gaps | KL / UTC / LA | no gaps | no gaps | Pass ×3 |
| Every day of 1990 and 2099 in exactly one cycle | KL / UTC / LA | 1 each | 1 each | Pass ×3 |
| Day count across DST change | KL / UTC / LA | whole days | whole days | Pass ×3 |
| Picked date round trip | KL / UTC / LA | same day | same day | Pass ×3 |
| Undated entry at 00:30 on the 1st | KL / UTC / LA | the 1st | the 1st | Pass ×3 |
| Recurring entries dated local noon in cycle | KL / UTC / LA | inside cycle | inside | Pass ×3 |
| Date > 1 year away / 1990 / 2099 / 2026-02-30 | KL / UTC / LA | refused | refused | Pass ×3 |
| Travel: entered 07:00 1 Mar in KL, read elsewhere | KL | 1 Mar | 1 Mar | Pass |
| Travel (same entry) | UTC | 1 Mar | 28 Feb | **Fail** (BUG-003) |
| Travel (same entry) | LA | 1 Mar | 28 Feb 2026, marked outside month | **Fail** (BUG-003) |
| Endless period start 2026-02-01 in History | KL / UTC | 1 Feb | 1 Feb | Pass |
| Endless period start 2026-02-01 in History | LA | 1 Feb | 31 Jan | **Fail** (BUG-004) |
| Tap just after midnight after cycle end (browser) | KL | new month | new month, closed month untouched | Pass |
| Week start | — | — | No week view in app | N/A |

## 6. Reconciliation Results

Dataset: `tests/fixtures/reconciliation-dataset.json` (199 fake entries, Jan–Mar 2026: salary, freelance, rent, Netflix 54.90 recurring, a refund, wallet transfers, 0.01 and 9,999.99 entries, an unpaid bill). Imported through Settings → Import, then each figure was read off the screen (desktop Chromium). The unit test also checks 40+ raw figures to the cent, all matching.

| Metric | Expected | App shows | Match? |
|---|---|---|---|
| Mar Available | RM 6,441.50 | RM 6,441.50 | Yes |
| Mar Spent | RM 12,807.58 | RM 12,807.58 | Yes |
| Mar Total income (incl. brought forward) | RM 19,938.84 | RM 19,938.84 | Yes |
| Mar In MoNy | RM 7,131.26 | RM 7,131.26 | Yes |
| Mar Wallet Grocery | RM 612.33 | RM 612.33 | Yes |
| Mar Wallet Fuel | RM 77.43 | RM 77.43 | Yes |
| Jan Bills | RM 1,625.40 | RM 1,625.40 | Yes |
| Jan Subscription | RM 54.90 | RM 54.90 | Yes |
| Jan Food / Drink | RM 582.57 | RM 582.57 | Yes |
| Jan Transport | RM 218.86 | RM 218.86 | Yes |
| Jan Others | RM 0.01 | RM 0.01 | Yes |
| Jan Grocery | RM 359.73 | RM 359.73 | Yes |
| Jan Fuel | RM 201.50 | RM 201.50 | Yes |
| Jan In wallets | RM 288.77 | RM 288.77 | Yes |
| Jan Available | RM 2,118.26 | RM 2,118.26 | Yes |
| Jan History row in / spent (whole RM) | RM 5,450 / RM 3,043 | RM 5,450 in · RM 3,043 spent | Yes |
| Feb Bills | RM 1,641.15 | RM 1,641.15 | Yes |
| Feb Subscription | RM 54.90 | RM 54.90 | Yes |
| Feb Food / Drink | RM 580.42 | RM 580.42 | Yes |
| Feb Transport | RM 103.79 | RM 103.79 | Yes |
| Feb Others | RM 0.01 | RM 0.01 | Yes |
| Feb Grocery | RM 309.02 | RM 309.02 | Yes |
| Feb Fuel | RM 199.75 | RM 199.75 | Yes |
| Feb In wallets | RM 550.00 | RM 550.00 | Yes |
| Feb Available | RM 4,268.49 | RM 4,268.49 | Yes |
| Feb History row in / spent (whole RM) | RM 7,708 / RM 2,889 | RM 7,708 in · RM 2,889 spent | Yes |

## 7. Performance Results

Desktop Chromium, one month record. The Spending list pages at 50 rows, so only 52 rows are ever in the DOM.

| Action | 10k | 50k |
|---|---|---|
| Record size | 2.06 MB | 10.39 MB, does not fit (BUG-009) |
| Initial load | 269 ms | could not load |
| Add one entry | 109 ms | — |
| Switch to Home / Spending | 18 / 9 ms | — |
| Open History | 6 ms | — |
| Search, one keystroke | 19 ms | — |
| Export | 123 ms | — |

For reference: 20k (4.14 MB) loads in 348 ms, adds in 138 ms, searches in 38 ms, exports in 135 ms. 25k (5.19 MB) loads in 399 ms and adds in 167 ms, but the recovery copy goes stale (BUG-008). Nothing measured passed 1 s.

## 8. E2E Results

| Flow | iPhone WebKit | iPhone Chromium | Desktop | Notes |
|---|---|---|---|---|
| 1 First launch, empty states | Not run | Pass | Pass | |
| 2+3 Add expense and money in | Not run | Pass | Pass | |
| 4 Edit, Cancel changes nothing | Not run | Pass | Pass | |
| 5 Delete then undo | Not run | Pass | Pass | |
| 6 Create / rename / delete category | Not run | Pass | Pass | |
| 7 Wallet transfers, net worth unchanged | Not run | Pass | Pass | |
| 8 Filter by category, search, date | Not run | Pass | Pass | |
| 9 Budget warning / overspent | Not run | Pass | Pass | "Warning: Available is below RM 200.00", "Overspent by RM 150.00" |
| 10 Recurring expense added once next month | Not run | Pass | Pass | |
| 11 Export → import in fresh browser | Not run | Pass | Pass | identical totals |
| 12 Reload mid-use | Not run | Pass | Pass | no duplicates |
| PWA manifest + icons | Not run | Pass | Pass | no maskable icon (all `purpose: any`) |
| Offline add, back online | Not run | Pass | Pass | nothing lost or duplicated |
| Typed amounts | — | — | **Fail** | BUG-002, BUG-005 |
| Negative formatting | — | — | **Fail** | BUG-010 |
| Second notice | — | — | **Fail** | BUG-011 |
| Travel / endless period west of UTC | — | — | **Fail** | BUG-003, BUG-004 |
| Midnight tap, 23:59/00:00, start day 31 | — | — | Pass | |
| Names: empty, 10,000 chars, emoji, Arabic, Chinese, Malay, line breaks, `<img onerror>`, `<script>` | — | — | Pass | shown as text, nothing ran, no overflow |
| Missing category / invalid date refused | — | — | Pass | "Pick a date within a year of today." |
| Double-click submit | — | — | Pass | one entry each |
| Delete last entry / wallet with entries / category with entries | — | — | Pass | spent kept, remaining money returned |
| Reload / close and reopen | — | — | Pass | |
| Two tabs | — | — | Pass | tab B shows "Editing paused", can't overwrite A |
| Storage full | — | — | Pass | "Storage is full" dialog, nothing half-saved |
| Corrupt storage ×3 | — | — | Pass | app opens, copy kept aside, user told |
| Old-format migration | — | — | Pass | |
| Import: empty / not JSON / wrong app / bad row / same file twice | — | — | Pass | clear errors; twice replaces, no duplicates |
| Export exact | — | — | Pass | every entry, exact amounts, ISO dates |
| Recovery restore | — | — | Pass | |

**iPhone WebKit was not run.** The WebKit browser download is blocked by this environment's network (`playwright.download.prss.microsoft.com` and `cdn.playwright.dev` refused). `playwright.config.js` adds the project automatically wherever WebKit is installed. Safari behaviour, including BUG-002 on an iPhone keyboard, is unverified.

**Console errors:** Across all 59 browser runs the only errors were the two the tests set off on purpose: a `QuotaExceededError` in the storage-full test and "Corrupt storage … set aside" in the corrupt-JSON test. The only warning was 59× "Service Worker registration blocked by Playwright" (the service worker is blocked on purpose outside the PWA tests). There were no uncaught page errors.

## 9. Accessibility Findings

axe-core (WCAG 2 A/AA, 2.1 A/AA), the same in dark and light themes, desktop and iPhone viewport:

| Screen | Impact | Rule | Element |
|---|---|---|---|
| Settings | critical | select-name | `#month-start-select`, `#currency-select` and 2 more selects have no accessible name (`index.html:212`, `:215`) |
| Settings | critical | label | `#carry-over-toggle`, `#chart-toggle` and 1 more checkbox have no label (`index.html:214`) |
| Bills | serious | list / listitem | `#priority-list` (`index.html:540`) contains `.swipe-wrapper` divs, so its `<li>` items are not direct children |
| Home | serious | label-content-name-mismatch | `#income-card` is labelled "Edit income" but shows other text (`index.html:375`) |
| Bills | serious | label-content-name-mismatch | `#save-priority` is labelled "Finish and lock bill setup" but shows "Finish bill setup" (`index.html:531`) |
| All | moderate | meta-viewport | `maximum-scale=1.0, user-scalable=no` blocks pinch zoom (`index.html:21`) |

Manual checks: every amount field opens the decimal keypad (`inputmode="decimal"`). Tap targets under 44 px: the In MoNy info button (15×15), the bill "mark as paid" checkboxes (26–29 px), and the income card on desktop (301×43). Money in and out are marked with `+` and `−` as well as colour. No horizontal overflow and no clipped amounts on any screen. Keyboard-only use and screen-reader announcement were not checked beyond what axe covers.

## 10. Code Review Findings

- `money.js:48` and `js/02-ui-core.js:426` define `moneyCents` twice; the money maths should have a single home.
- `js/02-ui-core.js:449`, `:462` check decimals with a float tolerance (BUG-005).
- `js/06-home.js:407-410` formats In MoNy by hand instead of with `fmt` (BUG-010).
- `money.js:353-371` gives order-dependent refund allocation (BUG-006).
- `js/08-backup.js:197` doesn't check type or decimals on import (BUG-007).
- `js/01-storage.js:1077` swallows a snapshot write failure (BUG-008).
- `js/10-lifecycle.js:716` leaks the timer (BUG-011).
- `js/09-tabs-history.js:522` parses `YYYY-MM-DD` as UTC (BUG-004).
- `js/04-wallets.js:882` and `js/01-storage.js:659` build IDs from `Date.now().toString(36)` plus 4 random base-36 chars. That is fine for one user tapping, but it isn't a UUID. Most entries have no ID at all and are found by object identity.
- `toFixed` is used only to show byte sizes (`js/09-tabs-history.js:144-145`), never for money. `parseFloat` is not used for money.
- The XSS test names (`<img src=x onerror=…>`, `<script>`) were shown as text and nothing ran. Rendered names pass through `esc` (e.g. `js/02-ui-core.js:586`). There is no CSV export, so CSV injection does not apply.

## 11. Changes I Made to App Code

None. Everything added is under `tests/`: test files, config, helpers, the fixture, dev dependencies and npm scripts. This report is in the project root.

## 12. Open Questions

1. Is a comma decimal (`12,50`) something your users type? BUG-002 is Critical if so, but it only reproduced in desktop Chromium; iPhone Safari couldn't be tested here.
2. Do you want ~25,000 entries a month to be the hard ceiling, or is 50,000 a real requirement (BUG-009)?
3. For a refund larger than its own category, which category should absorb the rest (BUG-006)? The code says "the largest other one", but doesn't say what happens with several refunds or a tie.
4. The existing suite (`node run-all.js`, 31/31 passing) reports "page errors: 1" in `ui-regression.test.js`. Its output doesn't name the error and I did not chase it.

## 13. How to Rerun

```bash
cd tests && npm install
```

```bash
npm run test:unit       # unit + reconciliation (TZ Asia/Kuala_Lumpur)
```

```bash
npm run test:dates      # date tests in Asia/Kuala_Lumpur, UTC, America/Los_Angeles
```

```bash
npm run test:property   # 11 properties, 1,000 runs each (FC_RUNS to change)
```

```bash
npm run test:e2e        # Playwright: desktop + iPhone Chromium (+ iPhone WebKit if installed)
```

```bash
npm run test:all        # all of the above; keeps going past failing suites
```

To enable iPhone WebKit on a machine with normal internet access:

```bash
cd tests && npx playwright install webkit
```

Results go to `tests/audit/results/` (not committed). The reconciliation dataset is generated by `tests/fixtures/build-reconciliation-dataset.cjs`. Tests that fail today are the bug findings above and should pass once each bug is fixed.
