/* MoNy application, source file 10 of 10: Walkthrough, dialogs, reset, pull to refresh and live cycle rollover.

   Not a script of its own. app.js fetches all ten files in order and runs them
   as ONE script, exactly as the single file they were cut from ran, so a
   function declared in any file can be called from any other, whichever comes
   first. The order is still the order things happen in at start-up: a file
   may use any CONSTANT or VARIABLE only from earlier files. */

/* =========================
   FIRST-RUN WALKTHROUGH
========================= */

const ONBOARDING_VERSION = 1;
const onboardingWelcome = document.getElementById("onboarding-welcome");
const onboardingStart = document.getElementById("onboarding-start");
const onboardingSkip = document.getElementById("onboarding-skip");
const tutorialOverlay = document.getElementById("tutorial-overlay");
const tutorialCard = document.getElementById("tutorial-card");
const tutorialProgress = document.getElementById("tutorial-progress");
const tutorialTitle = document.getElementById("tutorial-title");
const tutorialDescription = document.getElementById("tutorial-description");
const tutorialBack = document.getElementById("tutorial-back");
const tutorialNext = document.getElementById("tutorial-next");
const tutorialSkip = document.getElementById("tutorial-skip");
const tutorialExit = document.getElementById("tutorial-exit");
const tutorialContinue = document.getElementById("tutorial-continue");
const tutorialConfirmExit = document.getElementById("tutorial-confirm-exit");
const replayTutorialBtn = document.getElementById("replay-tutorial-btn");

const TUTORIAL_STEPS = [
  {
    title: "Your income",
    description: "Start each cycle by adding the money you have available.",
    tab: "home",
    target: () => elementIsShown(setupIncomeBtn) ? setupIncomeBtn : incomeCard
  },
  {
    title: "Available",
    description: "This is the money you can still use. Money reserved in wallets is kept separate.",
    tab: "home",
    target: () => document.querySelector(".available-card"),
    revealSummary: true
  },
  {
    title: "Bills",
    description: "Keep regular or required payments here so you know what still needs to be paid.",
    tab: "bills",
    target: () => elementIsShown(document.getElementById("priority-form"))
      ? document.getElementById("priority-form")
      : document.getElementById("priority-list")
  },
  {
    title: "Spending",
    description: "Use Expense when you spend money and Money In when money comes back in.",
    tab: "spending",
    target: () => document.getElementById("second-choice-form")
  },
  {
    title: "Wallets",
    description: "Wallets reserve money for specific purposes. Moving money into a wallet is not spending.",
    tab: "wallets",
    target: () => document.querySelector("#wallets-container .wallet-section") ||
      document.getElementById("wallets-empty-add") ||
      document.querySelector(".tab-btn[data-tab='wallets']")
  },
  {
    title: "Backup & recovery",
    description: "MoNy automatically keeps a recovery copy in this browser. Exporting is optional and creates a separate file you can keep elsewhere.",
    settings: true,
    target: () => document.getElementById("export-data-btn")
  }
];

let tutorialSession = null;
let tutorialTarget = null;
let tutorialSummaryWasHidden = false;
const inertBeforeTutorial = new Map();

function readOnboardingState() {
  const raw = localStorage.getItem(ONBOARDING_KEY);
  if (!raw) return null;
  try {
    const state = JSON.parse(raw);
    if (!state || state.version !== ONBOARDING_VERSION ||
        !["in_progress", "completed", "skipped"].includes(state.status)) return null;
    if (state.status === "in_progress") {
      const step = Number.isInteger(state.step) && state.step >= 1 && state.step <= TUTORIAL_STEPS.length
        ? state.step : 1;
      return { version: ONBOARDING_VERSION, status: "in_progress", step };
    }
    return { version: ONBOARDING_VERSION, status: state.status };
  } catch (_) {
    return null;
  }
}

function writeOnboardingState(status, step) {
  const state = { version: ONBOARDING_VERSION, status };
  if (status === "in_progress") state.step = step;
  const changes = { [ONBOARDING_KEY]: state };
  if (status === "completed" || status === "skipped") changes[ONBOARDING_TRIGGER_KEY] = undefined;
  const result = commitStateChanges(changes);
  if (!result.ok) console.error("Onboarding progress could not be saved", result.message);
  return result.ok;
}

function elementIsShown(element) {
  if (!element || element.classList.contains("hidden") || element.closest(".hidden, [hidden]")) return false;

  let current = element;
  while (current && current !== document.documentElement) {
    const style = window.getComputedStyle?.(current);
    if (style && (style.display === "none" || style.visibility === "hidden")) return false;
    current = current.parentElement;
  }

  return true;
}

