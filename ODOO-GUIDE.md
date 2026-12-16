# RE World redesign: moving it into Odoo 19

This folder is a working front-end prototype of the redesigned site:

- `index.html` holds all pages.
- `css/style.css` holds the theme.
- `js/main.js` holds the behaviour.

Everything was written so that it maps one-to-one onto Odoo 19 website pieces.

## 1. Why it ports cleanly

| Prototype choice | What it means in Odoo 19 |
|---|---|
| Layout uses Bootstrap 5 grid classes (`container`, `row`, `col-lg-*`, `g-*`) | Odoo 19 ships Bootstrap 5.3, so the markup works unchanged. Delete `css/grid-preview.css`; it only exists so the preview works without Bootstrap. |
| Every custom class starts with `re-` | No clashes with Odoo or Bootstrap classes. |
| Each block is a separate `<section>` marked `<!-- Odoo snippet: s_re_... -->` | Each becomes a custom snippet you can drag in the editor. |
| Each behaviour is bound to one `[data-re="..."]` element | Each becomes one Odoo **Interaction** (the Odoo 18/19 replacement for publicWidget). |
| No frameworks: plain HTML, CSS and JS | Nothing extra to install. |
| Only the ROUTER block in `main.js` is preview-only | In Odoo every page has a real URL, so you drop the router. |

## 2. Suggested module: `theme_re_world`

```
theme_re_world/
├── __init__.py
├── __manifest__.py
├── views/
│   ├── layout.xml        # header, top bar, footer, WhatsApp button, SVG sprite
│   ├── snippets.xml      # s_re_hero, s_re_routes, s_re_families, s_re_lift_finder, ...
│   └── pages.xml         # /rentals, /services, /find-a-dealer, /safety-hub, /about-us
└── static/src/
    ├── scss/theme.scss   # = css/style.css (plain CSS is valid SCSS)
    ├── img/*.svg         # the machine drawings from the sprite, or real photos
    └── interactions/*.js # one file per data-re block
```

`__manifest__.py` (outline):

```python
{
    "name": "RE World Theme",
    "category": "Theme/Industrial",
    "version": "19.0.1.0.0",
    "depends": [
        "website",
        "website_sale",             # /shop: catalogue and product pages
        "website_sale_comparison",  # compare up to 3 products, product specifications table
        "website_crm",              # quote and contact forms create CRM leads
        "website_blog",             # News / Fleet Insights
        "website_slides",           # training (/slides is already in use)
        "website_hr_recruitment",   # careers: /jobs
    ],
    "data": ["views/layout.xml", "views/snippets.xml", "views/pages.xml"],
    "assets": {
        "web.assets_frontend": [
            "theme_re_world/static/src/scss/theme.scss",
            "theme_re_world/static/src/interactions/**/*",
        ],
    },
    "license": "LGPL-3",
}
```

## 3. One interaction, as an example

Prototype (`main.js`): `register("finder", function (form) { ... })`

Odoo 19 (`static/src/interactions/lift_finder.js`):

```js
import { Interaction } from "@web/public/interaction";
import { registry } from "@web/core/registry";

export class ReLiftFinder extends Interaction {
    static selector = '[data-re="finder"]';
    dynamicContent = {
        _root: { "t-on-input": this.run },
    };
    start() {
        this.run();
    }
    run() {
        // paste the body of the prototype's run() / suggest() here
    }
}

registry.category("public.interactions").add("theme_re_world.lift_finder", ReLiftFinder);
```

Do the same for:

- `nav`
- `ruler`
- `tabs`
- `dealers`

Check the exact `Interaction` API against your Odoo 19 source, in `addons/web/static/src/public/interaction.js`. It is the reference if a detail differs.

## 4. Page by page

| Prototype page | Odoo 19 URL | How to build it |
|---|---|---|
| Home | `/` | Custom snippets `s_re_hero` (with the height ruler), `s_re_routes`, `s_re_families`, `s_re_lift_finder`, `s_re_industries`, `s_re_proof`, `s_re_training_strip`, `s_re_cta`. For News, use Odoo's **Blog posts** dynamic snippet once posts exist. Configure it fully before publishing, so the "Your Dynamic Snippet will be displayed here" message never shows on the live site. |
| Buy | `/shop` | `website_sale`. Make the eCommerce categories **RELift, RE Move, RE Weld, RE Power, RE Used**, with sub-categories per machine type. Inherit `website_sale.products_item` to give the card the `re-card` markup: model, height class, power, **Get price** button, **Compare** tick box. |
| Product | `/shop/<product>` | Store height class, power, outreach, capacity and so on as **product attributes**, and Odoo shows them in a specifications table. Attach spec sheets and manuals to the product as documents shown on the website. Leave prices at 0 and turn on **Prevent sale of zero priced product**, so a "Contact us" / quote button replaces Add to Cart. |
| Compare tray | built in | `website_sale_comparison` provides compare. Restyle it with the `re-compare` CSS. |
| Rent | `/rentals` | Static page from the rent snippets. The fleet cards link to `/contactus?request_type=rent&equipment=...`. |
| Services | `/services` | Static page. Keep the anchor IDs (`svc-depot`, `svc-maint`, `svc-field`, `svc-parts`, `trn-operator`, `trn-demo`, `trn-harness`), so menu links can point to `/services#trn-demo`. That fixes the old site's duplicate training link. |
| Training booking | `/slides` | Optionally turn each course into an eLearning course. |
| Depots & dealers | `/find-a-dealer` | Static page with the `dealers` interaction. Store the locations in a `data-locations` JSON attribute on the snippet, so staff can edit them without touching JS. |
| Safety hub | `/safety-hub` | Static page. The guides are plain `<details>` elements, which the editor handles fine. Longer guides can become blog posts. |
| Company | `/about-us` | Static page with timeline and leadership. Careers links to `/jobs`. News links to `/blog`. |
| Get a quote | `/contactus` (and `/get-a-quote`) | Odoo **Form** snippet → action *Create an opportunity* (`crm.lead`). Add the request-type radio. Then use the form builder's **visibility conditions** to show Rent, Buy, Service, Training or Dealer fields depending on the answer, which is exactly what the prototype does. Odoo's own form handling replaces the prototype's submit code. |

