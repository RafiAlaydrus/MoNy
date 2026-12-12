# Changelog

What changed in each release of MoNy. Newest first. Your saved data is never
reset by an update: every release below keeps existing records exactly as they
were, and `tests/upgrade-from-old-version.test.js` checks that on every change.

## v1.57.4 — 12 Dec 2026

Fixes from an outside audit. Records are unchanged; nothing is migrated.

- Amounts: a comma and a dot are both the decimal point, so "12,50" saves
  RM 12.50 (it used to save RM 1,250.00). "1,234.50" or "1.2.3" is refused
  with a message. Valid amounts above RM 134 million are no longer refused.
- Dates: new and edited entries remember their calendar day, so they keep
  showing the right day (and stay inside their month) after the phone changes
  time zone. An endless period's start date no longer shows a day early west
  of UTC.
- Refunds bigger than their own category are spread the same way whatever
  order they were entered in. Totals were already right and are unchanged.
- Import refuses amounts written as text.
- If the automatic recovery copy can't be updated because storage is nearly
  full, Home now says so and offers a backup.
- In MoNy shows a negative the same way as Available.
- A second notice no longer disappears early.
- Accessibility: Settings controls, the income card and the bill setup button
  have proper names, the Bills list is a real list, and the In MoNy "i" and
  bill ticks are easier to tap (they look the same).

## v1.57.3 — 10 Dec 2026

- Home's "In wallets" box is now **In MoNy**: Available plus what's left in
  your wallets plus your savings goals - all the money MoNy says you still
  have, to check against your bank balance. The small "i" beside it explains
  it. "In wallets" still shows in the Total Spent card. Records are unchanged.

## v1.57.2 — 8 Dec 2026

- A single savings goal now sits in the middle of the Goals card instead of
  the left.

## v1.57.1 — 8 Dec 2026

- "Editing paused" now names the error behind it in small print, so a
  screenshot is enough to track down why MoNy could not finish loading.

## v1.57.0 — 8 Dec 2026

- **Coin jars.** Every savings goal is now a glass jar with a stack of gold
  coins, two to a row on Home and a big one in the goal's sheet. Adding money
  drops coins in and the stack rises; taking money out lifts coins away. A
  full jar's lid lights up gold with a FULL badge, and the Goal reached screen
  follows once the last coin lands. With Reduce Motion on, the stack just
  updates. Announced with a What's new card. Records are unchanged.

## v1.56.2 — 7 Dec 2026

- Haptics removed completely: no buzz or tick on any tap, the Settings switch
  is gone, and the Haptics What's new card no longer appears. Records are
  unchanged.

## v1.56.1 — 7 Dec 2026

- Haptics on iPhone: the tick is now made the way iOS actually answers (a fresh
  hidden switch each time), as the first version gave no feedback there.
- After an update, MoNy no longer stops on "Editing paused - already open in
  another tab". The page being replaced could still hold the one-tab editing
  lock for a moment; a reload now waits up to 3 seconds for it. A real second
  tab is still paused straight away.

## v1.56.0 — 7 Dec 2026

- **Haptics.** MoNy buzzes back: a light tap on every button, tab, toggle and
  row; a firmer one when money is recorded (expense, income, bill paid, wallet
  or goal money, undo); a heavy one for deletes and resets; a warning pattern
  when something is refused or you go overspent; and a success pattern when a
  goal is reached, a cycle closes or a backup is saved. Swipes tick as they
  cross the line. On by default; Settings → Display → Haptics turns it off.
  Android vibrates; iPhone needs iOS 18 or later and gives a lighter tick.
- What's new can open a sheet first (Haptics' Show me opens Settings).

## v1.55.2 — 7 Dec 2026

- Settings → Display → **Savings goals** switch. Turning it off only hides the
  Goals card: your goals and the money in them are kept, and turning it back on
  shows them again.
- A What's new card you haven't answered yet stays until you tap Show me or
  Skip, even if smaller updates arrive in between.

