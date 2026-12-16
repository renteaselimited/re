/* =========================================================================
   RE World: Rent menu and rental fleet
   -------------------------------------------------------------------------
   Data: window.RE_RENTALS from js/rentals-data.js, written every hour by
   tools/sync_odoo.py from the Rentease categories on the Odoo website
   (the same six categories as the Rent menu on re-world.com).

   Views on the rent page:
     #rent                         all rental machines
     #rent?cat=boom&s=rent-fleet   one category (boom | scissor | vertical | spider | deck | climber)

   Fills in:
     [data-rent-meta="<cat>"]      "33 machines · 12–58 m" in the Rent menu and the category tiles
     [data-re-rent]                the fleet list (tabs, filters, cards)
   Rental enquiries go to the existing quote form (#contact?type=rent&model=...).
   ========================================================================= */
(function () {
  "use strict";

  const FLEET = Array.isArray(window.RE_RENTALS) ? window.RE_RENTALS : [];
  const SITE = window.REWorldSite || {};

  const CATEGORIES = [
    { key: "boom",     label: "Boom lifts",     one: "Boom lift",           icon: "i-artic" },
    { key: "scissor",  label: "Scissor lifts",  one: "Scissor lift",        icon: "i-scissor" },
    { key: "vertical", label: "Vertical lifts", one: "Vertical mast lift",  icon: "i-mast" },
    { key: "spider",   label: "Spider lifts",   one: "Spider lift",         icon: "i-spider" },
    { key: "deck",     label: "Deck riders",    one: "Deck rider",          icon: "i-scissor" },
    { key: "climber",  label: "Mast climbers",  one: "Mast climber",        icon: "i-mast" },
    { key: "truck",    label: "Truck mounted",  one: "Truck mounted boom lift", icon: "i-artic" }
  ];
  const POWER = { electric: "Electric", battery: "Battery", lithium: "Lithium battery", diesel: "Diesel", hybrid: "Hybrid" };
  const BOOM = { articulated: "Articulated", telescopic: "Telescopic" };

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
  const esc = (value) => String(value == null ? "" : value).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const icon = (id) => `<svg class="re-card__icon" aria-hidden="true"><use href="#${id}"/></svg>`;
  const category = (key) => CATEGORIES.find((c) => c.key === key);
  const inCategory = (key) => FLEET.filter((m) => m.cat === key);
  // Odoo gives some machines a fleet code (RENT12AEB) and some none; only real codes are shown.
  const fleetCode = (m) => (/^RENT/.test(m.id) ? m.id : "");
  const quoteName = (m) => m.name + (fleetCode(m) ? ` (${fleetCode(m)})` : "");

  // Everything a visitor might type: name, fleet code, category, power, boom type, height.
  const haystack = (m) => {
    const c = category(m.cat) || CATEGORIES[0];
    const parts = [m.name, m.id, fleetCode(m), c.label, c.one, m.h ? `${m.h} m` : ""];
    if (m.power) parts.push(POWER[m.power] || m.power);
    if (m.boom) parts.push(BOOM[m.boom] || m.boom, `${BOOM[m.boom] || ""} boom`.trim());
    return parts.join(" ").toLowerCase();
  };

  function summary(key) {
    const list = inCategory(key);
    if (!list.length) return "Ask for availability";
    const heights = list.map((m) => m.h).filter(Boolean);
    const range = heights.length ? ` · ${Math.min(...heights)}${heights.length > 1 && Math.max(...heights) !== Math.min(...heights) ? "–" + Math.max(...heights) : ""} m` : "";
    return `${list.length} ${list.length === 1 ? "machine" : "machines"}${range}`;
  }

  /* ---------- Rent menu and category tiles ---------- */
  function fillSummaries() {
    $$("[data-rent-meta]").forEach((el) => { el.textContent = summary(el.dataset.rentMeta); });
  }

  /* ---------- Fleet list ---------- */
  function card(m) {
    const c = category(m.cat) || CATEGORIES[0];
    const type = m.boom ? `${BOOM[m.boom]} boom` : c.one;
    const specs = [["Height class", m.h ? `${m.h} m` : "On request"]];
    if (m.power) specs.push(["Power", POWER[m.power] || m.power]);
    const code = fleetCode(m);
    const quote = `#contact?type=rent&model=${encodeURIComponent(quoteName(m))}`;
    const wa = SITE.whatsapp ? `https://wa.me/${SITE.whatsapp}?text=${encodeURIComponent(`Hi, is the ${quoteName(m)} available for rent?`)}` : "";
    return `<article class="re-card re-rent-card">
      <a class="re-card__art re-rent-card__art" href="${quote}" tabindex="-1" aria-hidden="true">
        ${m.image ? `<img src="${esc(m.image)}" alt="" loading="lazy" data-fallback="${c.icon}">` : icon(c.icon)}
        <span class="re-card__fam">Rent</span>
      </a>
      <div class="re-card__body">
        <p class="re-card__type">${esc(type)}</p>
        <h3 class="re-card__model">${esc(m.name)}</h3>
        ${code ? `<p class="re-rent-card__code">${esc(code)}</p>` : ""}
        <dl class="re-card__specs">${specs.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>
        <div class="re-card__actions">
          <a class="re-btn re-btn--ink re-btn--sm" href="${quote}">Rental quote</a>
          ${wa ? `<a class="re-link" href="${wa}" target="_blank" rel="noopener">Check availability</a>` : ""}
        </div>
      </div>
    </article>`;
  }

  function mountFleet(root) {
    const tabs = $("[data-rent-tabs]", root);
    const powerBox = $("[data-rent-power]", root);
    const qInput = $("[data-rent-q]", root);
    const minhSel = $("[data-rent-minh]", root);
    const boomSel = $("[data-rent-boom]", root);
    const sortSel = $("[data-rent-sort]", root);
    const grid = $("[data-rent-grid]", root);
    const count = $("[data-rent-count]", root);
    const state = { cat: "all", powers: [], boom: "", sort: "h-asc", q: "", minh: 0 };

    const buildTabs = () => {
      tabs.innerHTML = [`<button type="button" role="tab" data-cat="all">All<small>${FLEET.length}</small></button>`]
        .concat(CATEGORIES.filter((c) => inCategory(c.key).length).map((c) =>
          `<button type="button" role="tab" data-cat="${c.key}">${c.label}<small>${inCategory(c.key).length}</small></button>`))
        .join("");
    };

    const scope = () => (state.cat === "all" ? FLEET : inCategory(state.cat));

    function drawPowerFilter() {
      const present = Object.keys(POWER).filter((k) => scope().some((m) => m.power === k));
      state.powers = state.powers.filter((k) => present.includes(k));
      powerBox.hidden = present.length < 2;
      powerBox.innerHTML = present.map((k) =>
        `<label class="re-check"><input type="checkbox" value="${k}"${state.powers.includes(k) ? " checked" : ""}> ${POWER[k]}<small>${scope().filter((m) => m.power === k).length}</small></label>`).join("");
      boomSel.closest("label").hidden = state.cat !== "boom";
      if (state.cat !== "boom") { state.boom = ""; boomSel.value = ""; }
    }

    function render() {
      const q = state.q.trim().toLowerCase();
      const minH = +minhSel.value || 0;
      const list = scope().filter((m) =>
        (!state.powers.length || state.powers.includes(m.power)) &&
        (!state.boom || m.boom === state.boom) &&
        (!minH || (m.h && m.h >= minH)) &&
        (!q || haystack(m).includes(q)));
      list.sort((a, b) => {
        if (state.sort === "name") return a.name.localeCompare(b.name);
        if (!a.h !== !b.h) return a.h ? -1 : 1;
        return state.sort === "h-desc" ? (b.h || 0) - (a.h || 0) : (a.h || 0) - (b.h || 0);
      });
      $$("button", tabs).forEach((b) => b.setAttribute("aria-selected", String(b.dataset.cat === state.cat)));
      const c = category(state.cat);
      count.textContent = `${list.length} ${list.length === 1 ? "machine" : "machines"}${c ? " · " + c.label.toLowerCase() : ""}`;
      const paint = (html) => {
        grid.innerHTML = html;
        grid.classList.remove("is-refresh"); void grid.offsetWidth; grid.classList.add("is-refresh");
        if (window.REFX) window.REFX.scan(grid);
      };
      if (!list.length) {
        const what = c ? c.one.toLowerCase() : "machine";
        paint(`<div class="re-empty"><h3 class="re-h3">No ${esc(what)}s match those filters.</h3><p>Clear a filter, or tell us the job and we'll suggest a machine from the fleet.</p><a class="re-btn re-btn--amber" href="#contact?type=rent${c ? "&equip=" + encodeURIComponent(c.one) : ""}">Ask for availability</a></div>`);
        return;
      }
      paint(list.map(card).join(""));
    }

    // Rebuild tabs/filters and redraw — used at start and when Odoo sends newer data.
    function refresh() {
      buildTabs();
      drawPowerFilter();
      render();
    }

    function setCategory(key) {
      state.cat = category(key) ? key : "all";
      drawPowerFilter();
      render();
    }

    tabs.addEventListener("click", (e) => {
      const b = e.target.closest("button[data-cat]");
      if (!b) return;
      // keep the address in step so the view can be shared and the back button works
      history.replaceState(null, "", b.dataset.cat === "all" ? "#rent" : `#rent?cat=${b.dataset.cat}`);
      setCategory(b.dataset.cat);
    });
    powerBox.addEventListener("change", () => {
      state.powers = $$("input:checked", powerBox).map((i) => i.value);
      render();
    });
    boomSel.addEventListener("change", () => { state.boom = boomSel.value; render(); });
    sortSel.addEventListener("change", () => { state.sort = sortSel.value; render(); });
    minhSel.addEventListener("change", () => { state.minh = +minhSel.value || 0; render(); });
    let qTimer;
    qInput.addEventListener("input", () => {
      clearTimeout(qTimer);
      qTimer = setTimeout(() => { state.q = qInput.value; render(); }, 120);
    });
    $("[data-rent-clear]", root).addEventListener("click", () => {
      state.powers = []; state.boom = ""; state.q = ""; state.minh = 0;
      boomSel.value = ""; qInput.value = ""; minhSel.value = "0";
      drawPowerFilter(); render();
    });
    // Newer fleet data from Odoo (js/live-data.js): refresh counts, tabs and the list.
    window.addEventListener("re:odata", () => { fillSummaries(); refresh(); });
    // a photo Odoo can't serve falls back to the line drawing
    grid.addEventListener("error", (e) => {
      const img = e.target;
      if (img.tagName === "IMG" && img.dataset.fallback) img.outerHTML = icon(img.dataset.fallback);
    }, true);

    const fromHash = () => {
      const [page, query = ""] = location.hash.slice(1).split("?"); // URLSearchParams decodes the values
      if (page !== "rent") return;
      const cat = new URLSearchParams(query).get("cat");
      if ((cat || "all") !== state.cat) setCategory(cat || "all");
    };
    window.addEventListener("hashchange", fromHash);
    refresh();
    fromHash();
  }

  function start() {
    fillSummaries();
    const root = $("[data-re-rent]");
    if (!root) return;
    if (!FLEET.length) { root.closest("section").hidden = true; return; } // tiles still lead to the quote form
    mountFleet(root);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
