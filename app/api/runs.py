"""Runs of this PC: list, detail, aggregates, JSON / CSV exports."""
from __future__ import annotations

import csv
import io
import json

from fastapi import APIRouter, HTTPException
from fastapi.responses import Response

from ..state import db
from ..stats import aggregate
from .common import parse_files

router = APIRouter()


RUN_COLS = ("id,campaign_id,model,harness,prompt_id,domain,repetition,status,attempts,started_at,ended_at,"
            "latency_s,ttft_s,tokens_in,tokens_out,tokens_estimated,cost_usd,error,passed,"
            "tokens_per_s,finish_reason,vram_mb,gpu_pct,num_ctx,llm_calls,cpu_pct,gpu_util_pct,vram_peak_mb,ram_model_mb")
CSV_COLS = ["campaign_id", "run_id", "model", "harness", "prompt_id", "domain", "repetition", "status", "attempts",
            "latency_s", "ttft_s", "tokens_in", "tokens_out", "tokens_total", "tokens_estimated", "cost_usd",
            "passed", "tokens_per_s", "finish_reason", "vram_mb", "gpu_pct", "cpu_share_pct", "ram_model_mb", "cpu_pct", "gpu_util_pct",
            "vram_peak_mb", "llm_calls", "num_ctx", "error", "response"]


def _filtered_runs(campaign_id: int | None, model: str | None, harness: str | None, domain: str | None,
                   status: str | None, cols: str = RUN_COLS) -> list[dict]:
    where, params = [], []
    for col, val in (("campaign_id", campaign_id), ("model", model), ("harness", harness),
                     ("domain", domain), ("status", status)):
        if val not in (None, ""):
            where.append(f"{col}=?")
            params.append(val)
    sql = f"SELECT {cols} FROM runs" + (" WHERE " + " AND ".join(where) if where else "") + " ORDER BY id"
    return db.query(sql, tuple(params))


@router.get("/api/runs")
def list_runs(campaign_id: int | None = None, model: str | None = None, harness: str | None = None,
              domain: str | None = None, status: str | None = None):
    return _filtered_runs(campaign_id, model, harness, domain, status)


@router.get("/api/runs/{rid}")
def get_run(rid: int):
    row = db.one("SELECT * FROM runs WHERE id=?", (rid,))
    if not row:
        raise HTTPException(404, "run inconnu")
    row["checks"] = json.loads(row.pop("checks_json") or "[]")
    row["files"] = parse_files(row.pop("files_json"))
    return row


@router.get("/api/aggregates")
def aggregates(campaign_id: int | None = None, model: str | None = None, harness: str | None = None,
               domain: str | None = None, by: str = "model,harness"):
    keys = tuple(k for k in by.split(",") if k in ("model", "harness", "domain", "prompt_id"))
    if not keys:
        raise HTTPException(400, "paramètre `by` invalide")
    runs = _filtered_runs(campaign_id, model, harness, domain, None, "*")
    return aggregate(runs, keys)


@router.get("/api/export.json")
def export_json(campaign_id: int | None = None, model: str | None = None, harness: str | None = None,
                domain: str | None = None):
    runs = _filtered_runs(campaign_id, model, harness, domain, None, "*")
    for r in runs:
        r["checks"] = json.loads(r.pop("checks_json") or "[]")
        r["files"] = parse_files(r.pop("files_json"))
    body = json.dumps({"runs": runs, "aggregates": aggregate(runs)}, ensure_ascii=False, indent=2)
    return Response(body, media_type="application/json",
                    headers={"Content-Disposition": 'attachment; filename="bench-results.json"'})


@router.get("/api/export.csv")
def export_csv(campaign_id: int | None = None, model: str | None = None, harness: str | None = None,
               domain: str | None = None):
    runs = _filtered_runs(campaign_id, model, harness, domain, None, "*")
    buf = io.StringIO()
    w = csv.DictWriter(buf, fieldnames=CSV_COLS, extrasaction="ignore")
    w.writeheader()
    for r in runs:
        r = dict(r, run_id=r["id"], cpu_share_pct=None if r.get("gpu_pct") is None else 100 - r["gpu_pct"], tokens_total=(r["tokens_in"] or 0) + (r["tokens_out"] or 0)
                 if r["tokens_in"] is not None else None)
        w.writerow({k: _csv_safe(r.get(k)) for k in CSV_COLS})
    # BOM : Excel lit correctement l'UTF-8
    return Response("﻿" + buf.getvalue(), media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": 'attachment; filename="bench-results.csv"'})


def _csv_safe(v):
    """Neutralise l'injection de formules (=, +, -, @) dans Excel pour les textes issus des modèles."""
    if isinstance(v, str) and v[:1] in ("=", "+", "-", "@", "\t", "\r"):
        return "'" + v
    return v
