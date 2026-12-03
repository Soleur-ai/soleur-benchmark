"""Archived campaigns (History page): automatic for older prompts, manual choices shared with the team."""
from __future__ import annotations

import asyncio
import json
import os
from pathlib import Path

from fastapi import APIRouter
from pydantic import BaseModel, Field

from ..config import load_prompts
from ..share import ShareError, pc_name, reviews_filename
from ..state import now, reviewer, settings, share

router = APIRouter()


# ---------- Archived campaigns (History page) ----------
# A campaign is archived automatically when it was made with an older version of the prompts, or by hand (Archive /
# Unarchive). Manual choices are shared with the team: one file per person and PC in archives/ on the resultats branch
# (never a conflict); for each campaign the most recent choice wins. Campaign files themselves are never deleted.
ARCHIVE_SUBDIR = "archives"
archive_share_state: dict = {"status": None, "error": None, "at": None}
_archive_task: asyncio.Task | None = None


class ArchiveIn(BaseModel):
    key: str = Field(min_length=1, max_length=300)  # shared file name, or "pc:<pc>:<id>" for a campaign not shared
    archived: bool


def _archive_path() -> Path:
    return settings.data_dir / "archive-mine.json"


def _archive_mine() -> dict:
    try:
        d = json.loads(_archive_path().read_text(encoding="utf-8"))
        return d.get("entries") if isinstance(d.get("entries"), dict) else {}
    except (OSError, ValueError, AttributeError):
        return {}


def _archive_merged() -> dict:
    """{key: {archived, by, at}}: for each campaign, the most recent choice of anyone in the team (this PC included)."""
    me = (reviewer(), pc_name())
    sources = [(me[0], _archive_mine())]
    for fl in share.files(ARCHIVE_SUBDIR):
        if (fl.get("author"), fl.get("pc")) == me or not isinstance(fl.get("entries"), dict):
            continue  # our own shared file: the local copy is the reference
        sources.append((str(fl.get("author") or fl.get("pc") or "?")[:80], fl["entries"]))
    out: dict = {}
    for who, entries in sources:
        for k, e in entries.items():
            if not (isinstance(k, str) and isinstance(e, dict) and isinstance(e.get("at"), str)):
                continue
            if k not in out or e["at"] > out[k]["at"]:
                out[k] = {"archived": bool(e.get("archived")), "by": who, "at": e["at"][:40]}
    return out


@router.get("/api/archive")
def archive_state():
    return {"entries": _archive_merged(), "prompts_version": load_prompts(settings)["version"],
            "share": {**archive_share_state, "available": share.available()}}


async def share_archive(payload: dict, delay: float = 2) -> None:
    if delay:
        await asyncio.sleep(delay)  # several clicks in a row = one push
    why = share.available()
    if why:
        archive_share_state.update(status="non partagé", error=why, at=now())
        return
    archive_share_state.update(status="en cours", error=None)
    try:
        await asyncio.to_thread(share.publish, reviews_filename(payload["author"], payload["pc"]), payload,
                                ARCHIVE_SUBDIR, f"Archived campaigns: {payload['author']} ({payload['pc']})")
        archive_share_state.update(status="ok", error=None, at=now())
    except ShareError as e:
        archive_share_state.update(status="erreur", error=str(e), at=now())


@router.post("/api/archive")
async def set_archive(body: ArchiveIn):
    """Archive or unarchive one campaign for the whole team (sent to GitHub a few seconds later)."""
    global _archive_task
    entries = _archive_mine()
    entries[body.key] = {"archived": body.archived, "at": now()}
    who, pc = reviewer(), pc_name()
    tmp = _archive_path().with_suffix(".json.tmp")
    tmp.write_text(json.dumps({"author": who, "pc": pc, "entries": entries}, ensure_ascii=False), encoding="utf-8")
    os.replace(tmp, _archive_path())
    if _archive_task and not _archive_task.done():
        _archive_task.cancel()
    _archive_task = asyncio.create_task(share_archive({"format": 1, "author": who, "pc": pc, "entries": entries}))
    return archive_state()
