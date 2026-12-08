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
      spot: "#goals-section",
      // Drawn for this release. Inline SVG, so it works offline and costs no extra file.
      art: `<svg viewBox="0 0 320 160" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="A savings ring filling up, with a stack of coins and a flag at the finish">
        <defs>
          <linearGradient id="wn-bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0a6fe0"/><stop offset="1" stop-color="#21a38a"/></linearGradient>
          <linearGradient id="wn-coin" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe27a"/><stop offset="1" stop-color="#f2b631"/></linearGradient>
        </defs>
        <rect width="320" height="160" fill="url(#wn-bg)"/>
        <circle cx="40" cy="30" r="50" fill="#fff" opacity=".07"/><circle cx="292" cy="146" r="64" fill="#fff" opacity=".07"/>
        <g fill="#fff" opacity=".9"><path d="M58 112l3 7 7 3-7 3-3 7-3-7-7-3 7-3z"/><path d="M262 38l2 5 5 2-5 2-2 5-2-5-5-2 5-2z"/><path d="M226 120l1.5 3.5 3.5 1.5-3.5 1.5-1.5 3.5-1.5-3.5-3.5-1.5 3.5-1.5z"/></g>
        <g transform="translate(160 80)">
          <circle r="44" fill="none" stroke="#fff" stroke-opacity=".22" stroke-width="12"/>
          <circle r="44" fill="none" stroke="#fff" stroke-width="12" stroke-linecap="round" stroke-dasharray="207 277" transform="rotate(-90)"/>
          <text y="7" text-anchor="middle" font-family="-apple-system, system-ui, sans-serif" font-size="22" font-weight="700" fill="#fff">75%</text>
        </g>
        <g transform="translate(88 82)">
          <ellipse cx="0" cy="38" rx="20" ry="6" fill="#c98d12"/><rect x="-20" y="30" width="40" height="8" fill="url(#wn-coin)"/><ellipse cx="0" cy="30" rx="20" ry="6" fill="#ffe8a3"/>
          <ellipse cx="0" cy="26" rx="20" ry="6" fill="#c98d12"/><rect x="-20" y="18" width="40" height="8" fill="url(#wn-coin)"/><ellipse cx="0" cy="18" rx="20" ry="6" fill="#ffe8a3"/>
          <ellipse cx="0" cy="14" rx="20" ry="6" fill="#c98d12"/><rect x="-20" y="6" width="40" height="8" fill="url(#wn-coin)"/><ellipse cx="0" cy="6" rx="20" ry="6" fill="#ffe8a3"/>
          <g transform="translate(6 -26)"><circle r="14" fill="url(#wn-coin)" stroke="#c98d12" stroke-width="2"/><circle r="8" fill="none" stroke="#c98d12" stroke-width="1.5" opacity=".7"/></g>
        </g>
        <g transform="translate(232 56)">
          <rect x="0" y="0" width="4" height="66" rx="2" fill="#fff"/>
          <path d="M4 2h34l-8 10 8 10H4z" fill="#ffd60a"/>
          <ellipse cx="2" cy="66" rx="16" ry="4" fill="#000" opacity=".15"/>
        </g>
      </svg>`
    },
    {
      version: "v1.57.0",
      title: "Coin jars",
      text: "Every goal is now a jar of coins. Add money and watch coins drop in and the stack rise; take some out and they lift away. Fill it to the top and the lid lights up gold.",
      tab: "home",
      spot: "#goals-section",
      art: `<svg viewBox="0 0 320 160" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="A glass jar with a stack of gold coins and a coin dropping in">
        <defs>
          <linearGradient id="wj-bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1c1c1e"/><stop offset="1" stop-color="#3a2f00"/></linearGradient>
          <radialGradient id="wj-coin" cx=".5" cy=".35" r=".6"><stop offset="0" stop-color="#ffe680"/><stop offset=".55" stop-color="#f5c400"/><stop offset="1" stop-color="#d9a400"/></radialGradient>
        </defs>
        <rect width="320" height="160" fill="url(#wj-bg)"/>
        <circle cx="160" cy="70" r="90" fill="#ffd60a" opacity=".08"/>
        <g fill="#ffd60a" opacity=".85"><path d="M70 50l3 7 7 3-7 3-3 7-3-7-7-3 7-3z"/><path d="M252 104l2 5 5 2-5 2-2 5-2-5-5-2 5-2z"/><path d="M236 40l1.5 3.5 3.5 1.5-3.5 1.5-1.5 3.5-1.5-3.5-3.5-1.5 3.5-1.5z"/></g>
        <g transform="translate(160 0)">
          <ellipse cx="0" cy="121" rx="22" ry="6" fill="#a87b00"/><ellipse cx="0" cy="118" rx="22" ry="6" fill="url(#wj-coin)"/><ellipse cx="0" cy="118" rx="8" ry="2.5" fill="none" stroke="#a87b00" stroke-opacity=".6"/><ellipse cx="0" cy="113" rx="22" ry="6" fill="#a87b00"/><ellipse cx="0" cy="110" rx="22" ry="6" fill="url(#wj-coin)"/><ellipse cx="0" cy="110" rx="8" ry="2.5" fill="none" stroke="#a87b00" stroke-opacity=".6"/><ellipse cx="0" cy="105" rx="22" ry="6" fill="#a87b00"/><ellipse cx="0" cy="102" rx="22" ry="6" fill="url(#wj-coin)"/><ellipse cx="0" cy="102" rx="8" ry="2.5" fill="none" stroke="#a87b00" stroke-opacity=".6"/><ellipse cx="0" cy="97" rx="22" ry="6" fill="#a87b00"/><ellipse cx="0" cy="94" rx="22" ry="6" fill="url(#wj-coin)"/><ellipse cx="0" cy="94" rx="8" ry="2.5" fill="none" stroke="#a87b00" stroke-opacity=".6"/><ellipse cx="0" cy="89" rx="22" ry="6" fill="#a87b00"/><ellipse cx="0" cy="86" rx="22" ry="6" fill="url(#wj-coin)"/><ellipse cx="0" cy="86" rx="8" ry="2.5" fill="none" stroke="#a87b00" stroke-opacity=".6"/><ellipse cx="0" cy="81" rx="22" ry="6" fill="#a87b00"/><ellipse cx="0" cy="78" rx="22" ry="6" fill="url(#wj-coin)"/><ellipse cx="0" cy="78" rx="8" ry="2.5" fill="none" stroke="#a87b00" stroke-opacity=".6"/><ellipse cx="0" cy="73" rx="22" ry="6" fill="#a87b00"/><ellipse cx="0" cy="70" rx="22" ry="6" fill="url(#wj-coin)"/><ellipse cx="0" cy="70" rx="8" ry="2.5" fill="none" stroke="#a87b00" stroke-opacity=".6"/><ellipse cx="0" cy="65" rx="22" ry="6" fill="#a87b00"/><ellipse cx="0" cy="62" rx="22" ry="6" fill="url(#wj-coin)"/><ellipse cx="0" cy="62" rx="8" ry="2.5" fill="none" stroke="#a87b00" stroke-opacity=".6"/>
          <path d="M-38 34v92q0 18 18 18h40q18 0 18-18V34" fill="#fff" fill-opacity=".05" stroke="#fff" stroke-opacity=".35" stroke-width="4"/>
          <rect x="-30" y="44" width="5" height="70" rx="2.5" fill="#fff" opacity=".14"/>
          <rect x="-44" y="24" width="88" height="12" rx="5" fill="#ffd60a"/>
          <g transform="translate(6 6) rotate(-20)"><ellipse rx="14" ry="14" fill="url(#wj-coin)" stroke="#a87b00" stroke-width="2"/><ellipse rx="7" ry="7" fill="none" stroke="#a87b00" stroke-opacity=".6"/></g>
          <path d="M6 -6v-10M-6 -2l-6-6M18 -2l6-6" stroke="#ffd60a" stroke-width="2.5" stroke-linecap="round" opacity=".8" transform="translate(0 4)"/>
        </g>
      </svg>`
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
    /* A feature card nobody has answered yet outlives any number of later
       fix updates: it is only cleared by Show me or Skip. While it is up it
       is the announcement, so the small notice is not queued behind it. */
    const cardFeatures = WHATS_NEW.filter(f => shownVersions.includes(f.version));
    if (cardFeatures.length) {
      try { localStorage.removeItem(UNACKNOWLEDGED_KEY); } catch (_) { /* nothing queued */ }
      showWhatsNew(cardFeatures);
      return;
    }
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
    const art = document.getElementById("whats-new-art");
    if (art) { art.innerHTML = newest[0].art || ""; art.classList.toggle("hidden", !newest[0].art); }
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
