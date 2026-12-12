/* MoNy application, source file 3 of 10: Header, income and priority bills.

   Not a script of its own. app.js fetches all ten files in order and runs them
   as ONE script, exactly as the single file they were cut from ran, so a
   function declared in any file can be called from any other, whichever comes
   first. The order is still the order things happen in at start-up: a file
   may use any CONSTANT or VARIABLE only from earlier files. */

/* =========================
   HEADER
========================= */

/* The line under the title. Purely for orientation - it tells you which
   stretch of days you are looking at and is wired into nothing, so it can
   show real dates rather than a month name.

   On the 1st it stays "August 2026", because a range would only restate what
   the month name already says. On any other start day it shows the actual
   span, with both years spelled out when the cycle crosses New Year. */
function cycleLabel(startDate, endDate) {
  const s = new Date(startDate + "T00:00:00");
  const e = new Date(endDate + "T00:00:00");

  const sameYear = s.getFullYear() === e.getFullYear();
  const from = s.toLocaleString("default",
    sameYear ? { month: "short", day: "numeric" }
             : { day: "numeric", month: "short", year: "numeric" });
  const to = e.toLocaleString("default", sameYear
    ? { month: "short", day: "numeric" }
    : { day: "numeric", month: "short", year: "numeric" });
  return `${from} – ${to}`;
}

/* "5 Aug – 4 Sep 2026 · 31 days" for a history row. Takes the stored
   cycleNext rather than a chosen day, so an archived month reports the span
   it really ran, not the span today's setting would give it. */
function dayRangeLabel(cycleStart, cycleNext) {
  const s = new Date(cycleStart + "T00:00:00");
  const n = new Date(cycleNext + "T00:00:00");
  const end = new Date(n);
  end.setDate(end.getDate() - 1);

  const days = Math.round((n - s) / 86400000);
  const sameYear = s.getFullYear() === end.getFullYear();
  const from = s.toLocaleString("default",
    sameYear ? { day: "numeric", month: "short" }
             : { day: "numeric", month: "short", year: "numeric" });
  const to = end.toLocaleString("default", { day: "numeric", month: "short", year: "numeric" });
  return `${from} – ${to} · ${days} days`;
}

function renderMonthLabel() {
  if (settings.cycleEnabled === false) {
    monthText.textContent = "Endless tracking";
    return;
  }
  /* Use the boundary stored on the month itself. Usually this is the next
     occurrence of settings.monthStartDay, but when the user chooses a day
     whose occurrence has already passed, startDayTakesEffect deliberately
     pushes it out one more month so the cycle on screen is not cut short.
     Recomputing the end from the setting would show the already-passed date
     instead of the boundary the rollover will actually use. */
  /* A custom period still waiting for its dates ("ask me" after the last one
     ended) has a start and nothing else. */
  if (!data.cycleNext) {
    const from = new Date(data.cycleStart + "T00:00:00").toLocaleString("default", { day: "numeric", month: "short" });
    monthText.textContent = `From ${from} · no end date yet`;
    return;
  }
  const end = new Date(data.cycleNext + "T00:00:00");
  end.setDate(end.getDate() - 1);
  const endDate = `${end.getFullYear()}-${String(end.getMonth() + 1).padStart(2, "0")}-${String(end.getDate()).padStart(2, "0")}`;
  monthText.textContent = cycleLabel(
    data.cycleStart,
    endDate
  );
}

renderMonthLabel();

/* If anything was unreadable at load, say so once.

   The app has already carried on with defaults, so staying silent would look
   exactly like the data simply vanishing - and the user would have no reason
   to suspect a recoverable copy is still there. Deferred a tick so the first
   paint happens before the dialog blocks it. */
if (journalProblem) {
  setTimeout(() => appAlert(
    "MoNy was closed in the middle of saving, and the note it keeps to finish that save was damaged. " +
    "Your records opened as they were stored, and the damaged note was set aside. " +
    "Check your latest entries, and export a backup from Settings.",
    "An interrupted save couldn't be recovered"
  ), 0);
}
if (corruptKeys.length > 0) {
  setTimeout(() => {
    const names = corruptKeys
      .map(k => k.replace(BACKUP_PRIORITY_KEY, "saved priority bills")
                 .replace(ARCHIVE_KEY, "history")
                 .replace(SETTINGS_KEY, "settings")
                 .replace(STORAGE_KEY, "this month"))
      .map(n => `  - ${n}`)
      .join("\n");
    appAlert(
      "Some saved data could not be read and has been skipped:\n\n" + names +
      "\n\nThe app has started with the rest. The unreadable copy was kept, " +
      "not overwritten, so nothing is lost yet - export your data before " +
      "making changes.",
      "Some data couldn't be read"
    );
  }, 0);
}

