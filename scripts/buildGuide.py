"""
buildGuide.py — builds docs/Cage-Guide-Hinglish.pdf from the chapters in docs/guide/*.md.

- `@@code <path> <from>-<to>` lines are replaced by the REAL source lines from the repo (with line
  numbers), so the code shown in the guide can never drift from the code in the project.
- Markdown -> HTML (python-markdown), printed to PDF by headless Chrome.
- Two passes: the first PDF is searched for each heading to fill the table of contents with page
  numbers; page numbers are stamped on every page with reportlab.

Usage: python scripts/buildGuide.py
"""
import glob
import html
import io
import os
import re
import subprocess
import sys

import markdown
from pypdf import PdfReader, PdfWriter
from reportlab.pdfgen import canvas

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
GUIDE = os.path.join(ROOT, "docs", "guide")
OUT = os.path.join(ROOT, "docs", "Cage-Guide-Hinglish.pdf")
TMP = os.environ.get("TEMP", "/tmp")
CHROME = r"C:\Program Files\Google\Chrome\Application\chrome.exe"

CSS = """
@page { size: A4; margin: 17mm 16mm 19mm 16mm; }
:root { --ink:#1d2330; --muted:#5b6475; --accent:#0b6e4f; --code-bg:#f5f7fa; --line:#dde2ea; }
body { font-family: 'Segoe UI', Arial, sans-serif; font-size: 11pt; line-height: 1.55; color: var(--ink); background:#fff; }
h1 { font-size: 21pt; color: var(--accent); border-bottom: 2.5px solid var(--accent); padding-bottom: 5px;
     margin: 0 0 14px; page-break-before: always; }
h2 { font-size: 14.5pt; color: #12345a; margin: 20px 0 7px; page-break-after: avoid; }
h3 { font-size: 12pt; color: #12345a; margin: 15px 0 5px; page-break-after: avoid; }
p { margin: 6px 0 8px; text-align: justify; }
li { margin: 3px 0; }
code { font-family: 'Cascadia Mono', Consolas, monospace; font-size: 9.3pt; background: var(--code-bg);
       padding: 0 3px; border-radius: 3px; }
pre { font-family: 'Cascadia Mono', Consolas, monospace; font-size: 8.9pt; line-height: 1.42;
      background: var(--code-bg); border: 1px solid var(--line); border-radius: 5px; padding: 8px 10px;
      white-space: pre-wrap; word-break: break-word; }
pre code { background: none; padding: 0; font-size: inherit; }
.src { margin: 10px 0 12px; }
.src .hdr { font-family: 'Cascadia Mono', Consolas, monospace; font-size: 8.6pt; background: #12345a; color: #fff;
            padding: 3px 10px; border-radius: 5px 5px 0 0; }
.src pre { margin: 0; border-radius: 0 0 5px 5px; border-top: none; }
.ln { color: #9aa3b2; user-select: none; }
table { border-collapse: collapse; width: 100%; margin: 8px 0 12px; font-size: 9.6pt; page-break-inside: auto; }
tr { page-break-inside: avoid; }
th, td { border: 1px solid var(--line); padding: 4px 6px; vertical-align: top; text-align: left; }
th { background: #eaf3ef; }
blockquote { margin: 10px 0; padding: 7px 12px; border-left: 4px solid var(--accent); background: #f1f8f5; }
blockquote p { margin: 3px 0; }
.cover { height: 250mm; display: flex; flex-direction: column; justify-content: center; text-align: center; }
.cover .t { font-size: 44pt; font-weight: 700; color: var(--accent); letter-spacing: 1px; }
.cover .s { font-size: 16pt; color: #12345a; margin-top: 8px; }
.cover .d { font-size: 11pt; color: var(--muted); margin-top: 26px; line-height: 1.7; }
.toc h1 { page-break-before: always; }
.toc .row { display: flex; font-size: 10.4pt; margin: 2px 0; }
.toc .row.c { font-weight: 700; margin-top: 7px; }
.toc .row.s { padding-left: 18px; color: #333; font-size: 9.8pt; }
.toc .row .dots { flex: 1; border-bottom: 1px dotted #aaa; margin: 0 5px 4px; }
.qa h3 { color: #7a3b00; }
"""


def code_block(spec: str) -> str:
    m = re.match(r"(\S+)\s+(\d+)-(\d+)$", spec.strip())
    if not m:
        sys.exit(f"bad @@code spec: {spec}")
    rel, a, b = m.group(1), int(m.group(2)), int(m.group(3))
    with open(os.path.join(ROOT, rel), encoding="utf-8", errors="replace") as f:
        lines = f.read().split("\n")
    if b > len(lines):
        sys.exit(f"{rel} has only {len(lines)} lines (asked {a}-{b})")
    body = "\n".join(
        f'<span class="ln">{i:>3}</span>  {html.escape(lines[i - 1])}' for i in range(a, b + 1)
    )
    return f'<div class="src"><div class="hdr">{html.escape(rel)} : lines {a}–{b}</div><pre>{body}</pre></div>'