function setTutorialInert(on) {
  const allowed = new Set([onboardingWelcome, tutorialOverlay, tutorialExit]);
  Array.from(document.body.children).forEach(child => {
    if (allowed.has(child)) return;
    if (on) {
      if (!inertBeforeTutorial.has(child)) {
        inertBeforeTutorial.set(child, {
          inert: child.inert,
          ariaHidden: child.getAttribute("aria-hidden")
        });
      }
      child.inert = true;
      child.setAttribute("aria-hidden", "true");
    } else if (inertBeforeTutorial.has(child)) {
      const previous = inertBeforeTutorial.get(child);
      child.inert = previous.inert;
      if (previous.ariaHidden === null) child.removeAttribute("aria-hidden");
      else child.setAttribute("aria-hidden", previous.ariaHidden);
    }
  });
  if (!on) inertBeforeTutorial.clear();
  document.body.classList.toggle("tutorial-active", on);
}

function hideSettingsForTutorial() {
  settingsPanel.classList.add("hidden");
  settingsPanel.classList.remove("is-closing");
  settingsPanel.setAttribute("aria-hidden", "true");
}

function showSettingsForTutorial() {
  settingsPanel.style.setProperty("--modal-layer", "19998");
  settingsPanel.classList.remove("hidden", "is-closing");
  // The real Settings surface is a visual target only while the tutorial's
  // dialog owns focus and narration.
  settingsPanel.setAttribute("aria-hidden", "true");
  const exportButton = document.getElementById("export-data-btn");
  exportButton?.scrollIntoView?.({ block: "center", behavior: prefersReducedMotion() ? "auto" : "smooth" });
}

function clearTutorialPresentation() {
  tutorialTarget = null;
  if (tutorialSummaryWasHidden) {
    homeSummary.classList.add("hidden");
    tutorialSummaryWasHidden = false;
  }
}

function placeTutorial() {
  if (!tutorialSession || !tutorialTarget || tutorialOverlay.classList.contains("hidden")) return;
  const rect = tutorialTarget.getBoundingClientRect();
  const pad = 7;
  const left = Math.max(8, rect.left - pad);
  const top = Math.max(8, rect.top - pad);
  const width = Math.max(44, Math.min(window.innerWidth - left - 8, rect.width + pad * 2));
  const height = Math.max(44, Math.min(window.innerHeight - top - 8, rect.height + pad * 2));
  tutorialOverlay.style.setProperty("--spotlight-left", `${Math.round(left)}px`);
  tutorialOverlay.style.setProperty("--spotlight-top", `${Math.round(top)}px`);
  tutorialOverlay.style.setProperty("--spotlight-width", `${Math.round(width)}px`);
  tutorialOverlay.style.setProperty("--spotlight-height", `${Math.round(height)}px`);

  if (window.innerWidth > 680 && window.innerHeight > 650) {
    const cardWidth = Math.min(360, window.innerWidth - 32);
    const cardHeight = tutorialCard.offsetHeight || 260;
    let cardLeft = rect.right + 18;
    if (cardLeft + cardWidth > window.innerWidth - 16) cardLeft = rect.left - cardWidth - 18;
    cardLeft = Math.max(16, Math.min(cardLeft, window.innerWidth - cardWidth - 16));
    let cardTop = rect.top;
    if (cardTop + cardHeight > window.innerHeight - 16) cardTop = window.innerHeight - cardHeight - 16;
    tutorialOverlay.style.setProperty("--tutorial-left", `${Math.round(cardLeft)}px`);
    tutorialOverlay.style.setProperty("--tutorial-top", `${Math.round(Math.max(16, cardTop))}px`);
  }
}

function navigateTutorialStep(stepNumber) {
  clearTutorialPresentation();
  const step = TUTORIAL_STEPS[stepNumber - 1];
  if (step.settings) {
    if (!historyView.classList.contains("hidden")) closeHistory(false);
    showSettingsForTutorial();
  } else {
    hideSettingsForTutorial();
    if (!historyView.classList.contains("hidden")) closeHistory(false);
    showTab(step.tab, false, false);
    if (step.revealSummary && homeSummary.classList.contains("hidden")) {
      tutorialSummaryWasHidden = true;
      homeSummary.classList.remove("hidden");
    }
  }

  tutorialProgress.textContent = `${stepNumber} of ${TUTORIAL_STEPS.length}`;
  tutorialTitle.textContent = step.title;
  tutorialDescription.textContent = settings.cycleEnabled === false && stepNumber === 1
    ? "Add the money you have available, then keep tracking without a monthly reset."
    : step.description;
  tutorialBack.disabled = stepNumber === 1;
  tutorialNext.textContent = stepNumber === TUTORIAL_STEPS.length ? "Start using MoNy" : "Next";
  tutorialTarget = step.target();
  tutorialTarget?.scrollIntoView?.({ block: "center", behavior: prefersReducedMotion() ? "auto" : "smooth" });
  requestAnimationFrame(() => {
    placeTutorial();
    tutorialNext.focus();
    if (!prefersReducedMotion()) setTimeout(placeTutorial, 220);
  });
}

function showTutorialStep(stepNumber) {
  if (!tutorialSession) return;
  const safeStep = Number.isInteger(stepNumber) && stepNumber >= 1 && stepNumber <= TUTORIAL_STEPS.length
    ? stepNumber : 1;
  tutorialSession.step = safeStep;
  if (!tutorialSession.manual) writeOnboardingState("in_progress", safeStep);
  navigateTutorialStep(safeStep);
}

