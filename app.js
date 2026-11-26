/* =========================
   APPLICATION LOADER

   The app's code is kept as ten source files in js/, ordered the way it runs.
   This loader fetches them all, joins them in that order, and runs the result
   as ONE script. That is deliberate: it is exactly how the app ran when it was
   a single 8,000-line file, so a function declared in one file can still be
   called from any other, and nothing about start-up changes. Ten separate
   <script> tags would not do that - a function in a later file would not exist
   yet when an earlier file called it.

   There is no build step: this happens in the browser. The files are all in
   the offline cache, so it works offline too. (Opening index.html straight
   from disk with file:// does not: browsers will not let a page fetch local
   files. Use any static web server.)

   This file keeps the name app.js, and is still the one file session.js loads
   after taking this tab's editing lock.
========================= */
(function () {
  const PARTS = [
    "01-storage", "02-ui-core", "03-income-bills", "04-wallets", "05-spending",
    "06-home", "07-settings", "08-backup", "09-tabs-history", "10-lifecycle"
  ];
  const fail = () => {
    if (window.MoNySession) window.MoNySession.block("MoNy could not load. Check your connection and reload.", true);
  };
  Promise.all(PARTS.map(name =>
    fetch(`js/${name}.js`).then(response => {
      if (!response.ok) throw new Error(`${name} could not be downloaded (${response.status})`);
      return response.text();
    })
  )).then(sources => {
    const script = document.createElement("script");
    script.textContent = sources.join("\n") +
      // Names the script in error reports, so session.js still recognises a fault in the app's own code.
      `\n//# sourceURL=${new URL("app.bundle.js", location.href).href}`;
    document.body.appendChild(script);
  }).catch(fail);
})();
