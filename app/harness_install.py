"""Onglet Harnais : harnais installés sur ce PC et installation de ceux du catalogue (config/harness-catalog.yaml).

Tout s'installe sans droits admin dans ~/.local (HARNESS_PREFIX pour changer), version fixée par le catalogue. Rien
d'autre que les entrées du catalogue ne peut être installé, et aucune commande ne passe par un shell. Ce module ne
branche pas un harnais dans les campagnes : c'est config/harnesses.yaml (lu ici seulement pour l'afficher).
"""
from __future__ import annotations

import asyncio
import hashlib
import os
import platform
import shutil
import subprocess
import tarfile
import tempfile
import zipfile
from pathlib import Path

import httpx
import yaml
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from .compat import IS_WINDOWS, resolve_command

PREFIX = Path(os.environ.get("HARNESS_PREFIX", str(Path.home() / ".local")))
BIN_DIR = PREFIX / "bin"
# Où chercher une commande en plus du PATH : installations faites par l'app ou par les installateurs officiels.
EXTRA_DIRS = [BIN_DIR, Path.home() / ".local" / "bin", Path.home() / ".opencode" / "bin"]
if IS_WINDOWS:
    # npm install -g --prefix X range ses raccourcis (.cmd) directement dans X, pas dans X\bin ;
    # npm sans --prefix les range dans %APPDATA%\npm.
    EXTRA_DIRS += [PREFIX] + ([Path(os.environ["APPDATA"]) / "npm"] if os.environ.get("APPDATA") else [])
IN_CONTAINER = Path("/.dockerenv").exists()


def asset_key() -> str:
    """Clé de l'archive à télécharger dans le catalogue : « x86_64 » / « aarch64 » sous Linux,
    « windows-amd64 » / « windows-arm64 » sous Windows."""
    m = platform.machine().lower()
    return f"windows-{m}" if IS_WINDOWS else m


def _asset(h: dict) -> dict | None:
    return next((v for k, v in (h.get("assets") or {}).items() if k.lower() == asset_key()), None)

jobs: dict[str, dict] = {}            # id -> {status: running|done|error|cancelled, log, task, proc}
_versions: dict[tuple, str | None] = {}  # (chemin, date de modification) -> version affichée


def find_bin(name: str) -> str | None:
    path = os.pathsep.join([str(d) for d in EXTRA_DIRS] + [os.environ.get("PATH", "")])
    return shutil.which(name, path=path)


def tool(name: str) -> str | None:
    """npm / uv : dans le PATH, sinon dans ~/.local/bin (uv installé à la main)."""
    return find_bin(name)


def version_of(path: str) -> str | None:
    key = (path, os.path.getmtime(path))
    if key not in _versions:
        try:
            p = subprocess.run(resolve_command([path, "--version"]), capture_output=True, text=True, timeout=15,
                               encoding="utf-8", errors="replace", env={**os.environ, "NO_COLOR": "1", "CI": "1"})
            out = (p.stdout or p.stderr).strip().splitlines()
            _versions[key] = out[0][:60] if out and p.returncode == 0 else None
        except (OSError, subprocess.SubprocessError):
            _versions[key] = None
    return _versions[key]


def _requirement(h: dict) -> str | None:
    """None si l'installation est possible sur ce PC, sinon ce qui manque (une phrase)."""
    if IN_CONTAINER:
        return "application en conteneur : installer les harnais sur le PC (MODE=local ./start.sh)"
    m = h.get("method")
    if m == "npm" and not tool("npm"):
        return ("Node.js (npm) n'est pas installé sur ce PC"
                + (" (winget install OpenJS.NodeJS.LTS, puis relancer start.bat)" if IS_WINDOWS else ""))
    if m == "uv" and not tool("uv"):
        if IS_WINDOWS:
            return ("uv n'est pas installé (PowerShell : powershell -ExecutionPolicy ByPass -c \"irm "
                    "https://astral.sh/uv/install.ps1 | iex\", sans droits admin, puis relancer start.bat)")
        return "uv n'est pas installé (curl -LsSf https://astral.sh/uv/install.sh | sh, sans droits admin)"
    if m == "github" and _asset(h) is None:
        return f"pas d'archive pour ce système et ce processeur ({asset_key()})"
    return None


class InstallIn(BaseModel):  # au niveau du module : FastAPI doit pouvoir résoudre l'annotation
    id: str