function beginTutorial({ manual = false, step = 1 } = {}) {
  if (tutorialSession) return;
  const returnFocus = document.activeElement;
  tutorialSession = {
    manual,
    step,
    originalTab: settings.activeTab || "home",
    settingsWasOpen: !settingsPanel.classList.contains("hidden"),
    scrollY: window.scrollY,
    returnFocus
  };
  concealSurface(onboardingWelcome, true);
  hideSettingsForTutorial();
  setTutorialInert(true);
  revealSurface(tutorialOverlay);
  tutorialOverlay.style.setProperty("--modal-layer", "20000");
  showTutorialStep(step);
}

function finishTutorial(status) {
  if (!tutorialSession) return;
  const session = tutorialSession;
  if (!session.manual) writeOnboardingState(status);
  tutorialSession = null;
  clearTutorialPresentation();
  concealSurface(tutorialExit, true);
  concealSurface(tutorialOverlay, true);
  setTutorialInert(false);

  if (session.manual) {
    showTab(session.originalTab, false, false);
    if (session.settingsWasOpen) {
      settingsPanel.style.removeProperty("--modal-layer");
      settingsPanel.classList.remove("hidden", "is-closing");
      settingsPanel.setAttribute("aria-hidden", "false");
    } else hideSettingsForTutorial();
    window.scrollTo(0, session.scrollY);
  } else {
    hideSettingsForTutorial();
    showTab("home", false, true);
    window.scrollTo(0, 0);
  }
  requestAnimationFrame(() => {
    const focus = session.manual && session.returnFocus?.isConnected ? session.returnFocus :
      document.querySelector(".tab-btn[data-tab='home']");
    focus?.focus();
  });
}

function showWelcomeOffer() {
  setTutorialInert(true);
  revealSurface(onboardingWelcome);
}

onboardingStart.addEventListener("click", () => beginTutorial({ step: 1 }));
onboardingSkip.addEventListener("click", () => {
  writeOnboardingState("skipped");
  concealSurface(onboardingWelcome, true);
  setTutorialInert(false);
  document.querySelector(".tab-btn[data-tab='home']")?.focus();
});
tutorialBack.addEventListener("click", () => showTutorialStep(tutorialSession.step - 1));
tutorialNext.addEventListener("click", () => {
  if (tutorialSession.step === TUTORIAL_STEPS.length) finishTutorial("completed");
  else showTutorialStep(tutorialSession.step + 1);
});
tutorialSkip.addEventListener("click", () => finishTutorial("skipped"));
tutorialContinue.addEventListener("click", () => {
  concealSurface(tutorialExit, true);
  tutorialNext.focus();
});
tutorialConfirmExit.addEventListener("click", () => finishTutorial("skipped"));
replayTutorialBtn.addEventListener("click", () => beginTutorial({ manual: true, step: 1 }));

function initializeOnboarding() {
  const state = readOnboardingState();
  const resetRequested = localStorage.getItem(ONBOARDING_TRIGGER_KEY) !== null;
  if (state?.status === "in_progress") {
    beginTutorial({ step: state.step });
  } else if (resetRequested || (!state && !hadMoNyStorageAtBoot)) {
    showWelcomeOffer();
  } else if (!state) {
    // Existing installations are opted out silently; no financial key moves.
    writeOnboardingState("completed");
  }
}

window.addEventListener("resize", placeTutorial, { passive: true });
window.addEventListener("scroll", placeTutorial, { passive: true });
settingsPanel.querySelector(".settings-panel-card")?.addEventListener("scroll", placeTutorial, { passive: true });
requestAnimationFrame(initializeOnboarding);

/* =========================
   KEYBOARD + DIALOG ACCESS
========================= */

const dialogFocusable = [
  "button:not([disabled])", "input:not([disabled])", "select:not([disabled])",
  "textarea:not([disabled])", "[href]", "[tabindex]:not([tabindex='-1'])"
].join(",");

document.querySelectorAll(".modal").forEach((modal) => {
  modal.setAttribute("aria-hidden", modal.classList.contains("hidden") ? "true" : "false");
  const card = modal.querySelector(".modal-card");
  if (card) {
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-modal", "true");
    card.setAttribute("tabindex", "-1");
  }
});

function topVisibleModal() {
  return Array.from(document.querySelectorAll(".modal:not(.hidden):not(.is-closing)"))
    .sort((a, b) => (Number(b.style.getPropertyValue("--modal-layer")) || 9999) -
      (Number(a.style.getPropertyValue("--modal-layer")) || 9999))[0] || null;
}

/* Closes a modal the way its own Cancel/Done button would, so any cleanup
   that button does (restoring a checkbox, clearing a pending action) runs
   too. Shared by Escape and the swipe-down gesture. */
function dismissModal(modal) {
  const close = modal.querySelector(
    "[id^='cancel-'], #activity-close, #close-category-panel, #close-recurring, #whats-new-skip"
  );
  if (close) close.click();
  else concealSurface(modal);
}

/* On a phone every dialog is presented as a bottom sheet (see style.css), so
   it can be swiped down to close like a native one. Not the walkthrough, the
   first-run question, or the tab-lock blocker - those need an explicit answer. */
