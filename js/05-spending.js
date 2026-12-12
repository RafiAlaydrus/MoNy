/* MoNy application, source file 5 of 10: Spending (Second choice), editing an entry and the activity finder.

   Not a script of its own. app.js fetches all ten files in order and runs them
   as ONE script, exactly as the single file they were cut from ran, so a
   function declared in any file can be called from any other, whichever comes
   first. The order is still the order things happen in at start-up: a file
   may use any CONSTANT or VARIABLE only from earlier files. */

/* =========================
   SECOND CHOICE
========================= */

// Deletes one Second choice entry (plus the wallet half if it was a transfer)
function deleteSecondChoiceItem(item) {
  cancelEditIfEditing(item);
  if (!data.secondChoice.includes(item)) return;

  const removed = removeEntryAndPartners(item, "main");

  // A transfer's wallet half goes with it - refused if the wallet has spent it.
  const overdrawn = overdrawnWallet();
  if (overdrawn) {
    putBackEntries(removed);
    renderSecondChoice();
    renderWallets();
    calculateRemaining();
    appAlert(`Deleting "${item.name}" would leave ${overdrawn.name} below zero, because some of that money has already been spent. Delete or reduce the spending from ${overdrawn.name} first.`,
      "Can't delete this entry");
    return;
  }
  removed.forEach(({ entry }) => cancelEditIfEditing(entry));
  if (!saveData()) {
    putBackEntries(removed);
    renderSecondChoice();
    renderWallets();
    calculateRemaining();
    return;
  }

  const pairedRemoved = removed.length > 1;
  renderSecondChoice();
  if (pairedRemoved) renderWallets();
  calculateRemaining();

  showUndo(
    pairedRemoved ? `"${item.name}" transfer deleted` : `"${item.name}" deleted`,
    () => undoRemoval(removed)
  );
}

// Builds a single second choice table row
/* Makes a row open in its form when tapped.

   Rows already carry swipe-to-delete and a double-click delete fallback, so
   this has to distinguish a tap from the end of a drag. makeRowDeletable
   records how far the finger travelled on `_swipeMoved`; anything that moved
   is a gesture, not a tap.

   A row with no editable entry behind it - a transfer half, a carried-forward
   line - simply does not get the handler, so it stays inert rather than
   opening a form that could not save. */
function makeRowEditable(row, item, onEdit) {
  if (!isEditable(item)) return;
  row.classList.add("row-editable");
  row.addEventListener("click", (e) => {
    if (row._swipeMoved) return;
    // The tick on a bill row owns its own click, label included.
    if (e.target.closest("input, button, a, label")) return;
    onEdit();
  });
  row.tabIndex = 0;
  row.addEventListener("keydown", (e) => {
    if (e.target === row && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); onEdit(); }
  });
}

function buildSecondChoiceRow(item) {
  const row = document.createElement("tr");
  // Mark money that came back, so months later it is clear which additions
  // were repayments rather than earnings
  const mark = isReimbursement(item)
    ? ' <span class="returned-mark" title="Money coming back, not income">&#8617;</span>'
    : "";

  row._item = item;
  if (!isTransferEntry(item)) row.style.setProperty("--cat", categoryColor(item.category));
  row.innerHTML = `
    <td class="cell-name">${esc(item.name)}${mark}</td>
    <td class="cell-meta">${esc(item.category)}</td>
    ${dateCellHtml(item)}
    <td class="cell-amount ${item.type === "add" ? "amount-in" : "amount-out"}">${item.type === "add" ? "+" : "−"} ${esc(cur())} ${fmt(item.amount)}</td>
  `;
  makeRowDeletable(row, () => deleteSecondChoiceItem(item));
  makeRowEditable(row, item, () => editSecondChoice(item));
  return row;
}