/* =========================
   INCOME (WORKING)
========================= */

/* Renders the income display: everything available to spend this month,
   carried balance included.

   This shows totalIncomeOf unmodified, which is the same figure the chart
   divides up and the spend bar measures against. An earlier version
   subtracted the carried amount back out so the card meant "earned this
   month", but that made the top of the screen contradict itself - the chart
   apportioning 1,095.97 directly beneath a card reading 0.00. One number,
   one meaning.

   Where the carried part came from is answered in the histories, which open
   with a "Brought forward" row, rather than by making this figure mean
   something different from every other total on screen.

   Tapping the card still edits only the typed income - the carried amount and
   any Second choice earnings are added on top and are not editable here. */
function renderIncome() {
  const total = totalIncomeOf(data, allWallets());
  incomeDisplay.textContent = total !== null ? `${cur()} ${fmt(total)}` : `${cur()} 0`;
  /* Below zero only when a debt was carried in (switching back from endless
     tracking with an overspent balance). "Total income -100" read as if
     income itself were negative, so the label says what the figure is. */
  const label = incomeCard.querySelector("span");
  if (label) label.textContent = total !== null && moneyCents(total) < 0 ? "Income after debt" : "Total income";
}

function startIncomeEdit() {
  homeSummary.classList.remove("hidden");
  incomeInput.classList.remove("hidden");
  incomeInput.value = amountFieldText(data.income);
  renderIncomeEditNote();
  incomeInput.focus();
}

/* Total income can include money that is not typed into this box - money
   brought forward, and new money recorded in Spending. Say so while editing,
   or someone "correcting" the box to match the total counts it twice. */
function renderIncomeEditNote() {
  const note = document.getElementById("income-edit-note");
  if (!note) return;
  const total = totalIncomeOf(data, allWallets());
  const carried = carryOverOf(data);
  const moneyIn = total === null ? 0 : moneyValue(total - (Number(data.income) || 0) - carried);
  const parts = [];
  if (moneyCents(carried) > 0) parts.push(`${cur()} ${fmt(carried)} brought forward`);
  if (moneyCents(moneyIn) > 0) parts.push(`${cur()} ${fmt(moneyIn)} money in`);
  note.textContent = parts.length
    ? `Type your own income only. ${parts.join(" and ")} ${parts.length === 1 ? "is" : "are"} added on top automatically.`
    : "";
  note.classList.toggle("hidden", !parts.length || incomeInput.classList.contains("hidden"));
}

/* The amount placeholders follow the currency setting. They were fixed "(RM)"
   in the markup, so they kept saying RM after switching to another currency. */
function renderCurrencyPlaceholders() {
  const c = cur();
  incomeInput.placeholder = `Enter income (${c})`;
  document.getElementById("pb-amount").placeholder = `Amount (${c})`;
  scAmount.placeholder = `Amount (${c})`;
}

incomeCard.addEventListener("click", startIncomeEdit);
setupIncomeBtn.addEventListener("click", startIncomeEdit);

// Saves the income input
function saveIncome() {
  const value = inputAmount(incomeInput);

  /* Zero is a real answer - a cycle tracked for spending only - so it is
     accepted. Empty or negative input leaves the income as it was. */
  if (!Number.isFinite(value) || value < 0) {
    notifyAmountProblem(incomeInput, true);
    incomeInput.classList.add("hidden");
    renderIncomeEditNote();
    calculateRemaining();
    return;
  }

  data.income = value;
  saveData();

  incomeInput.classList.add("hidden");
  renderIncomeEditNote();
  renderIncome();
  calculateRemaining();
}

incomeInput.addEventListener("blur", saveIncome);
incomeInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") incomeInput.blur();
});

/* =========================
   PRIORITY BILLS
========================= */

// Builds a single priority bill list item
/* Loads a priority bill into the form above the list.

   Only while the list is unlocked. The lock exists precisely to freeze the
   month's bills, so allowing an edit through it would defeat it - and the
   form is hidden in that state anyway. `paid` is untouched: editing a bill is
   not the same as ticking it. */
