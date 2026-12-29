#!/usr/bin/env python3
"""Build everything search engines read, from tools/seo-config.json and the product data.

    python3 tools/build_seo.py

Writes:
    machines.html, boom-lift.html, scissor-lift.html ...   one page per machine type
    machines/<model>.html                                  one page per machine for sale
    rent.html, services.html, safety-hub.html, careers.html  own addresses for sections of index.html
    sitemap.xml, robots.txt
and updates the title, description, link preview tags and footer machine links in the
hand-written pages (index.html, about.html ...). Everything else in those is untouched.

Run it after editing the config, the header or footer in about.html, or those sections in
index.html. The Odoo sync runs it too, so a machine published in Odoo gets a page and an
unpublished one loses it. Spare parts (RE Parts) are for logged-in customers and never included.

Product "extra" values are not shown on these pages; the product view in index.html lists them.
Only the Python standard library is used.
"""
from __future__ import annotations

import html
import json
import pathlib
import re
import urllib.parse

ROOT = pathlib.Path(__file__).resolve().parent.parent
CONFIG = json.loads((ROOT / "tools" / "seo-config.json").read_text(encoding="utf-8"))
BASE = CONFIG["base_url"].rstrip("/") + "/"
MODELS_DIR = "machines"
FAMILIES = ("RELift", "RE Move", "RE Weld", "RE Power", "RE Used")  # RE Parts is deliberately absent
TYPES = {t["key"]: t for t in CONFIG["types"]}
RENT_CATEGORY = {"boom": "boom", "scissor": "scissor", "vertical": "mast", "spider": "spider",
                 "deck": "deck", "climber": "climber", "truck": "truck"}
POWER = {"lithium": "Lithium battery", "battery": "Battery electric", "electric": "Electric",
         "diesel": "Diesel", "hybrid": "Hybrid"}
POWER_WORD = {**{k: k for k in POWER}, "lithium": "lithium battery"}
HEAD_MARK = ("<!-- seo:start (written by tools/build_seo.py) -->", "<!-- seo:end -->")
FOOT_MARK = ("<!-- machine-links:start (written by tools/build_seo.py) -->", "<!-- machine-links:end -->")

esc = html.escape


# ---------- data ----------

def read_data(name):
    text = (ROOT / "js" / f"{name}-data.js").read_text(encoding="utf-8")
    return json.loads(text[text.index("= [") + 2:text.rindex("]") + 1])


def boom_kind(text):
    if re.search(r"\bart\b", text, re.I):
        return "articulated"
    if re.search(r"\b(str|tel)\b", text, re.I):
        return "telescopic"
    return None  # the name doesn't say, so the page doesn't either


def type_name(key, text):
    """The machine type in words, as specific as the product name allows."""
    if key == "boom":
        kind = boom_kind(text)
        return f"{kind} boom lift" if kind else "boom lift"
    if key == "mast":
        for word, label in (("double mast", "double mast vertical lift"), ("single mast", "single mast vertical lift"),
                            ("self propelled", "self-propelled vertical mast lift"), ("narrow", "narrow vertical mast lift")):
            if word in text.lower():
                return label
    if key == "truck":
        return "truck-mounted upper structure" if "upper structure" in text.lower() else "truck-mounted boom lift"
    return TYPES[key]["name"].lower()


def brand_name(text):
    """Range names are shown with a hyphen (RE-Lift, RE-Used); the data keeps Odoo's own category names."""
    return re.sub(r"\bRE ?(Lift|Move|Weld|Power|Used|Parts)\b", r"RE-\1", text)


def tidy_model(name):
    name = brand_name(re.sub(r"\s*\(.*$", "", name).strip())
    first, _, rest = name.partition(" ")
    # Used machines are typed in capitals in Odoo; JLG, MEC and TCA really are initials.
    if rest and first in ("GENIE", "HAULOTTE", "MANITOU", "SKYJACK", "TEUPEN", "AICHI"):
        name = f"{first.capitalize()} {rest}"
    return name


