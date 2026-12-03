"""Design rules of the interface (docs/DESIGN.md, section 0), checked automatically so the CI fails when one is broken.

If a test fails: read its message, it says what to change. Do not raise a limit to make a test pass, unless the team
agreed (and update docs/DESIGN.md in the same pull request).
"""
import re
from pathlib import Path

from app.page import assemble

STATIC = Path(__file__).resolve().parent.parent / "app" / "static"
CSS = STATIC / "css"
# Only the token file may contain raw colors.
LEGACY_CSS = {"tokens.css"}

# Inline styles (style="…") still left in the old code. These numbers may only go DOWN: when you clean a page,
# lower them. New code uses CSS classes instead.
MAX_INLINE_STYLES_HTML = 0
MAX_INLINE_STYLES_JS = 5  # only data-driven widths (progress bars, scores)


def css_files():
    return [p for p in CSS.rglob("*.css") if p.name not in LEGACY_CSS]


def js_files():
    return [p for p in (STATIC / "js").rglob("*.js") if "i18n" not in p.parts]


def test_colors_come_from_tokens():
    """No raw hex color outside css/tokens.css: use a variable such as var(--text-2) or var(--accent)."""
    bad = []
    for p in css_files():
        text = re.sub(r"/\*.*?\*/", "", p.read_text(encoding="utf-8"), flags=re.S)
        for m in re.finditer(r"#[0-9a-fA-F]{3,8}\b", text):
            bad.append(f"{p.relative_to(STATIC)}: {m.group(0)}")
    assert not bad, "Raw colors found, use a token of css/tokens.css instead: " + ", ".join(bad)


def test_no_external_resources():
    """Fonts, scripts and styles are served by the app itself (GDPR, offline PCs): no Google Fonts, no CDN."""
    bad = []
    html = assemble(STATIC)
    for m in re.finditer(r'<(?:script|link)[^>]+(?:src|href)="(https?:)?//[^"]+"', html):
        bad.append("index.html: " + m.group(0)[:80])
    for p in CSS.rglob("*.css"):
        for m in re.finditer(r"url\(\s*['\"]?(https?:)?//[^)]+\)", p.read_text(encoding="utf-8")):
            bad.append(f"{p.relative_to(STATIC)}: {m.group(0)[:80]}")
        if "@import" in p.read_text(encoding="utf-8"):
            bad.append(f"{p.relative_to(STATIC)}: @import")
    assert not bad, "External resources found: " + ", ".join(bad)


def test_one_gold_button_per_tab():
    """At most one primary (gold) button per tab: the main action. Other buttons use class "sec" or "link-btn"."""
    html = assemble(STATIC).split("</main>")[0]  # dialogs after </main> are separate
    parts = re.split(r'<section id="(tab-[a-z-]+)"', html)[1:]
    bad = []
    for name, body in zip(parts[::2], parts[1::2]):
        n = len(re.findall(r'class="pri[ "]', body))
        if n > 1:
            bad.append(f"{name}: {n} gold buttons")
    assert not bad, "Only one gold button (class pri) per tab: " + ", ".join(bad)


def test_no_gold_buttons_created_by_javascript():
    """Gold buttons are placed in index.html, one per tab; JavaScript only creates "sec" buttons (answers, lists…)."""
    bad = [f"{p.relative_to(STATIC)}" for p in js_files() if re.search(r'class=\\?"pri[ "\\]', p.read_text(encoding="utf-8"))]
    assert not bad, "Gold button created in JavaScript, use class sec: " + ", ".join(bad)


def test_inline_styles_do_not_grow():
    """New code puts its styles in a CSS file (css/components.css or css/pages/<page>.css), never in style="…"."""
    html = assemble(STATIC).count('style="')
    js = sum(p.read_text(encoding="utf-8").count('style="') for p in js_files())
    assert html <= MAX_INLINE_STYLES_HTML, (
        f'index.html has {html} style="…" (max {MAX_INLINE_STYLES_HTML}): move the new ones to a CSS class.')
    assert js <= MAX_INLINE_STYLES_JS, (
        f'app/static/js has {js} style="…" (max {MAX_INLINE_STYLES_JS}): move the new ones to a CSS class.')


def test_no_browser_alert():
    """No alert() / confirm() / prompt() of the browser: use toast(), note() or ask() (js/ui/toast.js, js/core.js)."""
    bad = []
    for p in js_files():
        code = re.sub(r"//[^\n]*", "", p.read_text(encoding="utf-8"))  # comments may mention alert()
        for m in re.finditer(r"(?<![\w.$])(?:window\.)?(alert|confirm|prompt)\((?!s\))", code):
            bad.append(f"{p.relative_to(STATIC)}: {m.group(0)}")
    assert not bad, "Browser dialogs found: " + ", ".join(bad)


def test_every_page_css_is_loaded():
    """A CSS file in css/pages/ that index.html does not load is dead code (or a forgotten <link>)."""
    html = assemble(STATIC)
    missing = [p.name for p in (CSS / "pages").glob("*.css") if f'/static/css/pages/{p.name}"' not in html]
    assert not missing, "Add a <link> in index.html for: " + ", ".join(missing)