def make_router(config_dir: Path) -> APIRouter:
    router = APIRouter()

    def catalog() -> list[dict]:
        try:
            return (yaml.safe_load((config_dir / "harness-catalog.yaml").read_text(encoding="utf-8")) or {}).get("harnesses", [])
        except OSError:
            return []

    def wired() -> dict[str, bool]:
        """Harnais présents dans config/harnesses.yaml -> branchés (True) ou prévus mais désactivés (False)."""
        try:
            hs = (yaml.safe_load((config_dir / "harnesses.yaml").read_text(encoding="utf-8")) or {}).get("harnesses", [])
        except OSError:
            return {}
        return {h["id"]: h.get("enabled", True) is not False for h in hs if isinstance(h, dict) and "id" in h}

    @router.get("/api/harness-catalog")
    async def harness_catalog():
        w = wired()

        def build():
            out = []
            for h in catalog():
                path = find_bin(h["bin"]) if h.get("bin") else None
                job = jobs.get(h["id"])
                out.append({k: h.get(k) for k in ("id", "name", "maker", "origin", "license", "doc", "note", "why", "url",
                                                  "method", "version", "bin", "campaign_why")} | {
                    "installed": bool(path), "path": path and path.replace(str(Path.home()), "~", 1),
                    "installed_version": version_of(path) if path else None,
                    "campaigns": None if h.get("harness_id") not in w else ("oui" if w[h["harness_id"]] else "prévu"),
                    "missing": None if h.get("method") == "manual" else _requirement(h),
                    "job": {k: job[k] for k in ("status", "log")} if job else None})
            return out
        return {"harnesses": await asyncio.to_thread(build), "prefix": str(PREFIX).replace(str(Path.home()), "~", 1),
                "in_container": IN_CONTAINER}

    @router.post("/api/harness/install")
    async def install(body: InstallIn):
        h = next((x for x in catalog() if x.get("id") == body.id), None)
        if h is None or h.get("method") in (None, "manual"):
            raise HTTPException(400, "harnais absent du catalogue ou pas installable d'un clic")
        if h.get("campaign_why"):  # installable, mais inutilisable dans les campagnes : on ne le propose pas encore
            raise HTTPException(400, f"pas encore prêt pour être testé : {h['campaign_why']}")
        if jobs.get(h["id"], {}).get("status") == "running":
            return {"ok": True, "already": True}
        why = _requirement(h)
        if why:
            raise HTTPException(409, why)
        job = jobs[h["id"]] = {"status": "running", "log": "", "proc": None}
        job["task"] = asyncio.create_task(_run(h, job))
        return {"ok": True}

    @router.post("/api/harness/cancel")
    async def cancel(body: InstallIn):
        job = jobs.get(body.id)
        if job and job.get("task") and not job["task"].done():
            job["task"].cancel()
        return {"ok": True}

    return router


async def _run(h: dict, job: dict) -> None:
    def say(t: str):
        job["log"] = (job["log"] + t)[-4000:]  # fin du journal seulement, affichée en cas d'échec

    try:
        BIN_DIR.mkdir(parents=True, exist_ok=True)
        m = h["method"]
        if m == "github":
            await _install_github(h, say)
        else:
            if m == "npm":
                cmd = [tool("npm"), "install", "-g", "--prefix", str(PREFIX), "--no-fund", "--no-audit",
                       f"{h['package']}@{h['version']}"]
            else:  # uv
                cmd = [tool("uv"), "tool", "install", "--force", f"{h['package']}=={h['version']}"]
            env = {**os.environ, "UV_TOOL_BIN_DIR": str(BIN_DIR), "NO_COLOR": "1", "CI": "1"}
            say("$ " + " ".join(cmd[1:]) + "\n")
            proc = job["proc"] = await asyncio.create_subprocess_exec(
                *cmd, env=env, stdin=asyncio.subprocess.DEVNULL, stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.STDOUT)
            try:
                out, _ = await asyncio.wait_for(proc.communicate(), timeout=900)
            except BaseException:
                proc.kill()
                await proc.wait()
                raise
            say(out.decode("utf-8", "replace"))
            if proc.returncode != 0:
                raise RuntimeError(f"échec (code {proc.returncode})")
        if not find_bin(h["bin"]):
            raise RuntimeError(f"installé, mais la commande « {h['bin']} » est introuvable dans {BIN_DIR}")
        job["status"] = "done"
    except asyncio.CancelledError:
        job["status"] = "cancelled"
        say("\nannulé")
    except Exception as e:  # noqa: BLE001 — affiché dans l'interface
        job["status"] = "error"
        say(f"\n{e or type(e).__name__}")


async def _install_github(h: dict, say) -> None:
    """Archive officielle GitHub : téléchargée, empreinte vérifiée, puis seule la commande est copiée."""
    asset = _asset(h)
    with tempfile.TemporaryDirectory() as tmp:
        arc = Path(tmp) / ("a.zip" if asset["url"].lower().endswith(".zip") else "a.tar.gz")
        digest = hashlib.sha256()
        say(f"téléchargement de {asset['url']}\n")
        async with httpx.AsyncClient(timeout=httpx.Timeout(600, connect=15), follow_redirects=True) as c:
            async with c.stream("GET", asset["url"]) as r:
                r.raise_for_status()
                with arc.open("wb") as f:
                    async for chunk in r.aiter_bytes():
                        f.write(chunk)
                        digest.update(chunk)
        if digest.hexdigest() != asset["sha256"]:
            raise RuntimeError("empreinte SHA-256 incorrecte : archive refusée (rien n'a été installé)")
        say("empreinte vérifiée\n")
        name = h["bin"] + (".exe" if IS_WINDOWS else "")
        dest = BIN_DIR / name
        tmp_dest = BIN_DIR / (name + ".tmp")
        if arc.suffix == ".zip":  # archives Windows
            with zipfile.ZipFile(arc) as z:
                member = next((i for i in z.infolist() if not i.is_dir() and Path(i.filename).name == name), None)
                if member is None:
                    raise RuntimeError(f"« {name} » absent de l'archive")
                with z.open(member) as src, open(tmp_dest, "wb") as out:
                    shutil.copyfileobj(src, out)
        else:
            with tarfile.open(arc) as t:
                member = next((m for m in t.getmembers() if m.isfile() and Path(m.name).name == name), None)
                if member is None:
                    raise RuntimeError(f"« {name} » absent de l'archive")
                with t.extractfile(member) as src, open(tmp_dest, "wb") as out:
                    shutil.copyfileobj(src, out)
        os.chmod(tmp_dest, 0o755)
        os.replace(tmp_dest, dest)
        say(f"installé : {dest}\n")
