#!/usr/bin/env python3
"""Builds the downloadable CVs from the HTML sources in cv-src/.

    python3 scripts/build-cv.py

Outputs (served from /cv/):
  javier-otero-cv-{es,en}.pdf       visual, one page, for people
  javier-otero-cv-ats-{es,en}.pdf   single column, plain text, for ATS and AI screening
  javier-otero-cv-{es,en}.md        Markdown generated from the ATS version, for LLMs

PDFs are printed with headless Google Chrome (no other dependencies). Edit the HTML in
cv-src/, run this script and commit the results.

    python3 scripts/build-cv.py --private

Builds the same four PDFs with email and phone, read from cv-private.json, into private/.
Both are git-ignored, so this version is never committed or deployed.
"""
from __future__ import annotations

import html
import json
import re
import shutil
import subprocess
import sys
import tempfile
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "cv-src"
OUT = ROOT / "cv"
PRIVATE_OUT = ROOT / "private"
PRIVATE_DATA = ROOT / "cv-private.json"
MARKER = "<!--PRIVATE-CONTACT-->"
CHROME_CANDIDATES = [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "google-chrome", "chromium", "chromium-browser",
]

PDFS = {
    "visual-es.html": "javier-otero-cv-es.pdf",
    "visual-en.html": "javier-otero-cv-en.pdf",
    "ats-es.html": "javier-otero-cv-ats-es.pdf",
    "ats-en.html": "javier-otero-cv-ats-en.pdf",
}
MARKDOWN = {
    "ats-es.html": "javier-otero-cv-es.md",
    "ats-en.html": "javier-otero-cv-en.md",
}


def find_chrome() -> str:
    for candidate in CHROME_CANDIDATES:
        path = candidate if Path(candidate).is_absolute() else shutil.which(candidate)
        if path and Path(path).exists():
            return path
    sys.exit("Google Chrome or Chromium is required to print the PDFs.")


def print_pdf(chrome: str, source: Path, target: Path) -> None:
    with tempfile.TemporaryDirectory() as profile:
        subprocess.run(
            [chrome, "--headless", "--disable-gpu", "--no-pdf-header-footer", f"--user-data-dir={profile}",
             f"--print-to-pdf={target}", source.as_uri()],
            check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )
    pages = len(re.findall(rb"/Type\s*/Page[^s]", target.read_bytes()))
    print(f"  {target.relative_to(ROOT)}  ({pages} page{'s' if pages != 1 else ''}, {target.stat().st_size // 1024} KB)")


class MarkdownWriter(HTMLParser):
    """Converts the ATS HTML (h1-h3, p, ul/li only) into clean Markdown."""

    def __init__(self) -> None:
        super().__init__()
        self.lines: list[str] = []
        self.buffer: list[str] = []
        self.block: str | None = None
        self.in_head = False

    def handle_starttag(self, tag, attrs):
        if tag == "head":
            self.in_head = True
        elif tag in ("h1", "h2", "h3", "p", "li"):
            self.block = tag
            self.buffer = []

    def handle_endtag(self, tag):
        if tag == "head":
            self.in_head = False
        elif tag == self.block:
            text = re.sub(r"\s+", " ", "".join(self.buffer)).strip()
            prefix = {"h1": "# ", "h2": "\n## ", "h3": "\n### ", "p": "", "li": "- "}[tag]
            self.lines.append(prefix + text)
            if tag == "p":
                self.lines.append("")
            self.block = None
        elif tag == "ul":
            self.lines.append("")

    def handle_data(self, data):
        if self.block and not self.in_head:
            self.buffer.append(data)

    def result(self) -> str:
        text = "\n".join(self.lines)
        text = re.sub(r"\n{3,}", "\n\n", text).strip() + "\n"
        return html.unescape(text)


def write_markdown(source: Path, target: Path, lang: str) -> None:
    parser = MarkdownWriter()
    parser.feed(source.read_text(encoding="utf-8"))
    note = ("> Versión en texto del CV de Javier Otero, pensada para herramientas de IA y ATS. "
            "Versión visual y web: https://www.javierotero.dev/\n\n") if lang == "es" else \
           ("> Plain-text version of Javier Otero's CV, intended for AI tools and ATS. "
            "Visual and web versions: https://www.javierotero.dev/en/\n\n")
    body = parser.result()
    first_break = body.index("\n")
    target.write_text(body[:first_break + 1] + "\n" + note + body[first_break + 1:].lstrip("\n"), encoding="utf-8")
    print(f"  {target.relative_to(ROOT)}")


def private_contact(source: str, data: dict[str, str]) -> str:
    """Markup that replaces the PRIVATE-CONTACT marker for one source file."""
    email, phone = html.escape(data["email"]), html.escape(data["phone"])
    tel = re.sub(r"[^\d+]", "", data["phone"])
    phone_label = "Teléfono" if source.endswith("-es.html") else "Phone"
    if source.startswith("visual-"):
        return (f'<li><span class="k">Email</span><a class="v" href="mailto:{email}">{email}</a></li>\n'
                f'      <li><span class="k">{phone_label}</span><a class="v" href="tel:{tel}">{phone}</a></li>')
    return f"Email: {email} · {phone_label}: {phone} · "


def build_private(chrome: str) -> None:
    if not PRIVATE_DATA.exists():
        sys.exit(f'Create {PRIVATE_DATA.name} with {{"email": "...", "phone": "..."}} first (it is git-ignored).')
    data = json.loads(PRIVATE_DATA.read_text(encoding="utf-8"))
    PRIVATE_OUT.mkdir(exist_ok=True)
    print("Private PDF (not committed, not deployed):")
    for source, target in PDFS.items():
        text = (SRC / source).read_text(encoding="utf-8")
        if text.count(MARKER) != 1:
            sys.exit(f"{source} must contain exactly one {MARKER}")
        # Rendered next to the original so relative CSS and image paths keep working.
        temp = SRC / f".private-{source}"
        try:
            temp.write_text(text.replace(MARKER, private_contact(source, data)), encoding="utf-8")
            print_pdf(chrome, temp, PRIVATE_OUT / target.replace(".pdf", "-private.pdf"))
        finally:
            temp.unlink(missing_ok=True)


def main() -> None:
    chrome = find_chrome()
    if "--private" in sys.argv[1:]:
        build_private(chrome)
        return
    OUT.mkdir(exist_ok=True)
    print("PDF:")
    for source, target in PDFS.items():
        print_pdf(chrome, SRC / source, OUT / target)
    print("Markdown:")
    for source, target in MARKDOWN.items():
        write_markdown(SRC / source, OUT / target, "es" if source.endswith("-es.html") else "en")


if __name__ == "__main__":
    main()