def slugify(text):
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")


def load_products():
    products, seen = [], set()
    for p in read_data("products"):
        if p["family"] not in FAMILIES:
            continue
        key = p.get("type")
        if key in ("artic", "tele"):
            key = "boom"
        if p["family"] == "RE Weld":
            key = "weld"
        if key not in TYPES:
            continue
        full = p.get("fullName") or p["name"]
        model = tidy_model(p["name"])
        used = p["family"] == "RE Used"
        words = [f"{p['h']} m" if p.get("h") else "", POWER_WORD.get(p.get("power"), ""), type_name(key, full)]
        what = " ".join(w for w in words if w).replace("electric electric", "electric").replace("lithium battery electric", "lithium electric")
        if key == "power":
            title = model
        else:
            title = f"{model} {what}"
        if used:
            title = f"Used {title}"
        # The address only has the height when the Odoo name has it, so filling in a height in Odoo never moves a page.
        height = f"{p['h']} m " if p.get("h") and not re.search(rf"\b0*{re.escape(str(p['h']))}\s*m\b", full, re.I) else ""
        address = title.replace(f" {height}", " ", 1) if height else title
        slug = slugify(address)
        if slug in seen:  # two listings with the same facts: keep both, told apart by Odoo's own id
            slug = slugify(f"{address} {p['odooUrl'].rsplit('-', 1)[-1]}")
        seen.add(slug)
        products.append({**p, "key": key, "kind": boom_kind(full) if key == "boom" else None, "model": model,
                         "used": used, "title": title, "what": what, "typeName": type_name(key, full),
                         "file": f"{MODELS_DIR}/{slug}.html"})
    return products


def load_rentals():
    out = []
    for r in read_data("rentals"):
        key = RENT_CATEGORY.get(r["cat"])
        if not key:
            continue
        name = re.sub(r"^(\d+)M\b", r"\1 m", r["name"])
        for short, word in (("ART", "articulated"), ("STR", "telescopic")):
            name = re.sub(rf"\b{short}\b", word, name)
        name = re.sub(r"\b(Electric|Diesel|Hybrid|Battery|Boom|Lift|Scissor|Vertical|Mast|Spider|Truck|Mounted|Deck-rider)\b",
                      lambda m: m.group(0).lower(), name)
        name = name.replace("truck mounted", "truck-mounted").replace("Mastclimber", "Mast climber ").replace("climber -", "climber ")
        name = re.sub(r"\s+", " ", name)
        code = r["id"] if r["id"].startswith("RENT") else ""
        out.append({**r, "key": key, "kind": r.get("boom"), "title": name,
                    "quote": r["name"] + (f" ({code})" if code else "")})
    return out


def of_type(items, key):
    if key in ("articulated", "telescopic"):
        chosen = [i for i in items if i["key"] == "boom" and i["kind"] == key]
    else:
        chosen = [i for i in items if i["key"] == key]
    return sorted(chosen, key=lambda i: (i.get("h") or 0, i["title"]))


def height_range(items):
    heights = [i["h"] for i in items if i.get("h")]
    if not heights:
        return ""
    low, high = min(heights), max(heights)
    return f"{low} m" if low == high else f"{low} to {high} m"


def join(words):
    words = list(words)
    return words[0] if len(words) == 1 else ", ".join(words[:-1]) + " and " + words[-1]


# ---------- page parts ----------

def url_of(file):
    return BASE if file == "index.html" else BASE + file


def ld(data):
    text = json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")
    return f'<script type="application/ld+json">{text}</script>'


def organization():
    org = CONFIG["organization"]
    return {"@type": "Organization", "@id": BASE + "#organization", "url": BASE, "logo": BASE + "images/re-logo.png",
            **org, "address": {"@type": "PostalAddress", **org["address"]}}


