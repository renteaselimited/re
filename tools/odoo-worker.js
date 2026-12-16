/**
 * RE World — Odoo live sync worker (Cloudflare Worker, NO API key)
 * -------------------------------------------------------------------------
 * Replicates tools/sync_odoo.py inside a Cloudflare Worker:
 *
 *   Cron (every minute)  ->  scrape Odoo's PUBLIC shop pages (same pages any
 *                            visitor sees; no login, no API key)
 *   GET /api/version     ->  tiny {synced_at, counts} stamp the site polls
 *   GET /api/catalog     ->  {products, rentals, news} ready for the site
 *   GET /api/refresh     ->  manual re-sync (returns a summary)
 *   GET /health          ->  liveness check
 *
 * How publish/unpublish stays fast:
 *   - Listing pages are re-scraped every cron run, so a product appearing or
 *     disappearing in Odoo shows up within ~1 minute.
 *   - Product DETAIL pages (specs, description, photos) are cached in KV and
 *     only re-fetched when the product is new, its listing name/image changed,
 *     or the cache is older than 24h.
 *   - KV writes happen ONLY when the catalog actually changed, so the free
 *     tier's 1,000 writes/day is never approached.
 *
 * DEPLOY (browser only — no wrangler, no Node, no SSH):
 *   1. dash.cloudflare.com -> Workers & Pages -> Create -> "Hello World" -> Deploy.
 *   2. Open the worker -> Edit code -> delete everything -> paste THIS file -> Deploy.
 *   3. Settings -> Bindings -> Add -> KV Namespace -> create "re-world-cache",
 *      binding name MUST be  RE_KV  -> Save.
 *   4. Settings -> Triggers -> Cron Triggers -> Add -> schedule:  * * * * *
 *   5. Copy the workers.dev URL, e.g. https://re-world-sync.<you>.workers.dev
 *   6. Put that URL into js/sync-watch.js -> WORKER_URL.
 * -------------------------------------------------------------------------
 */

const ODOO = "https://rentease-international-llp1.odoo.com";

const FAMILIES = [
  { name: "RELift", url: "/shop/category/relift-59" },
  { name: "RELift - Boom", url: "/shop/category/relift-boom-lift-67" },
  { name: "RELift - Scissor", url: "/shop/category/relift-scissor-lift-71" },
  { name: "RELift - Vertical", url: "/shop/category/relift-vertical-lift-74" },
  { name: "RELift - Spider", url: "/shop/category/relift-spider-lift-72" },
  { name: "RELift - Truck Mounted", url: "/shop/category/relift-truck-mounted-lift-81" },
  { name: "RE Move", url: "/shop/category/re-move-86" },
  { name: "RE Move - Pallet Truck", url: "/shop/category/relift-pallet-truck-70" },
  { name: "RE Move - Forklift", url: "/shop/category/relift-forklift-69" },
  { name: "RE Move - Stacker", url: "/shop/category/relift-stacker-lift-73" },
  { name: "RE Move - Duct Lift", url: "/shop/category/relift-duct-lift-87" },
  { name: "RE Weld", url: "/shop/category/re-weld-60" },
  { name: "RE Power", url: "/shop/category/e-power-station-84" },
  { name: "RE Power", url: "/shop/category/re-power-solutions-83" },
  { name: "RE Parts", url: "/shop/category/re-parts-61" },
  { name: "RE Used", url: "/shop/category/re-used-58" },
  { name: "RE Used - Boom", url: "/shop/category/re-used-boom-lift-63" },
  { name: "RE Used - Scissor", url: "/shop/category/re-used-scissor-lift-64" },
  { name: "RE Used - Vertical", url: "/shop/category/re-used-vertical-lift-66" },
  { name: "RE Used - Spider", url: "/shop/category/re-used-spider-lift-65" },
];
const RENT_CATEGORIES = [
  { key: "boom", name: "Boom Lift", url: "/shop/category/rentease-boom-lift-75" },
  { key: "scissor", name: "Scissor Lift", url: "/shop/category/rentease-scissor-lift-78" },
  { key: "vertical", name: "Vertical Lift", url: "/shop/category/rentease-vertical-lift-77" },
  { key: "spider", name: "Spider Lift", url: "/shop/category/rentease-spider-lift-79" },
  { key: "deck", name: "Deck Rider Lift", url: "/shop/category/rentease-deck-rider-76" },
  { key: "climber", name: "Mast Climber Lift", url: "/shop/category/rentease-mast-climber-88" },
  { key: "truck", name: "Truck Mounted Lift", url: "/shop/category/rentease-truck-mounted-lift-89" },
];
const BLOG_FEED = "/blog/resources-32/feed";
const NEWS_LIMIT = 6;
const MAX_PAGES = 50;
const MIN_PRODUCTS = 5;
const MIN_RENTALS = 5;
const MAX_DROP_RATIO = 0.5;
const PAGE_TTL_MS = 24 * 60 * 60 * 1000;   // re-read a product page at least daily
const BATCH = 8;                            // concurrent Odoo fetches
const UA = "RE-World-site-sync/2.0 (+https://www.re-world.com)";