const phoneSheetQuery = window.matchMedia ? window.matchMedia("(max-width: 600px)") : null;
document.querySelectorAll(".modal > .modal-card").forEach(card => {
  const modal = card.parentElement;
  // The What's new card floats rather than rising as a sheet, so it is not swiped away either.
  if ([tutorialOverlay, tutorialExit, onboardingWelcome, document.getElementById("session-blocker"), document.getElementById("whats-new")].includes(modal)) return;
  attachSwipeDismiss(card,
    () => !!phoneSheetQuery?.matches && topVisibleModal() === modal,
    () => {
      if (modal === settingsPanel) document.getElementById("close-settings").click();
      else dismissModal(modal);
    });
});

document.addEventListener("keydown", (event) => {
  const modal = topVisibleModal();

  if (event.key === "Escape") {
    if (modal === onboardingWelcome) {
      event.preventDefault();
      onboardingSkip.click();
      return;
    }
    if (modal === tutorialExit) {
      event.preventDefault();
      tutorialContinue.click();
      return;
    }
    if (modal === tutorialOverlay && tutorialSession) {
      event.preventDefault();
      revealSurface(tutorialExit);
      return;
    }
    if (modal) {
      event.preventDefault();
      dismissModal(modal);
      return;
    }
    if (!settingsPanel.classList.contains("hidden")) {
      event.preventDefault();
      concealSurface(settingsPanel);
      settingsToggle.focus();
    }
    return;
  }

  if (event.key !== "Tab" || !modal) return;
  const focusable = Array.from(modal.querySelectorAll(dialogFocusable)).filter((el) => {
    return !el.closest(".hidden") && el.getAttribute("aria-hidden") !== "true";
  });
  if (!focusable.length) {
    event.preventDefault();
    modal.querySelector(".modal-card")?.focus();
    return;
  }
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
});

/* =========================
   DELETE ALL HISTORY
========================= */

const archiveModal = document.getElementById("archive-modal");
const archiveModalText = document.getElementById("archive-modal-text");
const confirmArchiveDeleteBtn = document.getElementById("confirm-archive-delete");
const cancelArchiveDeleteBtn = document.getElementById("cancel-archive-delete");

deleteArchiveBtn.addEventListener("click", () => {
  const n = Object.keys(archive).length;
  const customCount = endlessArchive.filter(entry => entry && entry.kind === "period").length;
  const endlessCount = endlessArchive.length - customCount;
  const size = fmtBytes(bytesOfKey(ARCHIVE_KEY) + bytesOfKey(ENDLESS_ARCHIVE_KEY));
  const customText = customCount ? `, ${customCount === 1 ? "1 custom period" : `${customCount} custom periods`}` : "";
  archiveModalText.textContent =
    `This will erase ${n === 1 ? "1 archived month" : `${n} archived months`}${customText} and ${endlessCount === 1 ? "1 endless period" : `${endlessCount} endless periods`} (${size}). This action cannot be undone.`;
  revealSurface(archiveModal);
});

cancelArchiveDeleteBtn.addEventListener("click", () => {
  concealSurface(archiveModal);
});

confirmArchiveDeleteBtn.addEventListener("click", () => {
  const result = commitStoredChanges({ [ARCHIVE_KEY]: {}, [ENDLESS_ARCHIVE_KEY]: [] }, "history deletion");
  if (!result.ok) { appAlert(result.message); return; }
  archive = {};
  endlessArchive = [];
  // "Cannot be undone" has to hold: no earlier undo may bring a month back.
  clearUndoStack();
  saveSnapshot();
  concealSurface(archiveModal);
  renderHistory();
  if (rolloverBlocked) checkCycleRollover();
});

/* =========================
   RESET CURRENT MONTH
========================= */

/* Resets data in place to avoid stale object references.

   EVERY field of the month has to be cleared here. Anything left behind
   survives the reset and reappears, which is exactly what happened when
   carryOver was added and this function was not updated: the month emptied
   but mainRemaining stayed at 0 + carryOver, so the balance came straight
   back and reset looked broken.

   carryOver is set to 0 rather than deleted on purpose. The back-fill
   migration treats an ABSENT carryOver as "not yet done" and would helpfully
   restore last month's balance on the next load - undoing the reset. Writing
   a real 0 marks the month as handled and makes the reset stick. */
function resetData(target = data) {
  target.month = currentMonthKey;
  target.income = null;
  target.carryOver = 0;
  target.signedCarry = false;
  target.carryIn = { main: 0, wallets: {} };
  target.priority = [];
  target.priorityLocked = false;
  target.walletData = {};
  target.secondChoice = [];
  /* Savings goals keep what they hold: that money was really set aside, and
     their balances live in settings. Only this month's record of moving it
     goes, or the cleared month would show it leaving an empty balance. */
  delete target.goalMoves;
}

const secretReset = document.getElementById("secret-reset");
const resetModal = document.getElementById("reset-modal");
const confirmResetBtn = document.getElementById("confirm-reset");
const cancelResetBtn = document.getElementById("cancel-reset");
const resetError = document.getElementById("reset-error");
let resetLaunchSource = null;

