/* =========================================================================
   RE World — motion layer (js/fx.js)
   -------------------------------------------------------------------------
   Adds subtle, scroll-triggered animation on top of the existing design.
   Nothing here changes the layout: elements animate in once, then behave
   exactly as before. Disabled entirely under prefers-reduced-motion, and
   every block re-scans itself through window.REFX.scan(root) after it
   renders new markup (catalogue, product page, parts, rental fleet).
   ========================================================================= */
(function () {
  "use strict";

  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");

  // Scroll progress bar — functional scroll feedback, not decoration, so it is
  // created for everyone (the global reduced-motion rule only kills animation).
  const progress = document.createElement("div");
  progress.className = "re-progress";
  progress.setAttribute("aria-hidden", "true");
  document.body.appendChild(progress);
  let progressTicking = false;
  const updateProgress = function () {
    progressTicking = false;
    const h = document.documentElement;
    const max = h.scrollHeight - h.clientHeight;
    progress.style.transform = "scaleX(" + (max > 0 ? Math.min(1, h.scrollTop / max) : 0) + ")";
  };
  window.addEventListener("scroll", function () {
    if (!progressTicking) { progressTicking = true; requestAnimationFrame(updateProgress); }
  }, { passive: true });
  window.addEventListener("resize", updateProgress, { passive: true });
  updateProgress();

  if (reduced.matches) return; // keep the page fully static for these visitors

  // Content blocks worth revealing. Kept broad: anything missing just stays put.
  // The home hero is excluded: it gets its own choreographed intro on .is-enter.
  // Add data-re-fx="left|right|zoom" on any matched element for a directional variant.
  const SELECTOR = [
    ".re-route", ".re-section__head", ".re-fam", ".re-card", ".re-news",
    ".re-cta .re-cta__row>*", ".re-pagehead", ".re-pagehead .re-lead",
    ".re-finder", ".re-ind tbody tr", ".re-ledger>div",
    ".re-steps--cards li", ".re-process li", ".re-svc", ".re-dealer",
    ".re-guides details", ".re-faq details", ".re-legal li",
    ".re-people li", ".re-timeline li", ".re-panel", ".re-empty", ".re-job-card", ".re-dept-card",
    ".re-pt-machine", ".re-pt-diagram", ".re-pt-detail", ".re-pt-index",
    ".re-rent-fleet__head", ".re-rent-why li", ".re-tabs-family",
    ".re-catalog__bar", ".re-contact li", ".re-form", ".re-pt-steps li",
    ".re-rent-buy"
  ].join(",");

  let observer = null;
  const counters = new WeakSet();

  function reveal(el) {
    el.classList.add("is-in");
    observer.unobserve(el);
    if (el.matches(".re-ledger dd")) countUp(el);
  }

  // Animate big ledger numbers ("1,500+", "387") once, keeping suffixes like "+".
  function countUp(el) {
    if (counters.has(el)) return;
    counters.add(el);
    const raw = el.textContent.trim();
    const digits = raw.replace(/[^\d]/g, "");
    const target = parseInt(digits, 10);
    const about = el.matches(".re-hero-number");
    // The About page statistics (.re-hero-number) always count up, the founding year included.
    // Elsewhere, skip years and small counts; only animate figures with a comma or 5+ digits.
    if (!target || !(about || raw.includes(",") || digits.length >= 5)) return;
    // Keep whatever sits before the first digit and after the last one ("+", "%"). The comma inside
    // "1,500" must not be counted as a digit, or the suffix picks up a stray "0".
    const prefix = raw.slice(0, raw.search(/\d/));
    const suffix = raw.slice(raw.search(/\d\D*$/) + 1);
    // The About statistics fade in as they start, so hold them at 0 until they can be seen.
    const dur = about ? 1600 : 1100;
    const t0 = performance.now() + (about ? 500 : 0);
    // Group digits only if the original did, so the year ends as "2017" and not "2,017".
    const fmt = (n) => (raw.includes(",") || digits.length >= 5 ? n.toLocaleString("en-IN") : String(n));
    // Hold the final width while counting, so the columns don't shift as digits are added.
    el.style.minWidth = getComputedStyle(el).width;
    const tick = (t) => {
      const p = Math.max(0, Math.min(1, (t - t0) / dur));
      const eased = 1 - Math.pow(1 - p, 3);
      el.textContent = prefix + fmt(Math.round(target * eased)) + suffix;
      if (p < 1) requestAnimationFrame(tick);
      else el.style.minWidth = "";
    };
    requestAnimationFrame(tick);
  }

  function observeCounters(root) {
    const els = (root || document).querySelectorAll(".re-ledger dd");
    els.forEach((el) => {
      if (el.__fxCounter) return;
      el.__fxCounter = true;
      observer.observe(el);
    });
  }

  function scan(root) {
    if (!observer) return;
    const scope = root || document;
    const perParent = new Map();
    scope.querySelectorAll(SELECTOR).forEach((el) => {
      if (el.__fxSeen || el.classList.contains("is-in")) return;
      el.__fxSeen = true;
      el.classList.add("re-fx");
      const variant = el.getAttribute("data-re-fx");
      if (variant) el.classList.add("re-fx--" + variant);
      const parent = el.parentElement;
      const i = perParent.get(parent) || 0;
      perParent.set(parent, i + 1);
      // Stagger siblings a touch so grids cascade instead of popping in together.
      el.style.setProperty("--re-d", Math.min(i, 8) * 45 + "ms");
      observer.observe(el);
    });
    observeCounters(scope);
  }

  function boot() {
    document.documentElement.classList.add("re-motion");
    observer = new IntersectionObserver(
      (entries) => entries.forEach((e) => { if (e.isIntersecting) reveal(e.target); }),
      { rootMargin: "0px 0px -6% 0px", threshold: 0.12 }
    );
    scan(document);
  }

  window.REFX = { scan };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
