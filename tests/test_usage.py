"""Usage tab (app/api/usage.py): tokens and Scaleway costs of this PC and of the team, counted once each."""
from app.db import DB


class FakeShare:
    def __init__(self, files):
        self._files = files

    def files(self):
        return self._files


def test_usage_counts_this_pc_and_the_team_once(tmp_path, monkeypatch):
    from app.api import usage as U  # imported here: app.state must not load before the e2e tests set it up
    db = DB(tmp_path / "bench.sqlite")
    db.execute("INSERT INTO campaigns (id, name, created_at, status, prompts_version, config_json, share_file) "
               "VALUES (1, 'mine', '2026-12-04', 'done', 'v', '{}', 'resultats/20261204_pc-me_c1.json')")
    for st, tin, tout, cost in (("success", 1000, 500, 0.01), ("error", 200, 0, 0.002), ("cancelled", 999, 999, 9)):
        db.execute("INSERT INTO runs (campaign_id, model, harness, prompt_id, domain, repetition, status, tokens_in,"
                   " tokens_out, cost_usd) VALUES (1, 'paid-model', 'direct', 'p', 'd', 1, ?, ?, ?, ?)", (st, tin, tout, cost))
    db.execute("INSERT INTO judgments (run_id, judge, mode, created_at, verdict, scores_json, issues_json, tokens_in,"
               " tokens_out, cost_usd) VALUES (1, 'glm-5.3', 'api', '2026-12-04', 'pass', '[]', '[]', 3000, 100, 0.05)")
    run = {"model": "gemma4:e4b", "harness": "direct", "tokens_in": 100, "tokens_out": 50, "cost_usd": 0,
           "judgments": [{"verdict": "pass", "tokens_in": 10, "tokens_out": 5, "cost_usd": 0.001, "scores": []}]}
    files = [
        # this PC's own campaign, already shared: counted from the database, not twice
        {"file": "20261204_pc-me_c1.json", "pc": "pc-me", "author": "me", "runs": [run] * 5},
        # another PC's campaign, shared twice: only the latest file counts
        {"file": "20261203_1000_pc-b_c4.json", "pc": "pc-b", "author": "bob", "runs": [run] * 9},
        {"file": "20261203_1200_pc-b_c4.json", "pc": "pc-b", "author": "bob", "runs": [run, run],
         "failures": [{"model": "gemma4:e4b", "harness": "direct", "tokens_in": 40, "tokens_out": "x", "cost_usd": -3}]},
    ]
    monkeypatch.setattr(U, "db", db)
    monkeypatch.setattr(U, "share", FakeShare(files))
    monkeypatch.setattr(U, "author", lambda: "me")
    monkeypatch.setattr(U, "pc_name", lambda: "pc-me")
    d = U.usage()
    t = d["total"]
    assert t["runs"] == 2 + 3 and t["errors"] == 2 and t["people"] == 2  # cancelled runs never count
    assert t["tokens"] == 1500 + 200 + 2 * 150 + 40 and t["judge_tokens"] == 3100 + 2 * 15
    assert round(t["total_cost"], 4) == round(0.01 + 0.002 + 0.05 + 2 * 0.001, 4)
    me, bob = (next(p for p in d["people"] if p["who"] == w) for w in ("me", "bob"))
    assert me["me"] and not bob["me"] and me["total_tokens"] > bob["total_tokens"] and bob["campaigns"] == 1
    paid = next(m for m in d["models"] if m["model"] == "paid-model")
    assert paid["paid"] and not next(m for m in d["models"] if m["model"] == "gemma4:e4b")["paid"]
    assert d["eur_to_usd"] == 1.15
