"""Translation files: i18n-en.js (French text -> English) and i18n-fr.js (English text -> French), readable and
consistent with the texts of the interface."""
import json
import re
from pathlib import Path

from app.page import assemble

STATIC = Path(__file__).resolve().parent.parent / "app" / "static"
I18N = STATIC / "js" / "i18n"


def load_dict(lang: str = "en") -> dict:
    text = (I18N / f"i18n-{lang}.js").read_text(encoding="utf-8")
    body = "\n".join(line for line in text.splitlines() if not line.startswith("//"))
    body = body.strip().removeprefix(f"window.I18N_{lang.upper()} =").strip().removesuffix(";")
    return json.loads(body)


def read_template(src: str, i: int) -> tuple[str, int]:
    """src[i] is the opening ` of a template literal: (its text with ${…} replaced by {0}, {1}…, index after it)."""
    i += 1
    out, n = "", 0
    while True:
        c = src[i]
        if c == "\\":
            out += src[i:i + 2]
            i += 2
        elif c == "`":
            return out, i + 1
        elif src.startswith("${", i):
            out += "{%d}" % n
            n += 1
            i += 2
            depth = 1
            while depth:
                c = src[i]
                if c == "`":
                    _, i = read_template(src, i)
                    continue
                if c in "\"'":
                    i = src.index(c, i + 1) + 1
                    continue
                depth += {"{": 1, "}": -1}.get(c, 0)
                i += 1
        else:
            out += c
            i += 1


def js_keys() -> dict:
    """Every text passed through T("…") or T`…` in app/static/js (text -> file name)."""
    keys = {}
    for f in (STATIC / "js").rglob("*.js"):
        if f.parent.name == "i18n":
            continue
        src = f.read_text(encoding="utf-8")
        for m in re.finditer(r'(?<![\w.$])T(\(\s*"((?:[^"\\]|\\.)*)"\s*\)|`)', src):
            if m.group(1) == "`":
                key = read_template(src, m.end() - 1)[0].replace("\\n", "\n").replace("\\`", "`")
            else:
                key = json.loads('"' + m.group(2) + '"')
            keys.setdefault(key, f.name)
    return keys


def test_sections_present():
    d = load_dict()
    assert set(d) == {"js", "html", "srv"}
    assert all(d[k] for k in d)


def test_placeholders_kept():
    """Chaque {0}, {1}… du texte français se retrouve dans la traduction (sinon une valeur disparaît)."""
    bad = []
    for section, entries in load_dict().items():
        for fr, en in entries.items():
            if not isinstance(en, str) or not en.strip():
                bad.append((section, fr, "traduction vide"))
                continue
            missing = set(re.findall(r"\{\d+\}", fr)) - set(re.findall(r"\{\d+\}", en))
            # Seule exception voulue : l'accord « modèle(s) » du Comparer, géré par la phrase anglaise.
            if missing and not (section == "js" and fr.startswith("{0} modèle{1} répondu")):
                bad.append((section, fr[:60], f"manque {sorted(missing)}"))
    assert not bad, bad


def test_html_tags_kept():
    """Une traduction garde les mêmes balises HTML que le texte français (boutons, liens, champs)."""
    bad = []
    for section in ("js", "html"):
        for fr, en in load_dict()[section].items():
            tags = lambda s: sorted(re.findall(r"<(/?[a-z]+)", s))  # noqa: E731
            if tags(fr) != tags(en):
                bad.append((section, fr[:60]))
    assert not bad, bad


def test_fr_sections_present():
    d = load_dict("fr")
    assert set(d) == {"js", "html", "text"}
    assert all(d[k] for k in d)


def test_fr_placeholders_kept():
    """Each {0}, {1}… of the English text is in the French one. Only a plural ending may be left out ("campaign{1}":
    French agrees the words differently), i.e. a placeholder glued to the end of a word."""
    bad = []
    for section, entries in load_dict("fr").items():
        for en, fr in entries.items():
            if not isinstance(fr, str) or not fr.strip():
                bad.append((section, en, "empty translation"))
                continue
            missing = set(re.findall(r"\{\d+\}", en)) - set(re.findall(r"\{\d+\}", fr))
            missing = {p for p in missing if not re.search(r"[A-Za-z]" + re.escape(p), en)}
            if missing:
                bad.append((section, en[:60], f"missing {sorted(missing)}"))
    assert not bad, bad


def test_fr_html_tags_kept():
    bad = []
    for section in ("js", "html"):
        for en, fr in load_dict("fr")[section].items():
            tags = lambda s: sorted(re.findall(r"<(/?[a-z]+)", s))  # noqa: E731
            if tags(en) != tags(fr):
                bad.append((section, en[:60]))
    assert not bad, bad


def test_every_js_text_translated():
    """Each T("…") text has a translation for the other language: in i18n-en.js when it is written in French, in
    i18n-fr.js when it is written in English. Otherwise it stays untranslated in one of the two languages."""
    en, fr = load_dict("en")["js"], load_dict("fr")["js"]
    # Shown as is in both languages: the button that switches to English is written in English on purpose.
    as_is = {"Switch to English"}
    missing = [(f, k) for k, f in js_keys().items() if k not in en and k not in fr and k not in as_is]
    assert not missing, missing


def test_page_loads_translation_files():
    html = assemble(STATIC)
    assert '<script src="/static/js/i18n/i18n-en.js"></script>' in html
    assert '<script src="/static/js/i18n/i18n-fr.js"></script>' in html
    assert '<script src="/static/js/i18n/i18n.js"></script>' in html
    assert "I18N.translateStatic(document.body)" in html
    assert "I18N.watch()" in (STATIC / "js" / "main.js").read_text(encoding="utf-8")


def test_page_scripts_exist():
    """Chaque fichier CSS / JS appelé par index.html existe (sinon la page casse sans erreur côté serveur)."""
    html = assemble(STATIC)
    refs = re.findall(r'(?:src|href)="/static/([^"]+)"', html)
    assert len(refs) >= 15
    missing = [r for r in refs if not (STATIC / r).is_file()]
    assert not missing, missing


def test_static_files_not_cached():
    """Après un git pull, le navigateur doit recharger i18n.js (une vieille version en cache peut tout bloquer)."""
    from fastapi.testclient import TestClient
    from app.main import app
    r = TestClient(app, base_url="http://127.0.0.1").get("/static/js/i18n/i18n.js")
    assert r.status_code == 200 and r.headers.get("cache-control") == "no-cache"


def test_no_rewrite_loop():
    """translateNode ne réécrit jamais une valeur identique (sinon le MutationObserver boucle à l'infini)."""
    src = (I18N / "i18n.js").read_text(encoding="utf-8")
    assert "if (nv !== t) node.nodeValue = nv;" in src
