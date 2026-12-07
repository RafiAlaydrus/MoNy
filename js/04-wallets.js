/* MoNy application, source file 4 of 10: Wallets, transfers and the overspend prompt.

   Not a script of its own. app.js fetches all ten files in order and runs them
   as ONE script, exactly as the single file they were cut from ran, so a
   function declared in any file can be called from any other, whichever comes
   first. The order is still the order things happen in at start-up: a file
   may use any CONSTANT or VARIABLE only from earlier files. */

/* =========================
   WALLETS (MULTIPLE)
========================= */

// Ensures a wallet has a data slot for this month
function ensureWalletData(id) {
  if (!data.walletData[id]) data.walletData[id] = { budget: null, items: [] };
  return data.walletData[id];
}

// Balance and spending both come from money.js so the app and its tests
// agree on the arithmetic
function getWalletBalance(id) { return walletBalanceOf(ensureWalletData(id)); }
function getWalletSpent(id) { return walletSpentOf(ensureWalletData(id)); }
function getWalletAllocated(id) { return walletAllocatedOf(ensureWalletData(id)); }
function getWalletUsed(id) { return walletUsedOf(ensureWalletData(id)); }

// Resolves a transfer counterparty's current name, falling back to the stored one
function transferPartyName(id, fallback) {
  if (id === "main") return "Main";
  const w = settings.wallets.find(w => w.id === id);
  if (w) return w.name;
  return fallback || "deleted wallet";
}

/* The list an entry lives in, named rather than held by reference, so an
   undo always writes into the month's CURRENT list. */
function entryList(where) {
  return where === "main" ? data.secondChoice : ensureWalletData(where).items;
}

/* Takes an entry out of its list and, for a transfer, the other half that
   shares its txId - so money is never created or destroyed by deleting only
   one side. Returns every piece removed with where it was, which is exactly
   what an undo needs to put back. */
function removeEntryAndPartners(item, where) {
  const removed = [];
  const takeOut = (from, entry) => {
    const list = entryList(from);
    const index = list.indexOf(entry);
    if (index === -1) return;
    list.splice(index, 1);
    removed.push({ where: from, index, entry });
  };
  takeOut(where, item);
  if (item.txId) {
    Object.keys(data.walletData || {}).forEach(id => {
      (data.walletData[id].items || [])
        .filter(entry => entry !== item && entry.txId === item.txId)
        .forEach(entry => takeOut(id, entry));
    });
    data.secondChoice
      .filter(entry => entry !== item && entry.txId === item.txId)
      .forEach(entry => takeOut("main", entry));
  }
  return removed;
}

// Puts removed pieces back where they were, last removed first, so every
// saved position still refers to the list as it was at that moment.
function putBackEntries(removed) {
  [...removed].reverse().forEach(({ where, index, entry }) => {
    const list = entryList(where);
    if (list.includes(entry)) return;
    list.splice(Math.min(index, list.length), 0, entry);
  });
}

function takeOutAgain(removed) {
  removed.forEach(({ where, entry }) => {
    const list = entryList(where);
    const index = list.indexOf(entry);
    if (index !== -1) list.splice(index, 1);
  });
}

function overdrawnWallet() {
  return allWallets().find(w => moneyCents(getWalletBalance(w.id)) < 0) || null;
}

/* Undo for a deleted entry: puts back only what was removed, so anything
   added or edited since stays exactly as it is - and an open edit keeps
   pointing at the same object. Refused when a wallet has since spent the
   money it would need. */
function undoRemoval(removed) {
  putBackEntries(removed);
  const overdrawn = overdrawnWallet();
  if (overdrawn) {
    takeOutAgain(removed);
    appAlert(`Putting it back would leave ${overdrawn.name} below zero, because that money has been spent since.`,
      "Can't undo");
    return false;
  }
  if (!saveData()) { takeOutAgain(removed); return false; }
  renderWallets();
  renderSecondChoice();
  calculateRemaining();
  return true;
}

// Deletes one wallet transaction (plus the other half if it was a transfer)
function deleteWalletItem(wallet, item, tbody, section) {
  haptic("heavy");
  cancelEditIfEditing(item);
  if (!ensureWalletData(wallet.id).items.includes(item)) return;

  const removed = removeEntryAndPartners(item, wallet.id);

  /* Removing money that came INTO a wallet (a top-up, or a transfer's
     incoming half) after some of it was spent would leave that wallet below
     zero, which the books cannot represent. Put it back and say why. */
  const overdrawn = overdrawnWallet();
  if (overdrawn) {
    putBackEntries(removed);
    renderWallets();
    renderSecondChoice();
    calculateRemaining();
    appAlert(`Deleting "${item.name}" would leave ${overdrawn.name} below zero, because some of that money has already been spent. Delete or reduce the spending from ${overdrawn.name} first.`,
      "Can't delete this entry");
    return;
  }
  removed.forEach(({ entry }) => cancelEditIfEditing(entry));
  if (!saveData()) {
    putBackEntries(removed);
    renderWallets();
    renderSecondChoice();
    calculateRemaining();
    return;
  }

  const pairedRemoved = removed.length > 1;
  if (pairedRemoved) {
    renderWallets();
    renderSecondChoice();
  } else {
    renderWalletItemsTable(wallet, tbody, section);
    renderWalletCard(wallet, section);
  }
  calculateRemaining();

  showUndo(
    pairedRemoved ? `"${item.name}" transfer deleted` : `"${item.name}" deleted`,
    () => undoRemoval(removed)
  );
}

