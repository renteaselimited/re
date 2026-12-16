/* =========================================================================
   RE Parts: spare parts catalogue
   Data: js/re-parts-data.js (window.RE_PARTS_CATALOG, window.RE_PARTS_IMAGES)

   Views, all addressable by link (the back button works):
     #parts                         machines
     #parts?m=re08                  that machine's diagrams
     #parts?m=re08&s=1.1            a diagram with its parts list
     #parts?m=re08&s=1.1&n=4        ... with callout 4 highlighted
     #parts?q=tyre                  search across every manual
   Picked parts go into a request list (kept in this browser) that is sent to
   the Odoo CRM sales alias by email (window.REWorldSite from js/main.js).
   ========================================================================= */
(function () {
  "use strict";

  const CATALOG = Array.isArray(window.RE_PARTS_CATALOG) ? window.RE_PARTS_CATALOG : [];
  const IMAGES = window.RE_PARTS_IMAGES || {};
  const STORE_KEY = "re-world:parts-request";
  const CHAPTERS = { 1: "Chassis", 2: "Scissors", 3: "Platform", 4: "Hydraulic system", 5: "Electrical system", 6: "Labels" };
  const SEARCH_LIMIT = 200;
  const ZOOM_STEPS = [1, 1.5, 2, 3];

  /* ---------- helpers ---------- */
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
  const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const icon = (id, cls = "re-ico") => `<svg class="${cls}" aria-hidden="true"><use href="#${id}"/></svg>`;
  const link = (params) => "#parts" + (Object.keys(params).length ? "?" + new URLSearchParams(params).toString() : "");
  const chapterOf = (sectionId) => CHAPTERS[sectionId.split(".")[0]] || "Other";
  const machineByKey = (key) => CATALOG.find((m) => m.key === key);
  const partsCount = (machine) => machine.sections.reduce((sum, s) => sum + s.rows.length, 0);
  const imageFor = (machine, section) => IMAGES[`${machine.key}_${section.id}`] || "";

  function readParams() {
    // URLSearchParams decodes each value itself, so a search term containing "&" survives.
    const [page, query = ""] = location.hash.replace(/^#/, "").split("?");
    return page === "parts" ? Object.fromEntries(new URLSearchParams(query)) : null;
  }

  /* ---------- request list (kept in this browser) ---------- */
  const request = {
    items: (() => {
      try { return JSON.parse(localStorage.getItem(STORE_KEY)) || []; } catch { return []; }
    })(),
    save() {
      try { localStorage.setItem(STORE_KEY, JSON.stringify(this.items)); } catch { /* private mode: list lasts this visit */ }
      renderTray();
    },
    add(entry, qty) {
      const found = this.items.find((item) => item.part === entry.part && item.machine === entry.machine);
      if (found) found.qty += qty;
      else this.items.push({ ...entry, qty });
      this.save();
    },
    total() { return this.items.reduce((sum, item) => sum + item.qty, 0); },
  };

  /* ---------- page elements ---------- */
  let root, tray, dialog, steps;

  function setStep(step) {
    $$("li", steps).forEach((li) => li.classList.toggle("is-on", Number(li.dataset.step) === step));
  }

  /* ---------- views ---------- */
  function viewMachines() {
    setStep(1);
    root.innerHTML = `
      <div class="re-section__head"><div><p class="re-eyebrow">Step 1</p><h2 class="re-h2">Choose your machine</h2></div></div>
      <div class="re-pt-machines">${CATALOG.map((m) => {
        const cover = m.sections[0] ? imageFor(m, m.sections[0]) : "";
        return `<a class="re-pt-machine" href="${link({ m: m.key })}">
          <span class="re-pt-machine__art">${cover ? `<img src="${esc(cover)}" alt="" loading="lazy">` : ""}</span>
          <span class="re-pt-machine__body">
            <span class="re-pt-machine__name">${esc(m.name)}</span>
            <span class="re-pt-machine__models">${esc(m.models)}</span>
            <span class="re-pt-machine__facts"><span><b>${m.sections.length}</b> diagrams</span><span><b>${partsCount(m).toLocaleString("en-IN")}</b> parts</span></span>
            <span class="re-link">Browse parts ${icon("i-arrow")}</span>
          </span></a>`;
      }).join("")}</div>`;
  }

  function sectionIndex(machine, activeId) {
    let html = "", chapter = "";
    for (const s of machine.sections) {
      const c = chapterOf(s.id);
      if (c !== chapter) { html += `${chapter ? "</ol>" : ""}<p class="re-pt-index__chapter">${esc(c)}</p><ol>`; chapter = c; }
      html += `<li><a href="${link({ m: machine.key, s: s.id })}"${s.id === activeId ? ' aria-current="true"' : ""}><span>${esc(s.id)}</span>${esc(s.t)}</a></li>`;
    }
    return `<nav class="re-pt-index" aria-label="${esc(machine.name)} diagrams">${html}</ol></nav>`;
  }

  function crumbs(machine, section) {
    const parts = [`<a href="${link({})}">All machines</a>`];
    if (machine) parts.push(section ? `<a href="${link({ m: machine.key })}">${esc(machine.name)}</a>` : `<span aria-current="page">${esc(machine.name)}</span>`);
    if (section) parts.push(`<span aria-current="page">${esc(section.id)} ${esc(section.t)}</span>`);
    return `<nav class="re-crumbs re-pt-crumbs" aria-label="Parts navigation">${parts.join("<span>/</span>")}</nav>`;
  }

  function viewMachine(machine) {
    setStep(2);
    const groups = [];
    for (const s of machine.sections) {
      const c = chapterOf(s.id);
      if (!groups.length || groups[groups.length - 1].chapter !== c) groups.push({ chapter: c, sections: [] });
      groups[groups.length - 1].sections.push(s);
    }
    root.innerHTML = crumbs(machine) + `
      <div class="re-pt-layout">
        ${sectionIndex(machine, null)}
        <div class="re-pt-main">
          <div class="re-section__head"><div><p class="re-eyebrow">Step 2 · ${esc(machine.models)}</p><h2 class="re-h2">${esc(machine.name)}: choose a diagram</h2></div></div>
          ${groups.map((g) => `<h3 class="re-pt-chapter">${esc(g.chapter)}</h3><div class="re-pt-diagrams">${g.sections.map((s) => `
            <a class="re-pt-diagram" href="${link({ m: machine.key, s: s.id })}">
              <span class="re-pt-diagram__art"><img src="${esc(imageFor(machine, s))}" alt="" loading="lazy"></span>
              <span class="re-pt-diagram__id">${esc(s.id)}</span>
              <span class="re-pt-diagram__title">${esc(s.t)}</span>
              <span class="re-pt-diagram__count">${s.rows.length} parts</span>
            </a>`).join("")}</div>`).join("")}
        </div>
      </div>`;
  }

  function viewSection(machine, section, callout) {
    setStep(3);
    const hotspots = (section.hs || []).map(([n, x, y]) =>
      `<button type="button" class="re-pt-hs" data-n="${esc(n)}" style="left:${x}%;top:${y}%" aria-label="Callout ${esc(n)}"></button>`).join("");
    const rows = section.rows.map((r, i) => `
      <tr data-n="${esc(r.n)}">
        <td><input type="checkbox" class="re-pt-chk" data-i="${i}" aria-label="Select ${esc(r.d)}"></td>
        <td><button type="button" class="re-pt-no" data-n="${esc(r.n)}">${esc(r.n)}</button></td>
        <td><span class="re-pt-part">${esc(r.d)}</span><span class="re-pt-pn">${esc(r.p)} · ${esc(r.q)}/assy</span></td>
        <td><input class="re-input re-pt-qty" type="number" min="1" max="999" value="1" data-qi="${i}" aria-label="Quantity of ${esc(r.d)}"></td>
        <td><button type="button" class="re-btn re-btn--ink re-btn--sm" data-add="${i}">Add</button></td>
      </tr>`).join("");
    root.innerHTML = crumbs(machine, section) + `
      <div class="re-pt-layout">
        ${sectionIndex(machine, section.id)}
        <div class="re-pt-main">
          <div class="re-pt-detail">
            <figure class="re-pt-figure">
              <figcaption class="re-pt-figure__head">
                <span><b>${esc(section.id)}</b> ${esc(section.t)}</span>
                <span class="re-pt-zoom" role="group" aria-label="Zoom">
                  <button type="button" data-zoom="-1" aria-label="Zoom out">−</button>
                  <button type="button" data-zoom="0" aria-label="Reset zoom">1:1</button>
                  <button type="button" data-zoom="1" aria-label="Zoom in">+</button>
                </span>
              </figcaption>
              <div class="re-pt-figure__view" data-pt-view>
                <div class="re-pt-stage" data-pt-stage><img src="${esc(imageFor(machine, section))}" alt="${esc(section.t)} exploded diagram">${hotspots}</div>
              </div>
              <p class="re-pt-figure__hint" data-pt-hint aria-live="polite">${hotspots ? "Click a number on the drawing to find that part in the list." : "Every part in this drawing is listed alongside."}</p>
            </figure>
            <div class="re-pt-list">
              <div class="re-pt-list__head"><h2 class="re-h3">Parts list</h2><label class="re-check"><input type="checkbox" data-pt-all> Select all</label></div>
              <div class="re-pt-list__scroll" data-pt-scroll>
                <table class="re-pt-table"><thead><tr><th></th><th scope="col">No.</th><th scope="col">Part</th><th scope="col">Qty</th><th></th></tr></thead><tbody>${rows}</tbody></table>
              </div>
              <div class="re-pt-list__foot"><span data-pt-selected>No parts selected</span><button type="button" class="re-btn re-btn--amber re-btn--sm" data-pt-add-selected disabled>Add selected to request</button></div>
            </div>
          </div>
        </div>
      </div>`;
    bindSection(machine, section);
    if (callout) highlight(callout);
  }

  function viewSearch(term) {
    setStep(1);
    // The manuals say "tire"; visitors (and the placeholder) say "tyre". Treat them as the same word.
    const norm = (text) => String(text).toLowerCase().replace(/tyre/g, "tire");
    const q = norm(term);
    const hits = [];
    for (const m of CATALOG) for (const s of m.sections) for (const r of s.rows) {
      if (norm(r.p).includes(q) || norm(r.d).includes(q)) hits.push({ m, s, r });
    }
    $("#pt-search").value = term;
    root.innerHTML = crumbs(null) + `
      <div class="re-section__head"><div><p class="re-eyebrow">Search</p><h2 class="re-h2">${hits.length.toLocaleString("en-IN")} ${hits.length === 1 ? "match" : "matches"} for “${esc(term)}”</h2></div></div>
      ${hits.length ? `<div class="re-table-wrap"><table class="re-pt-results"><thead><tr><th scope="col">Part</th><th scope="col">Machine</th><th scope="col">Diagram</th><th></th></tr></thead><tbody>${
        hits.slice(0, SEARCH_LIMIT).map(({ m, s, r }) => `<tr>
          <td><span class="re-pt-part">${esc(r.d)}</span><span class="re-pt-pn">${esc(r.p)}</span></td>
          <td>${esc(m.name)}</td><td>${esc(s.id)} ${esc(s.t)} · item ${esc(r.n)}</td>
          <td><a class="re-link" href="${link({ m: m.key, s: s.id, n: r.n })}">Show in diagram ${icon("i-arrow")}</a></td></tr>`).join("")
      }</tbody></table></div>${hits.length > SEARCH_LIMIT ? `<p class="re-small">Showing the first ${SEARCH_LIMIT}. Add more detail to narrow the search.</p>` : ""}`
      : `<div class="re-empty"><h3 class="re-h3">No parts found.</h3><p>Check the part number, try a shorter word, or send us the machine serial and a photo of the part.</p><a class="re-btn re-btn--amber" href="#contact?type=service&amp;svc=Parts">Ask our parts team</a></div>`}`;
  }

  /* ---------- diagram interaction ---------- */
  function highlight(n) {
    const rows = $$(".re-pt-table tbody tr", root);
    let first = null;
    rows.forEach((tr) => { const on = tr.dataset.n === String(n); tr.classList.toggle("is-hl", on); if (on && !first) first = tr; });
    const spots = $$(".re-pt-hs", root).filter((b) => {
      const on = b.dataset.n === String(n);
      b.classList.toggle("is-on", on);
      return on;
    });
    const hint = $("[data-pt-hint]", root);
    if (hint) {
      hint.textContent = spots.length
        ? `Item ${n} is marked on the drawing.`
        : `Item ${n} has no marker on this drawing yet. Look for the number ${n} on the drawing; the part is selected in the list.`;
    }
    if (spots.length) {
      // when zoomed in, bring the marker into view inside the drawing
      const view = $("[data-pt-view]", root);
      const box = view.getBoundingClientRect();
      const spot = spots[0].getBoundingClientRect();
      if (spot.left < box.left || spot.right > box.right || spot.top < box.top || spot.bottom > box.bottom) {
        view.scrollTo({
          left: view.scrollLeft + spot.left - box.left - box.width / 2,
          top: view.scrollTop + spot.top - box.top - box.height / 2,
          behavior: "smooth",
        });
      }
    }
    if (first) {
      const scroller = $("[data-pt-scroll]", root);
      scroller.scrollTo({ top: first.offsetTop - 64, behavior: "smooth" });
    }
  }

  function bindSection(machine, section) {
    const qty = (i) => Math.max(1, Math.min(999, parseInt($(`[data-qi="${i}"]`, root).value, 10) || 1));
    const entry = (i) => {
      const r = section.rows[i];
      return { part: r.p, name: r.d, machine: machine.name, diagram: `${section.id} ${section.t}`, item: r.n };
    };
    const selected = () => $$(".re-pt-chk:checked", root).map((c) => Number(c.dataset.i));
    const updateSelected = () => {
      const n = selected().length;
      $("[data-pt-selected]", root).textContent = n ? `${n} part${n > 1 ? "s" : ""} selected` : "No parts selected";
      $("[data-pt-add-selected]", root).disabled = !n;
    };
    let zoom = 0;
    const applyZoom = () => {
      $("[data-pt-stage]", root).style.width = `${ZOOM_STEPS[zoom] * 100}%`;
    };

    root.onclick = (event) => {
      const t = event.target;
      const hs = t.closest(".re-pt-hs, .re-pt-no");
      if (hs) { highlight(hs.dataset.n); return; }
      const z = t.closest("[data-zoom]");
      if (z) {
        const step = Number(z.dataset.zoom);
        zoom = step === 0 ? 0 : Math.max(0, Math.min(ZOOM_STEPS.length - 1, zoom + step));
        applyZoom();
        return;
      }
      const add = t.closest("[data-add]");
      if (add) {
        const i = Number(add.dataset.add);
        request.add(entry(i), qty(i));
        add.textContent = "Added";
        setTimeout(() => { add.textContent = "Add"; }, 1200);
        return;
      }
      if (t.closest("[data-pt-add-selected]")) {
        const picks = selected();
        picks.forEach((i) => request.add(entry(i), qty(i)));
        $$(".re-pt-chk", root).forEach((c) => { c.checked = false; });
        $("[data-pt-all]", root).checked = false;
        updateSelected();
        openDialog();
      }
    };
    root.onchange = (event) => {
      if (event.target.matches("[data-pt-all]")) $$(".re-pt-chk", root).forEach((c) => { c.checked = event.target.checked; });
      if (event.target.matches(".re-pt-chk, [data-pt-all]")) updateSelected();
    };
    applyZoom();
  }

  /* ---------- tray and dialog ---------- */
  function renderTray() {
    const total = request.total();
    tray.classList.toggle("is-open", total > 0);
    document.body.classList.toggle("has-pt-tray", total > 0);
    $("[data-pt-count]", tray).textContent = `${request.items.length} line${request.items.length === 1 ? "" : "s"} · ${total} item${total === 1 ? "" : "s"}`;
    if (dialog?.open) renderRequestItems();
  }

  function renderRequestItems() {
    const body = $("[data-pt-items]", dialog);
    body.innerHTML = request.items.length
      ? request.items.map((item, i) => `<tr>
          <td><span class="re-pt-part">${esc(item.name)}</span><span class="re-pt-pn">${esc(item.part)}</span></td>
          <td>${esc(item.machine)}<br><small>${esc(item.diagram)} · item ${esc(item.item)}</small></td>
          <td><input class="re-input re-pt-qty" type="number" min="1" max="999" value="${item.qty}" data-req-qty="${i}" aria-label="Quantity of ${esc(item.name)}"></td>
          <td><button type="button" class="re-pt-remove" data-req-remove="${i}" aria-label="Remove ${esc(item.name)}">×</button></td></tr>`).join("")
      : '<tr><td colspan="4">Your request is empty. Add parts from a diagram.</td></tr>';
  }

  function openDialog() {
    setStep(4);
    renderRequestItems();
    $("[data-pt-msg]", dialog).textContent = "";
    if (!dialog.open) dialog.showModal();
  }

  function requestText(fields) {
    const lines = request.items.map((item) => `- ${item.part}  ${item.name}  x${item.qty}  (${item.machine}, ${item.diagram}, item ${item.item})`);
    const optional = (label, value) => (value ? [`${label}: ${value}`] : []);
    return [
      "Parts request from the RE World website", "",
      `Name: ${fields.name}`, ...optional("Company", fields.company), `Mobile: ${fields.phone}`,
      ...optional("Email", fields.email), ...optional("Machine serial", fields.serial), "",
      "Parts:", ...lines,
    ].join("\n");
  }

  /** Same delivery as the quote form: Odoo CRM by email (or a form service), no API key. */
  function sendRequest(fields) {
    const site = window.REWorldSite || {};
    const subject = `Parts request: ${request.items.length} line${request.items.length === 1 ? "" : "s"} – ${fields.company || fields.name}`;
    const body = requestText(fields);
    if (site.formEndpoint) {
      const data = new FormData();
      data.append("_subject", subject);
      data.append("email_to", site.crmEmail || "");
      data.append("request", body);
      Object.entries(fields).forEach(([key, value]) => value && data.append(key, value));
      return fetch(site.formEndpoint, { method: "POST", body: data, headers: { Accept: "application/json" } })
        .then((response) => { if (!response.ok) throw new Error(`form endpoint ${response.status}`); });
    }
    window.location.href = `mailto:${site.crmEmail || ""}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    return Promise.resolve();
  }

  function bindDialog() {
    const form = $("[data-pt-form]", dialog);
    const message = $("[data-pt-msg]", dialog);
    $("[data-pt-open]", tray).addEventListener("click", openDialog);
    $("[data-pt-close]", dialog).addEventListener("click", () => dialog.close());
    dialog.addEventListener("click", (event) => { if (event.target === dialog) dialog.close(); });
    dialog.addEventListener("close", () => { // back to the step the page shows, without re-rendering it
      const params = readParams() || {};
      setStep(params.s ? 3 : params.m ? 2 : 1);
    });
    dialog.addEventListener("click", (event) => {
      const remove = event.target.closest("[data-req-remove]");
      if (remove) { request.items.splice(Number(remove.dataset.reqRemove), 1); request.save(); renderRequestItems(); }
    });
    dialog.addEventListener("change", (event) => {
      const input = event.target.closest("[data-req-qty]");
      if (input) { request.items[Number(input.dataset.reqQty)].qty = Math.max(1, Math.min(999, parseInt(input.value, 10) || 1)); request.save(); }
    });
    $("[data-pt-clear]", dialog).addEventListener("click", () => { request.items = []; request.save(); renderRequestItems(); });
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      $$(".re-error", form).forEach((n) => n.remove());
      $$(".is-invalid", form).forEach((n) => n.classList.remove("is-invalid"));
      if (!request.items.length) { message.textContent = "Add at least one part first."; return; }
      let first = null;
      $$("input", form).forEach((input) => {
        if (input.checkValidity()) return;
        input.classList.add("is-invalid");
        const note = document.createElement("span");
        note.className = "re-error";
        note.textContent = input.validity.valueMissing ? "Please fill this in." : "Please check this.";
        input.parentNode.appendChild(note);
        first ??= input;
      });
      if (first) { first.focus(); return; }
      const fields = Object.fromEntries(new FormData(form));
      sendRequest(fields).then(() => {
        request.items = [];
        request.save();
        renderRequestItems();
        form.reset();
        message.textContent = "Thanks, your parts request is on its way. We'll reply with price and availability.";
      }).catch(() => {
        const site = window.REWorldSite || {};
        message.textContent = `We couldn't send it. Please call ${site.phoneDisplay || "us"} or WhatsApp us.`;
      });
    });
  }

  /* ---------- routing ---------- */
  function render() {
    const params = readParams();
    if (!params || !root) return;
    root.onclick = null;
    root.onchange = null;
    if (params.q) viewSearch(params.q);
    else {
      const machine = machineByKey(params.m);
      const section = machine && machine.sections.find((s) => s.id === params.s);
      if (!machine) viewMachines();
      else if (!section) viewMachine(machine);
      else viewSection(machine, section, params.n);
    }
    if (window.REFX) window.REFX.scan(root);
  }

  function init() {
    root = $("[data-re-parts]");
    tray = $("[data-pt-tray]");
    dialog = $("[data-pt-dialog]");
    steps = $("[data-pt-steps]");
    if (!root || !CATALOG.length) return;
    $("[data-pt-search]").addEventListener("submit", (event) => {
      event.preventDefault();
      const term = $("#pt-search").value.trim();
      location.hash = term.length >= 2 ? link({ q: term }) : link({});
    });
    bindDialog();
    renderTray();
    window.addEventListener("hashchange", render);
    render();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
