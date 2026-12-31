#!/usr/bin/env python3
"""Copy public data from the Odoo website into the static HTML site.

    python3 tools/sync_odoo.py                      # uses tools/sync-config.json
    python3 tools/sync_odoo.py --odoo-url https://re-world.odoo.com
    python3 tools/sync_odoo.py --dry-run            # show what would change, write nothing
    python3 tools/sync_odoo.py --force              # write even if product count dropped
    python3 tools/sync_odoo.py --verbose           # detailed logging

No API key, no login, no paid Odoo feature: the script reads the same public
pages any visitor sees (shop categories, product pages, the blog's Atom feed)
and writes them as data files the HTML site already understands:

    js/products-data.js   -> window.RE_PRODUCTS  (Buy page, product pages, lift finder, compare)
    js/news-data.js       -> window.RE_NEWS      (home page news)
    js/rentals-data.js    -> window.RE_RENTALS   (Rent menu and rental fleet, from the Rentease categories)
    js/careers-data.js    -> window.RE_CAREERS   (open positions, from the published jobs on Odoo's /jobs page)

Publish/Unpublish behaviour:
- Only products with "Is Published" = true in Odoo appear on the site
- When unpublished in Odoo, the product disappears from the next sync
- Published products reappear if republished
- Direct product URLs to unpublished products show "no longer listed" instead of a different product

Safety: when a page can't be read, or far fewer products are listed than last time,
each missing product's own page is checked. Odoo says "not found" -> it was unpublished
and is removed; still public, or no clear answer -> it stays on the site.
If Odoo is unreachable nothing is overwritten and the script exits with an error (exit code 1).
Only the Python standard library is used.
"""
from __future__ import annotations

import argparse
import datetime as dt
import html
import json
import logging
import pathlib
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor, as_completed
from html.parser import HTMLParser

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S"
)
log = logging.getLogger(__name__)

ROOT = pathlib.Path(__file__).resolve().parent.parent
CONFIG_PATH = ROOT / "tools" / "sync-config.json"
PRODUCTS_FILE = ROOT / "js" / "products-data.js"
NEWS_FILE = ROOT / "js" / "news-data.js"
RENTALS_FILE = ROOT / "js" / "rentals-data.js"
CAREERS_FILE = ROOT / "js" / "careers-data.js"
VERSION_FILE = ROOT / "js" / "sync-version.json"  # For cache busting
USER_AGENT = "RE-World-site-sync/2.0 (+https://www.re-world.com)"
PRODUCT_PATH = re.compile(r"^/shop/(?:[^/?#]+/)?([a-z0-9-]+-(\d+))/?$", re.I)
CATEGORY_PATH = re.compile(r"^/shop/category/[a-z0-9-]+/?$")
FETCH_ATTEMPTS = 3
RETRY_SECONDS = 2
GONE_CODES = {403, 404, 410}  # what Odoo answers visitors for an unpublished or deleted product
VOID_TAGS = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"}


# ---------------------------------------------------------------------------
# Tiny DOM (standard library only)
# ---------------------------------------------------------------------------
class Node:
    __slots__ = ("tag", "attrs", "children", "parent")

    def __init__(self, tag, attrs=None, parent=None):
        self.tag = tag
        self.attrs = dict(attrs or {})
        self.children = []
        self.parent = parent

    @property
    def classes(self):
        return set((self.attrs.get("class") or "").split())

    def get(self, name, default=""):
        value = self.attrs.get(name)
        return default if value is None else value

    def text(self):
        parts = []
        for child in self.children:
            parts.append(child if isinstance(child, str) else child.text())
        return re.sub(r"\s+", " ", " ".join(parts)).strip()

    def iter(self):
        for child in self.children:
            if isinstance(child, Node):
                yield child
                yield from child.iter()

    def find_all(self, predicate):
        return [node for node in self.iter() if predicate(node)]

    def find(self, predicate):
        return next((node for node in self.iter() if predicate(node)), None)