// Plays the entrance on the row just added, found by the entry it shows.
function animateNewRow(host, item) {
  const row = Array.from(host.children).find(r => r._item === item);
  if (!row || prefersReducedMotion()) return;
  row.classList.add("item-enter");
  requestAnimationFrame(() => row.classList.add("item-enter-active"));
}

// Renders the second choice transactions table
function renderSecondChoice() {
  scTable.innerHTML = "";

  // Second choice is the main balance's history, so main's share of the
  // carried money opens it.
  const carried = carryInOf(data).main;
  if (carried !== 0) scTable.appendChild(buildCarriedRow(carried, 4));

  if (data.secondChoice.length === 0) {
    if (carried === 0) {
      scTable.innerHTML = '<tr class="empty-row"><td colspan="4"><div class="empty-state-rich"><strong>No spending activity yet</strong><p>Use Money In or Expense above to record your first transaction.</p></div></td></tr>';
    }
    return;
  }

  renderPagedRecords(scTable, "secondChoice", sortedTransactions(data.secondChoice), buildSecondChoiceRow, 4);
}

// Validates the Second choice form, marking any bad fields. Returns the
// values when they are all usable.
/* =========================
   EDITING AN ENTRY
========================= */

/* What is currently being edited, or null.

   `item` is the stored object itself, not an index. Positions shift when
   anything earlier is deleted - the same trap that once made priority deletion
   remove the wrong bill - so the entry is held by identity and written to in
   place, which also keeps it where it is in the list.

   Editing reuses the form that created the entry rather than adding a second
   one, so there is exactly one place that knows how to validate a bill, a
   wallet item, or a Second choice row. */
let editing = null;

/* Not everything in a table is editable.

   A transfer half cannot be: its amount is mirrored in a twin sharing a txId,
   and changing one without the other would create or destroy money - while
   changing both could drive the destination wallet negative, a state the app
   has no way to show. Deleting a transfer already removes both halves
   atomically, so delete-and-redo stays the way to change one.

   A carried-forward row cannot be either: there is no transaction behind it. */
function isEditable(item) {
  return !!item && !item.txId && !isTransferEntry(item);
}

// Formats a stored timestamp for a date input, which needs exactly YYYY-MM-DD.
/* The date an edited entry should keep. Its stored timestamp stays exactly as
   it is unless a different day is picked - re-resolving the same day stamped
   it with the current time, moving it within the day and in Recent. */
function editedDate(item, picked) {
  if (!picked || picked === dateInputValue(item)) return item.date;
  return resolveDate(picked);
}

/* Writes a picked day onto an edited entry. An unchanged day leaves both
   `date` and `day` exactly as stored; a new one sets both, `day` being the
   day picked. */
function applyEditedDate(item, picked) {
  const date = editedDate(item, picked);
  if (date === item.date) return;
  item.date = date;
  const day = isoDay(date);
  if (day) item.day = day; else delete item.day;
}

// The entry's calendar day for a date input, which needs exactly YYYY-MM-DD.
function dateInputValue(entry) {
  return entryDay(entry);
}

/* Puts a form into edit mode: primary button becomes Save, everything else
   that would create a NEW entry is hidden so there is no way to add one while
   an edit is open, and a Cancel appears. */
function setFormEditing(root, on, saveLabel = "Save changes") {
  const primary = root.querySelector("[data-edit='primary']");
  const others = root.querySelectorAll("[data-edit='hide-while-editing']");
  const cancel = root.querySelector("[data-edit='cancel']");

  if (primary) {
    if (on) {
      if (primary.dataset.originalLabel === undefined) primary.dataset.originalLabel = primary.textContent;
      primary.textContent = saveLabel;
    } else if (primary.dataset.originalLabel !== undefined) {
      primary.textContent = primary.dataset.originalLabel;
    }
  }
  others.forEach(el => el.classList.toggle("hidden", on));
  if (cancel) cancel.classList.toggle("hidden", !on);
  /* Deleting an entry used to need a swipe. While one is being edited there is
     now a plain Delete button as well, which works with a mouse, a keyboard
     or a screen reader. */
  let del = root.querySelector("[data-edit='delete']");
  if (!del && cancel && on) {
    del = document.createElement("button");
    del.type = "button";
    del.className = "edit-delete";
    del.dataset.edit = "delete";
    del.textContent = "Delete";
    del.setAttribute("aria-label", "Delete this entry");
    del.addEventListener("click", () => {
      if (editing && editing.root === root && typeof editing.remove === "function") editing.remove();
    });
    cancel.after(del);
  }
  if (del) del.classList.toggle("hidden", !on);
  root.classList.toggle("is-editing", on);
}

