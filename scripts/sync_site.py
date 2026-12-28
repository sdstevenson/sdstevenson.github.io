#!/usr/bin/env python3
"""Check or generate the shared navigation, footer, FAQ schema, updated dates and sitemap."""

from __future__ import annotations

import argparse
from datetime import date
from html.parser import HTMLParser
from html import escape, unescape
import json
import re
import sys
from pathlib import Path


ROOT = Path(__file__).resolve().parent.parent
PARTIALS = ROOT / "scripts" / "partials"
NAV_START = "<!-- starlight-shared-nav:start -->"
NAV_END = "<!-- starlight-shared-nav:end -->"
FOOTER_START = "<!-- starlight-shared-footer:start -->"
FOOTER_END = "<!-- starlight-shared-footer:end -->"
CSS_START = "<!-- starlight-shared-css:start -->"
CSS_END = "<!-- starlight-shared-css:end -->"
FAQ_SCHEMA_START = "<!-- starlight-faq-schema:start -->"
FAQ_SCHEMA_END = "<!-- starlight-faq-schema:end -->"
UPDATED_START = "<!-- starlight-updated:start -->"
UPDATED_END = "<!-- starlight-updated:end -->"
FAQ_ITEM = re.compile(
    r'<button class="faq-question"[^>]*>(.*?)<span class="faq-icon">.*?</button>\s*'
    r'<div class="faq-answer"><div class="faq-answer-inner">(.*?)</div></div>',
    re.S,
)
DATE_MODIFIED = re.compile(r'"dateModified":\s*"(\d{4}-\d{2}-\d{2})"')
DATE_PUBLISHED = re.compile(r'"datePublished":\s*"(\d{4}-\d{2}-\d{2})')


class CanonicalParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.urls: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag.lower() != "link":
            return
        values = {key.lower(): value for key, value in attrs}
        rel = (values.get("rel") or "").lower().split()
        href = values.get("href")
        if "canonical" in rel and href:
            self.urls.append(href)


def replace_block(source: str, start: str, end: str, value: str) -> str:
    pattern = re.compile(re.escape(start) + r".*?" + re.escape(end), re.DOTALL)
    replacement = f"{start}\n{value}\n{end}"
    if pattern.search(source):
        return pattern.sub(lambda _: replacement, source, count=1)
    return ""


def plain_text(fragment: str) -> str:
    return " ".join(unescape(re.sub(r"<[^>]+>", "", fragment)).split())


def canonical_url(source: str) -> str | None:
    parser = CanonicalParser()
    parser.feed(source)
    return parser.urls[0] if parser.urls else None


def faq_schema(source: str) -> str:
    """FAQPage JSON-LD built from the page's visible FAQ items (commented-out items are skipped)."""
    visible = re.sub(r"<!--.*?-->", "", source, flags=re.S)
    items = FAQ_ITEM.findall(visible)
    url = canonical_url(source)
    if not items or not url:
        return ""
    data = {
        "@context": "https://schema.org",
        "@type": "FAQPage",
        "@id": f"{url}#faq",
        "url": url,
        "mainEntity": [
            {
                "@type": "Question",
                "name": plain_text(question),
                "acceptedAnswer": {"@type": "Answer", "text": plain_text(answer)},
            }
            for question, answer in items
        ],
    }
    body = "  " + json.dumps(data, indent=2, ensure_ascii=False)
    return f'  <script type="application/ld+json">\n{body}\n  </script>'


def updated_line(source: str) -> str:
    """Visible "Updated" date from the page's JSON-LD dateModified, styled for the dark FAQ section."""
    match = DATE_MODIFIED.search(source)
    if not match:
        return ""
    day = date.fromisoformat(match.group(1))
    return (
        '<p class="page-updated" style="margin:1.5rem 0 0; text-align:center; font-size:0.85rem; color:rgba(255, 255, 255, 0.55);">'
        f'Updated <time datetime="{day.isoformat()}">{day:%B} {day.day}, {day.year}</time></p>'
    )


def is_forwarding(source: str) -> bool:
    """An old address that only sends visitors on: a meta refresh plus the canonical of the new page.

    404.html also refreshes, but has no canonical, so it keeps the shared navigation and footer.
    """
    return bool(re.search(r'<meta\b[^>]*http-equiv="refresh"', source, re.I)) and canonical_url(source) is not None