def crumbs_ld(trail):
    return {"@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [
        {"@type": "ListItem", "position": n, "name": name, "item": url_of(file)} for n, (name, file) in enumerate(trail, 1)]}


def head_block(file, page, image="images/re-logo.png", data=()):
    title, desc, url = esc(page["title"]), esc(page["description"]), esc(url_of(file))
    if page.get("noindex"):
        return "\n".join([HEAD_MARK[0], '<meta name="robots" content="noindex">', HEAD_MARK[1]])
    lines = [HEAD_MARK[0], f'<link rel="canonical" href="{url}">', '<meta name="robots" content="max-image-preview:large">',
             '<meta property="og:type" content="website">', f'<meta property="og:site_name" content="{esc(CONFIG["site_name"])}">',
             '<meta property="og:locale" content="en_IN">', f'<meta property="og:title" content="{title}">',
             f'<meta property="og:description" content="{desc}">', f'<meta property="og:url" content="{url}">',
             f'<meta property="og:image" content="{esc(BASE + image)}">', '<meta name="twitter:card" content="summary_large_image">'
             if image != "images/re-logo.png" else '<meta name="twitter:card" content="summary">']
    if file == "index.html" and CONFIG["google_site_verification"]:
        lines.append(f'<meta name="google-site-verification" content="{esc(CONFIG["google_site_verification"])}">')
    lines += [ld(d) for d in data]
    return "\n".join(lines + [HEAD_MARK[1]])


def footer_links():
    links = [("All machines", CONFIG["hub"]["file"])] + [(t["plural"], t["file"]) for t in CONFIG["types"]]
    links += [(s["nav"], file) for file, s in CONFIG["sections"].items()]
    items = "".join(f'<li><a href="{f}">{esc(n)}</a></li>' for n, f in links)
    return (f'{FOOT_MARK[0]}\n    <nav class="re-footer__machines" aria-label="Machines and services">'
            f'<p class="re-footer__h">Machines and services</p><ul>{items}</ul></nav>\n    {FOOT_MARK[1]}')


def swap_once(pattern, new, text, what, file):
    text, count = re.subn(pattern, lambda _: new, text, count=1, flags=re.S)
    if not count:
        raise SystemExit(f"{file}: couldn't find {what}. Nothing more was written; check the page and run again.")
    return text


def apply_seo(text, file, page, image="images/re-logo.png", data=()):
    """Put title, description, tags and footer links into a page. Safe to run again and again."""
    text = re.sub(r"\n?" + re.escape(HEAD_MARK[0]) + r".*?" + re.escape(HEAD_MARK[1]), "", text, flags=re.S)
    text = re.sub(re.escape(FOOT_MARK[0]) + r".*?" + re.escape(FOOT_MARK[1]) + r"\n\s*", "", text, flags=re.S)
    text = text.replace('\n<link rel="stylesheet" href="css/machines.css">', "")
    text = swap_once(r"<title>.*?</title>", f"<title>{esc(page['title'])}</title>", text, "the title", file)
    desc = f'<meta name="description" content="{esc(page["description"])}">'
    text = swap_once(r'<meta name="description" content="[^"]*">', desc + "\n" + head_block(file, page, image, data),
                     text, "the description", file)
    text = swap_once(r'<link rel="stylesheet" href="css/rent.css">',
                     '<link rel="stylesheet" href="css/rent.css">\n<link rel="stylesheet" href="css/machines.css">', text, "css/rent.css", file)
    return swap_once(r'<div class="re-footer__base">', footer_links() + '\n    <div class="re-footer__base">', text, "the footer", file)


