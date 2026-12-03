"""Différences Linux / macOS / Windows regroupées ici, pour que le reste de l'app reste identique partout.

- Windows : les harnais installés par npm sont des raccourcis `.cmd`, exécutés par cmd.exe. cmd.exe coupe un
  argument au premier retour à la ligne : un prompt sur plusieurs lignes arrivait tronqué au harnais. On lance donc
  directement `node <script.js>` (ce que fait le raccourci), sans passer par cmd.exe.
- Windows : le dossier personnel vient de USERPROFILE (Node, Python), pas de HOME. Pour qu'un harnais tourne avec
  un dossier personnel vide propre à l'essai, on règle les deux.
- Windows : tuer un harnais ne tue pas ses sous-processus (serveur OpenCode…) : on tue tout l'arbre (taskkill /T).
"""
from __future__ import annotations

import asyncio
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

IS_WINDOWS = sys.platform == "win32"

# Fin d'un raccourci npm (cmd-shim) : … "%_prog%"  "%dp0%\node_modules\paquet\bin\outil.js" %*
_SHIM_TARGET = re.compile(r'"%~?dp0%?\\?([^"%]+)"\s+%\*', re.IGNORECASE)


def resolve_command(cmd: list[str]) -> list[str]:
    """Commande prête pour asyncio/subprocess (sans shell). Hors Windows, ou si ce n'est pas un raccourci npm
    reconnu, la commande est rendue telle quelle."""
    if not IS_WINDOWS or not cmd or Path(cmd[0]).suffix.lower() not in (".cmd", ".bat"):
        return cmd
    shim = Path(cmd[0])
    try:
        text = shim.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return cmd
    found = _SHIM_TARGET.findall(text)
    if not found:
        return cmd
    target = shim.parent.joinpath(*re.split(r"[\\/]+", found[-1].strip("\\/"))).resolve()
    if not target.is_file():
        return cmd
    if target.suffix.lower() == ".exe":
        return [str(target), *cmd[1:]]
    node = shim.parent / "node.exe"
    node = str(node) if node.is_file() else shutil.which("node")
    if not node:
        return cmd
    return [node, str(target), *cmd[1:]]


def harness_env(env: dict[str, str]) -> dict[str, str]:
    """Sous Windows, HOME donné par config/harnesses.yaml vaut aussi pour USERPROFILE (lu par Node et Python)."""
    if IS_WINDOWS and env.get("HOME") and env.get("HOME") != os.environ.get("HOME"):
        home = env["HOME"].replace("/", "\\")
        env = {**env, "HOME": home, "USERPROFILE": home}
    return env


def kill_tree_sync(pid: int) -> None:
    """Arrête un processus et tous ses descendants."""
    if IS_WINDOWS:
        subprocess.run(["taskkill", "/PID", str(pid), "/T", "/F"], capture_output=True, timeout=15)
    else:
        try:
            os.kill(pid, 9)
        except OSError:
            pass


async def kill_tree(proc: asyncio.subprocess.Process) -> None:
    """Arrête un harnais lancé par asyncio (et, sous Windows, ses sous-processus), puis attend sa fin."""
    if proc.returncode is None:
        if IS_WINDOWS:
            try:
                await asyncio.to_thread(kill_tree_sync, proc.pid)
            except (OSError, subprocess.SubprocessError):
                pass
        try:
            proc.kill()
        except ProcessLookupError:
            pass
    await proc.wait()


def supervised() -> bool:
    """Lancé par start.ps1 (Windows), qui relance l'app quand elle se termine avec le code RESTART_CODE."""
    return os.environ.get("SOLEUR_SUPERVISED") == "1"


RESTART_CODE = 3