// Builds a single wallet transaction row
/* The pinned opening row of a history: money brought in from last month.

   DISPLAY ONLY, and that distinction is the whole safety of it. The amount is
   already counted - in data.carryOver for the maths, and in the wallet's
   opening budget for the balance - so writing it as a real entry would count
   the same money twice and break the invariant. It is therefore built here at
   render time, stored nowhere, and deliberately not deletable: there is no
   transaction behind it to delete.

   Always first, whatever the sort order, because it is where the money in
   this list came from rather than something that happened during the month. */
function buildCarriedRow(amount, columnCount) {
  const row = document.createElement("tr");
  row.className = "carried-row";
  row.innerHTML = `
    <td class="cell-name">${settings.cycleEnabled === false ? "Opening balance" : "Brought forward"}</td>
    <td class="cell-meta">${settings.cycleEnabled === false ? "Carried in" : "From last cycle"}</td>
    <td class="date-stamp">${settings.cycleEnabled === false ? "earlier" : "last cycle"}</td>
    <td class="cell-amount ${amount < 0 ? "amount-out" : "amount-in"}">${amount < 0 ? "−" : "+"} ${esc(cur())} ${fmt(Math.abs(amount))}</td>
  `;
  return row;
}

function buildWalletItemRow(item, wallet, tbody, section) {
  const row = document.createElement("tr");

  let label = esc(item.name);
  if (item.type === "out") {
    label = `${esc(item.name)} → ${esc(transferPartyName(item.toId, item.toName))}`;
  } else if (item.type === "in") {
    label = `${esc(item.name)} ← ${esc(transferPartyName(item.fromId, item.fromName))}`;
  }

  const kind = item.type === "take" ? "Spent" : item.type === "add" ? "Added from balance"
    : item.type === "in" ? "Transfer in" : "Transfer out";
  row._item = item;
  // A wallet's entries wear the wallet's own chart colour.
  if (wallet) row.style.setProperty("--cat", walletColor(allWallets().findIndex(w => w.id === wallet.id)));
  row.innerHTML = `
    <td class="cell-name">${label}</td>
    <td class="cell-meta">${kind}</td>
    ${dateCellHtml(item.date)}
    <td class="cell-amount ${isWalletInflow(item) ? "amount-in" : "amount-out"}">${isWalletInflow(item) ? "+" : "−"} ${esc(cur())} ${fmt(item.amount)}</td>
  `;

  if (wallet) {
    makeRowDeletable(row, () => deleteWalletItem(wallet, item, tbody, section));
    /* The section owns the form this row edits in, so the handler is attached
       there and reached through the section rather than from here. */
    if (section && section._editItem) makeRowEditable(row, item, () => section._editItem(item));
  }
  return row;
}

// Wraps a table row so it can be swiped away (touch) or double-clicked (mouse)
function makeRowDeletable(row, onDelete) {
  row.classList.add("row-deletable");

  let startX = 0, startY = 0, dx = 0, active = false, decided = false;

  row.addEventListener("touchstart", (e) => {
    startX = e.touches[0].clientX;
    startY = e.touches[0].clientY;
    dx = 0; active = true; decided = false;
    /* Reset on every touch so tap-to-edit can tell a tap from the tail of a
       drag. Read by makeRowEditable, which ignores a click that followed any
       real movement. */
    row._swipeMoved = false;
    row.style.transition = "none";
  }, { passive: true });

  row.addEventListener("touchmove", (e) => {
    if (!active) return;
    const mx = e.touches[0].clientX - startX;
    const my = e.touches[0].clientY - startY;
    if (Math.abs(mx) > 6 || Math.abs(my) > 6) row._swipeMoved = true;
    if (!decided) {
      if (Math.abs(my) > Math.abs(mx) && Math.abs(my) > 8) { active = false; return; }
      if (Math.abs(mx) > 8) decided = true;
    }
    dx = mx;
    if (dx < 0) row.style.transform = `translateX(${Math.max(dx, -110)}px)`;
    // A tick each time the drag crosses the delete line, either way.
    if ((dx < -70) !== !!row._pastLine) { row._pastLine = dx < -70; haptic("light"); }
  }, { passive: true });

  row.addEventListener("touchend", () => {
    row._pastLine = false;
    if (!active) return;
    active = false;
    row.style.transition = "transform 0.25s ease, opacity 0.25s ease";
    if (dx < -70) {
      row.style.transform = "translateX(-100%)";
      row.style.opacity = "0";
      haptic("heavy");
      onDelete();
    } else {
      row.style.transform = "translateX(0)";
    }
  }, { passive: true });

  // Desktop fallback, since there is no swipe with a mouse
  row.addEventListener("dblclick", () => {
    appConfirm("This entry will be removed. You can undo it for a few seconds afterwards.",
      { title: "Delete entry?", confirmLabel: "Delete" })
      .then(ok => { if (ok) onDelete(); });
  });
  // And a keyboard route: focus the row, then press Delete.
  makeKeyboardDeletable(row, onDelete, null);
}

const HISTORY_PAGE_SIZE = 50;
const historyPages = new Map();
let historyRecordId = 0;

function sortedTransactions(items) {
  const direction = settings.sortOrder === "newest" ? -1 : 1;
  return [...items].sort((a, b) => direction * String(a.date || "").localeCompare(String(b.date || "")));
}

/* "Today", "Yesterday", or the date. The year is added when it is not this
   one, and when the entry falls outside the current cycle - the same cases in
   which the per-row date used to spell it out. */
