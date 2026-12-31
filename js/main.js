/* =========================================================================
   RE World — front-end behaviour
   Every block below is a self-contained "interaction" bound to a
   [data-re="name"] element. In Odoo 19 each one becomes an Interaction class
   registered in registry.category("public.interactions") — see ODOO-GUIDE.md.
   Only the ROUTER block is preview-only (Odoo serves real pages instead).
   ========================================================================= */
(function () {
  "use strict";

  /* ---------- 1. Site settings: replace with the real numbers ---------- */
  const CONFIG = {
    phoneDisplay: "+91 74560 25602",   // TODO: real sales / breakdown number
    phone: "+917456025602",
    whatsapp: "917456025602",          // TODO: WhatsApp Business number, digits only
    whatsappText: "Hello RE team, I'd like a quote.",
    email: "info@rentease.co",       // TODO: confirm address
    // Requests from the website's forms become leads in this Odoo's CRM.
    odooUrl: "https://rentease-international-llp1.odoo.com",
    // Careers requests are emailed here instead, once careersSignature is set. Odoo only emails an address it has signed: the signature is the
    // hidden website_form_signature field of an Odoo form whose recipient is exactly this address (see SYNC-GUIDE.md).
    careersEmail: "hr1@rentease.co",
    careersSignature: ""
  };

  // Read-only settings other scripts share, so contact details live in one place.
  window.REWorldSite = Object.freeze({
    sendToOdoo: sendToOdoo,
    phoneDisplay: CONFIG.phoneDisplay, phone: CONFIG.phone, whatsapp: CONFIG.whatsapp,
  });

  /* Creates a CRM lead through Odoo's public website form (the one its own /get-a-quote page uses),
     so no key or password is involved. lead: { name, contact_name, partner_name, phone, email_from, description }.
     Odoo doesn't let other sites read its answer (no CORS), so this rejects only when Odoo can't be reached. */
  function sendToOdoo(lead) { return postOdooForm("crm.lead", lead); }

  function postOdooForm(model, values) {
    const data = new FormData();
    Object.keys(values).forEach(function (key) { if (values[key]) data.append(key, values[key]); });
    return fetch(CONFIG.odooUrl + "/website/form/" + model, { method: "POST", mode: "no-cors", credentials: "omit", body: data });
  }

  /* ---------- 2. Product data (in Odoo this comes from Sales > Products) ---------- */
  const TYPES = {
    scissor: { label: "Scissor lift", icon: "i-scissor", blurb: "Electric scissor lift for fit-out, MEP and maintenance on firm, level floors. Quiet and emission-free indoors." },
    mast:    { label: "Vertical mast lift", icon: "i-mast", blurb: "Compact vertical mast for one-person tasks in aisles, plant rooms and other tight spaces." },
    artic:   { label: "Articulated boom", icon: "i-artic", blurb: "Articulated boom that reaches up and over obstacles such as pipe racks, ducting and machinery." },
    tele:    { label: "Telescopic boom", icon: "i-tele", blurb: "Straight telescopic boom for the most height and outreach where there is a clear line to the work." },
    spider:  { label: "Spider lift", icon: "i-spider", blurb: "Tracked spider lift that fits through narrow access and sets up on outriggers on delicate or uneven ground." },
    truck:   { label: "Truck-mounted lift", icon: "i-truck", blurb: "Boom on a road-going truck chassis. Drives between jobs and sets up quickly for street, façade and utility work." },
    pallet:  { label: "Pallet truck", icon: "i-pallet", blurb: "Battery pallet truck for moving loads in warehouses and plants." },
    weld:    { label: "Welding equipment", icon: "i-weld", blurb: "Welding equipment from the RE-Weld range." },
    forklift: { label: "Forklift", icon: "i-pallet", blurb: "Forklift from the RE-Move range." },
    stacker: { label: "Stacker", icon: "i-mast", blurb: "Stacker from the RE-Move range." },
    duct:    { label: "Duct lift", icon: "i-mast", blurb: "Duct lift for raising ducts, pipes and panels into place." },
    deck:    { label: "Deck rider", icon: "i-scissor", blurb: "Ride-on deck platform." },
    climber: { label: "Mast climber", icon: "i-mast", blurb: "Mast climbing work platform for façade work." },
    power:   { label: "Power station", icon: "i-power", blurb: "Site power from the RE-Power range." }
  };
  const POWER = { lithium: "Lithium battery", battery: "Battery electric", electric: "Electric", diesel: "Diesel", hybrid: "Hybrid" };

  // Products live in js/products-data.js (edit them with admin.html).
  // A draft saved in admin.html replaces them in that browser only, so it can be checked before publishing.
  // Drafts expire after 24h so stale local data can never hide Odoo publish/unpublish changes.
  const DRAFT_KEY = "re-world:products-draft";
  const DRAFT_AT_KEY = DRAFT_KEY + ":at";
  const DRAFT_TTL = 24 * 60 * 60 * 1000;
  const PRODUCTS = (function () {
    try {
      // Visitors never have a draft, so nothing is saved for them.
      if (!localStorage.getItem(DRAFT_KEY)) {
        localStorage.removeItem(DRAFT_AT_KEY);
        return Array.isArray(window.RE_PRODUCTS) ? window.RE_PRODUCTS : [];
      }
      let at = parseInt(localStorage.getItem(DRAFT_AT_KEY) || "0", 10);
      if (!at) { // draft saved before timestamps existed: give it one grace period, then it expires
        at = Date.now();
        try { localStorage.setItem(DRAFT_AT_KEY, String(at)); } catch (e) { /* ignore */ }
      }
      if (Date.now() - at < DRAFT_TTL) {
        const draft = JSON.parse(localStorage.getItem(DRAFT_KEY));
        if (Array.isArray(draft)) { window.__reProductsDraft = true; return draft; }
      } else {
        try { localStorage.removeItem(DRAFT_KEY); localStorage.removeItem(DRAFT_AT_KEY); } catch (e) { /* ignore */ }
      }
    } catch (e) { /* no storage or bad draft: use the published list */ }
    // No slice(): this stays the same array as window.RE_PRODUCTS so js/sync-watch.js
    // can refresh it in place when newer data arrives from Odoo.
    return Array.isArray(window.RE_PRODUCTS) ? window.RE_PRODUCTS : [];
  })();
  PRODUCTS.forEach(function (p) { p.name = p.name || p.id; });
  const byId = function (id) { return PRODUCTS.find(function (p) { return p.id === id; }); };
  const hLabel = function (p) { return p.hText || (p.h ? p.h + " m" : "—"); };
  const typeOf = function (p) { return TYPES[p.type] || { label: "Equipment", icon: "i-power", blurb: "" }; };
  // Extra specifications from Odoo, without the ones the site already shows in its own words.
  const extraKeys = function (p) { return Object.keys(p.extra || {}).filter(function (k) { return !(p.power && k === "Power"); }); };
  const productArt = function (p, fallbackIcon) {
    return p.image ? '<img src="' + esc(p.image) + '" alt="' + esc(brandName(p.name)) + '" loading="lazy">' : icon(fallbackIcon);
  };

  const LOCATIONS = [
    { name: "Navi Mumbai head office and depot", kind: "Head office", area: "Nerul MIDC, Navi Mumbai, Maharashtra", region: "West", services: ["Sales", "Rental", "Service", "Training", "Parts"] },
    { name: "Mumbai depot", kind: "Depot", area: "Khalapur, Raigad, Maharashtra", region: "West", services: ["Sales", "Rental", "Service"] },
    { name: "Bangalore depot", kind: "Depot", area: "Dasanapura Hobli, Bangalore, Karnataka", region: "South", services: ["Sales", "Rental", "Service"] },
    { name: "Gujarat depot", kind: "Depot", area: "Sanand, Ahmedabad, Gujarat", region: "West", services: ["Sales", "Rental", "Service"] },
    { name: "Kolkata depot", kind: "Depot", area: "Singur, Hooghly, West Bengal", region: "East", services: ["Sales", "Rental", "Service"] },
    { name: "Noida depot", kind: "Depot", area: "Greater Noida, Uttar Pradesh", region: "North", services: ["Sales", "Rental", "Service"] },
    { name: "Indore depot", kind: "Depot", area: "Rau Pithampur Road, Indore, Madhya Pradesh", region: "Central", services: ["Sales", "Rental", "Service"] },
    { name: "Haripuram depot", kind: "Depot", area: "Haripuram, Andhra Pradesh", region: "South", services: ["Rental", "Service"] }
  ];

  /* ---------- helpers ---------- */
  const $ = function (s, r) { return (r || document).querySelector(s); };
  const $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  // Range names are shown with a hyphen (RE-Lift, RE-Used). The data and the links keep Odoo's own category names.
  const brandName = function (s) { return String(s).replace(/\bRE ?(Lift|Move|Weld|Power|Used|Parts)\b/g, "RE-$1"); };
  const esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  const icon = function (id, cls) { return '<svg class="' + (cls || "") + '" aria-hidden="true"><use href="#' + id + '"/></svg>'; };
  const waLink = function (text) { return "https://wa.me/" + CONFIG.whatsapp + "?text=" + encodeURIComponent(text || CONFIG.whatsappText); };

  const registry = {};
  function register(name, fn) { registry[name] = fn; }
  function start(root) {
    $$("[data-re]", root).forEach(function (el) {
      const fn = registry[el.dataset.re];
      if (!fn || el.__reStarted) return;
      el.__reStarted = true;
      try { fn(el); }
      catch (err) { console.error("RE World: could not start the " + el.dataset.re + " block", err); } // one broken block must not stop the rest
    });
  }
  const bus = new EventTarget();

  /* ---------- 3. Contact details everywhere ---------- */
  function applyConfig(root) {
    $$('[data-cfg="phone"]', root).forEach(function (a) {
      a.href = "tel:" + CONFIG.phone;
      if (/^\+91$/.test(a.textContent.trim())) a.textContent = CONFIG.phoneDisplay;
    });
    $$('[data-cfg="whatsapp"]', root).forEach(function (a) { a.href = waLink(); });
    $$('[data-cfg="email"]', root).forEach(function (a) { a.href = "mailto:" + CONFIG.email; });
    $$('[data-cfg-text="email"]', root).forEach(function (s) { s.textContent = CONFIG.email; });
  }

  /* ---------- 4. Header: mega menus, mobile menu, scrolled state ---------- */
  register("nav", function (header) {
    const burger = $(".re-burger", header);
    const nav = $(".re-nav", header);
    const items = $$(".has-mega", header);
    const closeAll = function (except) {
      items.forEach(function (li) {
        if (li === except) return;
        li.classList.remove("is-open");
        $(".re-nav__trigger", li).setAttribute("aria-expanded", "false");
      });
    };
    items.forEach(function (li) {
      const btn = $(".re-nav__trigger", li);
      btn.addEventListener("click", function () {
        const open = !li.classList.contains("is-open");
        closeAll(li);
        li.classList.toggle("is-open", open);
        btn.setAttribute("aria-expanded", String(open));
      });
      if (window.matchMedia("(hover:hover) and (min-width:1100px)").matches) {
        let t;
        li.addEventListener("mouseenter", function () { clearTimeout(t); closeAll(li); li.classList.add("is-open"); btn.setAttribute("aria-expanded", "true"); });
        li.addEventListener("mouseleave", function () { t = setTimeout(function () { li.classList.remove("is-open"); btn.setAttribute("aria-expanded", "false"); }, 120); });
      }
    });
    const setMobile = function (open) {
      if (open) nav.style.top = Math.max(0, header.getBoundingClientRect().bottom) + "px";
      nav.classList.toggle("is-open", open);
      burger.setAttribute("aria-expanded", String(open));
      burger.setAttribute("aria-label", open ? "Close menu" : "Open menu");
      document.body.classList.toggle("re-nav-open", open);
    };
    burger.addEventListener("click", function () { setMobile(!nav.classList.contains("is-open")); });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") { closeAll(); setMobile(false); } });
    document.addEventListener("click", function (e) { if (!header.contains(e.target)) closeAll(); });
    header.addEventListener("click", function (e) { if (e.target.closest(".re-mega a, .re-nav__item > a, .re-logo")) { closeAll(); setMobile(false); } });
    const onScroll = function () { header.classList.toggle("is-scrolled", window.scrollY > 8); };
    window.addEventListener("scroll", onScroll, { passive: true }); onScroll();
    bus.addEventListener("route", function (e) {
      // Index of each header item: 0 Buy, 1 Rent, 2 Services, 3 Depots, 4 Safety, 5 Careers, 6 Company
      const map = { buy: 0, product: 0, parts: 0, rent: 1, services: 2, dealers: 3, safety: 4, careers: 5, about: 6 };
      $$(".re-nav__item", header).forEach(function (li, i) { li.classList.toggle("is-active", map[e.detail.page] === i); });
    });
  });

  /* ---------- 5. Height ruler (home hero) ---------- */
  register("ruler", function (fig) {
    const track = $(".re-ruler__track", fig);
    const out = $(".re-ruler__readout", fig);
    const MAX = 60;
    const picks = ["RE08ES", "RE12ES", "RE17AJLI", "RE29AJLI", "RE30HY", "RETM36", "RE40SJLI", "RETM60"].map(byId).filter(function (p) { return p && p.h; });
    let html = "";
    let tickIdx = 0;
    for (let m = 0; m <= MAX; m += 5) {
      const major = m % 10 === 0;
      html += '<span class="re-ruler__tick' + (major ? " re-ruler__tick--major" : "") + '" style="bottom:' + (m / MAX * 100) + "%;--rt:" + (tickIdx++ * 14) + 'ms">' + (major ? "<span>" + m + " m</span>" : "") + "</span>";
    }
    picks.forEach(function (p, i) {
      const len = 26 + (i % 2) * 70;
      html += '<button type="button" class="re-ruler__mark" style="bottom:' + (p.h / MAX * 100) + "%;--len:" + len + "px;--rd:" + (750 + i * 55) + 'ms" data-id="' + p.id + '"><b>' + esc(brandName(p.name)) + "</b><em>" + p.h + " m</em></button>";
    });
    track.innerHTML = html;
    const show = function (p) {
      $$(".re-ruler__mark", track).forEach(function (b) { b.classList.toggle("is-active", b.dataset.id === p.id); });
      const floors = Math.round(p.h / 3);
      out.innerHTML = "<strong>" + esc(brandName(p.name)) + "</strong>" +
        '<a href="#product?m=' + p.id + '">View machine</a>' +
        "<span>" + typeOf(p).label + " · " + hLabel(p) + " class · about " + floors + " storeys</span>";
    };
    track.addEventListener("click", function (e) {
      const b = e.target.closest(".re-ruler__mark"); if (!b) return;
      const p = byId(b.dataset.id);
      if (b.classList.contains("is-active")) { location.hash = "#product?m=" + p.id; return; }
      show(p);
    });
    track.addEventListener("mouseover", function (e) { const b = e.target.closest(".re-ruler__mark"); if (b) show(byId(b.dataset.id)); });
    track.addEventListener("focusin", function (e) { const b = e.target.closest(".re-ruler__mark"); if (b) show(byId(b.dataset.id)); });
    const def = byId("RETM36") || byId("RE30HY") || picks[0];
    if (def) show(def);
  });

  /* ---------- 6. Lift finder ---------- */
  function suggest(q) {
    const access = PRODUCTS.filter(function (p) { return p.family === "RELift"; });
    const electric = function (p) { return p.power !== "diesel"; };
    const fits = access.filter(function (p) {
      if (p.h < q.h) return false;
      // indoors (or both): no diesel exhaust, no road truck
      if (q.where !== "outdoor" && (!electric(p) || p.type === "truck")) return false;
      // rough ground: slab machines are out; diesel booms, spiders and truck mounts stay
      if (q.ground === "rough" && (p.type === "scissor" || p.type === "mast" || (electric(p) && p.type !== "spider"))) return false;
      if (q.ground === "light" && ["spider", "mast", "scissor"].indexOf(p.type) === -1) return false;
      if (q.over === "yes" && ["scissor", "mast", "tele"].indexOf(p.type) !== -1) return false;
      return true;
    });
    const rank = function (p) {
      let s = (p.h - q.h) * 2;
      if (q.over === "no" && (p.type === "scissor" || p.type === "mast")) s -= 6;
      if (q.ground === "light" && p.type === "spider") s -= 4;
      if (q.where === "both" && (p.power === "lithium" || p.power === "hybrid")) s -= 3;
      return s;
    };
    return fits.sort(function (a, b) { return rank(a) - rank(b); }).slice(0, 3);
  }
  register("finder", function (form) {
    const out = $(".re-finder__result", form);
    const hOut = $(".re-finder__h", form);
    const run = function () {
      const fd = new FormData(form);
      const q = { h: +fd.get("h"), where: fd.get("where"), ground: fd.get("ground"), over: fd.get("over") };
      hOut.textContent = q.h + " m";
      const list = suggest(q);
      if (!list.length) {
        out.innerHTML = "<h3>No standard match</h3><p>Nothing in the standard range covers all four answers. Our application team can suggest an alternative or a combination of machines.</p>" +
          '<a class="re-btn re-btn--amber" href="#contact?type=buy&amp;msg=' + encodeURIComponent("Lift finder: " + q.h + " m, " + q.where + ", " + q.ground + " ground, reach over: " + q.over) + '">Ask the application team</a>';
        return;
      }
      out.innerHTML = "<h3>Shortlist · " + list.length + (list.length === 1 ? " machine" : " machines") + "</h3><ul class=\"re-picks\">" +
        list.map(function (p, i) {
          return '<li><a class="re-pick' + (i === 0 ? " re-pick--first" : "") + '" href="#product?m=' + p.id + '">' +
            (i === 0 ? '<span class="re-pick__tag">Closest fit</span>' : '<span class="re-pick__tag">Also fits</span>') +
            icon(typeOf(p).icon) + "<strong>" + esc(brandName(p.name)) + "</strong><span>" + [typeOf(p).label, hLabel(p), POWER[p.power]].filter(Boolean).join(" · ") + "</span></a></li>";
        }).join("") + "</ul>";
    };
    form.addEventListener("input", run);
    run();
  });

  /* ---------- 7. Compare store (shared by catalogue and tray) ---------- */
  const compare = {
    ids: [],
    toggle: function (id, on) {
      const i = this.ids.indexOf(id);
      if (on && i === -1) { if (this.ids.length >= 3) return false; this.ids.push(id); }
      if (!on && i !== -1) this.ids.splice(i, 1);
      bus.dispatchEvent(new CustomEvent("compare")); return true;
    },
    clear: function () { this.ids = []; bus.dispatchEvent(new CustomEvent("compare")); }
  };

  /* ---------- 8. Catalogue ---------- */
  function productCard(p) {
    const t = typeOf(p);
    const specs = [];
    if (p.h) specs.push(["Height class", hLabel(p)]);
    if (p.power) specs.push(["Power", POWER[p.power]]);
    extraKeys(p).slice(0, 1).forEach(function (k) { specs.push([k, p.extra[k]]); });
    const checked = compare.ids.indexOf(p.id) !== -1 ? " checked" : "";
    return '<article class="re-card">' +
      '<a class="re-card__art" href="#product?m=' + p.id + '" tabindex="-1" aria-hidden="true">' + productArt(p, t.icon) + '<span class="re-card__fam">' + esc(brandName(p.family)) + "</span></a>" +
      '<div class="re-card__body"><p class="re-card__type">' + t.label + "</p>" +
      '<h3 class="re-card__model"><a href="#product?m=' + p.id + '">' + esc(brandName(p.name)) + "</a>" + (p.suffix ? "<small>" + esc(p.suffix) + "</small>" : "") + "</h3>" +
      '<dl class="re-card__specs">' + specs.map(function (s) { return "<div><dt>" + esc(s[0]) + "</dt><dd>" + esc(s[1]) + "</dd></div>"; }).join("") + "</dl>" +
      '<div class="re-card__actions"><a class="re-btn re-btn--ink re-btn--sm" href="#contact?type=buy&amp;model=' + encodeURIComponent(brandName(p.name)) + '">Get price</a>' +
      '<a class="re-link" href="#product?m=' + p.id + '">Details</a>' +
      '<label class="re-check"><input type="checkbox" data-compare="' + p.id + '"' + checked + "> Compare</label></div></div></article>";
  }

  register("catalog", function (root) {
    const tabs = $('[data-re="catalog-family"]');
    const grid = $("[data-grid]", root);
    const more = $("[data-more]", root);
    const PAGE_SIZE = 24;
    const count = $(".re-catalog__count", root);
    const typeBox = $('[data-filter="type"]', root);
    const powerBox = $('[data-filter="power"]', root);
    const qInput = $('[data-filter="q"]', root);
    const minh = $('select[name="minh"]', root);
    const sort = $('select[name="sort"]', root);
    const state = { family: "all", types: [], powers: [], q: "", limit: PAGE_SIZE };

    const buildFilters = function () {
      typeBox.innerHTML = Object.keys(TYPES).map(function (k) {
        const n = PRODUCTS.filter(function (p) { return p.type === k; }).length;
        return n ? '<label class="re-check"><input type="checkbox" value="' + k + '"> ' + TYPES[k].label + "<small>" + n + "</small></label>" : "";
      }).join("");
      powerBox.innerHTML = Object.keys(POWER).map(function (k) {
        const n = PRODUCTS.filter(function (p) { return p.power === k; }).length;
        return '<label class="re-check"><input type="checkbox" value="' + k + '"> ' + POWER[k] + "<small>" + n + "</small></label>";
      }).join("");
    };
    buildFilters();

    // Everything a visitor might type: model, full Odoo name, family, type, power, specs.
    const haystack = function (p) {
      const parts = [p.name, p.id, p.fullName, p.family, brandName(p.name), brandName(p.family), p.description, hLabel(p)];
      const t = typeOf(p);
      parts.push(t.label);
      if (p.power) parts.push(POWER[p.power] || p.power);
      if (p.extra) Object.keys(p.extra).forEach(function (k) { parts.push(k, p.extra[k]); });
      return parts.join(" ").toLowerCase();
    };

    const emptyFor = {
      "RE Used": ["Used stock changes every week.", "Tell us the type and height you need and we'll send you this week's list of inspected ex-fleet machines on WhatsApp.", "Get the used list"],
      "RE Power": ["Power stations are quoted to your site's load.", "Tell us what you need to run and for how long, and we'll recommend a model.", "Ask about RE-Power"]
    };

    const render = function () {
      const h = +minh.value;
      const q = state.q.trim().toLowerCase();
      let list = PRODUCTS.filter(function (p) {
        return (state.family === "all" || p.family === state.family) &&
          (!state.types.length || state.types.indexOf(p.type) !== -1) &&
          (!state.powers.length || state.powers.indexOf(p.power) !== -1) &&
          (!h || (p.h && p.h >= h)) &&
          (!q || haystack(p).indexOf(q) !== -1);
      });
      const s = sort.value;
      list.sort(function (a, b) {
        if (s === "name") return a.name.localeCompare(b.name);
        if (!a.h !== !b.h) return a.h ? -1 : 1; // machines without a height class go last
        if (!a.h) return a.name.localeCompare(b.name);
        return s === "h-desc" ? b.h - a.h : a.h - b.h;
      });
      count.textContent = list.length + (list.length === 1 ? " machine" : " machines");
      $$("button", tabs).forEach(function (b) { b.setAttribute("aria-selected", String(b.dataset.family === state.family)); });
      const paint = function (html) {
        grid.innerHTML = html;
        grid.classList.remove("is-refresh"); void grid.offsetWidth; grid.classList.add("is-refresh");
        if (window.REFX) window.REFX.scan(grid);
      };
      more.hidden = true;
      if (!list.length) {
        const e = emptyFor[state.family] || ["No machines match those filters.", "Clear a filter, or tell us the job and we'll suggest a machine.", "Ask our team"];
        paint('<div class="re-empty"><h3 class="re-h3">' + e[0] + "</h3><p>" + e[1] + '</p><div class="re-actions"><a class="re-btn re-btn--amber" href="' + waLink(e[2] + " (" + brandName(state.family) + ")") + '" target="_blank" rel="noopener">' + icon("i-chat", "re-ico") + e[2] + ' on WhatsApp</a><a class="re-btn re-btn--line" href="#contact?type=buy">Use the quote form</a></div></div>');
        return;
      }
      // The first machines only; the button under the list shows more. New filters start again.
      const view = [state.family, state.types, state.powers, h, q, s].join("|");
      if (view !== state.view) { state.view = view; state.limit = PAGE_SIZE; }
      const shown = Math.min(state.limit, list.length);
      more.hidden = shown === list.length;
      $(".re-more__count", more).textContent = "Showing " + shown + " of " + list.length;
      let html = list.slice(0, shown).map(productCard).join("");
      if (state.family === "RE Move" || (state.family === "all" && state.types.indexOf("pallet") !== -1)) {
        html += '<div class="re-card re-card--info"><p class="re-eyebrow">Also in RE-Move</p><h3 class="re-h3">Forklifts, stackers and duct lifts</h3><p class="re-small">Ask for current models and lead times.</p><a class="re-link" href="#contact?type=buy&amp;equip=RE-Move material handling">Ask about RE-Move ' + icon("i-arrow", "re-ico") + "</a></div>";
      }
      paint(html);
    };

    $("button", more).addEventListener("click", function () {
      const from = state.limit;
      state.limit += PAGE_SIZE;
      render();
      const next = $$(".re-card__model a", grid)[from];
      if (next) next.focus({ preventScroll: true });
    });
    tabs.addEventListener("click", function (e) { const b = e.target.closest("button"); if (!b) return; state.family = b.dataset.family; render(); });
    let qTimer;
    qInput.addEventListener("input", function () {
      clearTimeout(qTimer);
      qTimer = setTimeout(function () { state.q = qInput.value; render(); }, 120);
    });
    root.addEventListener("change", function (e) {
      const t = e.target;
      if (t.dataset.compare) {
        if (!compare.toggle(t.dataset.compare, t.checked)) { t.checked = false; alertOnce(t); }
        return;
      }
      state.types = $$("input:checked", typeBox).map(function (i) { return i.value; });
      state.powers = $$("input:checked", powerBox).map(function (i) { return i.value; });
      render();
    });
    $('[data-action="clear"]', root).addEventListener("click", function () {
      $$("input", typeBox).concat($$("input", powerBox)).forEach(function (i) { i.checked = false; });
      minh.value = "0"; state.types = []; state.powers = []; state.q = ""; qInput.value = ""; render();
    });
    function alertOnce(input) {
      const lab = input.closest("label"); const old = lab.lastChild.textContent;
      lab.lastChild.textContent = " Max 3"; setTimeout(function () { lab.lastChild.textContent = old; }, 1400);
    }
    bus.addEventListener("compare", function () { $$("[data-compare]", grid).forEach(function (c) { c.checked = compare.ids.indexOf(c.dataset.compare) !== -1; }); });
    // Drawn only once the Buy page is opened, so the home page search engines read isn't
    // filled with hundreds of hidden product cards and spare parts.
    let opened = false;
    bus.addEventListener("route", function (e) {
      if (e.detail.page !== "buy") return;
      opened = true;
      const p = e.detail.params;
      state.family = p.family || "all";
      state.types = p.type ? [p.type] : [];
      state.powers = [];
      $$("input", typeBox).forEach(function (i) { i.checked = state.types.indexOf(i.value) !== -1; });
      $$("input", powerBox).forEach(function (i) { i.checked = false; });
      minh.value = "0";
      state.q = ""; qInput.value = "";
      render();
    });
    // Newer product data from Odoo (js/live-data.js): rebuild filters and redraw.
    window.addEventListener("re:odata", function () { buildFilters(); if (opened) render(); });
  });

  /* ---------- 9. Compare tray ---------- */
  register("compare", function (root) {
    const chips = $(".re-compare__chips", root);
    const dlg = $("dialog", root);
    const table = $("table", dlg);
    const update = function () {
      compare.ids = compare.ids.filter(function (id) { return byId(id); }); // drop products unpublished since they were picked
      const on = compare.ids.length > 0;
      root.classList.toggle("is-open", on);
      document.body.classList.toggle("has-compare", on);
      chips.innerHTML = compare.ids.map(function (id) { return "<li>" + esc(brandName(byId(id).name)) + (byId(id).suffix ? " " + byId(id).suffix : "") + ' <button type="button" data-remove="' + id + '" aria-label="Remove ' + esc(brandName(byId(id).name)) + '">×</button></li>'; }).join("");
      $('[data-action="open"]', root).disabled = compare.ids.length < 2;
    };
    root.addEventListener("click", function (e) {
      const r = e.target.closest("[data-remove]"); if (r) { compare.toggle(r.dataset.remove, false); return; }
      const a = e.target.closest("[data-action]"); if (!a) return;
      if (a.dataset.action === "clear") compare.clear();
      if (a.dataset.action === "close") dlg.close();
      if (a.dataset.action === "open") {
        const ps = compare.ids.map(byId);
        const keys = {};
        ps.forEach(function (p) { extraKeys(p).forEach(function (k) { keys[k] = 1; }); });
        const rows = [["Family", function (p) { return brandName(p.family); }], ["Type", function (p) { return typeOf(p).label; }], ["Height class", hLabel], ["Power", function (p) { return POWER[p.power] || "—"; }]]
          .concat(Object.keys(keys).map(function (k) { return [k, function (p) { return (p.extra && p.extra[k]) || "—"; }]; }));
        table.innerHTML = "<thead><tr><th></th>" + ps.map(function (p) { return '<th scope="col">' + esc(brandName(p.name)) + (p.suffix ? " " + esc(p.suffix) : "") + "</th>"; }).join("") + "</tr></thead><tbody>" +
          rows.map(function (r) { return '<tr><th scope="row">' + esc(r[0]) + "</th>" + ps.map(function (p) { return "<td>" + esc(r[1](p)) + "</td>"; }).join("") + "</tr>"; }).join("") +
          '<tr><th scope="row"></th>' + ps.map(function (p) { return '<td><a class="re-btn re-btn--ink re-btn--sm" href="#contact?type=buy&amp;model=' + encodeURIComponent(brandName(p.name)) + '">Get price</a></td>'; }).join("") + "</tr></tbody>";
        dlg.showModal();
      }
    });
    dlg.addEventListener("click", function (e) { if (e.target === dlg) dlg.close(); if (e.target.closest("a")) dlg.close(); });
    bus.addEventListener("compare", update);
    update();
  });

  /* ---------- 10. Product page ---------- */
  register("product", function (root) {
    bus.addEventListener("route", function (e) {
      if (e.detail.page !== "product") return;
      const wanted = e.detail.params.m;
      const p = wanted ? byId(wanted) : (byId("RETM36") || PRODUCTS[0]);
      // A specific product that isn't in the data was unpublished in Odoo (or never existed):
      // show an honest "gone" state instead of silently swapping in a different machine.
      if (wanted && !p) {
        document.title = "Product no longer listed | RE World";
        root.innerHTML = '<section class="re-product"><div class="container"><nav class="re-crumbs" aria-label="Breadcrumb"><a href="#home">Home</a><span>/</span><a href="#buy">Buy</a><span>/</span><span aria-current="page">Product</span></nav>' +
          '<div class="re-empty"><h2 class="re-h3">This machine is no longer listed.</h2><p>It may have been unpublished or sold. Browse the current range or tell us what you need and we\'ll suggest a machine.</p>' +
          '<div class="re-actions"><a class="re-btn re-btn--amber" href="#buy">Browse equipment</a><a class="re-btn re-btn--line" href="#contact?type=buy">Ask our team</a></div></div></div></section>';
        if (window.REFX) window.REFX.scan(root);
        return;
      }
      if (!p) { root.innerHTML = '<section class="re-product"><div class="container"><p>No products are published yet.</p></div></section>'; return; }
      const t = typeOf(p);
      document.title = brandName(p.name) + " " + t.label.toLowerCase() + " | RE World";
      const rows = [["Model", brandName(p.name) + (p.suffix ? " (" + p.suffix + ")" : "")], ["Family", brandName(p.family)], ["Type", t.label]];
      if (p.h) rows.push(["Height class", hLabel(p)]);
      if (p.power) rows.push(["Power", POWER[p.power]]);
      extraKeys(p).forEach(function (k) { rows.push([k, p.extra[k]]); });
      const key = [["Height class", hLabel(p)], ["Power", POWER[p.power] || "—"], ["Family", brandName(p.family)]];
      const related = PRODUCTS.filter(function (x) { return x.type === p.type && x.id !== p.id; }).slice(0, 3);
      root.innerHTML =
        '<section class="re-product"><div class="container">' +
        '<nav class="re-crumbs" aria-label="Breadcrumb"><a href="#home">Home</a><span>/</span><a href="#buy?family=' + encodeURIComponent(p.family) + '">' + esc(brandName(p.family)) + '</a><span>/</span><span aria-current="page">' + esc(brandName(p.name)) + "</span></nav>" +
        '<div class="row g-5"><div class="col-lg-6"><div class="re-product__art">' + productArt(p, t.icon) +
        '<div class="re-product__plate"><span>' + esc(brandName(p.name)) + "</span><span>" + t.label + "</span></div>" +
        (p.image ? "" : '<p class="re-product__photo-note">Product photos and video go here.</p>') + '</div></div>' +
        '<div class="col-lg-6"><p class="re-product__type">' + t.label + "</p><h1>" + esc(brandName(p.name)) + (p.suffix ? ' <small class="re-muted" style="font-size:.45em">' + esc(p.suffix) + "</small>" : "") + "</h1>" +
        '<p class="re-lead">' + esc(p.description || t.blurb) + "</p>" +
        '<dl class="re-ledger">' + key.map(function (k) { return "<div><dt>" + k[0] + "</dt><dd>" + esc(k[1]) + "</dd></div>"; }).join("") + "</dl>" +
        '<div class="re-actions"><a class="re-btn re-btn--amber re-btn--lg" href="#contact?type=buy&amp;model=' + encodeURIComponent(brandName(p.name)) + '">Get a price</a>' +
        (p.family === "RELift" ? '<a class="re-btn re-btn--line re-btn--lg" href="#contact?type=rent&amp;model=' + encodeURIComponent(brandName(p.name)) + '">Rent this machine</a>' : "") +
        '<a class="re-btn re-btn--line re-btn--lg" href="' + waLink("Hi, I'd like details on the " + brandName(p.name)) + '" target="_blank" rel="noopener">' + icon("i-chat", "re-ico") + "WhatsApp</a></div>" +
        '<div class="re-tabs" data-re="tabs"><div class="re-tabs__list" role="tablist" aria-label="Product information">' +
        '<button role="tab" id="pt-spec" aria-controls="pp-spec" aria-selected="true">Specifications</button>' +
        '<button role="tab" id="pt-doc" aria-controls="pp-doc" aria-selected="false" tabindex="-1">Documents</button>' +
        '<button role="tab" id="pt-sup" aria-controls="pp-sup" aria-selected="false" tabindex="-1">Support</button></div>' +
        '<div class="re-tabs__panel" role="tabpanel" id="pp-spec" aria-labelledby="pt-spec"><table class="re-spec"><tbody>' +
        rows.map(function (r) { return '<tr><th scope="row">' + esc(r[0]) + "</th><td>" + esc(r[1]) + "</td></tr>"; }).join("") +
        '</tbody></table><p class="re-small">Need outreach, load chart or dimensions? <a href="#contact?type=buy&amp;model=' + encodeURIComponent(brandName(p.name)) + '&amp;msg=' + encodeURIComponent("Please send the full spec sheet") + '">Request the full spec sheet</a>.</p></div>' +
        '<div class="re-tabs__panel" role="tabpanel" id="pp-doc" aria-labelledby="pt-doc" hidden><ul class="re-ticks"><li>Spec sheet and load chart</li><li>Operator manual</li><li>Service schedule</li></ul>' +
        '<a class="re-btn re-btn--ink" href="#contact?type=buy&amp;model=' + encodeURIComponent(brandName(p.name)) + '&amp;msg=' + encodeURIComponent("Please send the documents") + '">Send me the documents</a></div>' +
        '<div class="re-tabs__panel" role="tabpanel" id="pp-sup" aria-labelledby="pt-sup" hidden><ul class="re-ticks"><li>Manufacturer-backed warranty</li><li>Genuine parts from RE</li><li>Maintenance plans and 24/7 breakdown line</li><li>Operator and demonstration training on delivery</li></ul>' +
        '<a class="re-link" href="#services">See services ' + icon("i-arrow", "re-ico") + "</a></div></div></div></div>" +
        (related.length ? '<div class="re-section__head" style="margin-top:4rem"><div><p class="re-eyebrow">Same type</p><h2 class="re-h2">Related machines</h2></div></div><div class="re-grid">' + related.map(productCard).join("") + "</div>" : "") +
        "</div></section>";
      start(root);
      if (window.REFX) window.REFX.scan(root);
    });
  });

  /* ---------- 11. Tabs (accessible, arrow keys) ---------- */
  register("tabs", function (root) {
    const tabs = $$('[role="tab"]', root);
    const select = function (tab) {
      tabs.forEach(function (t) {
        const on = t === tab;
        t.setAttribute("aria-selected", String(on));
        t.tabIndex = on ? 0 : -1;
        document.getElementById(t.getAttribute("aria-controls")).hidden = !on;
      });
    };
    tabs.forEach(function (t, i) {
      t.addEventListener("click", function () { select(t); });
      t.addEventListener("keydown", function (e) {
        const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
        if (!d) return; e.preventDefault();
        const n = tabs[(i + d + tabs.length) % tabs.length]; select(n); n.focus();
      });
    });
  });

  /* ---------- 12. Depot / dealer finder ---------- */
  register("dealers", function (root) {
    const q = $("#dealer-q", root);
    const list = $("[data-list]", root);
    const count = $("[data-count]", root);
    const render = function () {
      const term = q.value.trim().toLowerCase();
      const svc = ($('input[name="ds"]:checked', root) || {}).value;
      const res = LOCATIONS.filter(function (l) {
        const hay = (l.name + " " + l.area + " " + l.region + " " + l.services.join(" ")).toLowerCase();
        return (!term || hay.indexOf(term) !== -1) && (!svc || l.services.indexOf(svc) !== -1);
      });
      count.textContent = res.length + (res.length === 1 ? " location" : " locations");
      list.innerHTML = res.length ? res.map(function (l) {
        return '<li class="re-dealer" data-re-fx="right"><div><span class="re-dealer__kind">' + esc(l.kind) + "</span><h3>" + esc(l.name) + "</h3><address>" + esc(l.area) + '</address><ul class="re-tags">' +
          l.services.map(function (s) { return "<li>" + s + "</li>"; }).join("") + '</ul></div><div class="re-dealer__actions">' +
          '<a class="re-btn re-btn--ink re-btn--sm" href="https://www.google.com/maps/search/?api=1&amp;query=' + encodeURIComponent(l.area) + '" target="_blank" rel="noopener">' + icon("i-pin", "re-ico") + "Directions</a>" +
          '<a class="re-link" href="tel:' + CONFIG.phone + '">Call</a></div></li>';
      }).join("") : '<li class="re-dealer"><div><h3>No location matches that search.</h3><address>Try another city, or call us. We deliver to more than 200 cities from these depots.</address></div></li>';
      if (window.REFX) window.REFX.scan(list);
    };
    root.addEventListener("input", render);
    render();
  });

  /* ---------- 12b. Quote delivery: a lead in Odoo CRM ---------- */
  const QUOTE_LABELS = { request_type: "Request type", equipment: "Equipment", model: "Model", quantity: "Quantity", height: "Working height (m)",
    start_date: "Start date", duration: "Duration", service: "Service", machine: "Machine", course: "Course", people: "Participants",
    region: "Region", business: "Business", name: "Name", company: "Company", phone: "Mobile", email: "Email", site: "Site / city",
    message: "Message", whatsapp_ok: "Reply on WhatsApp" };

  /* Careers requests: Odoo emails them, with the resume attached, to CONFIG.careersEmail.
     Until careersSignature is set they become CRM leads like the other requests, with the resume attached to the lead. */
  function sendCareers(fields, get, resume) {
    const subject = "Careers application – " + get("Name");
    const lines = fields.concat([["Resume file", resume ? resume.name + " (attached)" : "Not provided"]]);
    if (!CONFIG.careersSignature) {
      return sendToOdoo({
        name: subject, contact_name: get("Name"), partner_name: get("Company"), phone: get("Mobile"), email_from: get("Email"),
        description: lines.map(function (f) { return f[0] + ": " + f[1]; }).join("\n"), Resume: resume,
      });
    }
    const mail = {
      email_to: CONFIG.careersEmail, website_form_signature: CONFIG.careersSignature,
      subject: subject, email_from: get("Email"), Resume: resume,
    };
    // Odoo lists every other field in the email body as "label : value", and adds email_from itself.
    lines.forEach(function (f) { if (f[0] !== QUOTE_LABELS.email) mail[f[0]] = f[1]; });
    return postOdooForm("mail.mail", mail);
  }

  function quoteFields(form) {
    const fields = [];
    $$("input,select,textarea", form).forEach(function (el) {
      if (el.disabled || !el.name || el.name === "re_check" || el.type === "file" || (el.type === "radio" && !el.checked)) return;
      const label = el.type === "radio" && el.id ? form.querySelector('label[for="' + el.id + '"]') : null;
      const value = el.type === "checkbox" ? (el.checked ? "Yes" : "No") : label ? label.textContent.trim() : el.value.trim();
      if (value) fields.push([QUOTE_LABELS[el.name] || el.name, value]);
    });
    return fields;
  }

  // Hidden field that people never see: only automated spam fills it in.
  function looksLikeSpam(form) { const trap = $('[name="re_check"]', form); return !!(trap && trap.value); }

  function sendQuote(form) {
    if (looksLikeSpam(form)) return Promise.resolve();
    const fields = quoteFields(form);
    const get = function (label) { const f = fields.find(function (x) { return x[0] === label; }); return f ? f[1] : ""; };
    const subject = "Website request: " + (get("Request type") || "quote") + (get("Model") || get("Equipment") ? " – " + (get("Model") || get("Equipment")) : "") + " – " + (get("Company") || get("Name"));
    const body = fields.map(function (f) { return f[0] + ": " + f[1]; }).join("\n");
    if ($('input[name="request_type"]:checked', form).value === "careers") {
      return sendCareers(fields, get, $("#f-resume", form).files[0]);
    }
    return sendToOdoo({
      name: subject, contact_name: get("Name"), partner_name: get("Company"),
      phone: get("Mobile"), email_from: get("Email"), description: body,
    });
  }

  /* Newsletter sign-ups (News page) arrive as CRM leads named "Newsletter sign-up". To use an Odoo mailing
     list instead, post { email, name, list_ids } to /website/form/mailing.contact with the list's id. */
  register("newsletter", function (form) {
    const input = $('input[type="email"]', form), button = $('button[type="submit"]', form), msg = $(".re-newsletter__msg", form);
    form.addEventListener("submit", function () {
      const email = input.value.trim();
      if (looksLikeSpam(form)) { form.reset(); return; }
      button.disabled = true;
      sendToOdoo({ name: "Newsletter sign-up – " + email, email_from: email, description: "Signed up for the newsletter on the website's News page." })
        .then(function () { form.reset(); msg.textContent = "Thanks, you're signed up."; })
        .catch(function () { msg.textContent = "We couldn't sign you up just now. Please try again later."; })
        .finally(function () { button.disabled = false; });
    });
  });

  /* ---------- 12c. Home news from the Odoo blog (js/news-data.js) ---------- */
  // Blog summaries open by repeating the post title, which the card already shows.
  function newsSummary(post) {
    const s = String(post.summary || "");
    return post.title && s.indexOf(post.title) === 0 ? s.slice(post.title.length).trim() : s;
  }
  function renderNews() {
    if (!renderNews.bound) {
      renderNews.bound = true;
      window.addEventListener("re:odata", renderNews); // newer posts from Odoo
    }
    const row = $("[data-re-news]");
    const posts = Array.isArray(window.RE_NEWS) ? window.RE_NEWS.slice(0, 3) : [];
    if (!row || !posts.length) return; // keep the static cards
    const month = new Intl.DateTimeFormat("en-IN", { month: "short", year: "numeric" });
    row.innerHTML = posts.map(function (post) {
      const date = post.date ? new Date(post.date + "T00:00:00") : null;
      return '<div class="col-md-4"><article class="re-news">' +
        (date ? '<time datetime="' + esc(post.date) + '">' + month.format(date) + "</time>" : "") +
        '<h3><a href="' + esc(post.url) + '" target="_blank" rel="noopener">' + esc(post.title) + "</a></h3><p>" + esc(newsSummary(post)) + "</p></article></div>";
    }).join("");
    if (window.REFX) window.REFX.scan(row);
  }

  /* ---------- 13. Quote / contact form ---------- */
  register("form", function (form) {
    const done = $(".re-form__done", form);
    const blocks = $$("[data-show-for]", form);
    const setType = function (type) {
      blocks.forEach(function (b) {
        const on = b.dataset.showFor.split(" ").indexOf(type) !== -1;
        b.hidden = !on;
        $$("input,select,textarea", b).forEach(function (i) { i.disabled = !on; });
      });
    };
    form.addEventListener("change", function (e) { if (e.target.name === "request_type") setType(e.target.value); });
    const clearErr = function (el) { el.classList.remove("is-invalid"); const m = el.parentNode.querySelector(".re-error"); if (m) m.remove(); };
    form.addEventListener("input", function (e) { if (e.target.classList.contains("is-invalid")) clearErr(e.target); });
    const showErr = function (el, text) {
      el.classList.add("is-invalid");
      const m = document.createElement("span"); m.className = "re-error"; m.textContent = text;
      el.parentNode.appendChild(m);
    };
    const resume = $("#f-resume", form);
    resume.addEventListener("change", function () {
      const file = resume.files[0];
      resume.setCustomValidity(!file ? "" : !/\.pdf$/i.test(file.name) ? "Please choose a PDF file." :
        file.size > 5 * 1024 * 1024 ? "This file is over 5 MB. Please choose a smaller PDF." : "");
      clearErr(resume);
      if (resume.validationMessage) showErr(resume, resume.validationMessage);
    });
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      let first = null;
      $$("input,select,textarea", form).forEach(function (el) {
        if (el.disabled) return;
        clearErr(el);
        if (!el.checkValidity()) {
          showErr(el, el.validity.valueMissing ? "Please fill this in." : el.validity.customError ? el.validationMessage : "Please check this.");
          first = first || el;
        }
      });
      if (first) { first.focus(); return; }
      const sendBtn = form.querySelector('button[type="submit"]');
      sendBtn.disabled = true; // one press, one lead
      sendQuote(form).then(function () {
        $$(".row, fieldset", form).forEach(function (n) { n.hidden = true; });
        resume.value = ""; // don't attach it again to a second request
        done.hidden = false; done.focus();
      }).catch(function () {
        const m = document.createElement("span"); m.className = "re-error";
        m.textContent = "We couldn't send your request. Please WhatsApp or call us.";
        sendBtn.parentNode.appendChild(m);
      }).finally(function () { sendBtn.disabled = false; });
    });
    bus.addEventListener("route", function (ev) {
      if (ev.detail.page !== "contact") return;
      const p = ev.detail.params;
      $$(".row, fieldset", form).forEach(function (n) { n.hidden = false; });
      done.hidden = true;
      const type = p.type || "buy";
      const radio = $('input[name="request_type"][value="' + type + '"]', form);
      if (radio) radio.checked = true;
      setType(type);
      if (p.model) { const m = $("#f-model", form); if (m) m.value = p.model; }
      if (p.equip) {
        $$('select[name="equipment"]', form).forEach(function (s) { Array.prototype.forEach.call(s.options, function (o) { if (o.text === brandName(p.equip)) s.value = o.value || o.text; }); });
      }
      if (p.svc) $("#f-svc", form).value = p.svc;
      if (p.course) $("#f-course", form).value = p.course;
      const msg = $("#f-msg", form);
      msg.value = p.msg || (type === "rent" && p.model ? "Rental enquiry for " + p.model : "");
    });
    setType("buy");
  });

  /* ---------- 14. ROUTER — preview only. Odoo serves each page at its own URL. ---------- */
  // Decode one piece of a link. A malformed %-sequence must not break the page.
  function unpct(s) { try { return decodeURIComponent(s); } catch (e) { return s; } }
  function route() {
    // Split the address first, then decode each piece, so an encoded "&" or "?" inside a value stays put.
    const raw = location.hash.slice(1);
    const cut = raw.indexOf("?");
    const page = unpct(cut === -1 ? raw : raw.slice(0, cut)) || "home";
    const target = Array.prototype.find.call($$(".re-page"), function (pg) { return pg.dataset.page === page; });
    if (!target) return; // e.g. #main skip link
    const params = {};
    if (cut !== -1) raw.slice(cut + 1).split("&").forEach(function (kv) {
      if (!kv) return;
      const i = kv.indexOf("=");
      params[unpct(i === -1 ? kv : kv.slice(0, i))] = unpct(i === -1 ? "" : kv.slice(i + 1));
    });
    $$(".re-page").forEach(function (pg) { pg.hidden = pg !== target; });
    target.classList.remove("is-enter"); void target.offsetWidth; target.classList.add("is-enter");
    document.title = target.dataset.title || document.title;
    bus.dispatchEvent(new CustomEvent("route", { detail: { page: page, params: params } }));
    applyConfig(target);
    if (params.s) {
      const el = document.getElementById(params.s);
      if (el) {
        requestAnimationFrame(function () {
          el.scrollIntoView({ behavior: "smooth", block: "start" });
          el.classList.remove("is-flash"); void el.offsetWidth; el.classList.add("is-flash");
        });
        return;
      }
    }
    window.scrollTo(0, 0);
  }

  /* ---------- cookie choice ----------
     Asks every visitor to accept or reject optional cookies, and adds a "Cookie settings" link to each footer.
     The site sets no optional cookies today. Anything added later (Google Analytics, ad pixels...) must load only through
       window.REConsent.whenAccepted(function () { ...load it here... });
     and must be listed in cookie-policy.html. */
  const COOKIE_KEY = "re-world:cookie-choice";
  const COOKIE_TTL = 365 * 24 * 60 * 60 * 1000; // ask again after a year
  let cookieChoice = (function () {
    try {
      const saved = JSON.parse(localStorage.getItem(COOKIE_KEY));
      if (saved && (saved.choice === "accepted" || saved.choice === "rejected") && Date.now() - saved.at < COOKIE_TTL) return saved.choice;
    } catch (e) { /* no storage: ask on each page */ }
    return "";
  })();
  const onCookiesAccepted = [];
  window.REConsent = Object.freeze({
    choice: function () { return cookieChoice; }, // "accepted", "rejected" or "" (not chosen yet)
    whenAccepted: function (fn) { if (cookieChoice === "accepted") fn(); else onCookiesAccepted.push(fn); }
  });

  function setupCookieChoice() {
    const policyLink = $('.re-footer__base a[href$="cookie-policy.html"]');
    const policyHref = policyLink ? policyLink.getAttribute("href") : "cookie-policy.html";
    let box = null;
    let opener = null;

    function fit() { // keeps the WhatsApp button clear of the box on phones
      if (box) document.documentElement.style.setProperty("--re-cookie-h", box.offsetHeight + "px");
    }
    function close() {
      box.remove();
      box = null;
      document.body.classList.remove("has-cookie-box");
      window.removeEventListener("resize", fit);
      if (opener) opener.focus();
      opener = null;
    }
    function choose(choice) {
      const withdrawn = cookieChoice === "accepted" && choice === "rejected";
      cookieChoice = choice;
      try { localStorage.setItem(COOKIE_KEY, JSON.stringify({ choice: choice, at: Date.now() })); } catch (e) { /* ignore */ }
      close();
      if (choice === "accepted") onCookiesAccepted.splice(0).forEach(function (fn) { fn(); });
      if (withdrawn) location.reload(); // stops anything that was already running
    }
    function open(from) {
      opener = from || null;
      if (!box) {
        box = document.createElement("section");
        box.className = "re-cookie";
        box.tabIndex = -1;
        box.setAttribute("aria-labelledby", "re-cookie-title");
        box.innerHTML = '<h2 class="re-cookie__title" id="re-cookie-title">Your cookie choice</h2>' +
          '<p>Can we use optional cookies on this website, for example to count visits? If you reject, we save only what the site needs to work. Read our <a href="' + esc(policyHref) + '">cookie policy</a>.</p>' +
          (cookieChoice ? '<p class="re-cookie__now">Your current choice: <strong>' + cookieChoice + '</strong></p>' : '') +
          '<div class="re-cookie__actions"><button type="button" class="re-btn re-btn--ink" data-cookie="rejected">Reject</button>' +
          '<button type="button" class="re-btn re-btn--amber" data-cookie="accepted">Accept</button></div>';
        $$("[data-cookie]", box).forEach(function (button) {
          button.addEventListener("click", function () { choose(button.dataset.cookie); });
        });
        const skip = $(".re-skip");
        if (skip) skip.after(box); else document.body.prepend(box);
        document.body.classList.add("has-cookie-box");
        window.addEventListener("resize", fit);
        fit();
      }
      if (from) box.focus();
    }

    if (policyLink) {
      const item = document.createElement("li");
      item.innerHTML = '<button type="button" class="re-cookie-link">Cookie settings</button>';
      policyLink.closest("li").after(item);
    }
    $$(".re-cookie-link").forEach(function (link) {
      link.hidden = false;
      link.addEventListener("click", function () { open(link); });
    });
    if (!cookieChoice) open();
  }

  /* ---------- boot ---------- */
  /* Shown only in the browser that has an unpublished draft from admin.html. */
  function showDraftNotice() {
    if (!window.__reProductsDraft) return;
    const bar = document.createElement("div");
    bar.className = "re-draft-bar";
    bar.setAttribute("role", "status");
    bar.innerHTML = '<span>Draft preview: you are seeing unpublished products from admin.html (this browser only).</span>' +
      '<a href="admin.html">Back to admin</a><button type="button">Show published</button>';
    bar.querySelector("button").addEventListener("click", function () {
      try { localStorage.removeItem(DRAFT_KEY); } catch (e) { /* ignore */ }
      location.reload();
    });
    document.body.prepend(bar);
  }

  /* ---------- 11. Careers page ---------- */
  register("career-filter", function (root) {
    const CAREERS = Array.isArray(window.RE_CAREERS) ? window.RE_CAREERS : [];
    // The job list and its count sit beside the filter panel, not inside it, so look them up page-wide.
    const jobsGrid = document.querySelector("[data-career-jobs]");
    const jobCount = document.getElementById("career-job-count");
    if (!jobsGrid || !jobCount) return;
    const deptCards = document.querySelectorAll(".re-dept-card");
    const filterInputs = $$("input[name='cdept']", root);
    let currentDept = "";

    function renderJobs(dept) {
      const filtered = dept ? CAREERS.filter(function (j) { return j.department === dept; }) : CAREERS;
      jobCount.textContent = filtered.length + " position" + (filtered.length !== 1 ? "s" : "");
      document.getElementById("career-count").textContent = CAREERS.length;
      jobsGrid.innerHTML = filtered.length ? filtered.map(function (job) {
        return '<article class="re-job-card">' +
          '<div class="re-job-card__main">' +
            '<h3><a href="' + esc(job.applyUrl) + '" target="_blank" rel="noopener">' + esc(job.title) + '</a></h3>' +
            '<div class="re-job-card__meta">' +
              '<span>' + esc(job.department) + '</span>' +
              '<span>' + esc(job.type) + '</span>' +
              '<span>' + esc(job.location) + '</span>' +
            '</div>' +
            '<p class="re-job-card__desc">' + esc(job.description) + '</p>' +
            (job.requirements ? '<div class="re-job-card__req"><strong>Requirements:</strong>' + esc(job.requirements) + '</div>' : '') +
            '<div class="re-job-card__apply"><a class="re-link" href="' + esc(job.applyUrl) + '" target="_blank" rel="noopener">Apply for this role <svg class="re-ico" aria-hidden="true"><use href="#i-arrow"/></svg></a></div>' +
          '</div>' +
          '<div class="re-job-card__openings">' + job.openings + ' opening' + (job.openings !== 1 ? 's' : '') + '</div>' +
        '</article>';
      }).join("") : '<p>' + (dept ? "No open positions in this department right now." : "No open positions right now. Please check back soon.") + '</p>';
      jobsGrid.classList.remove("is-refresh"); void jobsGrid.offsetWidth; jobsGrid.classList.add("is-refresh");
      if (window.REFX) window.REFX.scan(jobsGrid);
    }

    filterInputs.forEach(function (input) {
      input.addEventListener("change", function () {
        if (this.checked) {
          currentDept = this.value;
          filterInputs.forEach(function (i) { i.checked = i === input; });
          renderJobs(currentDept);
        }
      });
    });

    deptCards.forEach(function (card) {
      card.addEventListener("click", function () {
        const dept = this.dataset.dept;
        currentDept = dept;
        filterInputs.forEach(function (i) { i.checked = i.value === dept; });
        renderJobs(dept);
        document.getElementById("career-jobs").scrollIntoView({ behavior: "smooth" });
      });
    });

    renderJobs("");
    window.addEventListener("re:odata", function () { renderJobs(currentDept); }); // new postings from Odoo
  });

  document.addEventListener("DOMContentLoaded", function () {
    showDraftNotice();
    setupCookieChoice();
    renderNews();
    applyConfig(document);
    start(document);
    window.addEventListener("hashchange", route);
    route();

    // Statistics animation on scroll
    const statsSection = document.querySelector(".re-stats");
    if (statsSection) {
      const statItems = document.querySelectorAll(".re-ledger--animate .re-ledger__item");
      const observer = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            statItems.forEach(function (item, index) {
              setTimeout(function () {
                // Reveal only. The number count-up is handled by js/fx.js, which
                // skips years and keeps the final text (e.g. "1,500+") intact.
                item.classList.add("is-visible");
              }, index * 100);
            });
            observer.unobserve(entry.target);
          }
        });
      }, { threshold: 0.2 });
      observer.observe(statsSection);
    }
  });
})();
