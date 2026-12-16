/* =========================================================================
   RE World — sync watcher (js/sync-watch.js)
   -------------------------------------------------------------------------
   Picks up new Odoo data WITHOUT an API key and WITHOUT reloading the page.

   How it works:
   - Every 60s it fetches js/sync-version.json (a tiny file written by
     tools/sync_odoo.py on every sync). Same origin, so no CORS problems.
   - When the timestamp changes, the GitHub sync has deployed new data files.
   - It then re-fetches js/products-data.js, js/rentals-data.js and
     js/news-data.js with cache:'no-store' and swaps the arrays in place —
     main.js and rent.js hold references to the same arrays, so the Buy,
     Rent and News views refresh automatically via the re:odata event.
   - If anything fails (offline, file missing), it does nothing: the last
     good data stays on screen.
   ========================================================================= */
(function () {
  "use strict";

  const FILES = {
    RE_PRODUCTS: "js/products-data.js",
    RE_RENTALS: "js/rentals-data.js",
    RE_NEWS: "js/news-data.js",
    RE_CAREERS: "js/careers-data.js",
  };
  const VERSION_URL = "js/sync-version.json";
  const POLL_MS = 60 * 1000;      // check for a new sync once a minute
  const FIRST_CHECK_MS = 8000;    // let the page settle first

  /* ---- Fast path: Cloudflare Worker (tools/odoo-worker.js) ----
     Paste your worker's https://....workers.dev URL below after deploying.
     Leave empty to use only the GitHub file sync above. */
  const WORKER_URL = "";
  const WORKER_POLL_MS = 20 * 1000;

  let lastStamp = null;
  let lastWorkerStamp = null;

  async function checkWorker() {
    if (!WORKER_URL) return;
    try {
      const res = await fetch(WORKER_URL + "/api/version", { cache: "no-store" });
      if (!res.ok) return;
      const ver = await res.json();
      const stamp = ver && ver.synced_at;
      if (!stamp) return;
      if (lastWorkerStamp === null) { lastWorkerStamp = stamp; return; }
      if (stamp === lastWorkerStamp) return;
      lastWorkerStamp = stamp;

      const cat = await fetch(WORKER_URL + "/api/catalog?t=" + encodeURIComponent(stamp), { cache: "no-store" });
      if (!cat.ok) return;
      const data = await cat.json();
      let changed = false;
      if (swapArray("RE_PRODUCTS", data.products)) changed = true;
      if (swapArray("RE_RENTALS", data.rentals)) changed = true;
      if (swapArray("RE_NEWS", data.news)) changed = true;
      if (changed) {
        console.log("RE World: applied live Odoo data (" + stamp + ")");
        window.dispatchEvent(new CustomEvent("re:odata"));
      }
    } catch (e) {
      // Worker unreachable: the file sync below still keeps data fresh.
    }
  }

  // Extract the JSON array/object literal assigned to window.X in a data file.
  function extractPayload(text) {
    const start = text.search(/[\[{]/);
    const end = Math.max(text.lastIndexOf("]"), text.lastIndexOf("}"));
    if (start === -1 || end <= start) return null;
    try { return JSON.parse(text.slice(start, end + 1)); }
    catch (e) { return null; }
  }

  function swapArray(name, data) {
    const current = window[name];
    if (Array.isArray(data) && Array.isArray(current)) {
      current.length = 0;
      Array.prototype.push.apply(current, data);
      return true;
    }
    if (data && !Array.isArray(current)) { window[name] = data; return true; }
    return false;
  }

  async function fetchJson(url) {
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) throw new Error(url + " -> " + res.status);
    return res.json();
  }

  async function check() {
    try {
      const version = await fetchJson(VERSION_URL);
      const stamp = version && version.synced_at;
      if (!stamp) return;
      if (lastStamp === null) { lastStamp = stamp; return; } // first run: just record
      if (stamp === lastStamp) return;                        // nothing new
      lastStamp = stamp;

      let changed = false;
      for (const name of Object.keys(FILES)) {
        const res = await fetch(FILES[name], { cache: "no-store" });
        if (!res.ok) continue;
        const payload = extractPayload(await res.text());
        if (payload != null && swapArray(name, payload)) changed = true;
      }
      if (changed) {
        console.log("RE World: applied fresh data from Odoo (" + stamp + ")");
        window.dispatchEvent(new CustomEvent("re:odata"));
      }
    } catch (e) {
      // Offline or mid-deploy: keep showing the last good data.
    }
  }

  setTimeout(() => {
    check();
    setInterval(check, POLL_MS);
    if (WORKER_URL) { checkWorker(); setInterval(checkWorker, WORKER_POLL_MS); }
  }, FIRST_CHECK_MS);
})();
