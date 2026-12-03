"""Objects shared by the whole server, created once when the app starts.

- settings: values of .env / environment (app/config.py);
- db: the SQLite database of this PC (campaigns, runs, reviews);
- manager: runs the campaigns (app/campaigns.py); collector: token counter of the measuring proxy;
- share: the copy of the `resultats` branch used to share results with the team (app/share.py);
- team_state: last fetch of the team's results and GitHub connection, shown on the History page.
"""
from __future__ import annotations

import os
from datetime import UTC, datetime
from pathlib import Path

from . import machine as machine_info
from .campaigns import CampaignManager
from .config import code_version, get_settings, load_models, ollama_url_for
from .db import DB
from .runner import UsageCollector
from .share import Share, author, pc_name

STATIC = Path(__file__).parent / "static"
settings = get_settings()
VERSION = code_version()  # computed at start: the code loaded in memory (compared with the disk by /api/health)
db = DB(settings.data_dir / "bench.sqlite")
collector = UsageCollector()
manager = CampaignManager(db, settings, collector)
REPO = Path(os.environ.get("SHARE_REPO", str(Path(__file__).resolve().parent.parent)))
share = Share(REPO, settings.data_dir / "partage", remote=os.environ.get("SHARE_REMOTE", "origin"),
              enabled=os.environ.get("AUTO_SHARE", "1") != "0")
team_state: dict = {"sync": None, "github": None, "syncing": False}
machine_cache: dict = {}


def current_machine() -> dict:
    """Hardware of this PC (read once, then at every campaign for the Ollama version)."""
    m = machine_info.describe(ollama_url_for(load_models(settings)))
    machine_cache.update(m)
    return m


def now() -> str:
    """Current time, UTC, ISO format (used in every shared file)."""
    return datetime.now(UTC).isoformat(timespec="seconds")


def reviewer() -> str:
    """Name shown on reviews and shared files: the GitHub account (see share.author()), else the git name, else the PC."""
    return author() or pc_name()
