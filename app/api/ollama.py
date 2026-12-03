"""Ollama models of this PC: list, delete, disk space, install from config/catalog.yaml."""
from __future__ import annotations

import asyncio
import json
import os
import shutil
from pathlib import Path

import httpx
import yaml
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from .. import machine as machine_info
from .. import runner
from ..config import (
    clear_ollama_cache,
    is_derived,
    is_installed,
    load_models,
    ollama_entry,
    ollama_list,
    ollama_url_for,
)
from ..state import current_machine, machine_cache, manager, settings

router = APIRouter()


def size_info(m: dict) -> dict:
    e = ollama_entry(m)
    d = (e or {}).get("details") or {}
    return {"size_bytes": e.get("size") if e else None, "parameter_size": d.get("parameter_size"),
            "quantization": d.get("quantization_level")}


def _models_dir() -> Path | None:
    """Dossier où Ollama range ses modèles, s'il est visible depuis l'app (pas depuis un conteneur)."""
    candidates = [os.environ.get("OLLAMA_MODELS"), str(Path.home() / ".ollama" / "models"), "/usr/share/ollama/.ollama/models"]
    for c in candidates:
        if c and Path(c).is_dir():
            return Path(c)
    return None


def _disk_info() -> dict | None:
    d = _models_dir()
    if d is None:
        return None
    usage = shutil.disk_usage(d)
    blobs = d / "blobs"
    used = sum(f.stat().st_size for f in blobs.iterdir() if f.is_file()) if blobs.is_dir() else None
    return {"models_dir": str(d), "free_bytes": usage.free, "total_bytes": usage.total, "models_bytes": used}


@router.get("/api/ollama/models")
def ollama_models():
    """Tous les modèles d'Ollama (benchmark, autres, dérivés), leurs tailles, et l'espace disque restant."""
    configured = load_models(settings)
    url = ollama_url_for(configured)
    items = ollama_list(url)
    bench = {m["id"]: m for m in configured if m.get("api") == "ollama" and not m.get("discovered")}
    bench_names = {k if ":" in k else k + ":latest" for k in bench} | set(bench)
    out = []
    for e in items or []:
        d = e.get("details") or {}
        role = "benchmark" if e["name"] in bench_names else "derived" if is_derived(e["name"]) else "other"
        out.append({"name": e["name"], "role": role, "size_bytes": e.get("size"), "parameter_size": d.get("parameter_size"),
                    "quantization": d.get("quantization_level"), "family": d.get("family"), "modified_at": e.get("modified_at")})
    missing = [k for k, m in bench.items() if items is not None and is_installed(m) is False]
    return {"url": url, "reachable": items is not None, "models": out, "missing_benchmark": missing,
            "disk": _disk_info(), "campaign_running": any(t for t in manager.tasks)}


class DeleteIn(BaseModel):
    name: str


@router.post("/api/ollama/models/delete")
def delete_ollama_model(body: DeleteIn):
    """Supprime un modèle d'Ollama (libère de la place). Refusé pendant une campagne."""
    if manager.tasks:
        raise HTTPException(409, "une campagne est en cours : attendez la fin ou arrêtez-la avant de supprimer un modèle")
    url = ollama_url_for(load_models(settings))
    items = ollama_list(url, ttl=0)
    if items is None:
        raise HTTPException(503, "Ollama ne répond pas")
    if body.name not in {e["name"] for e in items}:
        raise HTTPException(404, f"modèle inconnu dans Ollama : {body.name}")
    try:
        r = httpx.request("DELETE", url + "/api/delete", json={"model": body.name, "name": body.name}, timeout=30)
    except httpx.HTTPError as e:
        raise HTTPException(502, f"Ollama : {e}") from e
    if r.status_code >= 400:
        raise HTTPException(502, f"Ollama a refusé la suppression : HTTP {r.status_code} {r.text[:200]}")
    clear_ollama_cache()
    runner._ctx_models.clear()  # un dérivé supprimé sera recréé au besoin
    return {"ok": True, "deleted": body.name}


# ---------- Installer des modèles (config/catalog.yaml) ----------
pulls: dict[str, dict] = {}  # nom -> {status, completed, total, error, task}


def _fit(size_gb: float | None, m: dict) -> dict:
    """Le modèle tient-il sur ce PC ? Carte graphique d'abord (rapide), sinon mémoire vive (lent)."""
    if not size_gb:
        return {"level": "unknown", "label": "?"}
    need = size_gb * 1.15 + 0.5  # poids + contexte, ordre de grandeur
    vram = (m.get("vram_mb") or 0) / 1024
    ram = m.get("ram_gb") or 0
    if vram and need <= vram:
        return {"level": "gpu", "label": "tient dans la carte graphique"}
    if ram and need <= ram * 0.8:
        return {"level": "cpu", "label": "trop gros pour la carte graphique : lent" if vram else "sans carte graphique : lent"}
    return {"level": "no", "label": "trop gros pour ce PC"}