def generate(source: str, nav: str, footer: str) -> str:
    text = source.replace("\r\n", "\n")

    nav_template = f'<header id="starlight-nav-header">\n{nav}</header>'
    nav_replacement = replace_block(text, NAV_START, NAV_END, nav_template)
    if nav_replacement:
        text = nav_replacement
    else:
        header = re.search(r"<header\b[^>]*>.*?</header\s*>", text, re.I | re.S)
        if header and not re.search(r"\bclass\s*=\s*([\"'])[^\"']*\bhome\b", header.group(0), re.I):
            text = text[: header.start()] + f"{NAV_START}\n{nav_template}\n{NAV_END}" + text[header.end() :]

    footer_template = f'<footer data-bg-type="dark" class="starlight-footer">\n{footer}</footer>'
    footer_replacement = replace_block(text, FOOTER_START, FOOTER_END, footer_template)
    if footer_replacement:
        text = footer_replacement
    else:
        footer_match = re.search(r"<footer\b[^>]*>.*?</footer\s*>", text, re.I | re.S)
        if footer_match:
            text = text[: footer_match.start()] + f"{FOOTER_START}\n{footer_template}\n{FOOTER_END}" + text[footer_match.end() :]

    css_link = '<link rel="stylesheet" href="assets/shared.css?v=20261228-1" />'
    css_replacement = replace_block(text, CSS_START, CSS_END, css_link)
    if css_replacement:
        text = css_replacement
    else:
        head_close = re.search(r"</head\s*>", text, re.I)
        if head_close:
            text = text[: head_close.start()] + f"{CSS_START}\n{css_link}\n{CSS_END}\n" + text[head_close.start() :]

    schema = faq_schema(text)
    block = re.compile(re.escape(FAQ_SCHEMA_START) + r".*?" + re.escape(FAQ_SCHEMA_END) + r"\n?", re.S)
    if schema:
        schema_block = f"{FAQ_SCHEMA_START}\n{schema}\n{FAQ_SCHEMA_END}\n"
        if block.search(text):
            text = block.sub(lambda _: schema_block, text, count=1)
        elif CSS_START in text:
            text = text.replace(CSS_START, schema_block + CSS_START, 1)
    else:
        text = block.sub("", text, count=1)

    if UPDATED_START in text:
        text = replace_block(text, UPDATED_START, UPDATED_END, updated_line(text))

    return text


def crlf_bytes(text: str) -> bytes:
    return text.replace("\r\n", "\n").replace("\r", "\n").replace("\n", "\r\n").encode("utf-8")


def generate_sitemap() -> str:
    urls: dict[str, str | None] = {}
    for path in sorted(ROOT.glob("*.html")):
        source = path.read_text(encoding="utf-8")
        if is_forwarding(source):
            continue
        parser = CanonicalParser()
        parser.feed(source)
        modified = DATE_MODIFIED.search(source) or DATE_PUBLISHED.search(source)
        for url in parser.urls:
            urls[url] = modified.group(1) if modified else None
    entries = "\n".join(
        f"  <url><loc>{escape(url)}</loc>"
        + (f"<lastmod>{lastmod}</lastmod>" if lastmod else "")
        + "</url>"
        for url, lastmod in sorted(urls.items())
    )
    return (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
        f"{entries}\n"
        "</urlset>\n"
    )


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--check", action="store_true", help="report stale generated pages (default)")
    mode.add_argument("--write", action="store_true", help="write generated page updates")
    args = parser.parse_args()

    nav = (PARTIALS / "nav.html").read_text(encoding="utf-8").rstrip("\r\n")
    footer = (PARTIALS / "footer.html").read_text(encoding="utf-8").rstrip("\r\n")
    stale: list[Path] = []
    for path in sorted(ROOT.glob("*.html")):
        original = path.read_bytes().decode("utf-8").replace("\r\n", "\n")
        if is_forwarding(original):
            continue
        generated = generate(original, nav, footer)
        if generated != original:
            stale.append(path)
            if args.write:
                path.write_bytes(crlf_bytes(generated))

    sitemap_path = ROOT / "sitemap.xml"
    sitemap = generate_sitemap()
    current_sitemap = sitemap_path.read_bytes().decode("utf-8").replace("\r\n", "\n") if sitemap_path.exists() else None
    sitemap_stale = current_sitemap != sitemap
    if sitemap_stale and args.write:
        sitemap_path.write_bytes(crlf_bytes(sitemap))

    if (stale or sitemap_stale) and not args.write:
        print("Shared site output needs generation:")
        for path in stale:
            print(f"  {path.name}")
        if sitemap_stale:
            print("  sitemap.xml")
        return 1
    if args.write:
        print(f"Updated {len(stale)} HTML page(s) and {'sitemap.xml' if sitemap_stale else 'no sitemap'}.")
    else:
        print("Generated shared site output is current.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