class Shell:
    """Header, icons and footer, taken from about.html so new pages always match the site."""

    def __init__(self):
        text = (ROOT / "about.html").read_text(encoding="utf-8")
        text = re.sub(r"<style>.*?</style>\n?", "", text, count=1, flags=re.S)
        match = re.match(r"(.*<main[^>]*>).*(</main>.*)$", text, re.S)
        if not match:
            raise SystemExit("about.html: couldn't find <main>. Nothing was written.")
        self.before, self.after = match.groups()

    def page(self, file, page, body, trail, image="images/re-logo.png", scripts=(), data=()):
        text = self.before + "\n" + body + "\n" + self.after
        for src in scripts:
            text = text.replace('<script src="js/main.js">', f'<script src="{src}"></script>\n<script src="js/main.js">')
        text = apply_seo(text, file, page, image, [crumbs_ld(trail), *data])
        if "/" in file:  # one folder down: site links need ../
            text = re.sub(r'\b(href|src)="(?!https?:|#|mailto:|tel:|data:|/)([^"]+)"', r'\1="../\2"', text)
        return text


def link(kind, name):
    return f"index.html#contact?type={kind}&amp;model={urllib.parse.quote(name, safe='')}"


ARROW = '<svg class="re-ico" aria-hidden="true"><use href="#i-arrow"/></svg>'


def crumbs(trail):
    parts = [f'<a href="{f}">{esc(n)}</a><span>/</span>' for n, f in trail[:-1]]
    return f'<nav class="re-crumbs" aria-label="Breadcrumb">{"".join(parts)}<span aria-current="page">{esc(trail[-1][0])}</span></nav>'


def ledger(rows):
    return '<dl class="re-ledger">' + "".join(f"<div><dt>{esc(k)}</dt><dd>{esc(str(v))}</dd></div>" for k, v in rows if v) + "</dl>"


def specs(item):
    rows = [("Height class", f"{item['h']} m" if item.get("h") else ""), ("Power", POWER.get(item.get("power"), ""))]
    return "".join(f"<div><dt>{k}</dt><dd>{v}</dd></div>" for k, v in rows if v)


def sale_card(p):
    return (f'<article class="re-card"><a class="re-card__art" href="{p["file"]}" tabindex="-1" aria-hidden="true">'
            f'<img src="{esc(p["image"])}" alt="" loading="lazy"></a><div class="re-card__body">'
            f'<h3 class="re-card__model"><a href="{p["file"]}">{esc(p["title"])}</a></h3><dl class="re-card__specs">{specs(p)}</dl>'
            f'<div class="re-card__actions"><a class="re-btn re-btn--ink re-btn--sm" href="{link("buy", p["model"])}">Get price</a>'
            f'<a class="re-link" href="{p["file"]}">Details</a></div></div></article>')


def rent_card(r):
    return (f'<article class="re-card"><div class="re-card__art"><img src="{esc(r["image"])}" alt="{esc(r["title"])} for rent" loading="lazy">'
            f'<span class="re-card__fam">Rent</span></div><div class="re-card__body"><h3 class="re-card__model">{esc(r["title"])}</h3>'
            f'<dl class="re-card__specs">{specs(r)}</dl><div class="re-card__actions">'
            f'<a class="re-btn re-btn--ink re-btn--sm" href="{link("rent", r["quote"])}">Rental quote</a></div></div></article>')


def section(eyebrow, heading, inner, tint=False, anchor=""):
    return (f'<section class="re-section{" re-section--tint" if tint else ""}"{f" id={chr(34)}{anchor}{chr(34)}" if anchor else ""}><div class="container">'
            f'<div class="re-section__head"><div><p class="re-eyebrow">{esc(eyebrow)}</p><h2 class="re-h2">{esc(heading)}</h2></div></div>{inner}</div></section>')


def grid(cards):
    return f'<div class="re-grid re-machine-grid">{"".join(cards)}</div>'


def type_chips(keys):
    return '<ul class="re-machine-chips">' + "".join(
        f'<li><a href="{TYPES[k]["file"]}">{esc(TYPES[k]["plural"])}</a></li>' for k in keys if k in TYPES) + "</ul>"