function dayHeading(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Undated";
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const day = new Date(date); day.setHours(0, 0, 0, 0);
  const diff = Math.round((today - day) / 86400000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Yesterday";
  const withYear = day.getFullYear() !== today.getFullYear() || entryDateLabel(iso).outside;
  return day.toLocaleDateString("en-GB", withYear
    ? { weekday: "short", day: "numeric", month: "short", year: "numeric" }
    : { weekday: "short", day: "numeric", month: "short" });
}

function localDayKey(iso) {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

function renderPagedRecords(host, key, records, buildRecord, columns = 0, scope = "") {
  const context = `${data.month}|${data.cycleStart}|${settings.sortOrder}|${scope}`;
  let page = historyPages.get(key);
  if (!page || page.context !== context) {
    page = { context, limit: HISTORY_PAGE_SIZE };
    historyPages.set(key, page);
  }
  if (!host.id) host.id = `history-records-${++historyRecordId}`;
  const control = document.createElement(columns ? "tr" : "div");
  control.className = "history-page-control";
  const actions = columns ? document.createElement("td") : control;
  if (columns) {
    actions.colSpan = columns;
    control.appendChild(actions);
  }
  const count = document.createElement("p");
  count.className = "history-page-count";
  count.setAttribute("role", "status");
  const more = document.createElement("button");
  more.type = "button";
  more.className = "text-button history-more";
  more.setAttribute("aria-controls", host.id);
  actions.append(count, more);
  let shown = 0;
  // Table histories (Spending and each wallet) are grouped under a heading
  // per day; the last day is remembered across "Show more" pages.
  let lastDay = null;

  function appendPage(focusNew = false) {
    const fragment = document.createDocumentFragment();
    let first;
    const end = Math.min(page.limit, records.length);
    for (; shown < end; shown++) {
      if (columns) {
        const dayKey = localDayKey(records[shown].date);
        if (dayKey !== lastDay) {
          lastDay = dayKey;
          const heading = document.createElement("tr");
          heading.className = "day-row";
          const cell = document.createElement("th");
          cell.colSpan = columns;
          cell.scope = "colgroup";
          cell.textContent = dayHeading(records[shown].date);
          heading.appendChild(cell);
          fragment.appendChild(heading);
        }
      }
      const row = buildRecord(records[shown]);
      first ||= row;
      fragment.appendChild(row);
    }
    control.remove();
    host.appendChild(fragment);
    if (records.length > HISTORY_PAGE_SIZE) {
      count.textContent = `Showing ${shown} of ${records.length}`;
      more.textContent = `Show ${Math.min(HISTORY_PAGE_SIZE, records.length - shown)} more`;
      more.hidden = shown === records.length;
      host.appendChild(control);
    }
    if (focusNew && first) {
      if (!first.hasAttribute("tabindex")) first.tabIndex = -1;
      first.focus({ preventScroll: true });
    }
  }
  more.addEventListener("click", () => {
    page.limit += HISTORY_PAGE_SIZE;
    appendPage(true);
  });
  appendPage();
}

// Renders a wallet's transaction table
function renderWalletItemsTable(wallet, tbody, section) {
  tbody.innerHTML = "";
  const wd = ensureWalletData(wallet.id);

  // Money this wallet reopened holding, shown as its opening line.
  const carried = carryInOf(data).wallets[wallet.id] || 0;
  if (carried > 0) tbody.appendChild(buildCarriedRow(carried, 3));

  if (wd.items.length === 0) {
    // The opening line alone is still a history worth showing.
    if (carried <= 0) {
      tbody.innerHTML = '<tr class="empty-row"><td colspan="3"><div class="empty-state-rich"><strong>No wallet activity yet</strong><p>Tap the balance to set a budget, then record your first purchase above.</p></div></td></tr>';
    }
    return;
  }

  const host = section || tbody.closest(".wallet-section");
  renderPagedRecords(tbody, `wallet:${wallet.id}`, sortedTransactions(wd.items),
    item => buildWalletItemRow(item, wallet, tbody, host), 3);
}

// Updates a wallet's progress bar
function updateWalletBar(wallet, section) {
  const wrapper = section.querySelector("[data-role='bar-wrapper']");
  const fill = section.querySelector("[data-role='bar-fill']");
  const label = section.querySelector("[data-role='bar-label']");
  const allocated = getWalletAllocated(wallet.id);

  if (!allocated || allocated <= 0) {
    wrapper.classList.add("hidden");
    return;
  }

  wrapper.classList.remove("hidden");
  const used = getWalletUsed(wallet.id);
  const pct = Math.min(Math.max((used / allocated) * 100, 0), 100);

  fill.style.width = `${pct}%`;
  label.textContent = `${Math.round(pct)}% spent`;

  setSpendLevel(fill, label, pct);
}

// Refreshes a wallet's balance card and bar
function renderWalletCard(wallet, section) {
  // Same count-up and pulse the Remaining card uses, so adding or taking
  // money reads the same way in every wallet
  animateMoneyTo(section.querySelector("[data-role='balance']"), getWalletBalance(wallet.id));
  section.querySelector("[data-role='budget-label']").textContent = `${wallet.name} Balance`;
  section.querySelector(".wallet-section-title").textContent = wallet.name;
  updateWalletBar(wallet, section);
}

// Builds one wallet's full section (card, form, table) and wires its events
function buildWalletSection(wallet) {
  const section = document.createElement("section");
  section.className = "wallet-section";
  section.dataset.walletId = wallet.id;
  section.innerHTML = `
    <h3 class="wallet-section-title">${esc(wallet.name)}</h3>
    <div class="card wallet-card" data-role="card">
      <span data-role="budget-label">${esc(wallet.name)} Balance</span>
      <h2 data-role="balance" data-fig>${esc(cur())} 0</h2>
      <input type="number" inputmode="decimal" data-role="budget-input" placeholder="Set budget (${esc(cur())})" class="hidden" />
      <p class="budget-hint hidden" data-role="budget-hint"></p>
      <div class="spend-bar-wrapper hidden" data-role="bar-wrapper">
        <div class="spend-bar-track"><div class="spend-bar-fill" data-role="bar-fill"></div></div>
        <span class="spend-bar-label" data-role="bar-label">0% spent</span>
      </div>
    </div>
    <div class="second-form wallet-form">
      <input type="text" data-role="item-name" placeholder="Item name" />
      <input type="number" inputmode="decimal" data-role="item-amount" placeholder="Amount (${esc(cur())})" />
      <div class="date-field">
        <input type="date" data-role="item-date" class="is-empty" aria-label="Date, optional, defaults to today" />
        <span class="date-placeholder">Date (Optional)</span>
      </div>
      <div class="actions">
        <button data-role="add-btn" data-edit="primary" aria-label="Add money to ${esc(wallet.name)}">+ Add</button>
        <button data-role="take-btn" data-edit="hide-while-editing" aria-label="Take money from ${esc(wallet.name)}">- Take</button>
        <button data-role="cancel-edit" data-edit="cancel" class="hidden" aria-label="Cancel editing this item">Cancel</button>
      </div>
      <button data-role="transfer-btn" data-edit="hide-while-editing" class="transfer-btn" aria-label="Transfer money from ${esc(wallet.name)}">Transfer</button>
    </div>
    <table class="day-list">
      <thead><tr><th>Item</th><th>Date</th><th>Amount</th></tr></thead>
      <tbody data-role="table"></tbody>
    </table>
  `;

  const card = section.querySelector("[data-role='card']");
  const budgetInput = section.querySelector("[data-role='budget-input']");
  const budgetHint = section.querySelector("[data-role='budget-hint']");
  const nameInput = section.querySelector("[data-role='item-name']");
  const amountInput = section.querySelector("[data-role='item-amount']");
  const dateInput = section.querySelector("[data-role='item-date']");
  const tbody = section.querySelector("[data-role='table']");

  wireDateInput(dateInput);
  applyDateLimits(dateInput);

  const tableEl = section.querySelector("table");
  tableEl.parentNode.insertBefore(buildTableToggle(wallet.id, tableEl), tableEl);

  card.addEventListener("click", (e) => {
    if (e.target === budgetInput) return;
    budgetInput.classList.remove("hidden");
    budgetInput.classList.remove("input-error");
    budgetHint.classList.add("hidden");
    budgetInput.value = ensureWalletData(wallet.id).budget ?? "";
    budgetInput.focus();
  });

  budgetInput.addEventListener("input", () => {
    budgetInput.classList.remove("input-error");
    budgetHint.classList.add("hidden");
  });

  function saveBudget() {
    const value = inputAmount(budgetInput);
    /* Zero is allowed: it hands the whole budget back to the main balance.
       Empty or negative input leaves the budget as it was. */
    if (!Number.isFinite(value) || value < 0) {
      notifyAmountProblem(budgetInput, true);
      budgetInput.classList.add("hidden");
      return;
    }
    const wd = ensureWalletData(wallet.id);
    const oldBudget = Number(wd.budget) || 0;

    // Cannot budget more than the main balance can cover
    const available = getMainRemaining() + oldBudget;
    if (!hasEnough(available, value)) {
      budgetInput.classList.add("input-error");
      budgetHint.textContent = `Only ${cur()} ${fmt(available)} available to budget.`;
      budgetHint.classList.remove("hidden");
      return;
    }

    // ...nor less than the wallet has already paid out, which would push its
    // balance negative and invent the difference in the main balance
    const floor = minBudgetOf(wd);
    if (value < floor) {
      budgetInput.classList.add("input-error");
      budgetHint.textContent = `${cur()} ${fmt(floor)} has already left this wallet, so the budget can't go below that.`;
      budgetHint.classList.remove("hidden");
      return;
    }

    budgetInput.classList.remove("input-error");
    budgetHint.classList.add("hidden");
    wd.budget = value > 0 ? value : null;
    saveData();
    budgetInput.classList.add("hidden");
    renderWalletCard(wallet, section);
    calculateRemaining();
  }
  budgetInput.addEventListener("blur", saveBudget);
  budgetInput.addEventListener("keydown", (e) => { if (e.key === "Enter") budgetInput.blur(); });

  // Writes the item. `rebuilt` is true when a covering transfer has already
  // re-rendered every wallet section, which detaches the nodes cached above -
  // so the incremental row insert must be skipped in that case.
  function commitItem(type, name, amount, dateValue, rebuilt) {
    const wd = ensureWalletData(wallet.id);
    wd.items.push({ name, amount, type, date: resolveDate(dateValue) });
    if (!saveData()) { wd.items.pop(); return false; }

    if (rebuilt) {
      renderWallets(wallet.id);
      calculateRemaining();
      return;
    }

    nameInput.value = "";
    amountInput.value = "";
    dateInput.value = "";
    dateInput.classList.add("is-empty");
    [nameInput, amountInput].forEach(el => el.classList.remove("input-error"));

    renderWalletItemsTable(wallet, tbody, section);
    animateNewRow(tbody, wd.items[wd.items.length - 1]);

    renderWalletCard(wallet, section);
    celebrateForm(section.querySelector(".wallet-form"));
    calculateRemaining();
  }

  function addItem(type) {
    const name = nameInput.value.trim();
    const amount = inputAmount(amountInput);
    const dateValue = dateInput.value;

    const fields = [
      { el: nameInput, valid: !!name },
      { el: amountInput, valid: isValidAmount(amount) },
    ];
    let hasError = false;
    fields.forEach(f => {
      if (!f.valid) { f.el.classList.add("input-error"); hasError = true; }
      else f.el.classList.remove("input-error");
    });
    if (hasError) { haptic("warning"); notifyAmountProblem(amountInput); return; }
    const dateProblem = datePickProblem(dateInput.value);
    if (dateProblem) { dateInput.classList.add("input-error"); showNotice(dateProblem); return; }

    /* Taking more than the wallet holds would push its balance negative, which
       the books cannot represent. Rather than a bare red border, offer the
       ways to make it legal - top up from main, or from another wallet. */
    if (type === "take" && !hasEnough(getWalletBalance(wallet.id), amount)) {
      askWalletShortfall({
        wallet,
        amount,
        available: getWalletBalance(wallet.id),
        transferName: name,
        // Every option above rebuilds the sections, so the cached nodes this
        // closure holds are detached - commit with `rebuilt` set.
        proceed: () => commitItem(type, name, amount, dateValue, true),
        onCancel: () => amountInput.classList.add("input-error")
      });
      return;
    }

    // Moving money into a wallet can outrun the main balance
    if (type === "add" && !hasEnough(getMainRemaining(), amount)) {
      askOverspend({
        amount,
        available: getMainRemaining(),
        label: `Adding ${cur()} ${fmt(amount)} to ${wallet.name}`,
        transferName: name,
        excludeWalletId: wallet.id,
        proceed: () => commitItem(type, name, amount, dateValue, true)
      });
      return;
    }

    commitItem(type, name, amount, dateValue, false);
  }

  /* Loads a wallet item into this section's own form. Each wallet has its own
     form, so the edit is scoped to the section the row belongs to. */
  function editItem(item) {
    if (!isEditable(item)) return;
    cancelEdit();

    const form = section.querySelector(".wallet-form");
    nameInput.value = item.name;
    amountInput.value = item.amount;
    dateInput.value = dateInputValue(item.date);
    dateInput.classList.toggle("is-empty", !dateInput.value);

    editing = {
      item, root: form,
      remove() { deleteWalletItem(wallet, item, tbody, section); },
      clear() {
        nameInput.value = ""; amountInput.value = "";
        dateInput.value = ""; dateInput.classList.add("is-empty");
      },
      save() {
        const name = nameInput.value.trim();
        const amount = inputAmount(amountInput);
        const fields = [
          { el: nameInput, valid: !!name },
          { el: amountInput, valid: isValidAmount(amount) }
        ];
        let bad = false;
        fields.forEach(f => {
          if (!f.valid) { f.el.classList.add("input-error"); bad = true; }
          else f.el.classList.remove("input-error");
        });
        if (bad) { notifyAmountProblem(amountInput); return false; }
        const dateProblem = datePickProblem(dateInput.value);
        if (dateProblem) { dateInput.classList.add("input-error"); showNotice(dateProblem); return false; }

        /* The take cap has to be re-checked against the balance WITHOUT this
           item, otherwise its own current amount counts against the headroom
           and an unchanged edit would be rejected. */
        if (item.type === "take") {
          const balanceExcludingThis = getWalletBalance(wallet.id) + Number(item.amount);
          if (!hasEnough(balanceExcludingThis, amount)) {
            amountInput.classList.add("input-error");
            showNotice(`${wallet.name} only holds ${cur()} ${fmt(balanceExcludingThis)} for this.`);
            return false;
          }
        }
        /* Lowering money added to the wallet must not take back more than it
           still holds - what has already been spent from it would push the
           balance negative, which the books cannot represent. */
        if (isWalletInflow(item)) {
          const balanceExcludingThis = getWalletBalance(wallet.id) - Number(item.amount);
          if (moneyCents(balanceExcludingThis + amount) < 0) {
            amountInput.classList.add("input-error");
            showNotice("That would leave this wallet below zero, because some of the money has already been spent.");
            return false;
          }
        }

        const apply = () => {
          item.name = name;
          item.amount = amount;
          item.date = editedDate(item, dateInput.value);
          saveData();
          renderWallet(wallet);
          calculateRemaining();
          return true;
        };
        // A bigger top-up takes more from the main balance - ask if it isn't there.
        return confirmEditFromMain({
          grow: item.type === "add" ? moneyValue(amount - Number(item.amount)) : 0,
          name, amount, apply, excludeWalletId: wallet.id
        });
      }
    };
    setFormEditing(form, true);
    nameInput.focus();
  }

  section._editItem = editItem;
  section.querySelector("[data-role='cancel-edit']").addEventListener("click", cancelEdit);

  section.querySelector("[data-role='add-btn']").addEventListener("click", () => {
    const form = section.querySelector(".wallet-form");
    if (editing && editing.root === form) {
      if (editing.save()) cancelEdit();
      return;
    }
    addItem("add");
  });
  section.querySelector("[data-role='take-btn']").addEventListener("click", () => addItem("take"));
  section.querySelector("[data-role='transfer-btn']").addEventListener("click", () => {
    const name = nameInput.value.trim();
    const amount = inputAmount(amountInput);

    const fields = [
      { el: nameInput, valid: !!name },
      { el: amountInput, valid: isValidAmount(amount) },
    ];
    let hasError = false;
    fields.forEach(f => {
      if (!f.valid) { f.el.classList.add("input-error"); hasError = true; }
      else f.el.classList.remove("input-error");
    });
    if (hasError) { haptic("warning"); notifyAmountProblem(amountInput); return; }
    const dateProblem = datePickProblem(dateInput.value);
    if (dateProblem) { dateInput.classList.add("input-error"); showNotice(dateProblem); return; }

    // A transfer credits the destination, so it cannot exceed what this wallet holds
    if (!hasEnough(getWalletBalance(wallet.id), amount)) {
      amountInput.classList.add("input-error");
      showNotice(`${wallet.name} only holds ${cur()} ${fmt(getWalletBalance(wallet.id))}.`);
      return;
    }

    openTransferModal(wallet, name, amount, resolveDate(dateInput.value), () => {
      nameInput.value = "";
      amountInput.value = "";
      dateInput.value = "";
      dateInput.classList.add("is-empty");
      haptic("medium");
    });
  });
  [nameInput, amountInput, dateInput].forEach(el => {
    el.addEventListener("input", () => el.classList.remove("input-error"));
    el.addEventListener("change", () => el.classList.remove("input-error"));
  });

  renderWalletItemsTable(wallet, tbody, section);
  renderWalletCard(wallet, section);

  return section;
}

// Rebuilds every wallet section on the main page
/* Rebuilds every wallet section. Half-typed entries in the OTHER wallets are
   carried across the rebuild - a transfer or a top-up in one wallet used to
   wipe whatever had been typed into the rest. `exceptWalletId` is the wallet
   the action was for: its form is meant to come back empty. */
function renderWallets(exceptWalletId) {
  const drafts = {};
  walletsContainer.querySelectorAll(".wallet-section").forEach(section => {
    if (section.dataset.walletId === exceptWalletId) return;
    // A form open for editing is a different matter; it is left as it was.
    if (editing && editing.root && section.contains(editing.root)) return;
    const draft = {};
    ["item-name", "item-amount", "item-date"].forEach(role => {
      const field = section.querySelector(`[data-role="${role}"]`);
      if (field && field.value) draft[role] = field.value;
    });
    if (Object.keys(draft).length) drafts[section.dataset.walletId] = draft;
  });
  walletsContainer.innerHTML = "";
  const open = activeWallets();
  open.forEach(wallet => {
    const section = buildWalletSection(wallet);
    const draft = drafts[wallet.id];
    if (draft) {
      Object.entries(draft).forEach(([role, value]) => {
        const field = section.querySelector(`[data-role="${role}"]`);
        if (!field) return;
        field.value = value;
        if (role === "item-date") field.classList.toggle("is-empty", !field.value);
      });
    }
    walletsContainer.appendChild(section);
  });
  // Looked up each time rather than cached: renderWallets runs before the
  // element bindings further down the file exist.
  const empty = document.getElementById("wallets-empty");
  if (empty) {
    empty.classList.toggle("hidden", open.length > 0);
    empty.querySelector("p").textContent = settings.wallets.length ? "No open wallets." : "No wallets yet.";
    empty.querySelector(".wallets-empty-note").textContent = settings.wallets.length
      ? "Closed wallets can't be reopened. Add a wallet to keep a new budget separate."
      : "Give part of your balance a purpose: groceries, fuel, or anything you want to keep separate.";
  }
}

// Replaces one wallet section without tearing down every other wallet's form,
// history rows, and in-progress input. Structural settings changes still use
// renderWallets(); normal item edits can stay local to their wallet.
function renderWallet(wallet) {
  const existing = [...walletsContainer.querySelectorAll(".wallet-section")]
    .find(section => section.dataset.walletId === wallet.id);
  if (!existing) {
    renderWallets();
    return;
  }
  existing.replaceWith(buildWalletSection(wallet));
}

/* =========================
   WALLET TRANSFER
========================= */

const transferModal = document.getElementById("transfer-modal");
const transferSummary = document.getElementById("transfer-summary");
const transferDestinations = document.getElementById("transfer-destinations");
const cancelTransferBtn = document.getElementById("cancel-transfer");

function restoreInPlace(target, source) {
  Object.keys(target).forEach(key => { if (!(key in source)) delete target[key]; });
  Object.entries(source).forEach(([key, value]) => {
    if (value && typeof value === "object" && target[key] &&
        typeof target[key] === "object" && Array.isArray(value) === Array.isArray(target[key])) {
      restoreInPlace(target[key], value);
    } else target[key] = value;
  });
  if (Array.isArray(source)) target.length = source.length;
}

// Covering a shortfall and recording its expense are one persisted action.
function runMoneyAction(action) {
  if (moneyBatch) return action() !== false;
  if (!storageIsCurrent()) return false;
  const before = JSON.parse(JSON.stringify(data));
  const beforeSettings = JSON.parse(JSON.stringify(settings));
  const drafts = Array.from(document.querySelectorAll("input, select")).map(el => ({
    el, value: el.value, wallet: el.closest("[data-wallet-id]")?.dataset.walletId, role: el.dataset.role
  }));
  moneyBatch = true;
  let ok = false;
  try {
    if (action() !== false) {
      moneyBatch = false;
      if (JSON.stringify(settings) !== JSON.stringify(beforeSettings)) {
        const result = commitStateChanges({ [STORAGE_KEY]: data, [SETTINGS_KEY]: settings });
        ok = result.ok;
        if (!ok) appAlert(result.message);
      } else ok = save(STORAGE_KEY, data);
    }
  } finally {
    moneyBatch = false;
    if (!ok) {
      restoreInPlace(data, before);
      restoreInPlace(settings, beforeSettings);
      renderPriority(); renderWallets(); renderSecondChoice(); renderIncome(); calculateRemaining();
      drafts.forEach(({ el, value, wallet, role }) => {
        const target = el.isConnected ? el : wallet && role
          ? Array.from(document.querySelectorAll('[data-wallet-id]')).find(section => section.dataset.walletId === wallet)?.querySelector(`[data-role="${role}"]`)
          : null;
        if (target && target.type !== "file") target.value = value;
      });
    }
  }
  if (ok) saveSnapshot();
  return ok;
}

function moneyConfirmation(modal) {
  const token = {};
  const cycle = data.cycleStart;
  const cycleEnabled = settings.cycleEnabled !== false;
  modal._confirmation = token;
  return action => {
    if (token.used || modal._confirmation !== token || modal.classList.contains("hidden") ||
        modal.classList.contains("is-closing") || cycle !== data.cycleStart ||
        cycleEnabled !== (settings.cycleEnabled !== false) ||
        (settings.cycleEnabled !== false && todayString() >= data.cycleNext)) return false;
    if (!runMoneyAction(action)) return false;
    token.used = true;
    concealSurface(modal);
    return true;
  };
}

// Moves money out of a wallet into Main or another wallet. Both halves share a
// txId so deleting either one takes the other with it.
function executeTransfer(sourceWallet, destId, name, amount, date) {
  if (!moneyBatch) return runMoneyAction(() => executeTransfer(sourceWallet, destId, name, amount, date));
  const source = activeWallets().find(w => w.id === sourceWallet.id);
  const destinationExists = destId === "main" || activeWallets().some(w => w.id === destId);
  if (!source || !destinationExists || destId === source.id || !isValidAmount(amount) ||
      !hasEnough(getWalletBalance(source.id), amount)) {
    appAlert("This transfer is no longer available. Check the wallets and their balances, then try again.");
    return false;
  }
  amount = Number(amount);
  const destName = transferPartyName(destId);
  const txId = "t" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  ensureWalletData(sourceWallet.id).items.push({
    name, amount, type: "out", toId: destId, toName: destName, date, txId
  });

  if (destId === "main") {
    // Returned money re-enters the main balance and shows in Second choice.
    // transfer:true keeps it out of Total Income - it is not new money.
    data.secondChoice.push({
      name, category: "Transfer", amount, type: "add", date, txId, transfer: true
    });
  } else {
    // Wallet-to-wallet money already left main, so it must not be deducted again
    ensureWalletData(destId).items.push({
      name, amount, type: "in", fromId: sourceWallet.id, fromName: sourceWallet.name, date, txId
    });
  }

  saveData();
  renderWallets(sourceWallet.id);
  renderSecondChoice();
  calculateRemaining();
  return true;
}

// Opens the destination picker for a pending transfer
function openTransferModal(wallet, name, amount, date, onDone) {
  const confirm = moneyConfirmation(transferModal);
  transferSummary.textContent = `Move ${cur()} ${fmt(amount)} from ${wallet.name} to:`;
  transferDestinations.innerHTML = "";

  const destinations = [
    { id: "main", name: "Main balance", sub: "Shows in Spending" },
    ...activeWallets()
      .filter(w => w.id !== wallet.id)
      .map(w => ({ id: w.id, name: w.name, sub: `Balance ${cur()} ${fmt(getWalletBalance(w.id))}` }))
  ];

  destinations.forEach(dest => {
    const btn = document.createElement("button");
    btn.className = "transfer-dest-btn";
    btn.setAttribute("aria-label", `Transfer to ${dest.name}`);
    btn.innerHTML = `${esc(dest.name)}<span class="transfer-dest-sub">${esc(dest.sub)}</span>`;
    btn.addEventListener("click", () => {
      if (confirm(() => executeTransfer(wallet, dest.id, name, amount, date))) onDone();
    });
    transferDestinations.appendChild(btn);
  });

  revealSurface(transferModal);
}

cancelTransferBtn.addEventListener("click", () => {
  concealSurface(transferModal);
});

/* =========================
   OVERSPEND PROMPT
========================= */

const overspendModal = document.getElementById("overspend-modal");
const overspendSummary = document.getElementById("overspend-summary");
const overspendOptions = document.getElementById("overspend-options");
const cancelOverspendBtn = document.getElementById("cancel-overspend");
let overspendCancel = null;

// Asks what to do when an action would spend past the main balance: cover the
// shortfall from a wallet that can fully absorb it, record it anyway and let
// Remaining go negative, or cancel. `proceed` performs the original action.
function askOverspend({ amount, available, label, transferName, proceed, onCancel, excludeWalletId }) {
  const shortfall = moneyValue(Number(amount) - Number(available));
  // A caller can be handed a tiny floating-point residue. It is not an
  // overspend, so keep the action direct instead of offering a RM 0.00 fix.
  if (shortfall <= 0) return proceed();

  const confirm = moneyConfirmation(overspendModal);

  overspendSummary.textContent =
    `${label} is ${cur()} ${fmt(shortfall)} more than the ${cur()} ${fmt(available)} you have left.`;
  overspendOptions.innerHTML = "";

  // A wallet cannot fund money being moved into itself
  const candidates = allWallets().filter(w => w.id !== excludeWalletId);

  walletsCovering(data, candidates, shortfall).forEach(({ wallet, balance }) => {
    const btn = document.createElement("button");
    btn.className = "transfer-dest-btn";
    btn.setAttribute("aria-label", `Cover the shortfall from ${wallet.name}`);
    btn.innerHTML = `Cover ${esc(cur())} ${fmt(shortfall)} from ${esc(wallet.name)}` +
      `<span class="transfer-dest-sub">Has ${esc(cur())} ${fmt(balance)}. Moves it to your main balance first.</span>`;
    btn.addEventListener("click", () => {
      // A real tagged transfer, so it is excluded from income and deleting
      // either half removes both
      if (confirm(() => {
        if (!executeTransfer(wallet, "main", `Cover ${transferName}`, shortfall, new Date().toISOString())) return false;
        return proceed();
      })) overspendCancel = null;
    });
    overspendOptions.appendChild(btn);
  });

  const anyway = document.createElement("button");
  anyway.className = "transfer-dest-btn";
  anyway.setAttribute("aria-label", "Record it anyway and go overspent");
  anyway.innerHTML = `Record it anyway` +
    `<span class="transfer-dest-sub">Available goes to ${esc(cur())} ${fmt(moneyValue(available - amount))}.</span>`;
  anyway.addEventListener("click", () => { if (confirm(proceed)) overspendCancel = null; });
  overspendOptions.appendChild(anyway);

  overspendCancel = onCancel || null;
  revealSurface(overspendModal);
}

/* Taking more than a wallet holds.
 *
 * The main balance has askOverspend, which can always fall back to "record it
 * anyway" because a negative Remaining is a real, representable state. A
 * wallet has no equivalent: a negative wallet balance cannot be drawn in the
 * chart, and would make `inWallets` meaningless. So this offers the ways to
 * make the take legal rather than the way to force it through - top the
 * wallet up first, then spend.
 *
 * Until now this case was a bare red border with no explanation, and the only
 * route forward was to work out for yourself that the budget had to be raised.
 */
function askWalletShortfall({ wallet, amount, available, transferName, proceed, onCancel }) {
  const shortfall = moneyValue(Number(amount) - Number(available));
  if (shortfall <= 0) return proceed();

  const confirm = moneyConfirmation(overspendModal);

  overspendSummary.textContent =
    `Taking ${cur()} ${fmt(amount)} is ${cur()} ${fmt(shortfall)} more than the ${cur()} ${fmt(available)} in ${wallet.name}. Top it up first:`;
  overspendOptions.innerHTML = "";

  // Straight from main, as a wallet `add` - the same thing the + Add button
  // writes, so it is deducted from Remaining exactly once.
  const mainAvailable = getMainRemaining();
  if (hasEnough(mainAvailable, shortfall)) {
    const fromMain = document.createElement("button");
    fromMain.className = "transfer-dest-btn";
    fromMain.setAttribute("aria-label", "Top up from the main balance");
    fromMain.innerHTML = `Add ${esc(cur())} ${fmt(shortfall)} from main balance` +
      `<span class="transfer-dest-sub">You have ${esc(cur())} ${fmt(mainAvailable)} available. It drops to ${esc(cur())} ${fmt(mainAvailable - shortfall)}.</span>`;
    fromMain.addEventListener("click", () => {
      if (confirm(() => {
        if (!hasEnough(getMainRemaining(), shortfall)) return false;
        ensureWalletData(wallet.id).items.push({
          name: `Top up for ${transferName}`, amount: shortfall, type: "add", date: new Date().toISOString()
        });
        return proceed();
      })) overspendCancel = null;
    });
    overspendOptions.appendChild(fromMain);
  }

  /* Or from another wallet that can cover it in full - a real linked transfer,
     so deleting either half removes both. Only full covers are offered, for
     the same reason askOverspend does: a partial one leaves the take still
     illegal and the user no further forward. */
  walletsCovering(data, allWallets().filter(w => w.id !== wallet.id), shortfall)
    .forEach(({ wallet: source, balance }) => {
      const btn = document.createElement("button");
      btn.className = "transfer-dest-btn";
      btn.setAttribute("aria-label", `Move the shortfall from ${source.name}`);
      btn.innerHTML = `Move ${esc(cur())} ${fmt(shortfall)} from ${esc(source.name)}` +
        `<span class="transfer-dest-sub">Has ${esc(cur())} ${fmt(balance)}. Transfers straight into ${esc(wallet.name)}.</span>`;
      btn.addEventListener("click", () => {
        if (confirm(() => {
          if (!executeTransfer(source, wallet.id, `Top up for ${transferName}`, shortfall, new Date().toISOString())) return false;
          return proceed();
        })) overspendCancel = null;
      });
      overspendOptions.appendChild(btn);
    });

  // Nothing anywhere can cover it - say so, rather than showing only Cancel.
  if (!overspendOptions.children.length) {
    const none = document.createElement("p");
    none.className = "transfer-dest-sub";
    none.textContent = "Nothing else has enough to cover it. Raise this wallet's budget, or take a smaller amount.";
    overspendOptions.appendChild(none);
  }

  overspendCancel = onCancel || null;
  revealSurface(overspendModal);
}

function closeOverspend() {
  concealSurface(overspendModal);
  overspendCancel = null;
}

cancelOverspendBtn.addEventListener("click", () => {
  const cb = overspendCancel;
  closeOverspend();
  if (cb) cb();
});
