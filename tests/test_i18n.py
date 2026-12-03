"""Fichier des traductions anglaises (app/static/js/i18n/i18n-en.js) : lisible et cohérent avec les textes français."""
import json
import re
from pathlib import Path

from app.page import assemble

STATIC = Path(__file__).resolve().parent.parent / "app" / "static"
I18N = STATIC / "js" / "i18n"


def load_dict() -> dict:
    text = (I18N / "i18n-en.js").read_text(encoding="utf-8")
    body = "\n".join(line for line in text.splitlines() if not line.startswith("//"))
    body = body.strip().removeprefix("window.I18N_EN =").strip().removesuffix(";")
    return json.loads(body)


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


def test_page_loads_translation_files():
    html = assemble(STATIC)
    assert '<script src="/static/js/i18n/i18n-en.js"></script>' in html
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