/* An edit that pulls more out of the main balance than it has left asks the
   same question adding does - cover it from a wallet, record it anyway, or
   cancel - instead of quietly taking the balance negative. `grow` is how much
   further the edit reaches into main. Returns true when applied now, false
   while the question is open (the form stays in edit mode until answered). */
function confirmEditFromMain({ grow, name, amount, apply, excludeWalletId }) {
  const available = getMainRemaining();
  if (!(grow > 0) || hasEnough(available, grow)) return apply();
  askOverspend({
    amount: grow,
    available,
    label: `Changing "${name}" to ${cur()} ${fmt(amount)}`,
    transferName: name,
    excludeWalletId,
    proceed: () => {
      const done = apply();
      if (done !== false) cancelEdit();
      return done;
    }
  });
  return false;
}

// Leaves edit mode without writing anything, and clears the form.
function cancelEdit() {
  if (!editing) return;
  const { root, clear } = editing;
  editing = null;
  if (clear) clear();
  if (root) setFormEditing(root, false);
}

/* Called whenever an entry is deleted or the month is rebuilt. An edit whose
   target no longer exists would otherwise write to an orphaned object on save,
   silently doing nothing. */
function cancelEditIfEditing(item) {
  if (editing && editing.item === item) cancelEdit();
}

function readSecondChoiceForm() {
  const name = scName.value.trim();
  const category = scCategory.value;
  const amount = inputAmount(scAmount);

  const fields = [
    { el: scName, valid: !!name },
    { el: scCategory, valid: !!category },
    { el: scAmount, valid: isValidAmount(amount) },
  ];

  let hasError = false;
  fields.forEach(f => {
    if (!f.valid) { f.el.classList.add("input-error"); hasError = true; }
    else f.el.classList.remove("input-error");
  });
  if (hasError) { notifyAmountProblem(scAmount); return null; }
  const dateProblem = datePickProblem(scDate.value);
  if (dateProblem) {
    scDate.classList.add("input-error");
    showNotice(dateProblem);
    return null;
  }

  return { name, category, amount, fields };
}

// Adds a second choice transaction. For an "add", newMoney says whether it
// counts as income or is money coming back to you.
function addSecondChoice(type, newMoney) {
  const form = readSecondChoiceForm();
  if (!form) return false;
  const { name, category, amount, fields } = form;

  const entry = { name, category, amount, type, ...entryStamp(resolveDate(scDate.value)) };
  if (type === "add") entry.newMoney = newMoney !== false;
  data.secondChoice.push(entry);
  if (!saveData()) { data.secondChoice.pop(); return false; }

  scName.value = "";
  scCategory.selectedIndex = 0;
  syncCategoryChips(scCategory);
  scAmount.value = "";
  scDate.value = "";
  scDate.classList.add("is-empty");
  fields.forEach(f => f.el.classList.remove("input-error"));

  /* Re-rendered rather than inserted, so the new row lands under the right
     day heading wherever its date puts it. */
  renderSecondChoice();
  animateNewRow(scTable, entry);

  calculateRemaining();
  celebrateForm(document.getElementById("second-choice-form"));
}

/* =========================
   NEW MONEY vs MONEY COMING BACK
========================= */

