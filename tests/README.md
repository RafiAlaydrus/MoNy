# MoNy tests

The app has no dependencies and no build step. These tests exist so a change
can be made without breaking anyone's saved data. They are not needed to run
or deploy the app.

## Run them

```sh
cd tests
npm install
npx playwright install chromium     # once
npm test                            # everything (about 10 minutes)
node run-all.js export              # only files with "export" in the name
```

Each `*.test.js` file can also be run on its own with `node`.

## What is covered

| File | What it proves |
|---|---|
| `money-math.test.js` | The money formulas: 30,000 checks, including that the books always balance |
| `cents-arithmetic.test.js` | Whole-cent arithmetic gives the same answers as v1.53.5, with no float dust |
| `ui-regression.test.js` | A full walk through the app: income, bills, spending, wallets, History, import/export, rollover |
| `input-and-delete-fixes.test.js` | Amount and date limits, error messages, Delete in edit mode, colours, drafts, midnight refresh |
| `durable-storage.test.js` | Asking the browser to protect storage |
| `schema-version.test.js` | The data-format label, and refusing data from a newer version |
| `damaged-data.test.js` | The app opens with 25 kinds of wrongly-shaped saved data |
| `backup-books-check.test.js` | The warning box shown when previewing a backup |
| `export.test.js` | Backup file names and the iPhone share sheet |
| `corrupt-copies.test.js` | Unreadable data is set aside in up to three copies |
| `upgrade-from-old-version.test.js` | **Your data survives an update.** Builds data with v1.53.5 through its own screens, opens the same browser profile with the current code, and checks every stored record is identical |
| `scenario-01` … `scenario-10` | Ten real-life sequences on an emulated iPhone with the clock faked: months away, a blocked rollover, start day 31, transfers with undo, refunds, export/import/restore, an old backup in another currency, storage full mid-rollover, endless mode with debt, and huge amounts and single cents. Each checks exact figures and that stored records are not lost |
| `update-notification.test.js` | Real service-worker updates: the app picks up a new version idle, mid-entry, on a fresh launch, left open, twice in a row and after being offline, and always shows the "MoNy updated" notice |
| `accessibility.test.js` | Settings controls named by their labels, real list items in Bills, names that start with the visible text, 44px tap areas for the small "i" and the bill tick, pinch zoom still off |
| `css-snapshot.js` | Not a test: a tool that proves a stylesheet change alters nothing (see below) |

## The upgrade test needs git history

It builds the old version with `git archive`, so the repository must have the
commit `43f5bba` (v1.53.5). In CI that means `fetch-depth: 0`.

## Changing the stylesheet safely

```sh
node css-snapshot.js snap before.json
# ...edit style.css...
node css-snapshot.js snap after.json
node css-snapshot.js cmp before.json after.json
```

It compares the computed style of every element across about 90 screens in
both themes. `IDENTICAL` means nothing visible changed.

## Notes

- Everything under `tests/` is also served by GitHub Pages, because Pages
  publishes the whole repository. It is harmless static files.
- Scratch output goes to your system temp folder (`mony-tests/`).