function openResetMonth(source = "settings") {
  resetLaunchSource = source;
  setDataControlError(resetError);
  confirmResetBtn.textContent = settings.cycleEnabled === false ? "Reset tracking" : "Reset month";
  document.getElementById("reset-modal-text").textContent = settings.cycleEnabled === false
    ? "Clear all income, bills, spending, and wallet balances in the current endless ledger? Archived records and settings stay. A recovery copy is saved first."
    : customPeriodActive()
      ? "Clear income, bills, spending, and wallet balances for this period? Your settings, History, and period dates stay. A recovery copy is saved first."
      : `Clear income, bills, spending, and wallet balances for ${monthLabel(data.month)}? Your settings, archived months, and cycle dates stay. A recovery copy is saved first.`;
  if ((settings.goals || []).length) document.getElementById("reset-modal-text").textContent += " Savings goals keep what they hold.";
  revealSurface(resetModal);
}
/* Mobile Safari does not reliably emit dblclick for a heading. Detect two
   ordinary taps instead; the first remains a no-op and the second opens the
   same confirmation as desktop double-clicking. */
const SECRET_RESET_TAP_WINDOW_MS = 450;
let lastSecretResetTap = null;
secretReset.addEventListener("click", () => {
  const tappedAt = performance.now();
  if (lastSecretResetTap !== null && tappedAt - lastSecretResetTap <= SECRET_RESET_TAP_WINDOW_MS) {
    lastSecretResetTap = null;
    openResetMonth("brand");
    return;
  }
  lastSecretResetTap = tappedAt;
});
document.getElementById("reset-month-btn").addEventListener("click", () => openResetMonth("settings"));

// Cancels the reset
cancelResetBtn.addEventListener("click", () => {
  resetLaunchSource = null;
  concealSurface(resetModal);
});

// Confirms the reset and wipes the month
confirmResetBtn.addEventListener("click", () => {
  const nextData = JSON.parse(JSON.stringify(data));
  resetData(nextData);
  const changes = { [STORAGE_KEY]: nextData };
  if (settings.cycleEnabled === false) changes[SETTINGS_KEY] = { ...settings, endlessStartedAt: todayString() };
  if (data.priority.length > 0) changes[BACKUP_PRIORITY_KEY] = data.priority;
  if (resetLaunchSource === "brand") {
    changes[ONBOARDING_KEY] = undefined;
    changes[ONBOARDING_TRIGGER_KEY] = { version: ONBOARDING_VERSION, reason: "brand_reset" };
  }
  const result = commitStoredChanges(changes, "reset");
  if (!result.ok) { setDataControlError(resetError, result.message); return; }
  haptic("heavy");
  Object.assign(data, nextData);
  location.reload();
});

/* =========================
   KEYBOARD-AWARE MODALS
========================= */

// Tracks the visible viewport so modals stay centred above an open keyboard
(function () {
  const vv = window.visualViewport;
  if (!vv) return;

  function syncViewport() {
    document.documentElement.style.setProperty("--vv-top", `${vv.offsetTop}px`);
    document.documentElement.style.setProperty("--vv-height", `${vv.height}px`);
  }

  vv.addEventListener("resize", syncViewport);
  vv.addEventListener("scroll", syncViewport);
  syncViewport();
})();

/* =========================
   PULL TO REFRESH
========================= */