const sourceModal = document.getElementById("source-modal");
const sourceSummary = document.getElementById("source-summary");
const sourceNewBtn = document.getElementById("source-new");
const sourceBackBtn = document.getElementById("source-back");
const cancelSourceBtn = document.getElementById("cancel-source");

// Asks whether an addition is income or money returning, because a repayment
// should raise what you have left without inflating what you earned.
/* Loads a Second choice entry into the form above it.

   The type is deliberately NOT changeable here: an add and a take are
   different transactions, and flipping one into the other silently would move
   money in a direction the user never asked for. Same for newMoney - a
   reimbursement stays a reimbursement, and the question is not re-asked. */
function editSecondChoice(item) {
  if (!isEditable(item)) return;
  cancelEdit();

  scName.value = item.name;
  // Keeps the entry's own category selectable even if it was removed since -
  // see the matching comment in editPriorityBill.
  renderCategoryOptions(scCategory, "secondChoice", item.category);
  scAmount.value = amountFieldText(item.amount);
  scDate.value = dateInputValue(item);
  scDate.classList.toggle("is-empty", !scDate.value);

  const root = document.getElementById("second-choice-form");
  editing = {
    item, root,
    remove() { deleteSecondChoiceItem(item); },
    clear() {
      scName.value = "";
      renderCategoryOptions(scCategory, "secondChoice");
      scAmount.value = ""; scDate.value = ""; scDate.classList.add("is-empty");
    },
    save() {
      const form = readSecondChoiceForm();
      if (!form) return false;
      /* Written in place so the entry keeps its position in the list and its
         identity - deletion resolves rows by object, not index. */
      const picked = scDate.value;
      const apply = () => {
        item.name = form.name;
        item.category = form.category;
        item.amount = form.amount;
        applyEditedDate(item, picked);
        saveData();
        renderSecondChoice();
        calculateRemaining();
        return true;
      };
      /* A bigger expense, or smaller money in, takes more out of the main
         balance - the same "Not enough left" question adding asks. */
      const grow = item.type === "take"
        ? moneyValue(form.amount - Number(item.amount))
        : moneyValue(Number(item.amount) - form.amount);
      return confirmEditFromMain({ grow, name: form.name, amount: form.amount, apply });
    }
  };
  setFormEditing(root, true);
  scName.focus();
}

addMoneyBtn.addEventListener("click", () => {
  // While editing, the primary button saves rather than creating a new entry.
  if (editing && editing.root === document.getElementById("second-choice-form")) {
    if (editing.save()) cancelEdit();
    return;
  }
  const form = readSecondChoiceForm();
  if (!form) return;
  sourceSummary.textContent = `Adding ${cur()} ${fmt(form.amount)} - is this new money, or money coming back to you?`;
  revealSurface(sourceModal);
});

document.getElementById("cancel-sc-edit").addEventListener("click", cancelEdit);
document.getElementById("cancel-priority-edit").addEventListener("click", cancelEdit);

sourceNewBtn.addEventListener("click", () => {
    concealSurface(sourceModal);
  addSecondChoice("add", true);
});

sourceBackBtn.addEventListener("click", () => {
  concealSurface(sourceModal);
  addSecondChoice("add", false);
});

cancelSourceBtn.addEventListener("click", () => concealSurface(sourceModal));
takeMoneyBtn.addEventListener("click", () => {
  const form = readSecondChoiceForm();
  if (!form) return;

  const available = getMainRemaining();
  if (!hasEnough(available, form.amount)) {
    askOverspend({
      amount: form.amount,
      available,
      label: `This ${cur()} ${fmt(form.amount)}`,
      transferName: form.name,
      proceed: () => addSecondChoice("take")
    });
    return;
  }
  addSecondChoice("take");
});

// Clears error highlight on input
document.querySelectorAll(".second-form input, .second-form select").forEach(el => {
  el.addEventListener("input", () => el.classList.remove("input-error"));
  el.addEventListener("change", () => el.classList.remove("input-error"));
});
