# RE World HTML site with data from Odoo Online (no API key)

```
Odoo Online (products, blog)  ──public pages──►  tools/sync_odoo.py  ──►  js/products-data.js
        e.g. re-world.odoo.com                    (every hour, free)        js/news-data.js
                                                                                 │
Visitors  ◄──────────────────────────  www.re-world.com (this HTML site)  ◄─────┘
Quote and parts forms ──► Odoo website form ──► new lead in CRM
```

- **No API key, login or paid Odoo feature.** The sync reads the same public pages any visitor sees: shop categories, product pages and the blog feed.
- **Your team only works in Odoo.** Add a product, publish it, write a blog post: the website shows it after the next sync, within the hour. Unpublish a product and it disappears.
- **The design is unchanged.** Only the data source changed.

## What comes from Odoo

| On the website | From Odoo |
|---|---|
| Buy page: every machine, families, filters, compare | The public shop category pages (RELift, RE Move, RE Weld, RE Power, RE Used), all result pages |
| Model, type, height, power | The product name, e.g. "RELIFT RE17AJLI 17M Art Battery Boom Lift (Lithium)". If the name doesn't give the power, it comes from the product page. |
| Product page: description, specifications, photo | The public product page: sales description, specification table and attributes, main image |
| Photos | Loaded straight from Odoo's image links |
| Height scale and lift finder | The same product data |
| Home page news | The blog's public feed (`/blog/resources-32/feed`), newest 3 posts |
| Careers: open positions, openings, Apply links | Jobs published in Odoo Recruitment (`/jobs`). Apply opens Odoo's own application form, which takes the resume. |

These stay in the website files, because Odoo has no public page for them: contact numbers (in `js/main.js`, `CONFIG`), depots and the static page text.

## Setup

### 1. Give Odoo its own address
The HTML site takes **www.re-world.com**, so Odoo needs a different address. Choose one:

- **The Odoo Online address you already have,** such as `https://re-world.odoo.com`. You can find it at odoo.com → My databases. No setup needed.
- **A subdomain** such as `https://shop.re-world.com`. Add it in Odoo: Website → Configuration → Settings → Domain, then point that name at Odoo in your DNS.

Keep the Odoo website **published**. The sync reads its public pages.

### 2. Put the site on GitHub (free hosting and free hourly sync)
1. Create a GitHub repository and upload this folder.
2. Repository → **Settings → Secrets and variables → Actions → Variables** → add `ODOO_URL` with the Odoo address from step 1. It's not a secret, and no key is needed.
3. Repository → **Actions** → enable workflows → open "Sync data from Odoo" → **Run workflow** for the first sync.
4. Repository → **Settings → Pages** → deploy from the `main` branch. Under "Custom domain", enter `www.re-world.com`, then update your DNS as GitHub shows.

From then on the sync runs **every hour**. It changes the site only when something changed in Odoo.

**If you host somewhere else** (cPanel, your own server), run `python3 tools/sync_odoo.py` on a schedule, for example with cron every hour, then upload the two data files. The script needs Python 3.9+ and nothing else.

### 3. Quote requests into Odoo CRM
The quote and parts forms post to Odoo's public website form (`/website/form/crm.lead`), the same one Odoo's own `/get-a-quote` page uses. Each request becomes a lead in CRM. No API key is needed; the Odoo address is `CONFIG.odooUrl` in `js/main.js`.

- **Careers requests** (contact form, Careers option) become leads with the resume PDF attached while `CONFIG.careersSignature` in `js/main.js` is empty. Once it is set, Odoo emails them to `CONFIG.careersEmail` instead. Odoo refuses to email an address it hasn't signed, so to change the address: in Odoo, set the new address as the recipient of any form whose action is "Send an E-mail" (no Cc or Bcc) on a published page, save, and copy the value of its hidden `website_form_signature` field to `CONFIG.careersSignature` in `js/main.js`. The Odoo form can then go back to its old recipient, because the signature keeps working.
- **Newsletter sign-ups** (News page) arrive as leads named "Newsletter sign-up – <email>".
- **Which sales team gets the leads** is set in Odoo's website settings (default sales team and salesperson).
- **The website can't read Odoo's answer.** It shows an error only when Odoo is unreachable, so after changing CRM or website form settings in Odoo, send a test request and check it arrives.
- **Don't turn on reCAPTCHA or Turnstile** for Odoo's website forms without changing this site too: Odoo would then refuse these requests.