function editPriorityBill(bill) {
  if (data.priorityLocked || !isEditable(bill)) return;
  cancelEdit();

  const pbName = document.getElementById("pb-name");
  const pbCategory = document.getElementById("pb-category");
  const pbAmount = document.getElementById("pb-amount");
  const root = document.getElementById("priority-form");

  const pbDue = document.getElementById("pb-due");

  pbName.value = bill.name;
  /* Re-offer the bill's own category even if it has since been removed from
     the list, marked "(removed)". Without this the select would fall back to
     the empty prompt and an otherwise untouched save would silently
     recategorise the bill. */
  renderCategoryOptions(pbCategory, "priority", bill.category);
  pbAmount.value = amountFieldText(bill.amount);
  pbDue.value = isValidYmd(bill.due) ? bill.due : "";
  pbDue.classList.toggle("is-empty", !pbDue.value);

  editing = {
    item: bill, root,
    remove() { deletePriorityBill(bill); },
    clear() {
      pbName.value = "";
      renderCategoryOptions(pbCategory, "priority");
      pbAmount.value = "";
      pbDue.value = "";
      pbDue.classList.add("is-empty");
    },
    save() {
      const name = pbName.value.trim();
      const category = pbCategory.value;
      const amount = inputAmount(pbAmount);
      const due = pbDue.value;
      const fields = [
        { el: pbName, valid: !!name },
        { el: pbCategory, valid: !!category },
        { el: pbAmount, valid: isValidAmount(amount) }
      ];
      let bad = false;
      fields.forEach(f => {
        if (!f.valid) { f.el.classList.add("input-error"); bad = true; }
        else f.el.classList.remove("input-error");
      });
      if (bad) { notifyAmountProblem(pbAmount); return false; }

      const apply = () => {
        bill.name = name;
        bill.category = category;
        bill.amount = amount;
        setBillDue(bill, due);
        saveData();
        renderPriority();
        calculateRemaining();
        return true;
      };
      // Only a paid bill has taken money from the main balance.
      return confirmEditFromMain({
        grow: bill.paid ? moneyValue(amount - Number(bill.amount)) : 0,
        name, amount, apply
      });
    }
  };
  setFormEditing(root, true);
  pbName.focus();
}

/* The grey line under a bill's name: its category, and when it is due.
   Rebuilt from the bill itself (not cached text) so ticking a bill paid, or
   the day changing, always shows the right wording. */
function billMetaHtml(bill) {
  const info = bill.due ? dueInfo(bill.due, !!bill.paid) : null;
  return esc(bill.category) + (info
    ? ` · <span class="bill-due${info.overdue ? " is-overdue" : ""}">${esc(info.text)}</span>`
    : "");
}

/* Removes one bill, with the usual undo. Shared by the swipe, the keyboard
   and the Delete button shown while a bill is being edited. */
function deletePriorityBill(bill) {
  if (data.priorityLocked) return;
  // Resolve the position at delete time. Capturing an index earlier would go
  // stale after any earlier deletion and remove the wrong bill.
  const index = data.priority.indexOf(bill);
  if (index === -1) return;
  cancelEditIfEditing(bill);
  data.priority.splice(index, 1);
  if (!saveData()) {
    data.priority.splice(index, 0, bill);
    renderPriority();
    calculateRemaining();
    return;
  }

  renderPriority();
  calculateRemaining();

  // Saved already; undo puts back this one bill and nothing else.
  showUndo(`"${bill.name}" deleted`, () => {
    if (data.priority.includes(bill)) return true;
    data.priority.splice(Math.min(index, data.priority.length), 0, bill);
    saveData();
    renderPriority();
    calculateRemaining();
    return true;
  });
}

/* A way to delete and edit a row without a touchscreen: focus it with Tab,
   then Enter to edit or Delete to remove (after a confirmation, since there
   is no swipe to make the intent obvious). */
function makeKeyboardDeletable(row, onDelete, onEdit) {
  row.tabIndex = 0;
  row.addEventListener("keydown", (e) => {
    if (e.target !== row) return;
    if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      appConfirm("This entry will be removed. You can undo it for a few seconds afterwards.",
        { title: "Delete entry?", confirmLabel: "Delete" })
        .then(ok => { if (ok) onDelete(); });
    } else if ((e.key === "Enter" || e.key === " ") && onEdit) {
      e.preventDefault();
      onEdit();
    }
  });
}