def load_catalog() -> dict:
    try:
        return yaml.safe_load((settings.config_dir / "catalog.yaml").read_text(encoding="utf-8")) or {}
    except OSError:
        return {}


@router.get("/api/model-catalog")
def model_catalog():
    data = load_catalog()
    url = ollama_url_for(load_models(settings))
    items = ollama_list(url, ttl=0)
    names = {e["name"] for e in items or []}
    have = names | {n[:-7] for n in names if n.endswith(":latest")}
    mach = machine_cache or current_machine()
    fams = []
    for f in data.get("models", []):
        vs = []
        for v in f.get("variants") or []:
            p = v["pull"]
            st = pulls.get(p)
            vs.append({**v, "installed": p in have or (p + ":latest") in names, "fit": _fit(v.get("size_gb"), mach),
                       "pull_state": {k: st[k] for k in ("status", "completed", "total", "error")} if st else None})
        fams.append({k: f.get(k) for k in ("family", "maker", "origin", "license", "doc", "note", "why")} | {"variants": vs})
    disk = _disk_info()
    return {"families": fams, "reachable": items is not None, "machine": machine_info.label(mach),
            "free_gb": round(disk["free_bytes"] / 1e9, 1) if disk else None}


class PullIn(BaseModel):
    name: str


@router.post("/api/ollama/pull")
async def ollama_pull(body: PullIn):
    """Télécharge un modèle du catalogue dans Ollama, en arrière-plan (suivi : GET /api/ollama/pulls)."""
    known = {v["pull"]: v for f in load_catalog().get("models", []) for v in f.get("variants") or []}
    if body.name not in known:
        raise HTTPException(400, "modèle absent du catalogue (config/catalog.yaml)")
    if pulls.get(body.name, {}).get("status") == "running":
        return {"ok": True, "already": True}
    disk = _disk_info()
    size = known[body.name].get("size_gb") or 0
    if disk and size and disk["free_bytes"] < size * 1.1e9:
        raise HTTPException(409, f"pas assez de place : {size} Go nécessaires, {disk['free_bytes'] / 1e9:.1f} Go libres "
                                 "(supprimer un modèle ci-dessous)")
    url = ollama_url_for(load_models(settings))
    if ollama_list(url, ttl=0) is None:
        raise HTTPException(503, "Ollama ne répond pas")
    st = pulls[body.name] = {"status": "running", "completed": 0, "total": 0, "error": None, "layers": {}}

    async def run():
        try:
            async with httpx.AsyncClient(timeout=httpx.Timeout(None, connect=10)) as c:
                async with c.stream("POST", url + "/api/pull", json={"model": body.name, "name": body.name, "stream": True}) as r:
                    if r.status_code >= 400:
                        raise RuntimeError(f"HTTP {r.status_code} {(await r.aread()).decode()[:200]}")
                    async for line in r.aiter_lines():
                        if not line.strip():
                            continue
                        ev = json.loads(line)
                        if ev.get("error"):
                            raise RuntimeError(ev["error"])
                        if ev.get("digest") and ev.get("total"):
                            st["layers"][ev["digest"]] = (ev.get("completed") or 0, ev["total"])
                            st["completed"] = sum(a for a, _ in st["layers"].values())
                            st["total"] = sum(b for _, b in st["layers"].values())
                        if ev.get("status") == "success":
                            st["status"] = "done"
            if st["status"] != "done":
                raise RuntimeError("téléchargement interrompu")
            clear_ollama_cache()
        except asyncio.CancelledError:
            st.update(status="cancelled", error="annulé")
        except Exception as e:  # noqa: BLE001 — affiché dans l'interface
            st.update(status="error", error=str(e) or type(e).__name__)

    st["task"] = asyncio.create_task(run())
    return {"ok": True}


@router.post("/api/ollama/pull/cancel")
def ollama_pull_cancel(body: PullIn):
    st = pulls.get(body.name)
    if st and st.get("task") and not st["task"].done():
        st["task"].cancel()
    return {"ok": True}


@router.get("/api/ollama/pulls")
def ollama_pulls():
    return {k: {x: v[x] for x in ("status", "completed", "total", "error")} for k, v in pulls.items()}