(function () {
  const indicator = document.getElementById("pull-indicator");
  const pullText = document.getElementById("pull-text");
  const pullSpinner = document.getElementById("pull-spinner");
  let startY = 0;
  let pulling = false;
  const threshold = 80;

  const app = document.querySelector(".app");
  let dragging = false;
  let pullDistance = 0;

  document.addEventListener("touchstart", (e) => {
    const tag = e.target.tagName;
    if (tag === "INPUT" || tag === "SELECT" || tag === "BUTTON" || tag === "LABEL") return;
    if (document.querySelector(".modal:not(.hidden)")) return;
    if (!historyView.classList.contains("hidden")) return;
    if (window.scrollY === 0) {
      startY = e.touches[0].clientY;
      pulling = true;
      dragging = false;
      pullDistance = 0;
    }
  }, { passive: true });

  document.addEventListener("touchmove", (e) => {
    if (!pulling) return;
    if (window.scrollY > 0) { pulling = false; return; }
    const dy = e.touches[0].clientY - startY;
    if (dy < 0) { pulling = false; return; }
    if (dy > 10) {
      dragging = true;
      pullDistance = Math.min(dy, 120);
      const progress = Math.min(pullDistance / threshold, 1);
      app.style.transition = "none";
      app.style.transform = `translateY(${pullDistance}px)`;
      indicator.style.opacity = progress;
      indicator.style.setProperty("--pull-progress", progress);
      pullSpinner.classList.remove("hidden");
      pullSpinner.classList.add("is-pulling");
      pullText.textContent = pullDistance >= threshold ? "Release to refresh" : "Pull to refresh";
      if ((pullDistance >= threshold) !== !!indicator._pastLine) { indicator._pastLine = pullDistance >= threshold; haptic("light"); }
      e.preventDefault();
    }
  }, { passive: false });

  document.addEventListener("touchend", () => {
    indicator._pastLine = false;
    if (!pulling || !dragging) {
      pulling = false;
      return;
    }
    pulling = false;
    dragging = false;
    app.style.transition = "transform 220ms cubic-bezier(0.2, 0.8, 0.2, 1)";
    app.style.transform = "";

    if (pullDistance >= threshold) {
      pullText.textContent = "Refreshing...";
      pullSpinner.classList.remove("hidden");
      pullSpinner.classList.remove("is-pulling");
      indicator.style.opacity = "1";
      app.style.transform = "translateY(40px)";
      haptic("light");
      /* Refreshes in place instead of reloading the page: picks up a new
         cycle if one has started, redraws every figure, and asks for an app
         update. A reload threw away scroll position and flashed the loading
         screen for nothing the app cannot do itself. */
      setTimeout(() => {
        refreshInPlace();
        pullText.textContent = "Up to date";
        setTimeout(() => {
          app.style.transition = "transform 220ms cubic-bezier(0.2, 0.8, 0.2, 1)";
          app.style.transform = "";
          resetIndicator();
          pullText.textContent = "Pull to refresh";
        }, 420);
      }, 260);
      return;
    }

    resetIndicator();
  }, { passive: true });

  function resetIndicator() {
    pullDistance = 0;
    indicator.style.opacity = "0";
    indicator.style.setProperty("--pull-progress", "0");
    pullSpinner.classList.add("hidden");
    pullSpinner.classList.remove("is-pulling");
  }

  function refreshInPlace() {
    /* A new cycle re-renders everything itself. Otherwise nothing in memory
       has changed, so only the date-driven figures are redrawn - rebuilding
       the lists and forms would throw away anything half typed in them. */
    if (!checkCycleRollover()) {
      renderMonthLabel();
      calculateRemaining();
    }
    document.dispatchEvent(new CustomEvent("mony:check-update"));
  }
})();

/* =========================
   LIVE CYCLE ROLLOVER

   The rollover at the top of this file runs once, at load. That was enough
   when the app was a page you opened; it is not enough for an installed PWA,
   which stays resident in memory for days. Left open across the start of a
   new cycle, `data` still pointed at the finished month, so every entry added
   after midnight was written into a month the user considered closed - with
   no error and nothing on screen to suggest it.

   This re-checks the date whenever the app comes back to the foreground, and
   performs the identical rollover without a reload.
========================= */

// A one-line toast with no action attached. Reuses the undo toast's markup,
// hiding the button and the draining bar - neither means anything here,
// because a rollover is not something the user can undo.
function showNotice(message) {
  /* Anything still undoable belongs to the month that just closed, and the
     toast is about to be taken over by this notice. The deletions are already
     saved, so the offers are simply dropped. */
  clearUndoStack();

  undoText.textContent = message;
  undoBtn.classList.add("hidden");
  undoBar.style.transition = "none";
  undoBar.style.width = "0%";
  undoToast.classList.remove("hidden", "fading");
  playTransient(undoToast, "toast-pop", 300);

  /* Tracked, not fire-and-forget. This shares one toast element with the undo
     stack, so an untracked timer kept running after a later showUndo had
     taken the toast over - and then hid it mid-countdown, pulling the Undo
     button away from under the user. Storing it lets showTopUndo cancel it. */
  noticeTimeout = setTimeout(() => {
    noticeTimeout = null;
    undoToast.classList.add("fading");
    setTimeout(() => {
      // Only finish hiding if nothing else has claimed the toast since.
      if (noticeTimeout || undoTimeout) return;
      undoToast.classList.add("hidden");
      undoToast.classList.remove("fading");
      undoBtn.classList.remove("hidden");
    }, MOTION_FAST_MS);
  }, 4000);
}

/* Closes every open modal and drops the state behind it.
 *
 * Used by the rollover. The cancel callbacks are deliberately NOT run: they
 * exist to put the old screen back the way it was - re-tick a checkbox, mark
 * a field - and that screen is about to be rebuilt from a different month, so
 * running them would only touch nodes that are about to be discarded.
 *
 * Nothing here has been written yet. Every one of these prompts sits between
 * the user asking for something and the app doing it, so dismissing loses no
 * data; the user re-enters it against the new month, which is the only one it
 * could correctly belong to.
 */
function dismissOpenPrompts() {
  /* The app's own dialog is closed through its queue, so whatever was waiting
     on it is answered rather than left stuck in front of every later one. */
  dismissAppDialogs();
  document.querySelectorAll(".modal").forEach(m => {
    if ([onboardingWelcome, tutorialOverlay, tutorialExit, document.getElementById("app-dialog")].includes(m)) return;
    concealSurface(m, true);
  });
  overspendCancel = null;
  walletPendingDelete = null;
  categoryPendingDelete = null;
  pendingImport = null;
}

/* Rolls the app forward if the cycle has ended since it was last checked.
   Returns true when a rollover actually happened. */