class TreeBuilder(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.root = Node("#document")
        self.current = self.root

    def handle_starttag(self, tag, attrs):
        node = Node(tag, attrs, self.current)
        self.current.children.append(node)
        if tag not in VOID_TAGS:
            self.current = node

    def handle_startendtag(self, tag, attrs):
        self.current.children.append(Node(tag, attrs, self.current))

    def handle_endtag(self, tag):
        node = self.current
        while node is not self.root and node.tag != tag:
            node = node.parent
        if node is not self.root:
            self.current = node.parent

    def handle_data(self, data):
        if data.strip():
            self.current.children.append(data)


def parse_html(text):
    builder = TreeBuilder()
    builder.feed(text)
    builder.close()
    return builder.root


# Small selector helpers
def tag_is(name):
    return lambda n: n.tag == name


def has_class(*names):
    return lambda n: bool(n.classes & set(names))


def attr_is(name, value):
    return lambda n: n.get(name) == value


# ---------------------------------------------------------------------------
# Product facts from Odoo product names (same rules as the website uses)
# e.g. "RELIFT RE17AJLI 17M Art Battery Boom Lift (Lithium)"
# ---------------------------------------------------------------------------
TYPE_RULES = [
    ("truck", r"truck[\s-]*mounted"), ("spider", r"spider"), ("scissor", r"scissor"),
    ("climber", r"mast\s*climber"), ("deck", r"deck\s*rider"),
    ("mast", r"vertical|\b[sd]vm\b|\d[sd]vm\b|single\s*mast|double\s*mast"),
    ("tele", r"\bstr(aight)?\b|telescop"), ("artic", r"\bart(iculat\w*)?\b|boom"),
    ("pallet", r"pallet"), ("forklift", r"fork\s*lift"), ("stacker", r"stacker"), ("duct", r"duct"),
    ("weld", r"weld|\barc\s*\d"), ("power", r"power\s*station|e[\s-]*power"),
]
POWER_RULES = [
    ("hybrid", r"hybrid|\d+hy\b"), ("lithium", r"lithium|\d+[a-z]*li\b|\bli\b"),
    ("diesel", r"diesel|\bred\d|\d+d[sa]?\b"), ("battery", r"battery"), ("electric", r"electric|\d+es\b"),
]
NO_HEIGHT_TYPES = {"pallet", "forklift", "stacker", "weld", "power"}


def first_match(rules, text):
    return next((key for key, pattern in rules if re.search(pattern, text, re.I)), None)


def model_code(name):
    tokens = re.findall(r"\bRE[A-Z]*\d[A-Z0-9.-]*\b", name.upper())
    return next((t for t in tokens if t != "RELIFT"), None)


def describe(name):
    kind = first_match(TYPE_RULES, name)
    height = None
    if kind not in NO_HEIGHT_TYPES:
        match = re.search(r"(\d+(?:\.\d+)?)\s*m\b", name, re.I)
        height = float(match.group(1)) if match else None
        if height is not None and height.is_integer():
            height = int(height)
    return {"model": model_code(name), "type": kind, "power": first_match(POWER_RULES, name), "h": height}


# ---------------------------------------------------------------------------
# Fetching
# ---------------------------------------------------------------------------
class Fetcher:
    def __init__(self, base_url, timeout):
        self.base = base_url.rstrip("/")
        self.timeout = timeout
        self.failures = []
        self.unread_lists = []  # category pages that could not be read: products on them may only look missing

    def absolute(self, path):
        return urllib.parse.urljoin(self.base + "/", path.lstrip("/")) if not path.startswith("http") else path

    def get(self, path):
        request = urllib.request.Request(self.absolute(path), headers={"User-Agent": USER_AGENT, "Accept": "text/html,application/xml"})
        for attempt in range(FETCH_ATTEMPTS):
            try:
                with urllib.request.urlopen(request, timeout=self.timeout) as response:
                    charset = response.headers.get_content_charset() or "utf-8"
                    return response.read().decode(charset, errors="replace")
            except Exception as e:
                final = isinstance(e, urllib.error.HTTPError) and e.code < 500 and e.code != 429
                if final or attempt == FETCH_ATTEMPTS - 1:
                    self.failures.append((path, str(e)))
                    raise
                time.sleep(RETRY_SECONDS * (attempt + 1))

    def is_public(self, url):
        """Can a visitor open this product page? True, False (unpublished or deleted), or None when Odoo gave no clear answer."""
        request = urllib.request.Request(self.absolute(url), headers={"User-Agent": USER_AGENT, "Accept": "text/html"})
        for attempt in range(FETCH_ATTEMPTS):
            try:
                with urllib.request.urlopen(request, timeout=self.timeout) as response:
                    wanted, landed = product_ref(url), product_ref(response.geturl())
                    return bool(wanted and landed and wanted["odoo_id"] == landed["odoo_id"])
            except urllib.error.HTTPError as e:
                if e.code in GONE_CODES:
                    return False
            except (urllib.error.URLError, TimeoutError, OSError):
                pass
            if attempt < FETCH_ATTEMPTS - 1:
                time.sleep(RETRY_SECONDS * (attempt + 1))
        return None


def product_ref(href):
    path = urllib.parse.urlparse(href).path
    if path.startswith("/shop/category/") or "/page/" in path:
        return None
    match = PRODUCT_PATH.match(path)
    return {"slug": match.group(1), "odoo_id": int(match.group(2)), "path": f"/shop/{match.group(1)}"} if match else None


# ---------------------------------------------------------------------------
# Reading Odoo's public pages
# ---------------------------------------------------------------------------
def read_listing(doc):
    """Product cards on one shop page -> [{slug, odoo_id, path, name}]."""
    found = {}

    def add(link, name):
        ref = product_ref(link.get("href")) if link else None
        if ref and name and ref["slug"] not in found:
            found[ref["slug"]] = {**ref, "name": html.unescape(name).strip()}

    cards = doc.find_all(lambda n: "oe_product_cart" in n.classes or "oe_product" in n.classes or n.get("itemtype").endswith("schema.org/Product"))
    for card in cards:
        link = (card.find(lambda n: n.tag == "a" and n.get("itemprop") == "name")
                or card.find(lambda n: n.tag == "a" and n.parent is not None and "o_wsale_products_item_title" in n.parent.classes)
                or card.find(lambda n: n.tag == "a" and product_ref(n.get("href"))))
        if not link:
            continue
        image = link.find(tag_is("img"))
        add(link, link.text() or link.get("content") or link.get("title") or (image.get("alt") if image else ""))
    if not found:  # markup changed: fall back to any product link with text
        for link in doc.find_all(lambda n: n.tag == "a" and product_ref(n.get("href"))):
            add(link, link.text() or link.get("title"))
    return list(found.values())


def page_links(doc, category_path):
    """Highest page number linked from a category page (Odoo shows '... 47',
    so linked pages alone skip the middle ones — fetch every page up to it)."""
    highest = 1
    prefix = category_path.rstrip("/") + "/page/"
    for link in doc.find_all(tag_is("a")):
        path = urllib.parse.urlparse(link.get("href")).path
        if path.startswith(prefix):
            match = re.search(r"/page/(\d+)", path)
            if match:
                highest = max(highest, int(match.group(1)))
    return highest


def read_family(fetcher, family, max_pages):
    first = parse_html(fetcher.get(family["url"]))
    total = min(page_links(first, family["url"]), max_pages)
    docs = [first]
    for page in range(2, total + 1):
        path = f"{family['url'].rstrip('/')}/page/{page}"
        try:
            docs.append(parse_html(fetcher.get(path)))
        except Exception as e:
            fetcher.unread_lists.append(path)
            log.warning(f"Failed to load page {page} for {family['name']}: {e}")
    listings = [read_listing(doc) for doc in docs]
    if not all(listings):  # empty category, or a page that loaded without its products
        fetcher.unread_lists.append(family["url"])
    items = [item for listing in listings for item in listing]
    log.info(f"  {family['name']}: {len(items)} products ({len(docs)} pages)")
    return [{**item, "family": family["name"]} for item in items]


def read_product_page(doc):
    detail = doc.find(attr_is("id", "product_details")) or doc
    heading = detail.find(lambda n: n.tag == "h1" and n.get("itemprop") == "name") or detail.find(tag_is("h1"))
    # The page's "description" meta tag is no use here: Odoo fills it from the page's banner text.
    description_node = doc.find(lambda n: n.get("itemprop") == "description")
    description = (description_node.text() if description_node else "") or product_description(doc)

    specs = {}

    def add_spec(label, value):
        label, value = label.strip().rstrip(":"), value.replace("\u200b", "").strip()
        if label and value and label.lower() not in {k.lower() for k in specs} and len(label) < 60 and len(value) < 120:
            specs[label] = value

    spec_areas = doc.find_all(lambda n: n.get("id") in {"product_full_spec", "product_specifications"} or "o_product_specifications" in n.classes)
    for area in spec_areas or [detail]:
        for row in area.find_all(tag_is("tr")):
            cells = row.find_all(lambda n: n.tag in {"th", "td"} and n.parent is row)
            if len(cells) >= 2:
                add_spec(cells[0].text(), cells[-1].text())
    for block in doc.find_all(lambda n: "variant_attribute" in n.classes or n.get("data-attribute_name")):
        label = block.get("data-attribute_name") or (block.find(lambda n: "attribute_name" in n.classes or n.tag in {"strong", "label"}) or Node("x")).text()
        options = block.find_all(lambda n: n.tag in {"option", "input"} and n.get("type") != "hidden")
        # A used machine can be on offer in several versions (such as several years): list them all.
        # Never fall back to the option's own value: that is Odoo's internal number, not something to show.
        values = [(o.get("data-value-name") or o.get("data-value_name") or o.get("title") or o.text()).strip() for o in options]
        add_spec(label, ", ".join(dict.fromkeys(v for v in values if v)))

    images = []
    for img in doc.find_all(tag_is("img")):
        src = img.get("data-zoom-image") or img.get("src")
        in_gallery = any("o-carousel-product" == (p.get("id") if isinstance(p, Node) else "") for p in ancestors(img))
        if src and "/web/image/" in src and (in_gallery or img.get("itemprop") == "image") and src not in images:
            images.append(src)
    return {"name": heading.text() if heading else "", "description": description.strip(), "specs": specs, "images": images}


def product_description(doc):
    """The team's own description, from the product data Odoo puts in the page for search engines."""
    for script in doc.find_all(lambda n: n.tag == "script" and n.get("type") == "application/ld+json"):
        try:
            data = json.loads("".join(c for c in script.children if isinstance(c, str)))
        except ValueError:
            continue
        for entry in data if isinstance(data, list) else [data]:
            if isinstance(entry, dict) and entry.get("@type") in ("Product", "ProductGroup") and entry.get("description"):
                text = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", html.unescape(str(entry["description"])))).strip()
                # These pages sell machines, so a text written for the rental page would mislead.
                # A few words are a slogan from the page, not a description.
                return "" if re.match(r"(rent|hire)\b", text, re.I) or len(text) < 40 else text
    return ""


def spec_height(specs):
    """Working height in metres from the product page, for machines whose name doesn't say."""
    match = re.match(r"\s*(\d+(?:\.\d+)?)\s*(?:m|mtrs?|met(?:er|re)s?)?\s*$", specs.get("Working Height", ""), re.I)
    height = float(match.group(1)) if match else 0
    return (int(height) if height.is_integer() else height) if 2 <= height <= 100 else None


BAD_SPECS = set()  # machines with a specification that was left out


def spec_problem(label, value):
    """Why a specification can't be right, or None. Wrong ones are left off the site."""
    if label.strip().upper() == "YOM":
        years = re.findall(r"\d+", value)
        if not years or any(not 1980 <= int(y) <= time.localtime().tm_year + 1 for y in years):
            return "not a year"
    if re.search(r"height|capacity", label, re.I):
        number = re.fullmatch(r"\s*(\d+(?:\.\d+)?)\s*", value)
        if number and "height" in label.lower() and float(number.group(1)) > 100:
            return "not a height"
    return None


def ancestors(node):
    while node.parent is not None:
        node = node.parent
        yield node


def read_news(xml_text, limit):
    ns = {"a": "http://www.w3.org/2005/Atom"}
    root = ET.fromstring(xml_text)
    posts = []
    for entry in root.findall("a:entry", ns)[:limit]:
        link = next((l.get("href") for l in entry.findall("a:link", ns) if l.get("rel") in (None, "alternate")), "")
        summary_html = (entry.findtext("a:summary", default="", namespaces=ns) or entry.findtext("a:content", default="", namespaces=ns))
        summary = re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", summary_html))).strip()
        date = (entry.findtext("a:published", default="", namespaces=ns) or entry.findtext("a:updated", default="", namespaces=ns))[:10]
        posts.append({"title": (entry.findtext("a:title", default="", namespaces=ns) or "").strip(), "date": date, "summary": summary, "url": link})
    return posts


# Odoo 19 lists postings at /jobs/<name>-<id>; older versions used /jobs/detail/<name>-<id>.
JOB_DETAIL = re.compile(r"^/jobs/(?:detail/)?([^/]+-\d+)/?$", re.I)
JOB_LIST_PAGE = re.compile(r"^/jobs/page/(\d+)/?$", re.I)
BLOCK_TAGS = {"div", "p", "li", "ul", "ol", "h1", "h2", "h3", "h4", "h5", "h6", "section", "br"}
# Used only when a posting doesn't name its department. Order matters: first match wins.
DEPARTMENT_KEYWORDS = [
    ("Human Resources", ("recruit", "human resource", "payroll", "talent", " hr ")),
    ("Sales", ("sales", "business development")),
    ("Finance", ("accountant", "accounts", "finance", "audit", "tax")),
    ("Purchase", ("purchas", "procure", "buyer", "vendor")),
    ("Marketing", ("marketing", "brand", "social media", "content")),
    ("Technology", ("software", "developer", "web ", "digital", "data ", " it ")),
    ("Operations", ("technician", "engineer", "depot", "service", "operator", "field", "operations", "fleet", "workshop")),
    ("Management", ("director", "head of", "chief", "managing", "general manager")),
]


def text_lines(node):
    """The text of a page block, one entry per line as the visitor sees it."""
    parts = []

    def walk(n):
        for child in n.children:
            if isinstance(child, str):
                parts.append(child.replace("\n", " "))
                continue
            block = child.tag in BLOCK_TAGS
            if block:
                parts.append("\n")
            walk(child)
            if block:
                parts.append("\n")

    walk(node)
    lines = (re.sub(r"\s+", " ", line).strip() for line in "".join(parts).split("\n"))
    return [line for line in lines if line]


def job_department(label, title, config):
    """Odoo's department ("Management / Sales") -> the website's filter name."""
    own = label.split("/")[-1].strip()
    for name in config["job_departments"]:
        if name.lower() == own.lower():
            return name
    lowered = f" {title.lower()} "
    return next((name for name, words in DEPARTMENT_KEYWORDS if any(w in lowered for w in words)), own)


def job_description(doc):
    """(description, requirements) as written by the team. The rest of an Odoo job page is template text."""
    block = doc.find(attr_is("itemprop", "description"))
    description, requirements, education, section = [], [], "", "description"
    for line in text_lines(block) if block else []:
        heading = re.match(r"(Requirements|Qualifications|Position Details)\s*:?\s*(.*)$", line, re.I)
        if heading:
            section = "details" if heading.group(1).lower() == "position details" else "requirements"
            line = heading.group(2)
        if section == "description" and line:
            description.append(line)
        elif section == "requirements" and line:
            requirements.append(line)
        elif section == "details" and line.lower().startswith("education:"):
            education = line.split(":", 1)[1].strip()
    return " ".join(description), " ".join(requirements) or education


def job_from_card(job_id, path, card, doc, fetcher, config):
    """One posting on Odoo's /jobs page -> one entry for js/careers-data.js."""
    heading = card.find(tag_is("h3"))
    title = heading.text() if heading else ""
    if not title:
        raise ValueError(f"no job title found for {path}")

    def beside_icon(icon):
        node = card.find(has_class(icon))
        return node.parent.text() if node else ""

    place = [node.text() for name in ("addressLocality", "addressRegion", "addressCountry")
             for node in card.find_all(attr_is("itemprop", name))]
    openings = re.search(r"(\d+)\s+open position", card.text())
    description, requirements = job_description(doc)
    return {
        "id": job_id,
        "title": title,
        "department": job_department(beside_icon("fa-sitemap"), title, config),
        "type": beside_icon("fa-suitcase") or config.get("job_type_default", "Permanent"),
        "location": ", ".join(p for p in place if p) or config.get("default_location", ""),
        "description": description,
        "requirements": requirements,
        "openings": int(openings.group(1)) if openings else 1,
        "applyUrl": fetcher.absolute(f"/jobs/apply/{job_id}"),
    }


def read_jobs(fetcher, config):
    """Every position published on Odoo's Recruitment page (/jobs); [] when none are published.

    Raises when any part can't be read, so a layout change or an outage never empties the Careers page.
    """
    start = config.get("jobs_page", "/jobs")
    queue, seen, cards = [start], set(), {}
    while queue:
        page = queue.pop(0)
        if page in seen:
            continue
        seen.add(page)
        listing = parse_html(fetcher.get(page))
        grid = listing.find(attr_is("id", "jobs_grid"))
        if not grid:
            raise ValueError(f"{page} doesn't look like Odoo's job list")
        found = 0
        for link in grid.find_all(tag_is("a")):
            path = urllib.parse.urlparse(link.get("href")).path
            match = JOB_DETAIL.match(path)
            if match:
                found += 1
                cards.setdefault(match.group(1), (path, link))
        if not found and grid.find(tag_is("h3")):
            raise ValueError(f"{page} lists jobs, but none of their links could be read")
        for link in listing.find_all(tag_is("a")):
            path = urllib.parse.urlparse(link.get("href")).path
            if JOB_LIST_PAGE.match(path):
                queue.append(path)

    def load(item):
        job_id, (path, card) = item
        return job_from_card(job_id, path, card, parse_html(fetcher.get(path)), fetcher, config)

    with ThreadPoolExecutor(max_workers=config["parallel_requests"]) as pool:
        return list(pool.map(load, cards.items()))


# ---------------------------------------------------------------------------
# Building the site's data
# ---------------------------------------------------------------------------
def to_site_product(item, page, base_url):
    facts = describe(item["name"])
    model = facts["model"]
    # RE Power family products are always type="power", regardless of name patterns.
    # Otherwise, leave type empty for products without a clear type so they don't
    # pollute the type filters (e.g. parts shouldn't show as "power station").
    product_type = "power" if item["family"] == "RE Power" else facts["type"]
    product = {
        "id": model or item["slug"],
        "name": model or item["name"],
        "family": item["family"],
        "type": product_type,
        "power": facts["power"],
        "h": facts["h"],
        "extra": page["specs"] if page else {},
        "description": page["description"] if page else "",
        "image": urllib.parse.urljoin(base_url + "/", (page["images"][0] if page and page["images"] else f"/web/image/product.template/{item['odoo_id']}/image_1024").lstrip("/")),
        "odooUrl": urllib.parse.urljoin(base_url + "/", item["path"].lstrip("/")),
        "fullName": item["name"],
    }
    for label, value in list(product["extra"].items()):
        problem = spec_problem(label, value)
        if problem:
            BAD_SPECS.add(item["slug"])
            log.warning(f"  left out {label} '{value}' of {item['name']}: {problem}")
            del product["extra"][label]
    if not product["h"] and product_type not in NO_HEIGHT_TYPES:
        product["h"] = spec_height(product["extra"])
    if model and facts["power"] == "diesel" and not model.startswith("RED") and re.search(r"diesel", item["name"], re.I):
        product["suffix"] = "Diesel"
    if not product["power"]:  # take it from the product page when the name doesn't say
        power_text = next((v for k, v in product["extra"].items() if re.search(r"power|fuel|drive", k, re.I)), "")
        product["power"] = first_match(POWER_RULES, power_text)
    return {k: v for k, v in product.items() if v not in (None, "", {}, [])}


def clean_rental_name(name):
    """'[RENT22AEB] 22M ART ELECTRIC BOOM LIFT' -> '22M ART Electric Boom Lift'; drops serials like '(514733 )'."""
    name = re.sub(r"^\s*\[[^\]]*\]\s*", "", name)
    name = re.sub(r"\s*\(\s*\d+\s*\)", "", name)
    words = [w.capitalize() if w.isalpha() and w.isupper() and len(w) > 3 else w for w in name.split()]
    return " ".join(words).strip()


def rental_code(item):
    """Fleet code from '[RENT12AEB] ...' or from the slug 'rent12aeb-12m-...'; None when Odoo has none."""
    match = re.match(r"\s*\[([^\]]+)\]", item["name"])
    if match:
        return re.sub(r"\s+", "", match.group(1)).upper()
    tokens = item["slug"].split("-")
    height_at = next((i for i, t in enumerate(tokens) if re.fullmatch(r"\d+(\.\d+)?m", t)), None)
    code = "".join(tokens[:height_at] if height_at else tokens[:1]).upper()  # no height in the name: first token only
    return code if code.startswith("RENT") else None


def to_rental(item, category, base_url):
    name = clean_rental_name(item["name"])
    facts = describe(name)
    rental = {
        "id": rental_code(item) or item["slug"].upper(),
        "name": name,
        "cat": category["key"],
        "h": facts["h"],
        "power": facts["power"],
        "boom": {"artic": "articulated", "tele": "telescopic"}.get(facts["type"]) if category["key"] == "boom" else None,
        "image": urllib.parse.urljoin(base_url + "/", f"web/image/product.template/{item['odoo_id']}/image_512"),
        "odooUrl": urllib.parse.urljoin(base_url + "/", item["path"].lstrip("/")),
    }
    return {k: v for k, v in rental.items() if v not in (None, "")}


def read_rentals(fetcher, config, base_url):
    """Every machine in the Rentease categories (the Rent menu). Product pages are not read:
    Odoo shows no specs or rates on them, the listing has all the site needs."""
    rentals, failures, seen = [], [], set()
    for category in config.get("rent_categories", []):
        try:
            listed = read_family(fetcher, category, config["max_pages_per_family"])
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            failures.append(category["name"])
            log.error(f"Rent: {category['name']:<17} FAILED: {exc}")
            continue
        for item in listed:
            if item["slug"] not in seen:
                seen.add(item["slug"])
                rentals.append(to_rental(item, category, base_url))
        if not failures:
            log.info(f"  Rent: {category['name']:<17} {len(listed):>4} machines")
    return rentals, failures


# ---------------------------------------------------------------------------
# Category discovery: every public shop category, not just the configured ones
# ---------------------------------------------------------------------------
def category_meta(doc, url):
    """Display name and ancestor category urls (root first) from a category page."""
    title = doc.find(lambda n: "o_wsale_category_title" in n.classes) or doc.find(tag_is("h1"))
    name = re.sub(r"\s+", " ", title.text()).strip() if title else ""
    ancestors = []
    crumbs = doc.find(lambda n: n.tag == "ol" and "breadcrumb" in n.classes)
    if crumbs:
        for link in crumbs.find_all(tag_is("a")):
            path = urllib.parse.urlparse(link.get("href")).path.rstrip("/")
            if CATEGORY_PATH.match(path):
                ancestors.append(path)
    if not name:
        name = url.rsplit("/", 1)[-1].replace("-", " ").title()
    return {"name": name, "ancestors": ancestors}


def discover_categories(fetcher, workers):
    """All public shop categories: the sitemap plus category links found on
    category pages (catches categories missing from the sitemap)."""
    seeds = set()
    for path in ("/sitemap.xml", "/shop"):
        try:
            seeds.update(url.rstrip("/") for url in re.findall(r"/shop/category/[a-z0-9-]+", fetcher.get(path)))
        except Exception as exc:
            fetcher.unread_lists.append(path)
            log.warning(f"category discovery: {path} failed: {exc}")

    def visit(url):
        try:
            doc = parse_html(fetcher.get(url))
        except Exception as exc:
            fetcher.unread_lists.append(url)
            log.warning(f"category discovery: {url} failed: {exc}")
            return None
        links = set()
        for link in doc.find_all(tag_is("a")):
            path = urllib.parse.urlparse(link.get("href")).path.rstrip("/")
            if CATEGORY_PATH.match(path):
                links.add(path)
        return url, category_meta(doc, url), links

    meta, known, queue = {}, set(seeds), sorted(seeds)
    with ThreadPoolExecutor(max_workers=workers) as pool:
        while queue:
            results = list(pool.map(visit, queue))
            queue = []
            for res in results:
                if res is None:
                    continue
                url, m, links = res
                meta[url] = m
                for link in sorted(links):
                    if link not in known:
                        known.add(link)
                        queue.append(link)
    return meta


def is_rental_category(url, discovered):
    """The Rentease subtree is the rental fleet, not the Buy catalogue."""
    for u in [url] + discovered.get(url, {}).get("ancestors", []):
        if u.rsplit("/", 1)[-1].startswith("rentease"):
            return True
    return False


def family_label(url, meta, discovered, configured_names):
    """Group a discovered category under its nearest configured family, so a
    new Odoo sub-category lands on the right Buy tab instead of a new one."""
    fallback = None
    for anc in reversed(meta.get("ancestors", [])):
        if anc in configured_names:
            return configured_names[anc]
        if anc in discovered and fallback is None:
            fallback = discovered[anc]["name"]
    return fallback or meta.get("name") or url.rsplit("/", 1)[-1]


def rental_key(url):
    """Stable fleet-tab key for an auto-discovered rental category."""
    slug = url.rsplit("/", 1)[-1]
    if re.fullmatch(r"rentease-\d+", slug):
        return "rent"
    slug = re.sub(r"^rentease-", "", slug)
    slug = re.sub(r"(-lift)?-\d+$", "", slug)
    return re.sub(r"[^a-z0-9]+", "", slug.lower()) or "other"


def unique_ids(products):
    """Model codes can repeat (e.g. battery and diesel RE20AJ): make every id unique and stable."""
    seen = {}
    for product in products:
        base = product["id"]
        if base in seen:
            product["id"] = f"{base}-{product.get('suffix', 'V').upper()[:1]}{product['odooUrl'].rsplit('-', 1)[-1]}"
        seen[product["id"]] = True
    return products


def previous_records(path):
    """What the site shows now, from the data file of the last sync."""
    try:
        text = path.read_text(encoding="utf-8")
        return json.loads(text[text.index("= ") + 2:].rstrip().rstrip(";"))
    except FileNotFoundError:
        return []


def odoo_id(record):
    return record["odooUrl"].rsplit("-", 1)[-1]


def keep_if_public(fetcher, current, previous, workers):
    """Products shown now but missing from an incomplete or much shorter Odoo listing.

    Each one's own Odoo page decides: unpublished ones are left out, the rest are returned to stay on the site.
    """
    listed = {odoo_id(r) for r in current}
    missing = [r for r in previous if odoo_id(r) not in listed]
    if not missing:
        return []
    with ThreadPoolExecutor(max_workers=workers) as pool:
        answers = list(pool.map(lambda r: fetcher.is_public(r["odooUrl"]), missing))
    log.info(f"  Checked {len(missing)} missing: {answers.count(False)} unpublished, "
             f"{answers.count(True)} still public, {answers.count(None)} no clear answer")
    return [r for r, public in zip(missing, answers) if public is not False]


def write_js(path, variable, data, comment):
    stamp = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    body = f"/* {comment}\n   Generated by tools/sync_odoo.py from the Odoo website on {stamp}. Do not edit by hand. */\nwindow.{variable} = {json.dumps(data, ensure_ascii=False, indent=2)};\n"
    tmp = path.with_suffix(".tmp")
    tmp.write_text(body, encoding="utf-8")
    tmp.replace(path)  # atomic: the site never sees a half-written file


def write_version():
    """Write a version file for cache busting - browsers will pick up new data when this changes."""
    stamp = dt.datetime.now(dt.timezone.utc).isoformat()
    VERSION_FILE.write_text(json.dumps({"synced_at": stamp, "version": "2.0"}), encoding="utf-8")


# ---------------------------------------------------------------------------
# Photos: copy each product/rental photo into the repo so the site serves it
# from GitHub Pages instead of hot-linking Odoo. A failed download keeps the
# Odoo address, and a file is replaced only when its bytes change. Nothing is
# deleted, so a photo that disappears from Odoo stays in the repo.
IMAGES_ROOT = ROOT / "images"
MAX_IMAGE_BYTES = 2_500_000
IMAGE_EXT = {"image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "image/gif": ".gif"}


def fetch_image(url, timeout):
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "image/*"})
    with urllib.request.urlopen(request, timeout=timeout) as response:
        kind = (response.headers.get_content_type() or "").lower()
        data = response.read(MAX_IMAGE_BYTES + 1)
    if kind not in IMAGE_EXT:
        raise ValueError(f"not an image ({kind or 'no type'})")
    if len(data) > MAX_IMAGE_BYTES:
        raise ValueError("image too large")
    return data, IMAGE_EXT[kind]