const TYPE_RULES = [
  ["truck", /truck[\s-]*mounted/i], ["spider", /spider/i], ["scissor", /scissor/i],
  ["climber", /mast\s*climber/i], ["deck", /deck\s*rider/i],
  ["mast", /vertical|\b[sd]vm\b|\d[sd]vm\b|single\s*mast|double\s*mast/i],
  ["tele", /\bstr(aight)?\b|telescop/i], ["artic", /\bart(iculat\w*)?\b|boom/i],
  ["pallet", /pallet/i], ["forklift", /fork\s*lift/i], ["stacker", /stacker/i], ["duct", /duct/i],
  ["weld", /weld|\barc\s*\d/i], ["power", /power\s*station|e[\s-]*power/i],
];
const POWER_RULES = [
  ["hybrid", /hybrid|\d+hy\b/i], ["lithium", /lithium|\d+[a-z]*li\b|\bli\b/i],
  ["diesel", /diesel|\bred\d|\d+d[sa]?\b/i], ["battery", /battery/i], ["electric", /electric|\d+es\b/i],
];
const NO_HEIGHT_TYPES = new Set(["pallet", "forklift", "stacker", "weld", "power"]);
const firstMatch = (rules, text) => { const hit = rules.find(([, re]) => re.test(text)); return hit ? hit[0] : null; };
const modelCode = (name) => {
  const tokens = name.toUpperCase().match(/\bRE[A-Z]*\d[A-Z0-9.-]*\b/g) || [];
  return tokens.find((t) => t !== "RELIFT") || null;
};
function describe(name) {
  const kind = firstMatch(TYPE_RULES, name);
  let h = null;
  if (!NO_HEIGHT_TYPES.has(kind)) {
    const m = name.match(/(\d+(?:\.\d+)?)\s*m\b/i);
    if (m) h = parseFloat(m[1]);
    if (h !== null && Number.isInteger(h)) h = int0(h);
  }
  return { model: modelCode(name), type: kind, power: firstMatch(POWER_RULES, name), h };
}
const int0 = (n) => Math.trunc(n);

function uniqueIds(products) {
  const seen = {};
  for (const p of products) {
    const base = p.id;
    if (base in seen) {
      p.id = `${base}-${(p.suffix || "V").toUpperCase()[0]}${String(p.odooUrl || "").split("-").pop()}`;
    }
    seen[p.id] = true;
  }
  return products;
}
const cleanRentalName = (name) =>
  name.replace(/^\s*\[[^\]]*\]\s*/, "").replace(/\s*\(\s*\d+\s*\)/, "")
    .split(/\s+/).map((w) => (w.length > 3 && w === w.toUpperCase() && /^[A-Z]+$/.test(w) ? w[0] + w.slice(1).toLowerCase() : w)).join(" ").trim();
