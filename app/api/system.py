"""Benchmark content, health (code version on disk vs in memory) and in-place restart."""
from __future__ import annotations

import asyncio
import os
import sys
from pathlib import Path

from fastapi import APIRouter, HTTPException
from fastapi.responses import HTMLResponse

from .. import compat
from ..config import code_version, load_evaluation, load_prompts
from ..page import assemble
from ..state import STATIC, VERSION, manager, settings

router = APIRouter()


@router.get("/api/benchmark")
def benchmark():
    """Le benchmark utilisé tel que l'app l'envoie : contexte DoctoAnimo, prompts et vérifications."""
    p = load_prompts(settings)
    ev = load_evaluation(settings)
    return {"version": p["version"], "context": p["context"],
            "prompts": [{"id": x["id"], "domain": x["domain"], "title": x.get("title", x["id"]),
                         "prompt": x["prompt"], "checks": x.get("checks") or [],
                         "technique": x.get("technique"), "depends_on": x.get("depends_on"),
                         "judge_prompt": ev["prompts"].get(x["id"], {}).get("judge_prompt", ""),
                         "judge_criteria": ev["prompts"].get(x["id"], {}).get("criteria", []),
                         "judge_harness": ev["prompts"].get(x["id"], {}).get("harness", "none"),
                         "judge_harness_name": ev["prompts"].get(x["id"], {}).get("harness_name", "opencode"),
                         "judge_tools": ev["prompts"].get(x["id"], {}).get("tools", [])} for x in p["prompts"]]}


@router.get("/api/health")
def health():
    """version = code chargé en mémoire ; disk_version = code présent sur le disque maintenant. Différents après un
    git pull fait pendant que l'app tournait : l'interface propose alors de redémarrer."""
    try:
        disk = code_version()
    except OSError:
        disk = VERSION
    return {"ok": True, "version": VERSION, "disk_version": disk, "restartable": _restartable(),
            "launcher": "start.bat" if compat.IS_WINDOWS else "./start.sh"}


def _restartable() -> bool:
    # Redémarrage sur place seulement sans conteneur (en conteneur, le code est figé dans l'image : ./start.sh).
    # Windows : os.execv n'y remplace pas le processus (il en lance un autre, qui trouve le port encore pris) ;
    # c'est start.ps1 qui relance l'app quand elle se termine avec RESTART_CODE.
    if compat.IS_WINDOWS:
        return compat.supervised()
    return not Path("/.dockerenv").exists()


@router.post("/api/restart")
async def restart():
    """Relance le serveur avec le code du disque (même commande, même processus) : après un git pull.
    Refusé pendant une campagne pour ne pas la couper."""
    if manager.tasks:
        raise HTTPException(409, "une campagne est en cours : attendez la fin ou arrêtez-la avant de redémarrer")
    if not _restartable():
        raise HTTPException(400, "application en conteneur : relancer ./start.sh (reconstruit l'image)")

    def _exec():
        if compat.IS_WINDOWS:
            os._exit(compat.RESTART_CODE)  # start.ps1 relance l'app avec le code du disque
        os.execv(sys.executable, [sys.executable, *sys.argv])

    asyncio.get_running_loop().call_later(0.5, _exec)  # laisse partir la réponse avant de redémarrer
    return {"ok": True}


# ---------- The page ----------
page_router = APIRouter()


@page_router.get("/")
def index():
    """index.html with the HTML of every tab and dialog put in (app/page.py).
    no-cache: after a git pull, the browser always asks for the page again (no old interface kept in cache)."""
    return HTMLResponse(assemble(STATIC), headers={"Cache-Control": "no-cache"})