def mirror_images(records, folder, base, timeout, workers):
    """Download record["image"] into images/<folder>/ and point the record at the copy."""
    target = IMAGES_ROOT / folder
    target.mkdir(parents=True, exist_ok=True)
    origin = urllib.parse.urlparse(base).netloc

    def work(record):
        url = record.get("image", "")
        if not url or urllib.parse.urlparse(url).netloc != origin:
            return record, None
        try:
            data, ext = fetch_image(url, timeout)
        except (urllib.error.URLError, TimeoutError, OSError, ValueError) as exc:
            log.warning(f"  photo kept on Odoo for {record.get('id')}: {exc}")
            return record, None
        safe = re.sub(r"[^A-Za-z0-9_-]", "_", str(record.get("id") or "item"))
        path = target / f"{safe}{ext}"
        if not (path.exists() and path.read_bytes() == data):
            tmp = path.with_suffix(path.suffix + ".tmp")
            tmp.write_bytes(data)
            tmp.replace(path)  # atomic replace: never leaves a half-written photo
        return record, f"images/{folder}/{path.name}"

    with ThreadPoolExecutor(max_workers=workers) as pool:
        for record, local in pool.map(work, records):
            if local:
                record["image"] = local
    return sum(1 for r in records if str(r.get("image", "")).startswith("images/"))