CTA = ('<section class="re-cta"><div class="container re-cta__row"><h2 class="re-h2">Tell us the job, the site and the dates.</h2>'
       '<div class="re-actions"><a class="re-btn re-btn--amber re-btn--lg" href="index.html#contact">Get a quote</a>'
       '<a class="re-btn re-btn--line-light re-btn--lg" data-cfg="whatsapp" href="#" target="_blank" rel="noopener">WhatsApp us</a></div></div></section>')
HUB = ("Machines", CONFIG["hub"]["file"])
HOME = ("Home", "index.html")


# ---------- pages ----------

def type_faq(t, sale, rent):
    name, plural = t["name"].lower(), t["plural"].lower()
    faq = []
    heights = height_range(sale + rent)
    if heights:
        faq.append((f"What heights do your {plural} come in?", f"The {plural} listed here cover height classes from {heights}." if " to " in heights
                    else f"The {plural} listed here are in the {heights} height class."))
    if sale:
        faq.append((f"How much does a {name} cost?".replace("a electric", "an electric").replace("a articulated", "an articulated"),
                    "Every price is a quote, because delivery, attachments and service plans change it. Send us the model and your location, and we reply within one business day."))
    if rent:
        faq.append((f"Can I rent a {name} for a few days?".replace("a articulated", "an articulated"),
                    "Yes. Rentals run from one day to multi-month contracts, billed daily, weekly or monthly."))
        faq.append(("Is delivery included in the rental?", "Delivery and pickup within our standard service radius are included. Transport over longer distances is quoted separately."))
        faq.append(("Do you supply an operator?", "We train your operators. Tell us on the enquiry if you need operator training or on-site support, and we'll include it in the quote."))
    return '<div class="re-faq">' + "".join(f"<details><summary>{esc(q)}</summary><p>{esc(a)}</p></details>" for q, a in faq) + "</div>"


def type_page(shell, t, products, rentals):
    sale, rent = of_type(products, t["key"]), of_type(rentals, t["key"])
    new, used = [p for p in sale if not p["used"]], [p for p in sale if p["used"]]
    heights = height_range(sale + rent)
    page = {k: t[k].replace("{range}", heights) for k in ("title", "description")}
    trail = [HOME, HUB, (t["plural"], t["file"])]
    ways = "for sale and rent" if sale and rent else "for sale" if sale else "for rent"
    powers = [POWER[k] for k in POWER if any(i.get("power") == k for i in sale + rent)]
    actions = (f'<a class="re-btn re-btn--amber re-btn--lg" href="{link("buy", t["name"])}">Get a price</a>' if sale else "") + (
        f'<a class="re-btn re-btn--{"line" if sale else "amber"} re-btn--lg" href="#rent-fleet">See rental machines</a>' if rent else "")
    body = [f'<section class="re-pagehead"><div class="container">{crumbs(trail)}<h1 class="re-h1">{esc(t["plural"])} {ways}</h1>'
            f'<p class="re-lead">{esc(t["lead"])}</p><div class="re-actions">{actions}</div>'
            + ledger([("New models", len(new) or ""), ("Used machines", len(used) or ""), ("Rental machines", len(rent) or ""), ("Height class", heights)])
            + "</div></section>"]
    about = "".join(f"<p>{esc(x)}</p>" for x in t["about"])
    if powers:
        about += f"<p>Power options in the current range: {esc(join(powers).lower())}.</p>"
    uses = f'<p class="re-eyebrow">Typical jobs</p><ul class="re-ticks">{"".join(f"<li>{esc(u)}</li>" for u in t["uses"])}</ul>' if t["uses"] else ""
    related = f'<p class="re-eyebrow mt-4">Compare with</p>{type_chips(t["related"])}'
    body.append(section("Choosing", f"About {t['plural'].lower()}",
                        f'<div class="row g-5"><div class="col-lg-7">{about}</div><div class="col-lg-5">{uses}{related}</div></div>', tint=True))
    if new:
        body.append(section("New equipment", f"New {t['plural'].lower()} for sale", grid(map(sale_card, new))))
    if used:
        body.append(section("RE-Used", f"Used {t['plural'].lower()} for sale", grid(map(sale_card, used))))
    if rent:
        body.append(section("Rental fleet", f"{t['plural']} for rent", grid(map(rent_card, rent)), anchor="rent-fleet"))
    where = ('<p>Depots in Navi Mumbai, Mumbai, Bangalore, Gujarat, Kolkata, Noida and Indore, with a sales and service network covering 200+ cities.</p>'
             f'<p><a class="re-link" href="locations.html">See all locations {ARROW}</a></p><p><a class="re-link" href="services.html">Service, parts and training {ARROW}</a></p>')
    body.append(section("Questions we get asked", f"{t['name']} FAQ",
                        f'<div class="row g-5"><div class="col-lg-7">{type_faq(t, sale, rent)}</div><div class="col-lg-5">{where}</div></div>', tint=True))
    body.append(CTA)
    data = []
    if sale:
        data.append({"@context": "https://schema.org", "@type": "ItemList", "name": f"{t['plural']} for sale", "itemListElement": [
            {"@type": "ListItem", "position": n, "name": p["title"], "url": url_of(p["file"])} for n, p in enumerate(new + used, 1)]})
    return shell.page(t["file"], page, "\n".join(body), trail, image=(new + used + rent)[0]["image"], data=data)


