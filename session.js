(function () {
  const panel = document.getElementById("session-blocker");
  const message = document.getElementById("session-message");
  const retry = document.getElementById("session-reload");
  let blocked = true;
  let repairOnReload = false;
  // Set by app.js once its whole start-up has run (see ready() below).
  let appReady = false;

  /* `repair` is set when the app's own files failed rather than the records -
     a missing or broken script. Reload then drops the saved copy of the app
     files (Cache Storage and the service worker) so they are fetched fresh.
     The records live in localStorage, which this never touches.

     The panel is shown FIRST. This used to hide the start-up loading screen
     before anything else, and app.js removes that element once it has
     started - so any block after start-up threw right there, with `blocked`
     already set: every tap was swallowed and no message ever appeared. Every
     other step is optional and guarded. */
  function block(text, repair = false) {
    blocked = true;
    repairOnReload = repairOnReload || repair;
    message.textContent = text;
    clearTimeout(panel._motionHideTimer);
    panel.inert = false;
    panel.classList.remove("hidden", "is-closing");
    panel.setAttribute("aria-hidden", "false");
    document.getElementById("app-loading")?.classList.add("hidden");
    document.querySelectorAll("body > :not(script)").forEach(el => { if (el !== panel) el.inert = true; });
    retry.focus?.();
  }

  /* Only worth throwing the saved app files away when fresh ones can actually
     be downloaded. Offline, deleting them would leave nothing to open at all,
     so the reload keeps them. The query string keeps this request away from
     the service worker's cache. */
  async function serverReachable() {
    try {
      const response = await fetch(`manifest.json?reachable=${Date.now()}`, { cache: "no-store" });
      return response.ok;
    } catch (_) {
      return false;
    }
  }

  async function repairAppFiles() {
    try {
      if (window.caches) {
        const keys = await caches.keys();
        await Promise.all(keys.filter(key => /^mmt-v\d+$/.test(key)).map(key => caches.delete(key)));
      }
      if (navigator.serviceWorker) {
        const registrations = await navigator.serviceWorker.getRegistrations();
        await Promise.all(registrations.map(registration => registration.unregister()));
      }
    } catch (_) { /* a plain reload is still the best remaining step */ }
  }

  retry.addEventListener("click", async () => {
    retry.disabled = true;
    if (repairOnReload && await serverReachable()) await repairAppFiles();
    location.reload();
  });
  ["click", "change", "keydown", "blur", "submit", "pointerdown", "pointerup"].forEach(type => {
    document.addEventListener(type, event => {
      if (blocked && (event.target !== retry || (type === "keydown" && event.key === "Escape"))) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    }, true);
  });
  /* Called by app.js when its start-up has completed. An error after that is
     a fault in something the user did, not a broken download, so it gets a
     plain message and a plain reload. */
  function ready() { appReady = true; }
  /* Stops the app for a reason that is already explained, and keeps the generic
     "could not finish loading" wording from replacing that explanation when
     the script is then abandoned. */
  let halted = false;
  function halt(text, repair = false) { halted = true; block(text, repair); }
  window.MoNySession = { block, halt, ready };

  /* The panel freezes editing so a half-broken app cannot keep writing records.
     That is only warranted for a fault in the app's own files. A browser
     extension, a cross-origin script, or the harmless "ResizeObserver loop"
     notice all raise the same window `error` event but cannot have touched a
     record, and used to lock the app until a reload. The app's scripts are all
     served from its own folder, so a real fault always carries that filename;
     a cross-origin one arrives with none. */
  const appBase = location.href.replace(/[?#].*$/, "").replace(/[^/]*$/, "");
  function isAppFault(event) {
    if (halted) return false;
    if (/ResizeObserver loop/.test(String(event.message || ""))) return false;
    return String(event.filename || "").startsWith(appBase);
  }

  async function start() {
    if (!navigator.locks) {
      block("Safe editing requires a browser with tab locking. Open MoNy over HTTPS in a current Safari, Chrome, Firefox, or Edge browser.");
      return;
    }
    /* After a reload - which is how an update installs - the page being
       replaced can still be holding the editing lock for a moment, on iPhone
       especially. Asking only once found it taken and showed "already open in
       another tab" after every update. So a reload waits up to 3 seconds for
       the old page to let go; opening MoNy in a genuine second tab is not a
       reload and is still paused straight away. */
    let reloaded = false;
    try {
      reloaded = sessionStorage.getItem("mony-updating-from") !== null ||
        (performance.getEntriesByType?.("navigation")[0] || {}).type === "reload";
    } catch (_) { /* treat it as a fresh open */ }
    const wait = reloaded && typeof AbortController === "function" ? new AbortController() : null;
    const giveUp = wait ? setTimeout(() => wait.abort(), 3000) : null;
    try {
      await navigator.locks.request("monthly-money-tracker-editor", wait ? { signal: wait.signal } : { ifAvailable: true }, async lock => {
        clearTimeout(giveUp);
        if (!lock) {
          block("MoNy is already open in another tab or window. Use that tab, or close it and select Reload here. Only one tab can edit your records at a time.");
          return;
        }
        blocked = false;
        window.addEventListener("error", function onError(event) {
          // Not the app's own fault: leave editing running, keep listening.
          if (!isAppFault(event)) return;
          window.removeEventListener("error", onError);
          /* The technical detail, small, so a screenshot says what broke. */
          const detail = document.getElementById("session-detail");
          if (detail) {
            const file = String(event.filename || "").slice(appBase.length) || "page";
            detail.textContent = `${String(event.message || "Unknown error").slice(0, 200)} (${file}:${event.lineno || 0}:${event.colno || 0})`;
            detail.classList.remove("hidden");
          }
          if (appReady) {
            block("Something went wrong in MoNy. Reload to carry on - your saved records are safe on this device. Do not clear browser data.");
          } else {
            block("MoNy could not finish loading safely. Reload to recover - when you are online it downloads a fresh copy of the app. Your records stay on this device; do not clear browser data.", true);
          }
        });
        const script = document.createElement("script");
        script.src = "app.js";
        script.onerror = () => block("MoNy could not load. Check your connection and reload.", true);
        document.body.appendChild(script);
        // Held for this document's lifetime; closing/reloading releases it.
        await new Promise(() => {});
      });
    } catch (err) {
      // Waited after a reload and the lock never came free: another tab really has it.
      if (err && err.name === "AbortError") {
        block("MoNy is already open in another tab or window. Use that tab, or close it and select Reload here. Only one tab can edit your records at a time.");
        return;
      }
      block("This browser could not secure your records for editing. Reload to try again.");
    }
  }
  start();
})();