function rentalCode(name, slug) {
  const m = name.match(/^\s*\[([^\]]+)\]/);
  if (m) return m[1].replace(/\s+/g, "").toUpperCase();
  const tokens = slug.split("-");
  const hAt = tokens.findIndex((t) => /^\d+(\.\d+)?m$/.test(t));
  const code = (hAt === -1 ? tokens.slice(0, 1) : tokens.slice(0, hAt)).join("").toUpperCase();
  return code.startsWith("RENT") ? code : null;
}

/* ---------- small HTML helpers ---------- */
const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", mdash: "—", ndash: "–", reg: "®", copy: "©" };
function decodeEntities(s) {
  return String(s || "").replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (m, e) => {
    if (e[0] === "#") {
      const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e] !== undefined ? ENTITIES[e] : m;
  });
}
const stripTags = (s) => decodeEntities(String(s || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ")).trim();
const abs = (path) => (path && /^https?:/i.test(path) ? path : ODOO + "/" + String(path || "").replace(/^\/+/, ""));
const attrOf = (tag, name) => {
  const m = tag.match(new RegExp(name + '="([^"]*)"', "i")) || tag.match(new RegExp(name + "='([^']*)'", "i"));
  return m ? decodeEntities(m[1]) : "";
};

/* ---------- fetching ---------- */
async function fetchText(path) {
  const res = await fetch(abs(path), { headers: { "User-Agent": UA, Accept: "text/html,application/xml" }, signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${path}`);
  return res.text();
}
async function pool(items, size, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (i < items.length) { const idx = i++; out[idx] = await fn(items[idx], idx); }
  }));
  return out;
}

/* ---------- listing pages ---------- */
const RE_PRODUCT_PATH = /^\/shop\/(?:[^/?#]+\/)?([a-z0-9-]+-(\d+))\/?$/i;
const RE_ANCHOR = /<a\b[^>]*>[\s\S]*?<\/a>/gi;
const RE_PAGE_LINK = /<a\b[^>]*href="([^"]*\/page\/\d+[^"]*)"/gi;
const RE_IMG = /<img\b[^>]*>/gi;

function productRef(href) {
  let path;
  try { path = new URL(href, ODOO).pathname; } catch { return null; }
  if (path.startsWith("/shop/category/") || path.includes("/page/")) return null;
  const m = path.match(RE_PRODUCT_PATH);
  return m ? { slug: m[1], odooId: parseInt(m[2], 10), path: `/shop/${m[1]}` } : null;
}

function anchors(html) {
  const list = [];
  RE_ANCHOR.lastIndex = 0;
  let m;
  while ((m = RE_ANCHOR.exec(html))) {
    const open = m[0].slice(0, m[0].indexOf(">") + 1);
    const href = attrOf(open, "href");
    const inner = m[0].slice(m[0].indexOf(">") + 1, m[0].lastIndexOf("</a>"));
    list.push({ href, inner, title: attrOf(open, "title") });
  }
  return list;
}

function cardImage(formHtml) {
  RE_IMG.lastIndex = 0;
  let m;
  while ((m = RE_IMG.exec(formHtml))) {
    const src = attrOf(m[0], "src") || attrOf(m[0], "data-src");
    if (src && src.includes("/web/image/")) return src;
  }
  return "";
}

/** Product cards on one shop page -> Map slug -> {slug, odooId, path, name, img}. */
function readListing(html) {
  const found = new Map();
  const anchorName = (a) => {
    let name = stripTags(a.inner);
    if (!name) {
      const imgAlt = (a.inner.match(/alt="([^"]*)"/i) || [])[1];
      name = decodeEntities(a.title || imgAlt || "").trim();
    }
    return name;
  };

  // Primary: anchors inside product-card forms (same scope as the Python sync).
  const forms = html.match(/<form\b[^>]*class="[^"]*oe_product_cart[^"]*"[\s\S]*?<\/form>/gi) || [];
  for (const form of forms) {
    const img = cardImage(form);
    for (const a of anchors(form)) {
      const r = productRef(a.href);
      if (r && !found.has(r.slug)) {
        const name = anchorName(a);
        if (name) found.set(r.slug, { ...r, name, img });
      }
    }
  }
  // Fallback (markup changed): any product link with text anywhere on the page.
  if (found.size === 0) {
    for (const a of anchors(html)) {
      const ref = productRef(a.href);
      if (!ref || found.has(ref.slug)) continue;
      const name = anchorName(a);
      if (name) found.set(ref.slug, { ...ref, name, img: "" });
    }
  }
  return [...found.values()];
}

function pageLinks(html, categoryPath) {
  // Highest page number linked (Odoo shows '... 47' — linked pages alone skip
  // the middle ones, so every page up to the highest must be fetched).
  let highest = 1;
  const prefix = categoryPath.replace(/\/+$/, "") + "/page/";
  RE_PAGE_LINK.lastIndex = 0;
  let m;
  while ((m = RE_PAGE_LINK.exec(html))) {
    try {
      const p = new URL(m[1], ODOO).pathname;
      const n = parseInt((p.match(/\/page\/(\d+)/) || [0, 0])[1], 10);
      if (p.startsWith(prefix) && n > highest) highest = n;
    } catch { /* ignore */ }
  }
  return highest;
}

async function readFamily(cat) {
  const firstHtml = await fetchText(cat.url);
  const total = Math.min(pageLinks(firstHtml, cat.url), MAX_PAGES);
  const urls = [cat.url];
  for (let p = 2; p <= total; p++) urls.push(`${cat.url.replace(/\/+$/, "")}/page/${p}`);
  const docs = await pool(urls, BATCH, (u) => fetchText(u).catch(() => null));
  const items = [];
  const seen = new Set();
  for (const doc of docs) {
    if (!doc) continue;
    for (const item of readListing(doc)) {
      if (!seen.has(item.slug)) { seen.add(item.slug); items.push({ ...item, family: cat.name, cat: cat.key }); }
    }
  }
  return items;
}

/* ---------- product page ---------- */
function firstH1(html) {
  const h1s = [...html.matchAll(/<h1\b[^>]*>[\s\S]*?<\/h1>/gi)];
  const named = h1s.find((m) => /itemprop="name"/i.test(m[0].slice(0, m[0].indexOf(">"))));
  return stripTags((named || h1s[0] || [""])[0] || "");
}
function pageDescription(html) {
  const m = html.match(/<(\w+)\b[^>]*itemprop="description"[^>]*>([\s\S]*?)<\/\1>/i);
  if (m) return stripTags(m[2]);
  const meta = html.match(/<meta\b[^>]*name="description"[^>]*content="([^"]*)"/i)
    || html.match(/<meta\b[^>]*content="([^"]*)"[^>]*name="description"/i);
  return meta ? decodeEntities(meta[1]).trim() : "";
}
function readSpecs(html) {
  const specs = {};
  const addSpec = (label, value) => {
    label = label.trim().replace(/:+$/, ""); value = value.trim();
    if (label && value && !Object.keys(specs).some((k) => k.toLowerCase() === label.toLowerCase()) && label.length < 60 && value.length < 120) specs[label] = value;
  };
  const regions = [];
  for (const marker of ['id="product_full_spec"', 'id="product_specifications"', 'o_product_specifications']) {
    const i = html.indexOf(marker);
    if (i >= 0) regions.push(html.slice(i, i + 60000));
  }
  if (regions.length === 0) {
    const i = html.indexOf('id="product_details"');
    regions.push(i >= 0 ? html.slice(i, i + 120000) : html);
  }
  const rowRe = /<tr\b[^>]*>[\s\S]*?<\/tr>/gi;
  for (const region of regions) {
    let rm;
    rowRe.lastIndex = 0;
    while ((rm = rowRe.exec(region))) {
      const cells = [...rm[0].matchAll(/<t[hd]\b[^>]*>[\s\S]*?<\/t[hd]>/gi)].map((c) => stripTags(c[0]));
      if (cells.length >= 2) addSpec(cells[0], cells[cells.length - 1]);
    }
    // variant attribute selectors (e.g. colour/size options)
    const varRe = /<(\w+)\b[^>]*(?:class="[^"]*variant_attribute[^"]*"|data-attribute_name)[^>]*>[\s\S]*?(?=<\w+\b[^>]*(?:variant_attribute|data-attribute_name)|$)/gi;
    let vm;
    while ((vm = varRe.exec(region))) {
      const block = vm[0];
      const openTag = block.slice(0, block.indexOf(">") + 1);
      let label = attrOf(openTag, "data-attribute_name");
      if (!label) {
        const lm = block.match(/<(?:strong|label|span)\b[^>]*class="[^"]*attribute_name[^"]*"[^>]*>([\s\S]*?)<\/(?:strong|label|span)>/i)
          || block.match(/<(?:strong|label)\b[^>]*>([\s\S]*?)<\/(?:strong|label)>/i);
        label = lm ? stripTags(lm[1]) : "";
      }
      const options = [...block.matchAll(/<(option|input)\b[^>]*>/gi)]
        .map((o) => o[0])
        .filter((t) => !/type="hidden"/i.test(t));
      const chosen = options.find((t) => /\b(selected|checked)\b/i.test(t)) || (options.length === 1 ? options[0] : null);
      if (label && chosen) {
        addSpec(label, attrOf(chosen, "data-value_name") || stripTags(chosen) || attrOf(chosen, "value"));
      }
    }
  }
  return specs;
}
function readImages(html) {
  const images = [];
  const push = (src) => { if (src && src.includes("/web/image/") && !images.includes(src)) images.push(src); };
  // Gallery: the product-images column up to the details column.
  const start = html.search(/o_wsale_product_images|o-carousel-product/);
  const end = html.indexOf('id="product_details"');
  const gallery = start >= 0 ? html.slice(start, end > start ? end : start + 80000) : "";
  RE_IMG.lastIndex = 0;
  let m;
  while ((m = RE_IMG.exec(gallery))) {
    push(attrOf(m[0], "data-zoom-image") || attrOf(m[0], "src"));
  }
  // itemprop="image" anywhere (covers themes without the gallery wrapper)
  const imgRe = /<img\b[^>]*itemprop="image"[^>]*>/gi;
  while ((m = imgRe.exec(html))) push(attrOf(m[0], "data-zoom-image") || attrOf(m[0], "src"));
  return images;
}
function readProductPage(html) {
  return { name: firstH1(html), description: pageDescription(html), specs: readSpecs(html), images: readImages(html) };
}

/* ---------- build site records (mirrors sync_odoo.py) ---------- */
function toSiteProduct(item, page) {
  const facts = describe(item.name);
  const product = {
    id: facts.model || item.slug,
    name: facts.model || item.name,
    family: item.family,
    type: facts.type || "power",
    power: facts.power || undefined,
    h: facts.h === null ? undefined : facts.h,
    extra: page && Object.keys(page.specs).length ? page.specs : undefined,
    description: page && page.description ? page.description : undefined,
    image: abs((page && page.images[0]) || `/web/image/product.template/${item.odooId}/image_1024`),
    odooUrl: abs(item.path),
    fullName: item.name,
  };
  if (facts.model && facts.power === "diesel" && !facts.model.startsWith("RED") && /diesel/i.test(item.name)) product.suffix = "Diesel";
  if (!product.power) {
    const powerText = Object.entries(product.extra || {}).find(([k]) => /power|fuel|drive/i.test(k));
    product.power = powerText ? firstMatch(POWER_RULES, powerText[1]) : undefined;
  }
  return Object.fromEntries(Object.entries(product).filter(([, v]) => v !== undefined && v !== "" && !(v && typeof v === "object" && !Array.isArray(v) && Object.keys(v).length === 0)));
}
function toRental(item, category) {
  const name = cleanRentalName(item.name);
  const facts = describe(name);
  const rental = {
    id: rentalCode(item.name, item.slug) || item.slug.toUpperCase(),
    name,
    cat: category.key,
    h: facts.h === null ? undefined : facts.h,
    power: facts.power || undefined,
    boom: category.key === "boom" ? ({ artic: "articulated", tele: "telescopic" }[facts.type] || undefined) : undefined,
    image: abs(`/web/image/product.template/${item.odooId}/image_512`),
    odooUrl: abs(item.path),
  };
  return Object.fromEntries(Object.entries(rental).filter(([, v]) => v !== undefined && v !== ""));
}
function readNews(xml) {
  const posts = [];
  const entries = xml.match(/<entry\b[\s\S]*?<\/entry>/g) || [];
  for (const entry of entries.slice(0, NEWS_LIMIT)) {
    const title = stripTags((entry.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || "");
    const links = [...entry.matchAll(/<link\b[^>]*>/gi)].map((m) => m[0]);
    const linkTag = links.find((t) => /rel="alternate"/i.test(t)) || links[0] || "";
    const url = attrOf(linkTag, "href");
    const date = ((entry.match(/<published>([\s\S]*?)<\/published>/i) || entry.match(/<updated>([\s\S]*?)<\/updated>/i) || [])[1] || "").trim().slice(0, 10);
    const summaryHtml = (entry.match(/<summary\b[^>]*>([\s\S]*?)<\/summary>/i) || entry.match(/<content\b[^>]*>([\s\S]*?)<\/content>/i) || [])[1] || "";
    const summary = stripTags(summaryHtml).slice(0, 220);
    if (title || url) posts.push({ title, date, summary, url });
  }
  return posts;
}

/* ---------- KV helpers ---------- */
const kvGet = async (env, key, fallback) => {
  if (!env.RE_KV) return fallback;
  try { const v = await env.RE_KV.get(key); return v ? JSON.parse(v) : fallback; } catch { return fallback; }
};
const kvPut = async (env, key, value) => {
  if (!env.RE_KV) return;
  try { await env.RE_KV.put(key, JSON.stringify(value)); } catch (e) { console.log("KV put failed:", key, e && e.message); }
};

/* ---------- the sync ---------- */
async function refresh(env) {
  const pages = (await kvGet(env, "pages", {})) || {};
  const prevCatalog = await kvGet(env, "catalog", null);
  const prevRaw = env.RE_KV ? await env.RE_KV.get("catalog") : null;

  // 1. Sale listings (first family to list a slug wins, same as Python).
  const items = new Map();
  const failures = [];
  const familyResults = await pool(FAMILIES, BATCH, async (fam) => {
    try { return await readFamily(fam); }
    catch (e) { failures.push(fam.name); console.log("family failed:", fam.name, e && e.message); return []; }
  });
  for (const listed of familyResults) for (const it of listed) if (!items.has(it.slug)) items.set(it.slug, it);
  if (failures.length) return { ok: false, reason: `could not read: ${failures.join(", ")}` };

  // 2. Rental listings.
  const rentals = [];
  const rentSeen = new Set();
  const rentResults = await pool(RENT_CATEGORIES, BATCH, async (cat) => {
    try { return { cat, items: await readFamily(cat) }; }
    catch (e) { failures.push("Rent:" + cat.name); console.log("rent cat failed:", cat.name, e && e.message); return { cat, items: [] }; }
  });
  for (const { cat, items: list } of rentResults) {
    for (const it of list) if (!rentSeen.has(it.slug)) { rentSeen.add(it.slug); rentals.push(toRental(it, cat)); }
  }
  if (rentals.length < MIN_RENTALS) return { ok: false, reason: `only ${rentals.length} rentals read` };

  // 3. Product detail pages: only fetch what's new, changed or stale.
  const now = Date.now();
  const need = [];
  for (const [slug, item] of items) {
    const p = pages[slug];
    const sig = `${item.name}|${item.img || ""}`;
    if (!p || p.sig !== sig || now - p.t > PAGE_TTL_MS) need.push({ slug, item, sig });
  }
  let fetched = 0, failedPages = 0;
  await pool(need, BATCH, async ({ slug, item, sig }) => {
    try {
      const html = await fetchText(item.path);
      pages[slug] = { t: now, sig, data: readProductPage(html) };
      fetched++;
    } catch (e) {
      failedPages++;
      console.log("product page failed:", item.path, e && e.message);
    }
  });
  // Drop cached pages for products no longer listed (keeps KV small).
  for (const slug of Object.keys(pages)) if (!items.has(slug)) delete pages[slug];

  // 4. Assemble.
  const products = uniqueIds([...items.values()].map((it) => toSiteProduct(it, pages[it.slug] && pages[it.slug].data)));
  let news = prevCatalog && prevCatalog.news;
  try {
    news = readNews(await fetchText(BLOG_FEED));
  } catch (e) { console.log("news feed failed, keeping previous:", e && e.message); }

  // 5. Safety checks (never wipe the site on a bad scrape).
  if (products.length < MIN_PRODUCTS) return { ok: false, reason: `only ${products.length} products read` };
  const prevCount = prevCatalog ? prevCatalog.products.length : 0;
  if (prevCount && products.length < prevCount * (1 - MAX_DROP_RATIO)) {
    return { ok: false, reason: `product count fell ${prevCount} -> ${products.length}` };
  }
  const prevRent = prevCatalog ? prevCatalog.rentals.length : 0;
  if (prevRent && rentals.length < prevRent * (1 - MAX_DROP_RATIO)) {
    return { ok: false, reason: `rental count fell ${prevRent} -> ${rentals.length}` };
  }

  const catalog = { products, rentals, news: news || [], synced_at: new Date().toISOString() };
  const catalogJson = JSON.stringify(catalog);
  if (catalogJson !== prevRaw) {
    await kvPut(env, "catalog", catalog);
    await kvPut(env, "pages", pages);
    await kvPut(env, "ver", { synced_at: catalog.synced_at, products: products.length, rentals: rentals.length, news: (news || []).length });
    console.log(`catalog updated: ${products.length} products, ${rentals.length} rentals, ${fetched} pages fetched`);
  }
  return { ok: true, products: products.length, rentals: rentals.length, news: (news || []).length, pagesFetched: fetched, pagesFailed: failedPages, changed: catalogJson !== prevRaw };
}

/* ---------- HTTP ---------- */
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, OPTIONS", "Content-Type": "application/json" };
const json = (data, init = {}) => new Response(JSON.stringify(data), { ...init, headers: { ...CORS, ...(init.headers || {}) } });

export default {
  async fetch(request, env, ctx) {
    if (request.method === "OPTIONS") return new Response(null, { headers: CORS });
    const path = new URL(request.url).pathname.replace(/\/+$/, "") || "/";
    try {
      if (path === "/health") return json({ ok: true, service: "re-world-odoo-sync" });
      if (path === "/api/version") {
        // Tiny stamp the site polls every ~20s. Cached per-colo for 20s.
        const cache = caches.default;
        const hit = await cache.match(request);
        if (hit) return hit;
        const ver = (await kvGet(env, "ver", null)) || { synced_at: null };
        const res = json({ ok: true, ...ver }, { headers: { "Cache-Control": "public, max-age=20" } });
        ctx.waitUntil(cache.put(request, res.clone()));
        return res;
      }
      if (path === "/api/catalog") {
        const raw = env.RE_KV ? await env.RE_KV.get("catalog") : null;
        if (!raw) return json({ ok: false, error: "no catalog yet — the first cron run may still be in progress" }, { status: 503 });
        return new Response(raw, { headers: { ...CORS, "Cache-Control": "public, max-age=30" } });
      }
      if (path === "/api/refresh") {
        const result = await refresh(env);
        return json(result, { status: result.ok ? 200 : 502 });
      }
      return json({ error: "use /api/version, /api/catalog, /api/refresh or /health" }, { status: 404 });
    } catch (err) {
      return json({ ok: false, error: String((err && err.message) || err) }, { status: 500 });
    }
  },

  async scheduled(event, env, ctx) {
    ctx.waitUntil(refresh(env).catch((e) => console.log("scheduled refresh failed:", e && e.message)));
  },
};