def model_page(shell, p, products, rentals):
    parent = TYPES[p["kind"] or p["key"]]
    heights = f" {p['h']} m height class." if p.get("h") else ""
    status = "Inspected used machine" if p["used"] else f"New from the {brand_name(p['family'])} range"
    # Short enough for Google to show whole, with the model first because that's what people type.
    title = p["title"] + " for sale"
    page = {"title": title + (" | RE World" if len(title) < 55 else ""),
            "description": f"{p['title']} for sale in India.{heights} {status}. Get a price from RE World."}
    trail = [HOME, HUB, (parent["plural"], parent["file"]), (p["model"], p["file"])]
    rows = [("Model", p["model"]), ("Type", p["typeName"].capitalize()), ("Range", brand_name(p["family"])), ("Condition", "Used" if p["used"] else "New"),
            ("Height class", f"{p['h']} m" if p.get("h") else ""), ("Power", POWER.get(p.get("power"), ""))]
    table = "".join(f'<tr><th scope="row">{k}</th><td>{esc(v)}</td></tr>' for k, v in rows if v)
    spec_link = link("buy", p["model"]) + "&amp;msg=" + urllib.parse.quote("Please send the full spec sheet", safe="")
    body = [f'<section class="re-pagehead"><div class="container">{crumbs(trail)}<div class="row g-5"><div class="col-lg-6"><div class="re-machine-photo">'
            f'<img src="{esc(p["image"])}" alt="{esc(p["title"])}"></div></div><div class="col-lg-6">'
            f'<h1 class="re-h1">{esc(p["title"])}</h1><p class="re-lead">{esc(parent["lead"])}</p>'
            f'<div class="re-actions"><a class="re-btn re-btn--amber re-btn--lg" href="{link("buy", p["model"])}">Get a price</a>'
            f'<a class="re-btn re-btn--line re-btn--lg" data-cfg="whatsapp" href="#" target="_blank" rel="noopener">WhatsApp</a></div>'
            f'<h2 class="re-h3 mt-4">Specifications</h2><table class="re-spec"><tbody>{table}</tbody></table>'
            f'<p class="re-small">Need outreach, load chart or dimensions? <a href="{spec_link}">Request the full spec sheet</a>.</p></div></div></div></section>']
    uses = f'<p class="re-eyebrow">Typical jobs</p><ul class="re-ticks">{"".join(f"<li>{esc(u)}</li>" for u in parent["uses"])}</ul>' if parent["uses"] else ""
    about = "".join(f"<p>{esc(x)}</p>" for x in parent["about"])
    body.append(section("What it's for", f"About {parent['plural'].lower()}", f'<div class="row g-5"><div class="col-lg-7">{about}'
                        f'<p><a class="re-link" href="{parent["file"]}">See all {parent["plural"].lower()} {ARROW}</a></p></div><div class="col-lg-5">{uses}</div></div>', tint=True))

    def near(items):  # closest heights first
        return sorted(items, key=lambda i: (abs((i.get("h") or 0) - (p.get("h") or 0)), i["title"]))
    pool = [x for x in of_type(products, parent["key"]) if x["file"] != p["file"]]
    if pool:
        body.append(section("Same type", "Similar machines for sale", grid(map(sale_card, near(pool)[:3]))))
    rent = [r for r in of_type(rentals, parent["key"]) if p.get("h") and r.get("h") and abs(r["h"] - p["h"]) <= 2]
    if rent:
        body.append(section("Rather rent?", f"{parent['plural']} for rent in this height class", grid(map(rent_card, near(rent)[:3]))))
    body.append(CTA)
    return shell.page(p["file"], page, "\n".join(body), trail, image=p["image"])