function checkCycleRollover() {
  if (settings.cycleEnabled === false || checkingCycle || !storageIsCurrent() || !data || !data.cycleNext) return false;
  const today = todayString();
  if (today < data.cycleNext) return false;
  checkingCycle = true;
  try {

  /* Abandon any half-finished edit first. Its target belongs to the month
     being archived, and saving afterwards would write into an object that is
     no longer part of the live month.

     And any open prompt, for the same reason but worse: the overspend,
     transfer and "Where's this from?" modals hold a callback closed over
     amounts worked out against the month that is about to be archived.
     Tapping an option after the rollover would commit those figures into the
     NEW month, where they mean nothing. Dismissing is the only safe move -
     nothing has been written yet, so the user simply re-enters it.

     Not again on a retry of a rollover that is already stuck: tearing the
     screen down on every attempt is what closed Settings and the error dialog
     before the user could act on them. Nothing in that state can hold money
     for the old month - the guard freezes money entry - so it waits until a
     retry actually succeeds. */
  const wasBlocked = !!rolloverBlocked;
  const clearForNewCycle = () => {
    cancelEdit();
    dismissOpenPrompts();
    incomeInput.classList.add("hidden");
    incomeInput.value = "";
  };
  if (!wasBlocked) clearForNewCycle();

  const closedPeriod = customPeriodActive();
  const closedLabel = closedPeriod
    ? cycleLabel(data.cycleStart, addDaysYmd(data.cycleNext, -1))
    : monthLabel(data.month);
  if (!performRollover(today)) {
    // Said once; afterwards the Home card carries the message.
    if (rolloverBlocked && !wasBlocked) appAlert(rolloverBlocked.message, "Couldn't start the new cycle");
    renderRolloverBlocked();
    return false;
  }
  if (wasBlocked) clearForNewCycle();
  currentMonthKey = data.month;
  backupPriority = load(BACKUP_PRIORITY_KEY, null);

  // Everything on screen belongs to the month that just closed.
  renderMonthLabel();
  renderIncome();
  renderPriority();
  updatePriorityLockUI();
  updateCopyLastBtn();
  renderWallets();
  renderSecondChoice();
  calculateRemaining();

  // The history view, if it happens to be open, has gained a month.
  if (!historyView.classList.contains("hidden")) renderHistory();

  // Rollover may rebuild a wallet target while a read-only walkthrough is
  // visible. Re-resolve that real element without changing tutorial status.
  if (tutorialSession) navigateTutorialStep(tutorialSession.step);

  renderCycleModeUI();
  haptic("success");
  if (!closedPeriod) showNotice(`${closedLabel} closed - new month started`);
  else showNotice(`${closedLabel} saved to History - ${settings.cycleEnabled === false ? "endless tracking started"
    : !customPeriodActive() ? "new month started" : data.cycleNext ? "new period started" : "choose your next dates"}`);
  return true;
  } finally { checkingCycle = false; }
}

/* Foreground transitions only. There is deliberately no timer: a phone
   suspends timers in a backgrounded app anyway, so the moment that actually
   matters is the user coming back to it. `pageshow` covers a restore from
   the back-forward cache, which fires no visibilitychange. */
/* An app left open past midnight (a tablet on a desk) used to keep yesterday's
   "Due today", "Overdue" and "Today" wording until it was next focused. This
   refreshes the date-driven text at the turn of each day. It does not close
   the cycle by itself - that still waits for the next tap, so nothing a person
   is in the middle of typing is thrown away at 00:00. */
function scheduleMidnightRefresh() {
  clearTimeout(scheduleMidnightRefresh.timer);
  const next = new Date();
  next.setHours(24, 0, 5, 0);
  const wait = Math.max(1000, Math.min(next.getTime() - Date.now(), 2147483000));
  scheduleMidnightRefresh.timer = setTimeout(() => {
    refreshDateDriven();
    renderRecentActivity();
    scheduleMidnightRefresh();
  }, wait);
}
scheduleMidnightRefresh();

/* A custom period's later months get their recurring entries when each month
   begins. Checked whenever the app comes back, like the rollover. */
function checkRecurringSlots() {
  if (!customPeriodActive() || !storageIsCurrent() || !data || rolloverBlocked) return false;
  const next = JSON.parse(JSON.stringify(data));
  const applied = applyDueRecurringSlots(next, todayString());
  if (next.recurringSlots === data.recurringSlots) return false;
  const result = commitStateChanges({ [STORAGE_KEY]: next });
  if (!result.ok) return false;
  restoreInPlace(data, next);
  if (applied) {
    renderPriority(); renderSecondChoice(); calculateRemaining();
    showNotice("This month's recurring entries were added");
  }
  return applied;
}
const comeBack = () => { if (!checkCycleRollover()) { checkRecurringSlots(); refreshDateDriven(); } };
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") comeBack();
});
window.addEventListener("pageshow", comeBack);
window.addEventListener("focus", comeBack);