## 5. Site-wide settings

- **Fonts:** Website → Theme → Fonts. Headings use *Archivo Narrow*, body text *IBM Plex Sans*, and numbers and labels *IBM Plex Mono*. All three are Google Fonts.
- **Colours:** in Website → Theme → Colours, set the brand colours to red `#CA2026` (primary) and grey `#4A4949` (secondary), with background `#F5F4F1`. The `re-` CSS reads its own variables at the top of `theme.scss`, so the editor's colour presets don't break it. Never put red text on the grey: the pair has a contrast ratio of only 1.6:1. On grey panels the CSS uses white or the light red `#FFB3B5` instead.
- **Contact details:** replace the placeholders at the top of `main.js` (`CONFIG`) and in the header and footer templates with the real phone number, WhatsApp number and email.
- **Redirects** (Website → Configuration → Redirects, 301): send the old URLs to the new pages so nothing breaks:
  - `/copy-of-relift` → `/shop/category/re-move-86`
  - `/re-move-86` → `/shop/category/re-move-86`
  - `/slides/mewp-operator-training-1` and the demonstration link → the right `/services#…` anchors
- **SEO:** use each page's `data-title` from `index.html` as its page title in *Optimize SEO*. Remove the stray keywords from the current site ("material handlingequipment", "shivam devnarayan").
- **Cookie bar:** use Odoo's own (Website → Settings → Cookies bar) and check that its buttons work.

## 6. Problems on the current site and where this design fixes them

| Problem on the current site | Fix in this design |
|---|---|
| "Your Dynamic Snippet will be displayed here" placeholder | No unconfigured dynamic snippets. News is static until blog posts exist. |
| RE Move linked to the RELift category, and a `/copy-of-relift` draft page | Every family has its own link. Old URLs get redirects. |
| No phone, email or WhatsApp in the text | Shown in the top bar, header, footer, contact page and a floating WhatsApp button. |
| Product cards had only a photo and a name | Cards show height class, power, a key spec, Get price, Details and Compare. |
| Two different products both named "RE20AJ" | The diesel one shows a "Diesel" label. Better still, rename it in Odoo, for example to RE20AJ-D. |
| Duplicate training links | Three separate anchors with their own booking buttons. |
| Empty Long-Term Rental tab, and rental terms shown twice | Both tabs have content. The terms appear once, in one table. |
| Thin rental fleet list (two very old units) | Rental page shows the six rental categories, each with "request availability". |
| Empty "Fleet Insights" block and empty Safety Hub | Safety hub has five real guides. News has a real timeline. |
| Dropdown headers linking to "#", unlabelled slider arrows, empty alt text | Dropdowns are buttons with `aria-expanded`. There's no carousel. Decorative drawings are `aria-hidden` and every link has text. There's a skip link and visible keyboard focus. |
| "Home \| RE - World" page title | Descriptive titles and meta descriptions for each page. |
| AI-generated hero images | No stock or AI imagery. Line drawings stand in until real job-site photos replace them. |

## 7. What still needs your input

- Real phone number, WhatsApp number and email address
- Real photos of the machines (the drawings are placeholders that still look finished)
- Full specs for each model. The prototype only shows what is public: the height class from the model name, plus RETM36 (36 m working height, 200 kg capacity, Ashok Leyland chassis) and RE30HY (15 m outreach).
- Addresses and dealers to add to the depot finder as they are appointed

## RE Parts (spare parts catalogue)

RE Parts is a new page under **Buy**: in the Buy mega menu, as a tab on the Buy page, and in the footer. It's your parts catalogue in the site's colours (red `#CA2026`, grey `#4A4949`). It opens on a list of machines: pick one to see its diagrams, then open a diagram for its parts. The files:

| File | Contents |
|---|---|
| `css/re-parts.css` | Its styles, recoloured to the site brand. All scoped to `#re-parts`, so it can't affect other pages. |
| `js/re-parts.js` | Its behaviour: diagrams, callouts, cart, login and checkout. The only change is the new machine list it opens on. It reads its data from the file below. |
| `js/re-parts-data.js` | The parts lists: 3 machine series, 73 diagrams, 1,765 part rows. |
| `images/parts/` | The 73 exploded diagrams as PNG files. Before, they were embedded in the code as text. |

**Setting it up in Odoo**

1. Create a page **/re-parts**. Paste the content of the page's `<div id="re-parts">` block from `index.html` into it.
2. Add `css/re-parts.css` to your custom CSS.
3. Upload the images in `images/parts/` to the website. Then update the paths in `js/re-parts-data.js` if Odoo gives them different URLs.
4. Add `js/re-parts-data.js` and then `js/re-parts.js` to Code injection, each inside `<script> … </script>`.

Prices and Odoo product links are set at the top of `js/re-parts.js` (`CONFIG.prices`, `CONFIG.odooProductIds`), exactly as before.

**Single-file preview:** `python3 tools/build_preview.py` rebuilds `re-world-preview.html` with every file inlined, so it can be opened or shared on its own.



## Products and news from Odoo

Products and blog posts now come from your Odoo Online system automatically. See **SYNC-GUIDE.md**.