def hub_page(shell, live_types, products, rentals):
    hub = CONFIG["hub"]
    trail = [HOME, HUB]
    tiles = []
    for t in live_types:
        sale, rent = of_type(products, t["key"]), of_type(rentals, t["key"])
        meta = [height_range(sale + rent), f"{len(sale)} for sale" if sale else "", f"{len(rent)} for rent" if rent else ""]
        tiles.append(f'<a class="re-fam" href="{t["file"]}"><svg class="re-fam__art" aria-hidden="true"><use href="#{t["icon"]}"/></svg>'
                     f'<span class="re-fam__name">{esc(t["plural"])}</span><span class="re-fam__meta">{" · ".join(m for m in meta if m)}</span></a>')
    body = [f'<section class="re-pagehead"><div class="container">{crumbs(trail)}<h1 class="re-h1">{esc(hub["h1"])}</h1><p class="re-lead">{esc(hub["lead"])}</p></div></section>',
            f'<section class="re-section"><div class="container"><div class="re-families">{"".join(tiles)}</div></div></section>', CTA]
    return shell.page(hub["file"], hub, "\n".join(body), trail)


def section_page(shell, file, conf, live_types, rentals):
    """A copy of one section of index.html at its own address."""
    index = (ROOT / "index.html").read_text(encoding="utf-8")
    match = re.search(rf'<div class="re-page" data-page="{conf["section"]}"[^>]*>(.*?)</div>\s*(?=<!-- =====|</main>)', index, re.S)
    if not match:
        raise SystemExit(f'index.html: couldn\'t find the "{conf["section"]}" section. Check the page and run again.')
    body = match.group(1)
    trail = [HOME, (conf["nav"], file)]
    if conf.get("h1"):
        body = swap_once(r'(?<=<h1 class="re-h1">).*?(?=</h1>)', esc(conf["h1"]), body, "the heading", file)
    if conf["section"] == "rent":
        blocks = []
        for t in live_types:
            fleet = of_type(rentals, t["key"])
            if t["key"] in ("articulated", "telescopic") or not fleet:
                continue
            rows = "".join(f'<tr><th scope="row">{esc(r["title"])}</th><td><a href="{link("rent", r["quote"])}">Rental quote</a></td></tr>' for r in fleet)
            blocks.append(f'<div class="col-lg-6"><h3 class="re-h3"><a href="{t["file"]}">{esc(t["plural"])}</a></h3><table class="re-spec"><tbody>{rows}</tbody></table></div>')
        fleet_html = section("Rental fleet", "Machines for rent", f'<div class="row g-5">{"".join(blocks)}</div>', anchor="rent-fleet")
        body = swap_once(r'<section class="re-section re-section--tight" id="rent-fleet">.*?</section>', fleet_html, body, "the rental fleet", file)
        for cat, key in RENT_CATEGORY.items():
            if key not in TYPES:
                continue
            fleet = of_type(rentals, key)
            body = body.replace(f'href="#rent?cat={cat}&amp;s=rent-fleet"', f'href="{TYPES[key]["file"]}"')
            meta = " · ".join(x for x in (f"{len(fleet)} machine{'s' if len(fleet) != 1 else ''}", height_range(fleet)) if x) if fleet else "Ask for availability"
            body = body.replace(f'data-rent-meta="{cat}">Ask for availability', f">{meta}")
    own = {s["section"]: f for f, s in CONFIG["sections"].items()}

    def relink(m):
        page, _, query = m.group(1).partition("?")
        target = re.search(r"(?:^|&amp;|&)s=([\w-]+)$", query)
        if page in own and (not query or target):
            anchor = f"#{target.group(1)}" if target else ""
            return f'href="{anchor if own[page] == file and anchor else own[page] + anchor}"'
        return f'href="index.html{"" if page == "home" and not query else "#" + m.group(1)}"'
    names = "|".join(re.findall(r'data-page="(\w+)"', index))
    body = re.sub(rf'href="#((?:{names})(?:\?[^"]*)?)"', relink, body)
    scripts = ["js/careers-data.js"] if conf["section"] == "careers" else []
    return shell.page(file, conf, f"<div>{body}</div>", trail, scripts=scripts)


