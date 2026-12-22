#!/usr/bin/env python3
"""Build a single-file preview of the site (all CSS, JS, data and diagram images inlined).

    python3 tools/build_preview.py            -> re-world-preview.html

The site itself stays in separate files (index.html, css/, js/, images/); this file
exists only so the whole site can be opened or shared as one HTML file.
"""
import base64
import json
import pathlib
import re

ROOT = pathlib.Path(__file__).resolve().parent.parent


MIME = {".png": "image/png", ".webp": "image/webp", ".jpg": "image/jpeg", ".jpeg": "image/jpeg"}


def inline_images(data_js):
    """Replace "images/..." paths in the data files with data: URIs (parts, products, rentals)."""
    def to_uri(match):
        path = ROOT / match.group(1)
        mime = MIME[path.suffix.lower()]
        return '"data:%s;base64,%s"' % (mime, base64.b64encode(path.read_bytes()).decode())
    return re.sub(r'"(images/[^"]+\.(?:png|webp|jpe?g))"', to_uri, data_js)


def build(page, output):
    html = (ROOT / page).read_text(encoding="utf-8")
    for href in re.findall(r'<link rel="stylesheet" href="(css/[^"]+)">', html):
        css = (ROOT / href).read_text(encoding="utf-8")
        html = html.replace(f'<link rel="stylesheet" href="{href}">', f"<style>\n{css}\n</style>")
    for src in re.findall(r'<script src="(js/[^"]+)"></script>', html):
        js = (ROOT / src).read_text(encoding="utf-8")
        if src.endswith(("re-parts-data.js", "products-data.js", "rentals-data.js")):
            js = inline_images(js)
        html = html.replace(f'<script src="{src}"></script>', "<script>\n" + js.replace("</script", "<\\/script") + "\n</script>")
    # Logo and other site images referenced from the HTML.
    def img_uri(match):
        path = ROOT / match.group(2)
        mime = MIME[path.suffix.lower()]
        return '%s="data:%s;base64,%s"' % (match.group(1), mime, base64.b64encode(path.read_bytes()).decode())
    html = re.sub(r'(src|href)="(images/[^"]+\.(?:png|webp|jpe?g))"', img_uri, html)
    out = ROOT / output
    out.write_text(html, encoding="utf-8")
    print(out, f"{out.stat().st_size // 1024} KB")


def main():
    build("index.html", "re-world-preview.html")


if __name__ == "__main__":
    main()