function buildPriorityItem(bill) {
  /* The wrapper is the list's real child, so it carries the list-item role
     (#priority-list is a <ul>). The <li> inside is only the sliding layer of
     the swipe, so it gives up its own list-item role - otherwise it would be
     a list item outside any list. Kept as an <li> because the styling and
     the date refresh find bill rows by that tag. */
  const wrapper = document.createElement("div");
  wrapper.className = "swipe-wrapper";
  wrapper.setAttribute("role", "listitem");

  /* Purely visual - the swipe uncovers it. Screen readers delete with the
     Delete key on the focused row instead, so "Delete" is not read out as
     part of every bill. */
  const deleteLayer = document.createElement("div");
  deleteLayer.className = "swipe-delete-bg";
  deleteLayer.setAttribute("aria-hidden", "true");
  deleteLayer.textContent = "Delete";

  const li = document.createElement("li");
  li.setAttribute("role", "none");
  li.classList.toggle("is-paid", !!bill.paid);
  /* Only the round tick marks a bill paid - its label is just the 44px area
     around the circle. Tapping the name or the amount opens the bill for
     editing. The label used to wrap the name too, so one tap on the name both
     paid the bill and opened it. */
  li.innerHTML = `
    <div class="bill-row">
      <label class="bill-tick">
        <input type="checkbox" class="bill-check" ${bill.paid ? "checked" : ""} aria-label="Mark ${esc(bill.name)} as paid" />
      </label>
      <span class="bill-text">
        <span class="bill-name">${esc(bill.name)}</span>
        <span class="bill-meta">${billMetaHtml(bill)}</span>
      </span>
    </div>
    <strong class="bill-amount">${esc(cur())} ${fmt(bill.amount)}</strong>
  `;
  li._bill = bill;

  /* Tapping the row opens it for editing. The checkbox and its label own their
     own clicks - makeRowEditable ignores anything originating in a control -
     so ticking a bill never opens the form. */
  makeRowEditable(li, bill, () => editPriorityBill(bill));

  const checkbox = li.querySelector("input");
  checkbox.addEventListener("change", (e) => {
    const commit = () => {
      bill.paid = e.target.checked;
      // When it was paid, which is when it belongs in the activity lists -
      // `date` is when the bill was added. `paidDay` is the calendar day it
      // was paid on, kept like an entry's `day` (see entryDay).
      if (bill.paid) {
        bill.paidAt = new Date().toISOString();
        const paidDay = isoDay(bill.paidAt);
        if (paidDay) bill.paidDay = paidDay; else delete bill.paidDay;
      } else { delete bill.paidAt; delete bill.paidDay; }
      li.classList.toggle("is-paid", bill.paid);
      // A bill that is now paid is no longer overdue.
      li.querySelector(".bill-meta").innerHTML = billMetaHtml(bill);
      saveData();
      calculateRemaining();
    };

    // Paying a bill takes money out of the main balance, so it can overspend
    // just like a Second choice take
    if (e.target.checked) {
      const available = getMainRemaining();
      if (!hasEnough(available, bill.amount)) {
        askOverspend({
          amount: Number(bill.amount),
          available,
          label: `Paying "${bill.name}"`,
          transferName: bill.name,
          proceed: commit,
          onCancel: () => { checkbox.checked = false; }
        });
        return;
      }
    }
    commit();
  });

  if (!data.priorityLocked) {
    attachSwipeToDelete(wrapper, li, () => deletePriorityBill(bill));
    makeKeyboardDeletable(li, () => deletePriorityBill(bill), () => editPriorityBill(bill));
  }

  wrapper.appendChild(deleteLayer);
  wrapper.appendChild(li);
  return wrapper;
}