### 4. Contact details
Replace the test numbers in `js/main.js` → `CONFIG`: phone, WhatsApp, email.

## Running the sync by hand

```bash
python3 tools/sync_odoo.py --odoo-url https://re-world.odoo.com --dry-run   # check, write nothing
python3 tools/sync_odoo.py --odoo-url https://re-world.odoo.com             # update the data files
```

Settings are in `tools/sync-config.json`: Odoo address, which categories count as families, blog feed, how many news posts, and the safety limits.

## Safety built in

- **Odoo unreachable:** nothing is overwritten, so the site keeps the last good data. The GitHub run shows as failed, and GitHub emails you.
- **A category or page fails to load, or more than half the products are gone:** the sync opens the own Odoo page of each missing product. If Odoo says "not found", the product was unpublished and leaves the website. If the page is still public, or Odoo gives no clear answer, the product stays. This way you can unpublish a whole family at once, and a temporary Odoo problem can't empty the website. `--force` skips this check.
- **Files are written in one step,** so visitors never see a half-written file.

## Keeping data clean in Odoo

- **Product names:** keep the pattern "RELIFT &lt;model&gt; &lt;height&gt;M &lt;type&gt; &lt;power&gt; …". The site reads model, height, type and power from it.
- **Specifications:** come from the product page's specification table. Enable eCommerce → **Product Comparison Tool**, and add attributes such as Working Height and Platform Capacity.
- **Products shown:** only **published** products in the five family categories appear.
- **Names that repeat:** if two products share a model code, e.g. battery and diesel RE20AJ, the site tells them apart. Clearer names in Odoo are still better.

## If something looks wrong after an Odoo update

Odoo occasionally changes its page layout. The reading logic is in `tools/sync_odoo.py`:
- `read_listing` reads the shop cards.
- `read_product_page` reads product pages.

Run with `--dry-run` to see what it reads. The safety checks keep the live site unchanged until it's fixed.

## Rental fleet (Rent menu)

The sync also reads the six Rentease categories that make up the Rent menu on the Odoo site
(boom, scissor, vertical, spider, deck rider, mast climber; see `rent_categories` in
`tools/sync-config.json`) and writes `js/rentals-data.js` (`window.RE_RENTALS`).
`js/rent.js` uses it for the Rent dropdown (machine counts and height ranges) and the
"Machines for rent" list on the rent page. To show a new rental machine on the website,
publish it in the right Rentease category in Odoo; the next hourly sync picks it up.
If a rental category can't be read, its machines stay on the site unless their own Odoo pages are gone.

### Categories are discovered automatically

Before syncing, the script reads `sitemap.xml` and crawls every public
`/shop/category/` page (including nested sub-categories missing from the
sitemap), so a category you add or publish in Odoo is picked up on the next
sync without editing `sync-config.json`:

- A discovered category is grouped under its nearest configured family
  (e.g. a new `RE Used` sub-category still shows as family "RE Used"), so
  the Buy tabs don't multiply.
- Anything in the Rentease subtree joins the rental fleet. Its tab key is
  derived from the slug; for a proper tab label/icon, add an entry to
  `rent_categories` in `sync-config.json` and `CATEGORIES` in `js/rent.js`.
- Only **published** categories with public pages can be discovered — the
  ~80 extra categories in the Odoo backend that aren't published never
  appear on the public site, so there's nothing to sync from them.
- If a discovered category fails to load, the sync continues and its products
  are checked one by one, as described under "Safety built in".

## Near-real-time updates without an API key (js/sync-watch.js)

The site also ships `js/sync-watch.js`, a tiny same-origin watcher that makes
deployed syncs appear on open pages **without a reload**:

- Every 60 s it fetches `js/sync-version.json` (written by `sync_odoo.py` on
  every run). Same origin — no CORS, no API key.
- When the timestamp changes, it re-fetches `products-data.js`,
  `rentals-data.js` and `news-data.js` with `cache: 'no-store'` and swaps the
  arrays in place, then fires `re:odata` so Buy/Rent/News re-render instantly.
- If anything fails it does nothing — visitors keep the last good data.

End-to-end timing for a publish/unpublish in Odoo:
GitHub sync (~every 5 min, GitHub may delay) → data files pushed → GitHub Pages
deploys (~1 min) → watcher picks it up on the visitor's next check (≤60 s).
Total roughly **6–8 minutes**. Visitors who don't have the page open get it on
their next visit.

Note: browsers can't read Odoo's shop pages directly (CORS), which is why the
watcher reads *our own* synced files instead — the GitHub sync remains the only
thing that talks to Odoo.

## Fast sync: Cloudflare Worker (~1 minute, still no API key)

`tools/odoo-worker.js` is a Cloudflare Worker that does the same scraping as
`sync_odoo.py`, but runs **every minute** on Cloudflare's cron and serves the
result as JSON. `js/sync-watch.js` polls it every 20 s, so a publish or
unpublish in Odoo appears on open pages in roughly **1–2 minutes** — versus
6–8 minutes for the GitHub-only path (which keeps running as a backup).

Deploy (all in the browser, no wrangler/Node/SSH):

1. dash.cloudflare.com → **Workers & Pages → Create → "Hello World" → Deploy**.
2. Open the worker → **Edit code** → delete everything → paste the contents of
   `tools/odoo-worker.js` → **Deploy**.
3. **Settings → Bindings → Add → KV Namespace** → create `re-world-cache`,
   binding name must be `RE_KV` → Save.
4. **Settings → Triggers → Cron Triggers → Add** → schedule `* * * * *`.
5. Copy the `https://<name>.<subdomain>.workers.dev` URL and paste it into
   `js/sync-watch.js` → `WORKER_URL` (top of the file) → commit.

Endpoints the worker exposes:

- `GET /api/version` — tiny `{synced_at, products, rentals, news}` stamp.
- `GET /api/catalog` — full `{products, rentals, news}` JSON for the site.
- `GET /api/refresh` — force a re-sync now (manual sync option; returns a
  summary). Handy for testing: open it in a browser after publishing in Odoo.
- `GET /health` — liveness check.

How it stays safe and cheap:

- Only Odoo's **public** pages are read — identical to what `sync_odoo.py` does.
- Product detail pages are cached in KV; they're only re-fetched for new
  products, name/image changes, or once every 24 h.
- KV is only written when the catalog actually changed.
- The same safety checks apply: too few products or a >50% drop aborts the
  update and the previous catalog stays live.
- If the worker is unreachable, `sync-watch.js` silently falls back to the
  GitHub file sync — the site never breaks.

## Search engines (SEO)

All search text lives in one file, `tools/seo-config.json`: page titles, descriptions, and the text on
each machine type page. `tools/build_seo.py` turns it into pages, `sitemap.xml` and `robots.txt`.

- **Machine pages are automatic.** The Odoo sync runs the script, so a machine you publish gets its own page
  in `machines/`, and one you unpublish loses it. Don't edit those pages by hand.
- **To change a title or text,** edit `tools/seo-config.json` and run `python3 tools/build_seo.py`.
- **After changing the header or footer** in `about.html`, or the Rent, Services, Safety hub or Careers
  section in `index.html`, run the script so the separate pages match (the next sync also does it).
- **When the site moves to its own domain,** change `base_url` in `tools/seo-config.json` and run the script.
- **Google Search Console:** put the code from its "HTML tag" option in `google_site_verification`, run the
  script and publish. Then submit `sitemap.xml` in Search Console.
- **Spare parts** are for logged-in customers, so they never get a page or a sitemap entry. The sync skips every family listed under `login_only_families` in `tools/sync-config.json`.