def load_chapters():
    parts = []
    for path in sorted(glob.glob(os.path.join(GUIDE, "*.md"))):
        with open(path, encoding="utf-8") as f:
            text = f.read()
        text = re.sub(r"^@@code (.+)$", lambda m: "\n" + code_block(m.group(1)) + "\n", text, flags=re.M)
        parts.append(text)
    return parts


def headings(md_text):
    out = []
    in_fence = False
    for line in md_text.split("\n"):
        if line.startswith("```"):
            in_fence = not in_fence
        if in_fence:
            continue
        m = re.match(r"^(#{1,2}) (.+)$", line)
        if m:
            out.append((len(m.group(1)), re.sub(r"[`*]", "", m.group(2)).strip()))
    return out


def norm(s):
    return re.sub(r"[^a-z0-9]", "", s.lower())


def toc_html(heads, pages):
    rows = []
    for i, (lvl, t) in enumerate(heads):
        p = pages.get(i, "")
        cls = "c" if lvl == 1 else "s"
        rows.append(
            f'<div class="row {cls}"><span>{html.escape(t)}</span><span class="dots"></span><span>{p}</span></div>'
        )
    return '<div class="toc"><h1 style="border:none">Vishay Suchi (Table of Contents)</h1>' + "".join(rows) + "</div>"


COVER = """<div class="cover"><div class="t">CAGE</div>
<div class="s">Sandboxed Code-Execution &amp; Judging Engine</div>
<div class="s" style="font-size:13pt;margin-top:14px">Poori Project Guide — Hinglish mein</div>
<div class="d">Project kya karta hai · Kaunsi problem solve karta hai · LeetCode / Codeforces / Judge0 se kya alag hai<br>
Har file ka purpose · Har important code block ki line-by-line samajh<br>
Measured numbers · Bugs aur unke fixes · 100+ Interview Questions with answers</div>
<div class="d" style="margin-top:40px">Stack: Node.js 20 · TypeScript (strict) · Express 5 · PostgreSQL 16 · Docker · Python supervisor · Zod · Vitest</div></div>"""


def render(parts, pages):
    md = markdown.Markdown(extensions=["tables", "fenced_code", "sane_lists"])
    body = "\n\n".join(parts)
    heads = headings(body)
    content = md.convert(body)
    doc = (
        f"<!doctype html><html><head><meta charset='utf-8'><title>Cage Guide</title><style>{CSS}</style></head>"
        f"<body>{COVER}{toc_html(heads, pages)}{content}</body></html>"
    )
    return doc, heads


def print_pdf(doc, out):
    html_path = os.path.join(TMP, "cage_guide.html")
    with open(html_path, "w", encoding="utf-8") as f:
        f.write(doc)
    url = "file:///" + html_path.replace("\\", "/")
    subprocess.run(
        [CHROME, "--headless=new", "--disable-gpu", "--no-pdf-header-footer",
         f"--print-to-pdf={out}", url],
        check=True, capture_output=True, timeout=300,
    )


def find_pages(pdf, heads):
    reader = PdfReader(pdf)
    texts = [norm(p.extract_text() or "") for p in reader.pages]
    pages, start = {}, 2
    for i, (_, t) in enumerate(heads):
        key = norm(t)[:40]
        for p in range(start, len(texts)):
            if key and key in texts[p]:
                pages[i] = p + 1
                start = p
                break
    return pages, len(reader.pages)


def stamp(pdf_in, pdf_out):
    reader = PdfReader(pdf_in)
    writer = PdfWriter()
    total = len(reader.pages)
    for i, page in enumerate(reader.pages):
        if i > 0:
            w, h = float(page.mediabox.width), float(page.mediabox.height)
            buf = io.BytesIO()
            c = canvas.Canvas(buf, pagesize=(w, h))
            c.setFont("Helvetica", 8.5)
            c.setFillGray(0.45)
            c.drawString(45, 24, "Cage — Hinglish Project Guide")
            c.drawRightString(w - 45, 24, f"{i + 1} / {total}")
            c.save()
            buf.seek(0)
            page.merge_page(PdfReader(buf).pages[0])
        writer.add_page(page)
    writer.add_metadata({"/Title": "Cage — Hinglish Project Guide"})
    with open(pdf_out, "wb") as f:
        writer.write(f)


def main():
    parts = load_chapters()
    first = os.path.join(TMP, "cage_pass1.pdf")
    doc, heads = render(parts, {})
    print_pdf(doc, first)
    pages, n = find_pages(first, heads)
    missing = [heads[i][1] for i in range(len(heads)) if i not in pages]
    doc, _ = render(parts, pages)
    second = os.path.join(TMP, "cage_pass2.pdf")
    print_pdf(doc, second)
    stamp(second, OUT)
    print(f"pages: {len(PdfReader(OUT).pages)}  headings: {len(heads)}  unresolved: {len(missing)}")
    for t in missing[:10]:
        print("  unresolved:", t)
    print("written", OUT)


if __name__ == "__main__":
    main()