// Check before an action, not only on foreground: midnight can arrive while
// the app is being used. The triggering action is stopped so it cannot land
// in a different cycle than the form or confirmation the user saw.
["click", "change", "keydown", "blur", "submit", "pointerup", "pointerdown"].forEach(type => {
  document.addEventListener(type, event => {
    const target = event.target;
    // The hidden switch behind iPhone haptics is not a tap on the app.
    if (target.closest?.("#session-blocker, .mony-haptic")) return;
    if (!storageIsCurrent()) {
      event.preventDefault(); event.stopImmediatePropagation(); return;
    }
    if (settings.cycleEnabled === false || !data.cycleNext || todayString() < data.cycleNext) return;

    if (rolloverBlocked) {
      /* The rollover already failed. Retrying on every event re-raised the
         error on each tap, so OK could never dismiss it and Settings closed
         as it opened. Freeze only where money is entered - the four tabs and
         the start day, which would quietly reopen the ended cycle - and leave
         dialogs, Settings, History and Export working, so the user can free
         space or take a backup. The Home card retries on request. */
      const frozen = target.closest?.(".tab-panel, #monthly-start-row, #custom-period-row, #tracking-mode-row, #goal-sheet, #goal-modal") &&
        !target.closest("#backup-reminder, #rollover-blocked");
      if (frozen) {
        event.preventDefault(); event.stopImmediatePropagation();
        if (type === "click" && document.getElementById("app-dialog").classList.contains("hidden")) {
          showNotice("This cycle has ended. Finish closing it from Home.");
        }
      }
      return;
    }

    // Recovery/export remains reachable before the first attempt too.
    if (target.closest?.("#settings-toggle, #settings-panel > .settings-panel-card > .settings-modal-head, #close-settings, #export-data-btn") ||
        (type === "keydown" && ["Tab", "Escape"].includes(event.key))) return;
    event.preventDefault(); event.stopImmediatePropagation();
    checkCycleRollover();
  }, true);
});

document.addEventListener("mony:before-update", (event) => {
  const draft = Array.from(document.querySelectorAll(".second-form input, .wallet-form input"))
    .some(input => input.value.trim() !== "");
  if ((draft || editing || !incomeInput.classList.contains("hidden")) && !event.detail.force) {
    event.preventDefault();
    event.detail.message = "You have an unsaved entry. Save or clear it and MoNy updates by itself, or tap Update now to update anyway and clear it.";
    return;
  }
  clearUndoStack();
  if (!saveData()) {
    event.preventDefault();
    event.detail.message = "Your changes could not be saved. Export a backup before refreshing.";
  }
});

/* Both charts size their backing store to the box they are drawn into, so a
   rotation or window resize leaves them scaled from the old dimensions. The
   canvases are the only thing here that cannot reflow on their own - every
   other element is CSS-driven - so a redraw is all this needs to do.
   Debounced, because resize fires continuously during an orientation change. */
let chartResizeTimer = null;
window.addEventListener("resize", () => {
  if (chartResizeTimer) clearTimeout(chartResizeTimer);
  chartResizeTimer = setTimeout(() => {
    chartResizeTimer = null;
    // The safe-area inset changes with orientation, so the bar's height does too.
    syncTabBarSpace();
    if (settings.showChart) renderChart();
    if (!historyView.classList.contains("hidden")) renderHistory();
  }, 150);
});

/* Start-up has finished: every line above ran without throwing. From here on
   an error is reported as a problem with what was being done, not as a broken
   download of the app's files. */
/* A look over what was loaded, once start-up is done, with the same checks a
   backup file gets before it can be imported. It only REPORTS: nothing is
   changed, and each distinct finding is shown once, not at every launch. */
function integrityCheck() {
  try {
    const messages = [];
    if (repairedKeys.length) {
      messages.push("Part of your saved records was in an unexpected shape, so MoNy put that part right in memory to be able to open. The original text is kept aside.");
    }
    const problem = validateImport({
      data, settings, archive, endlessArchive,
      priorityBackup: load(BACKUP_PRIORITY_KEY, null) || []
    });
    if (problem) {
      messages.push(problem.replace(/^That file's /, "Your saved ").replace(/^That file /, "Your saved data "));
    }
    if (!messages.length) return;
    const signature = messages.join("|");
    if (localStorage.getItem("mony-integrity-noted") === signature) return;
    localStorage.setItem("mony-integrity-noted", signature);
    appAlert(messages.join("\n\n") + "\n\nNothing was deleted. Export a backup from Settings and check your latest entries.",
      "Some saved records look unusual");
  } catch (err) {
    console.error("integrity check failed", err);
  }
}
setTimeout(integrityCheck, 1200);

window.MoNySession?.ready?.();

/* Any form error appearing in a sheet ("Only RM 20 is available", "Give the
   goal a name") gives a warning buzz, so a refusal is felt as well as read. */
if (typeof MutationObserver === "function") {
  new MutationObserver(records => {
    if (records.some(r => r.target.classList.contains("modal-error") && r.oldValue && /\bhidden\b/.test(r.oldValue) &&
        !r.target.classList.contains("hidden") && r.target.textContent.trim())) haptic("warning");
  }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ["class"], attributeOldValue: true });
}
