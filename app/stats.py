"""Agrégats (moyenne, médiane, écart-type) sur des listes de runs."""
from __future__ import annotations

import statistics as st
from collections import defaultdict

METRICS = ("latency_s", "ttft_s", "tokens_in", "tokens_out", "tokens_per_s", "cost_usd")


def _agg(values: list[float]) -> dict:
    vals = [v for v in values if v is not None]
    if not vals:
        return {"n": 0, "mean": None, "median": None, "stdev": None}
    return {
        "n": len(vals),
        "mean": st.fmean(vals),
        "median": st.median(vals),
        "stdev": st.stdev(vals) if len(vals) > 1 else 0.0,
    }


def spread(values: list) -> dict:
    """Médiane et étendue (min–max) : plus parlantes que la moyenne quand il n'y a que quelques essais."""
    vals = sorted(v for v in values if v is not None)
    if not vals:
        return {"n": 0, "median": None, "min": None, "max": None, "mean": None}
    return {"n": len(vals), "median": st.median(vals), "min": vals[0], "max": vals[-1], "mean": st.fmean(vals)}


def aggregate(runs: list[dict], by: tuple[str, ...] = ("model", "harness")) -> list[dict]:
    """Regroupe par `by` ; ne compte les métriques que sur les runs réussis."""
    groups: dict[tuple, list[dict]] = defaultdict(list)
    for r in runs:
        groups[tuple(r[k] for k in by)].append(r)
    out = []
    for key, rs in sorted(groups.items()):
        ok = [r for r in rs if r["status"] == "success"]
        checked = [r for r in ok if r.get("passed") is not None]
        row = dict(zip(by, key))
        row["runs"] = len(rs)
        row["success"] = len(ok)
        row["errors"] = sum(1 for r in rs if r["status"] == "error")
        row["pass_rate"] = (sum(r["passed"] for r in checked) / len(checked)) if checked else None
        for m in METRICS:
            row[m] = _agg([r.get(m) for r in ok])
        out.append(row)
    return out