def main():
    config = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--odoo-url", default=config["odoo_url"], help="Odoo website address (default from sync-config.json)")
    parser.add_argument("--dry-run", action="store_true", help="read Odoo and report, but write nothing")
    parser.add_argument("--force", action="store_true", help="write even if far fewer products than last time")
    parser.add_argument("--verbose", "-v", action="store_true", help="detailed logging")
    args = parser.parse_args()

    if args.verbose:
        log.setLevel(logging.DEBUG)

    base = args.odoo_url.rstrip("/")
    fetcher = Fetcher(base, config["request_timeout_seconds"])
    log.info(f"Reading {base} ...")

    # 0. Discover every public category so categories added in Odoo appear
    #    automatically. Configured entries keep their curated names; discovered
    #    ones are grouped under their parent family (or the Rentease fleet).
    discovered = discover_categories(fetcher, config["parallel_requests"])
    log.info(f"Discovered {len(discovered)} shop categories")
    configured_names = {f["url"]: f["name"] for f in config["families"]}
    families = list(config["families"])
    rent_categories = list(config.get("rent_categories", []))
    rent_urls = {c["url"] for c in rent_categories}
    auto_rent = []
    for url, meta in sorted(discovered.items()):
        if is_rental_category(url, discovered):
            if url not in rent_urls:
                auto_rent.append({"key": rental_key(url), "name": meta["name"], "url": url,
                                  "ancestors": meta["ancestors"], "auto": True})
        elif url not in configured_names:
            families.append({"name": family_label(url, meta, discovered, configured_names),
                             "url": url, "auto": True})
    # Families for logged-in customers only (spare parts) must never reach the public website files.
    login_only = set(config["login_only_families"])
    families = [f for f in families if f["name"] not in login_only]
    # Children first, roots last: a machine listed in both keeps its specific category.
    auto_rent.sort(key=lambda c: -len(c["ancestors"]))
    rent_categories += auto_rent

    # 1. Products listed in each family (category) page
    items, failures = {}, []
    for family in families:
        try:
            listed = read_family(fetcher, family, config["max_pages_per_family"])
            for item in listed:
                items.setdefault(item["slug"], item)
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            failures.append(family["name"])
            log.error(f"  {family['name']} ({family['url']}) FAILED: {exc}")
    products_unread = bool(failures or fetcher.unread_lists)

    # 2. Each product page (description, specs, photos)
    def load_page(item):
        try:
            return item["slug"], read_product_page(parse_html(fetcher.get(item["path"])))
        except urllib.error.HTTPError as exc:
            if exc.code in GONE_CODES:  # unpublished while this sync was running
                log.info(f"  no longer public: {item['path']}")
                return item["slug"], "gone"
            log.warning(f"  product page failed ({item['path']}): {exc}")
            return item["slug"], None
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            log.warning(f"  product page failed ({item['path']}): {exc}")
            return item["slug"], None

    with ThreadPoolExecutor(max_workers=config["parallel_requests"]) as pool:
        pages = dict(pool.map(load_page, items.values()))
    products = unique_ids([to_site_product(item, pages.get(slug), base) for slug, item in items.items() if pages.get(slug) != "gone"])

    # 3. Rental fleet (the Rent menu)
    rentals, rent_failures = read_rentals(fetcher, {**config, "rent_categories": rent_categories}, base)
    rentals_unread = bool(rent_failures or fetcher.unread_lists)

    # 4. Blog posts
    news = None
    try:
        news = read_news(fetcher.get(config["blog_feed"]), config["news_limit"])
        log.info(f"  News: {len(news):>4} posts")
    except (urllib.error.URLError, TimeoutError, OSError, ET.ParseError) as exc:
        log.error(f"  News FAILED: {exc} (keeping the current news file)")

    # 4c. Open positions (the Careers page)
    careers = None
    try:
        careers = read_jobs(fetcher, config)
        log.info(f"  Careers: {len(careers):>4} open positions")
    except (urllib.error.URLError, TimeoutError, OSError, ValueError) as exc:
        log.error(f"  Careers FAILED: {exc} (keeping the current careers file)")

    # 5. Safety checks before overwriting anything
    if len(products) < config["min_products"]:
        log.error(f"Only {len(products)} products read from Odoo; keeping the current files. Is {base} reachable?")
        sys.exit(1)
    # Many wrong specifications at once means Odoo's pages changed, not a typing mistake. GitHub emails the owner when a sync fails.
    if len(BAD_SPECS) > 10 and not args.force:
        log.error(f"{len(BAD_SPECS)} machines have specifications that can't be right; keeping the current files.")
        sys.exit(1)
    # A machine Odoo still lists must open: if not, "not found" answers prove nothing about the missing ones.
    if not any(fetcher.is_public(p["odooUrl"]) for p in products[:3]):
        log.error("Odoo lists products but their pages don't open; keeping the current files.")
        sys.exit(1)

    def missing_records(current, previous, unread):
        dropped = len(current) < len(previous) * (1 - config["max_drop_ratio"])
        if args.force or not (unread or dropped):
            return []
        return keep_if_public(fetcher, current, previous, config["parallel_requests"])

    before = [p for p in previous_records(PRODUCTS_FILE) if p["family"] not in login_only]
    before_rentals = previous_records(RENTALS_FILE)
    kept_products = missing_records(products, before, products_unread)
    kept_rentals = missing_records(rentals, before_rentals, rentals_unread)
    products = unique_ids(products + kept_products)
    rentals += kept_rentals

    if not args.dry_run:
        mirrored_p = mirror_images(products, "products", base, config["timeout"] if "timeout" in config else 30, config["parallel_requests"])
        mirrored_r = mirror_images(rentals, "rentals", base, config["timeout"] if "timeout" in config else 30, config["parallel_requests"])
        log.info(f"  Photos: {mirrored_p} products and {mirrored_r} rentals now served from GitHub")

    if args.dry_run:
        log.info(f"Dry run: would write {len(products)} products, {len(rentals)} rental machines, {len(news or [])} news posts "
                 f"and {'unchanged' if careers is None else len(careers)} careers positions.")
        return

    # Write files
    write_js(RENTALS_FILE, "RE_RENTALS", rentals, "RE World: the Rentease rental fleet (Rent menu and rent page).")
    write_js(PRODUCTS_FILE, "RE_PRODUCTS", products, "RE World: products shown on the website (Buy, product pages, lift finder, compare).")
    if news is not None:
        write_js(NEWS_FILE, "RE_NEWS", news, "RE World: latest posts from the Odoo blog, shown on the home page.")
    if careers is not None:
        write_js(CAREERS_FILE, "RE_CAREERS", careers, "RE World: open positions shown on the Careers page, from Odoo Recruitment.")
    write_version()

    log.info(f"Wrote {len(products)} products" + f", {len(rentals)} rental machines" +
              (f" and {len(news)} news posts." if news is not None else "."))


if __name__ == "__main__":
    main()