// Shared swipe-left-to-delete gesture. Calls onDelete once the row is dragged
// far enough; the caller is responsible for the data change and the undo.
function attachSwipeToDelete(wrapper, el, onDelete) {
  let startX = 0;
  let startY = 0;
  let currentX = 0;
  let swiping = false;
  let decided = false;

  /* Transition is cleared for the duration of the drag so the row tracks the
     finger exactly; it is put back on touchend to animate the release. */
  el.addEventListener("touchstart", (e) => {
    startX = e.touches[0].clientX;
    startY = e.touches[0].clientY;
    currentX = 0;
    swiping = true;
    decided = false;
    el.style.transition = "none";
  }, { passive: true });

  el.addEventListener("touchmove", (e) => {
    if (!swiping) return;
    const dx = e.touches[0].clientX - startX;
    const dy = e.touches[0].clientY - startY;

    /* Direction lock, resolved once per gesture on the first 8px of movement.
       Without it, any attempt to scroll the page while a finger happens to
       start on a row drags the row sideways instead.

       Mostly vertical: give up on the swipe entirely and let the page scroll.
       Mostly horizontal: commit to swiping and stop re-testing, so a curved
       drag does not flip modes halfway through.

       All three listeners are passive, so this cannot call preventDefault -
       abandoning the gesture is the only way to hand scrolling back to the
       browser, which is exactly what clearing `swiping` does. */
    if (!decided) {
      if (Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 8) { swiping = false; return; }
      if (Math.abs(dx) > 8) decided = true;
    }

    currentX = dx;
    /* Left only - this is delete, and there is nothing behind the right edge.
       The -120px clamp gives the drag a rubber-band end stop. */
    if (currentX < 0) {
      el.style.transform = `translateX(${Math.max(currentX, -120)}px)`;
    }
  }, { passive: true });

  el.addEventListener("touchend", () => {
    if (!swiping) return;
    swiping = false;
    el.style.transition = "transform 200ms cubic-bezier(0.2, 0.8, 0.2, 1)";

    /* Past the 80px threshold the swipe counts. The row slides out and its
       wrapper collapses its own height at the same time, so the list closes
       the gap rather than leaving a hole.

       onDelete only stages the removal - it shows the undo toast, and the
       change is committed to storage when that toast expires. */
    if (currentX < -80) {
      el.style.transform = "translateX(-100%)";
      el.style.opacity = "0";
      wrapper.style.transition = "max-height 200ms cubic-bezier(0.2, 0.8, 0.2, 1), opacity 120ms ease";
      wrapper.style.maxHeight = "0";
      wrapper.style.overflow = "hidden";
      onDelete();
    } else {
      /* Not far enough - spring back. */
      el.style.transform = "translateX(0)";
    }
  }, { passive: true });
}

// "2 of 3 paid · RM 200.00 left" under the Bills heading.
function updateBillsProgress() {
  const line = document.getElementById("bills-progress");
  if (!line) return;
  const bills = data.priority || [];
  line.classList.toggle("hidden", bills.length === 0);
  const bar = document.getElementById("bills-progress-bar");
  if (bar) {
    bar.classList.toggle("hidden", bills.length === 0);
    bar.firstElementChild.style.width = `${bills.length ? (bills.filter(b => b.paid).length / bills.length) * 100 : 0}%`;
  }
  if (!bills.length) return;
  const paid = bills.filter(b => b.paid).length;
  const left = moneyValue(unpaidPriorityOf(data));
  line.textContent = paid === bills.length
    ? `All ${bills.length} paid`
    : `${paid} of ${bills.length} paid · ${cur()} ${fmt(left)} left`;
}

// Renders the priority bills list
function renderPriority() {
  priorityList.innerHTML = "";

  if (data.priority.length === 0) {
    priorityList.innerHTML = '<li class="empty-state-rich"><strong>No bills yet</strong><p>Add rent, subscriptions, or anything you need to pay this cycle.</p></li>';
    return;
  }

  data.priority.forEach(bill => {
    const wrapper = buildPriorityItem(bill);
    priorityList.appendChild(wrapper);
  });
}

// Updates the priority lock UI
/* Reflects the lock in both directions.
 *
 * This only ever hid the form before, never restored it, because the lock had
 * no way out short of the hidden full reset. Now that unlocking exists it has
 * to be symmetric - an else branch that never ran is exactly how a one-way
 * door gets built by accident. */
function updatePriorityLockUI() {
  const form = document.getElementById("priority-form");
  const lockBadge = document.getElementById("priority-lock-badge");
  const lockNote = document.getElementById("bills-lock-note");
  if (data.priorityLocked) {
    if (form) form.style.display = "none";
    if (lockBadge) lockBadge.classList.remove("hidden");
    if (lockNote) lockNote.classList.remove("hidden");
  } else {
    if (form) form.style.display = "";
    if (lockBadge) lockBadge.classList.add("hidden");
    if (lockNote) lockNote.classList.add("hidden");
  }
}

/* Which direction the shared confirm modal was opened in. */
let priorityLockIntent = "lock";

const priorityModalTitle = document.getElementById("priority-modal-title");
const priorityModalText = document.getElementById("priority-modal-text");
const priorityLockBadge = document.getElementById("priority-lock-badge");