def write(file, text):
    path = ROOT / file
    if not path.exists() or path.read_text(encoding="utf-8") != text:
        path.write_text(text, encoding="utf-8")


def main():
    products, rentals = load_products(), load_rentals()
    site = {"@context": "https://schema.org", "@graph": [organization(), {
        "@type": "WebSite", "@id": BASE + "#website", "url": BASE, "name": CONFIG["site_name"], "publisher": {"@id": BASE + "#organization"}}]}

    # A type with no machines left in Odoo loses its page and every link to it, until one is published again.
    live_types = [t for t in CONFIG["types"] if of_type(products, t["key"]) or of_type(rentals, t["key"])]
    gone = [t for t in CONFIG["types"] if t not in live_types]
    for t in gone:
        del TYPES[t["key"]]
    CONFIG["types"] = live_types

    # Everything is built in memory first, so a problem never leaves the site half updated.
    out = {}
    for file, page in CONFIG["pages"].items():
        text = apply_seo((ROOT / file).read_text(encoding="utf-8"), file, page, data=[site] if file == "index.html" else ())
        if file == "index.html":  # js/main.js sets the browser title from here when the page opens
            text = swap_once(r'(?<=data-page="home" data-title=")[^"]*', esc(page["title"]), text, "the home title", file)
        out[file] = text
    shell = Shell()
    out[CONFIG["hub"]["file"]] = hub_page(shell, live_types, products, rentals)
    for t in live_types:
        out[t["file"]] = type_page(shell, t, products, rentals)
    for file, conf in CONFIG["sections"].items():
        out[file] = section_page(shell, file, conf, live_types, rentals)
    for p in products:
        out[p["file"]] = model_page(shell, p, products, rentals)
    listed = [f for f in out if not CONFIG["pages"].get(f, {}).get("noindex")]
    out["sitemap.xml"] = ('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
                          + "".join(f"  <url><loc>{esc(url_of(f))}</loc></url>\n" for f in listed) + "</urlset>\n")
    out["robots.txt"] = f"User-agent: *\nAllow: /\n\nSitemap: {BASE}sitemap.xml\n"

    (ROOT / MODELS_DIR).mkdir(exist_ok=True)
    for file, text in out.items():
        write(file, text)
    for old in (ROOT / MODELS_DIR).glob("*.html"):
        if f"{MODELS_DIR}/{old.name}" not in out:
            old.unlink()
    for t in gone:
        (ROOT / t["file"]).unlink(missing_ok=True)
    print(f"SEO: {len(live_types)} machine types, {len(products)} machines, {len(listed)} addresses in sitemap.xml")


if __name__ == "__main__":
    main()
