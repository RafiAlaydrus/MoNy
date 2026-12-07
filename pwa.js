(function () {
  /* "MOny UPDATED" NOTICE
     Every update is announced. The running version is compared with the one
     seen last time; if it changed, the notice shows and stays - across reloads
     too - until OK is tapped. The automatic update also leaves a note just
     before it reloads, which covers the first update after this was added,
     when no "last seen" version exists yet. Runs before the service-worker
     checks below so it works however the new version arrived. */
  const SEEN_VERSION_KEY = "mony-seen-version";
  const UNACKNOWLEDGED_KEY = "mony-update-unacknowledged";
  const UPDATING_FROM_KEY = "mony-updating-from";
  const WHATS_NEW_KEY = "mony-whats-new";
  const currentVersion = (document.querySelector(".setting-version")?.textContent || "").trim();

  /* WHAT'S NEW
     Only releases that bring a NEW FEATURE go in this list - never a bug fix
     or a small tweak, which keep the small "MoNy updated" notice instead.
     Newest last. `tab` is the tab "Show me" opens and `spot` the part of it
     to scroll to and highlight. Someone who skipped several releases sees
     every feature they missed, in one card. */
  const WHATS_NEW = [
    {
      version: "v1.55.0",
      title: "Savings goals",
      text: "Save toward a trip, a phone or an emergency fund. Move money into a goal and it stays put when the month changes. Add a date and MoNy tells you how much to put away each month.",
      tab: "home",
      spot: "#goals-section"
    }
  ];
  const versionParts = v => String(v || "").replace(/^v/, "").split(".").map(n => parseInt(n, 10) || 0);
  function versionAfter(a, b) {
    const x = versionParts(a), y = versionParts(b);
    for (let i = 0; i < Math.max(x.length, y.length); i++) {
      if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
    }
    return false;
  }
  // The features released after `from`, up to and including `to`.
  function featuresBetween(from, to) {
    if (!from || !to) return [];
    return WHATS_NEW.filter(f => versionAfter(f.version, from) && !versionAfter(f.version, to));
  }
  window.MoNyWhatsNew = { list: WHATS_NEW, featuresBetween, versionAfter };

  (function announceUpdate() {
    const updated = document.getElementById("updated-banner");
    if (!updated || !currentVersion) return;
    let seen = null, from = null, pending = null, waiting = null;
    try {
      seen = localStorage.getItem(SEEN_VERSION_KEY);
      pending = localStorage.getItem(UNACKNOWLEDGED_KEY);
      waiting = localStorage.getItem(WHATS_NEW_KEY);
      from = sessionStorage.getItem(UPDATING_FROM_KEY);
      sessionStorage.removeItem(UPDATING_FROM_KEY);
    } catch (_) { /* storage unavailable: nothing to compare */ }
    const changed = (seen && seen !== currentVersion) || (from && from !== currentVersion);
    const features = changed ? featuresBetween(seen && seen !== currentVersion ? seen : from, currentVersion) : [];
    let shownVersions = [];
    try { shownVersions = JSON.parse(waiting || "[]"); if (!Array.isArray(shownVersions)) shownVersions = []; } catch (_) { shownVersions = []; }
    try {
      if (features.length) {
        // A feature update is announced by the card, not the small notice.
        shownVersions = [...new Set([...shownVersions, ...features.map(f => f.version)])];
        localStorage.setItem(WHATS_NEW_KEY, JSON.stringify(shownVersions));
        localStorage.removeItem(UNACKNOWLEDGED_KEY);
        pending = null;
      } else if (changed) localStorage.setItem(UNACKNOWLEDGED_KEY, currentVersion);
      localStorage.setItem(SEEN_VERSION_KEY, currentVersion);
    } catch (_) { /* the notice still shows for this launch */ }
    const cardFeatures = WHATS_NEW.filter(f => shownVersions.includes(f.version));
    if (cardFeatures.length) { showWhatsNew(cardFeatures); return; }
    if (!(changed && !features.length) && pending !== currentVersion) return;
    document.getElementById("updated-text").textContent = `You're now on ${currentVersion}. Your records are unchanged.`;
    updated.classList.remove("hidden");
    document.getElementById("updated-ok").addEventListener("click", () => {
      updated.classList.add("hidden");
      try { localStorage.removeItem(UNACKNOWLEDGED_KEY); } catch (_) { /* hidden for now anyway */ }
    });
  })();

  /* The card waits until the app is on screen and nothing else is open - the
     tutorial, a dialog, the "this tab is locked" screen - and stays across
     reloads until Show me or Skip is tapped. */
  function showWhatsNew(features) {
    const card = document.getElementById("whats-new");
    const list = document.getElementById("whats-new-list");
    if (!card || !list) return;
    const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    const newest = features.slice().reverse();
    document.getElementById("whats-new-title").textContent = newest.length === 1 ? newest[0].title : "What's new";
    list.innerHTML = newest.map((f, i) => `
      <div class="whats-new-item">
        ${newest.length > 1 ? `<strong>${esc(f.title)}</strong>` : ""}
        <p>${esc(f.text)}</p>
        <button type="button" class="whats-new-go" data-index="${i}">Show me</button>
      </div>`).join("");
    const ui = window.MoNyUI || {};
    const finish = () => {
      try { localStorage.removeItem(WHATS_NEW_KEY); } catch (_) { /* closes for now anyway */ }
      if (ui.concealSurface) ui.concealSurface(card); else card.classList.add("hidden");
    };
    document.getElementById("whats-new-skip").onclick = finish;
    list.onclick = event => {
      const button = event.target.closest(".whats-new-go");
      if (!button) return;
      const feature = newest[Number(button.dataset.index)];
      finish();
      goTo(feature);
    };
    const ready = () => typeof window.showTab === "function" && !document.getElementById("app-loading") &&
      !document.querySelector(".modal:not(.hidden), #session-blocker:not(.hidden)");
    (function wait() {
      if (!ready()) { setTimeout(wait, 500); return; }
      if (ui.revealSurface) ui.revealSurface(card); else card.classList.remove("hidden");
    })();
  }

  function goTo(feature) {
    try { if (feature.tab) window.showTab(feature.tab); } catch (_) { /* stay where we are */ }
    setTimeout(() => {
      const spot = feature.spot && document.querySelector(feature.spot);
      if (!spot || spot.classList.contains("hidden")) return;
      const reduce = window.MoNyUI && window.MoNyUI.prefersReducedMotion && window.MoNyUI.prefersReducedMotion();
      spot.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" });
      spot.classList.remove("whats-new-spot");
      void spot.offsetWidth;
      spot.classList.add("whats-new-spot");
      setTimeout(() => spot.classList.remove("whats-new-spot"), 2600);
    }, 350);
  }

  const banner = document.getElementById("update-banner");
  const message = banner.querySelector("span");
  const apply = document.getElementById("apply-update");
  const dismiss = document.getElementById("dismiss-update");
  const check = document.getElementById("check-update");
  const status = document.getElementById("update-status");
  if (!("serviceWorker" in navigator) || location.protocol === "file:") {
    if (check) check.disabled = true;
    if (status) status.textContent = "Open the hosted app to enable offline use and updates.";
    return;
  }

  let registration;
  let waitingWorker;
  let reloadReady = false;
  let requested = false;
  let reloading = false;
  let controlled = Boolean(navigator.serviceWorker.controller);
  /* Checked whenever the app is opened or brought back, and every 15 minutes
     while it is on screen. It used to be at most once a day, so an update could
     go unnoticed until the next day. The gap below only stops a burst of
     focus/visibility events from asking several times in the same minute;
     each check is one small request for service-worker.js. */
  const MIN_CHECK_GAP_MS = 60 * 1000;
  const PERIODIC_CHECK_MS = 15 * 60 * 1000;
  const UPDATE_RETRY_MS = 30000;
  const LAST_UPDATE_CHECK_KEY = "mony-last-update-check";
  let lastCheck = readLastCheck();
  let activationTimer;
  let retryTimer;
  /* "Later" means later. The update still installs on its own the moment it
     is safe, but the banner is not put back over the screen on every
     keystroke while an entry is being typed. */
  let bannerDismissed = false;

  function showBanner() {
    if (!bannerDismissed) banner.classList.remove("hidden");
  }

  function readLastCheck() {
    try {
      const value = Number(localStorage.getItem(LAST_UPDATE_CHECK_KEY));
      return Number.isFinite(value) && value > 0 ? value : 0;
    } catch {
      return 0;
    }
  }

  function saveLastCheck(value) {
    try { localStorage.setItem(LAST_UPDATE_CHECK_KEY, String(value)); } catch { /* optional hint only */ }
  }

  /* `force` is only ever true for a tap on "Update now". The app then lets an
     unsaved entry go instead of holding the update back - the banner has
     already said so - but still refuses if the saved records themselves
     cannot be written. */
  function updateGuard(force = false) {
    const event = new CustomEvent("mony:before-update", { cancelable: true, detail: { force } });
    return {
      allowed: document.dispatchEvent(event),
      message: event.detail.message || "Finish your current entry first. MoNy will update automatically when it is safe."
    };
  }

  function scheduleAutomaticRetry() {
    clearTimeout(retryTimer);
    retryTimer = setTimeout(() => {
      retryTimer = null;
      if (document.visibilityState === "visible") applyAvailableUpdate();
    }, UPDATE_RETRY_MS);
  }

  function offerUpdate(worker) {
    // A newer release than the one dismissed is worth mentioning again.
    if (worker && worker !== waitingWorker) bannerDismissed = false;
    waitingWorker = worker;
    applyAvailableUpdate();
  }

  function reload() {
    if (reloading) return;
    reloading = true;
    clearTimeout(activationTimer);
    clearTimeout(retryTimer);
    // Lets the next load say "MoNy updated", even the first time.
    try { sessionStorage.setItem(UPDATING_FROM_KEY, currentVersion); } catch (_) { /* the version comparison still works */ }
    location.reload();
  }

  // Also used directly as an event listener, so only a literal true forces.
  function applyAvailableUpdate(force) {
    if (requested || reloading || (!waitingWorker && !reloadReady)) return;
    const guard = updateGuard(force === true);
    if (!guard.allowed) {
      message.textContent = guard.message;
      showBanner();
      if (status) status.textContent = "Update ready. It will install automatically after your draft is saved.";
      scheduleAutomaticRetry();
      return;
    }

    requested = true;
    banner.classList.add("hidden");
    apply.disabled = true;
    apply.textContent = "Updating…";
    if (status) status.textContent = "Installing the latest version…";
    if (reloadReady || waitingWorker?.state === "activated") return reload();
    try {
      waitingWorker.postMessage({ type: "SKIP_WAITING" });
      activationTimer = setTimeout(() => {
        requested = false;
        apply.disabled = false;
        apply.textContent = "Update now";
        message.textContent = "Automatic update paused. MoNy will retry shortly.";
        showBanner();
        scheduleAutomaticRetry();
      }, 10000);
    } catch {
      requested = false;
      apply.disabled = false;
      apply.textContent = "Update now";
      message.textContent = "Unable to apply the update. MoNy will retry when you are online.";
      showBanner();
      scheduleAutomaticRetry();
    }
  }

  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!controlled) {
      controlled = true;
      return;
    }
    reloadReady = true;
    if (requested) reload();
    else applyAvailableUpdate();
  });

  apply.addEventListener("click", () => {
    applyAvailableUpdate(true);
  });
  dismiss.addEventListener("click", () => {
    bannerDismissed = true;
    banner.classList.add("hidden");
  });

  function watchWorker(worker) {
    if (!worker) return;
    function changed() {
      if (worker.state === "installed" && navigator.serviceWorker.controller) offerUpdate(worker);
      if (worker.state === "redundant" && status) status.textContent = "The update could not be downloaded. Try again.";
    }
    worker.addEventListener("statechange", changed);
    changed();
  }

  async function checkForUpdate(manual = false, force = false) {
    if (!registration) return;
    // Asking for updates by hand brings a dismissed banner back.
    if (manual) bannerDismissed = false;
    if (registration.waiting || reloadReady) {
      offerUpdate(registration.waiting);
      return;
    }
    if (!manual && !force && Date.now() - lastCheck < MIN_CHECK_GAP_MS) return;
    const previousCheck = lastCheck;
    lastCheck = Date.now();
    if (manual && status) status.textContent = "Checking for updates…";
    if (check) check.disabled = true;
    try {
      await registration.update();
      saveLastCheck(lastCheck);
      if (registration.waiting) offerUpdate(registration.waiting);
      else if (manual && status) status.textContent = registration.installing
        ? "Downloading the update…" : "You are using the latest version.";
    } catch {
      // A check that could not reach the server does not count as a check:
      // the next chance (coming back online, reopening) must try again.
      lastCheck = previousCheck;
      if (manual && status) status.textContent = "Could not check for updates. Check your connection and try again.";
    } finally {
      if (check) check.disabled = false;
    }
  }

  if (check) check.addEventListener("click", () => checkForUpdate(true));
  // Pull-to-refresh asks for a fresh check instead of reloading the page.
  document.addEventListener("mony:check-update", () => {
    checkForUpdate(true);
    applyAvailableUpdate();
  });
  window.addEventListener("online", () => {
    checkForUpdate(false, true);
    applyAvailableUpdate();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      checkForUpdate();
      applyAvailableUpdate();
    }
  });
  window.addEventListener("focus", () => { checkForUpdate(); applyAvailableUpdate(); });
  document.addEventListener("input", applyAvailableUpdate);
  document.addEventListener("change", applyAvailableUpdate);
  setInterval(() => { if (document.visibilityState === "visible") checkForUpdate(); }, PERIODIC_CHECK_MS);
  // iOS brings a home-screen app back from memory without a visibility event in some cases.
  window.addEventListener("pageshow", () => { checkForUpdate(); applyAvailableUpdate(); });
  window.addEventListener("load", async () => {
    try {
      registration = await navigator.serviceWorker.register("./service-worker.js", { updateViaCache: "none" });
      if (registration.waiting && navigator.serviceWorker.controller) offerUpdate(registration.waiting);
      watchWorker(registration.installing);
      registration.addEventListener("updatefound", () => watchWorker(registration.installing));
      await checkForUpdate(false, true);
      if (status && !registration.waiting) status.textContent = "Updates install automatically.";
    } catch {
      if (check) check.disabled = true;
      if (status) status.textContent = "Offline support is unavailable. Reopen the app when you are online.";
    }
  }, { once: true });
})();