function openPriorityModal(intent) {
  priorityLockIntent = intent;
  if (intent === "unlock") {
    priorityModalTitle.textContent = "Unlock bills?";
    priorityModalText.textContent =
      "You'll be able to add, edit and delete bills again. Nothing already recorded changes, and you can lock the list again afterwards.";
    confirmPriorityBtn.textContent = "Yes, Unlock";
  } else {
    priorityModalTitle.textContent = "Finish bill setup?";
    priorityModalText.textContent =
      "Are you sure? Once saved, the list is locked so it cannot be changed by accident.";
    confirmPriorityBtn.textContent = "Finish setup";
  }
  revealSurface(priorityModal);
}

savePriorityBtn.addEventListener("click", () => {
  if (data.priority.length === 0) return;
  openPriorityModal("lock");
});

if (priorityLockBadge) {
  priorityLockBadge.addEventListener("click", () => openPriorityModal("unlock"));
}

cancelPriorityBtn.addEventListener("click", () => {
  concealSurface(priorityModal);
});

confirmPriorityBtn.addEventListener("click", () => {
  data.priorityLocked = priorityLockIntent !== "unlock";
  saveData();
  concealSurface(priorityModal);
  renderPriority();
  updatePriorityLockUI();
  // "Copy Last Priority" is only offered on an empty, unlocked list.
  updateCopyLastBtn();
});

addPriorityBtn.addEventListener("click", () => {
  if (data.priorityLocked) return;

  // While editing, the primary button saves rather than adding a second bill.
  if (editing && editing.root === document.getElementById("priority-form")) {
    if (editing.save()) cancelEdit();
    return;
  }

  const pbName = document.getElementById("pb-name");
  const pbCategory = document.getElementById("pb-category");
  const pbAmount = document.getElementById("pb-amount");
  const pbDue = document.getElementById("pb-due");

  const name = pbName.value.trim();
  const category = pbCategory.value;
  const amount = inputAmount(pbAmount);

  const fields = [
    { el: pbName, valid: !!name },
    { el: pbCategory, valid: !!category },
    { el: pbAmount, valid: isValidAmount(amount) },
  ];

  let hasError = false;
  fields.forEach(f => {
    if (!f.valid) { f.el.classList.add("input-error"); hasError = true; }
    else f.el.classList.remove("input-error");
  });
  if (hasError) { notifyAmountProblem(pbAmount); return; }

  const newBill = { name, category, amount, paid: false, ...entryStamp(new Date().toISOString()) };
  setBillDue(newBill, pbDue.value);
  data.priority.push(newBill);
  if (!saveData()) { data.priority.pop(); return; }

  pbName.value = "";
  pbCategory.selectedIndex = 0;
  syncCategoryChips(pbCategory);
  pbAmount.value = "";
  pbDue.value = "";
  pbDue.classList.add("is-empty");
  fields.forEach(f => f.el.classList.remove("input-error"));

  const emptyItem = priorityList.querySelector(".empty-state, .empty-state-rich");
  if (emptyItem) emptyItem.remove();
  const wrapper = buildPriorityItem(data.priority[data.priority.length - 1]);
  wrapper.classList.add("item-enter");
  priorityList.appendChild(wrapper);
  requestAnimationFrame(() => wrapper.classList.add("item-enter-active"));
  celebrateForm(document.getElementById("priority-form"));
  calculateRemaining();
});

/* =========================
   COPY LAST PRIORITY
========================= */

const copyLastBtn = document.getElementById("copy-last-priority");
let backupPriority = load(BACKUP_PRIORITY_KEY, null);

// Shows or hides the "Copy Last Priority" button
function updateCopyLastBtn() {
  if (settings.cycleEnabled !== false && backupPriority && backupPriority.length > 0 && data.priority.length === 0 && !data.priorityLocked) {
    copyLastBtn.classList.remove("hidden");
  } else {
    copyLastBtn.classList.add("hidden");
  }
}

copyLastBtn.addEventListener("click", () => {
  data.priority = backupPriority.map(b => {
    const bill = {
      name: b.name,
      category: b.category,
      amount: b.amount,
      paid: false,
      ...entryStamp(new Date().toISOString())
    };
    // The due DAY carries over, landing on its date in this cycle.
    return Object.assign(bill, carriedDueFields(b, data.cycleStart));
  });
  saveData();
  copyLastBtn.classList.add("hidden");
  renderPriority();
  calculateRemaining();
});

updateCopyLastBtn();