## v1.55.1 — 7 Dec 2026

- The What's new card is now a floating card in the middle of the screen, with
  a picture of the new feature on top, instead of a sheet from the bottom.

## v1.55.0 — 7 Dec 2026

- **Savings goals.** A Goals card on Home: name a goal, set a target and an
  optional date, and move money into it. Money in a goal leaves Available but
  doesn't count as spending, stays put when the month changes, and the date
  gives a "how much a month" hint. Reaching the target is celebrated. Deleting
  a goal returns its money to Available.
- **What's new card.** After an update that brings a new feature, a card says
  what it is, with **Show me** to go straight to it or **Skip**. Fixes and
  small tweaks keep the small "MoNy updated" notice instead.
- Data format version 3. Existing records are not changed by this; the label
  only stops an older copy of MoNy from opening data that has goals in it.

## v1.54.1 — 29 Nov 2026

- The "Last day" date box in the custom period sheet no longer sticks out past the edge of the sheet on iPhone.

## v1.54.0 — 29 Nov 2026

- **Custom period**, a third way to track besides Monthly and Endless. In
  Settings → Tracking, choose Custom period, pick the last day (any length) and
  whether it starts today or keeps the current start. When it ends it is always
  saved to History, then — your choice — a new one of the same length starts,
  it goes back to monthly, switches to endless, or asks you for the next dates.
  Recurring transactions are added once for every month inside a period.
- Settings: the Monthly cycle switch is now a **Tracking** choice with the three
  modes.
- History and the trend chart include finished custom periods.
- Data format version 2. Existing records are not changed by this; the new
  label only stops an older copy of MoNy from opening data that has a custom
  period in it.

## v1.53.13 — 28 Nov 2026

- The MoNy name, the search icon and the settings icon sit a little lower, so
  the soft fade iOS draws under the status bar no longer blurs them.
- A sheet with only a pixel or two of extra height is no longer treated as
  scrollable.

## v1.53.12 — 28 Nov 2026

- While a sheet is open (for example "Add to Bills" with the keyboard up),
  dragging no longer slides the screen behind it around. Long lists inside a
  sheet still scroll, and stop at their ends. Swiping a sheet down still
  closes it, and a sideways drag in the field you are typing in still moves
  the cursor.

## v1.53.11 — 28 Nov 2026

- The header reads as one block: the dates (or "Endless tracking") sit right
  under "MoNy", a little smaller, instead of floating below it.
- "Bills locked" is now a small rounded **Locked** pill with a lock icon, in
  line with the Bills heading. Tap it to unlock, as before. The old tall
  button's "x" looked like a delete button.

## v1.53.10 — 27 Nov 2026

- **Updates always reach you, and always say so.** MoNy now checks for a new
  version every time it is opened or brought back, and every 15 minutes while
  it is on screen (it used to check at most once a day). When it is safe it
  installs by itself, then shows **"MoNy updated - You're now on v…"**, which
  stays until you tap OK. If you are in the middle of an entry it shows
  "MoNy update ready" and waits until the entry is saved or cleared.
- **Fixed:** a check made while offline counted as done, so coming back online
  did not look for the update again.

## v1.53.9 — 27 Nov 2026

Found by running ten real-life test scenarios (now in `tests/scenario-*.test.js`).

- **Fixed:** after changing "Month starts", Home kept showing the old cycle's
  days left, daily amount and month rail until the app was reopened. It now
  updates straight away.
- Amount fields accept plain numbers only ("1e3" used to be read as 1000).
- A balance below zero uses a real minus sign (−) everywhere, and a debt
  carried in from endless tracking is labelled "Income after debt" instead of
  "Total income −100".
- **Two recovery copies:** the copy made before the previous import, restore,
  reset or mode switch is kept as well, while storage has room (under 60%).
  Restore browser recovery offers "Use the earlier copy instead".
- The backup preview warns when a wallet has the same name as a category
  (the chart would add them together). It still never blocks a restore.

## v1.53.8 — 26 Nov 2026

- **Code reorganised, nothing changes for you.** The 8,000-line `app.js` is now
  ten files in `js/`, in the order they run, joined and run as one script by a
  small `app.js` loader. The app behaves exactly as before; this only makes the
  code easier to work on. Existing data is untouched (checked by the upgrade
  tests, with and without the offline service worker).
- Opening `index.html` straight from disk (`file://`) no longer works, because
  browsers will not let a page fetch local files. Use any static web server.
- Stylesheet: removed 15 light-theme rules that changed nothing and 3 unused
  rules. Checked by comparing every computed style on every element across 90
  screens in both themes: identical.
- README and code comments brought in line with the app.
- Browser tests added to the repository (`tests/`), with a GitHub Actions
  workflow that runs them.
- This changelog.

## v1.53.7 — 19 Nov 2026

- **Backup file names** now include the date and time, so two backups in one
  month never overwrite each other.
- **iPhone and iPad:** with MoNy added to the home screen, a backup is offered
  through the share sheet (Save to Files, AirDrop, Mail). Closing the sheet
  without choosing is not counted as a backup.
- **Backup preview** shows a *Heads-up* box for anything unusual (a wallet
  below zero, a transfer missing its other half, totals that do not add up).
  It only warns; restoring is never blocked.
- **Unreadable data** is kept in up to three rotating copies instead of one
  that the next problem overwrote.
- Saved data that is readable but the wrong shape no longer stops the app from
  opening; the original is kept aside and you are told once.
- Stored data is labelled with a format version. Data saved by a newer version
  is never edited by an older one.
- The app asks the browser not to clear its storage on its own, and Settings
  shows the answer.
- Money is added up in whole cents, so a month spent to exactly zero shows
  exactly zero. Nothing stored changed.

## v1.53.6 — 19 Nov 2026

- A single amount is limited to 999,999,999.99 and two decimal places; a date
  must be within a year of today. Every refusal now says why.
- **Delete** button while editing a bill, spending entry or wallet entry. Rows
  can be focused with Tab: Enter edits, Delete removes (after a confirmation).
- Deleting a past month from History asks first.
- Chart colours: twelve instead of seven, and each wallet or category keeps its
  colour when others are added or renamed.
- Half-typed entries in other wallets survive a transfer.
- Due and overdue wording refreshes at midnight without a tap.
- A damaged "interrupted save" note no longer prevents the app from starting.
- Wording fix on the empty Wallets tab.

## v1.53.5 — 16 Nov 2026

- Export is reliable and honest about failure: a backup that could not be
  created is not counted, so the reminder keeps asking.

## v1.53.4 — 16 Nov 2026

- Fixed the start-day cycle length, days left, due days and recurring dates.

## v1.53.3 — 16 Nov 2026

- Keeps about one copy of History in the automatic snapshot instead of four or
  five.

## v1.53.2 — 16 Nov 2026

- Recorded money counts as starting a month; carried balances are rounded.

## v1.53.1 — 16 Nov 2026

- A stuck month rollover no longer locks the app.

## v1.53.0 — 15 Oct 2026

- Redesign, phase 2: category tiles, grouped History, consistent corner radii.

## v1.52.x — 15 Oct 2026

- Redesign, phase 1: the *Quiet Ledger* look, floating tab bar, new Home and
  Bills. Light mode fixes.

## v1.51.0 — 15 Oct 2026

- Safe-to-spend per day, bill due dates, and a card for unpaid bills from last
  cycle.

## v1.50.x — 29 Sep to 15 Oct 2026

- Categories are picked from coloured buttons instead of a dropdown.
- The page no longer scrolls behind open dialogs.
- Safer error lock, currencies without cents, newest-first default.

## Earlier

Endless tracking mode, recurring transactions, the first-run tutorial,
automatic updates, light theme, the activity finder, local recovery copies and
the first public release. See the git history for the full list.
