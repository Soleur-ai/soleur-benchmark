from app.checks import run_checks, verdict
from app.stats import aggregate


def ok(res):
    return all(r["ok"] for r in res)


def test_json_array_and_length():
    resp = '```json\n["a", "b", "c"]\n```'
    assert ok(run_checks(resp, [{"json_array": {"len": 3}}, {"item_max_chars": 50}]))
    assert not ok(run_checks('["a"]', [{"json_array": {"len": 3}}]))
    assert not ok(run_checks("pas du json", [{"json_array": {}}]))


def test_item_max_chars_fails_when_too_long():
    assert not ok(run_checks('["' + "x" * 51 + '"]', [{"item_max_chars": 50}]))


def test_objects_keys_and_words():
    resp = '[{"jour": 1, "objet": "o", "corps": "un deux trois"}]'
    assert ok(run_checks(resp, [{"json_objects_keys": ["jour", "objet", "corps"]},
                                {"field_max_words": {"field": "corps", "max": 5}}]))
    assert not ok(run_checks(resp, [{"field_max_words": {"field": "corps", "max": 2}}]))
    assert not ok(run_checks(resp, [{"json_objects_keys": ["jour", "absent"]}]))


def test_contains_and_words():
    assert ok(run_checks("Remboursement sous 5 à 10 jours", [{"contains_all": ["5 à 10 jours", "rembours"]}]))
    assert not ok(run_checks("bonjour", [{"contains_all": ["5 à 10 jours"]}]))
    assert not ok(run_checks("mot " * 151, [{"max_words": 150}]))


def test_numbers_ignore_spaces():
    assert ok(run_checks("Trésorerie finale : 52 602 €", [{"numbers_any": [52602]}]))
    assert ok(run_checks("Trésorerie finale : 52 602 €", [{"numbers_any": [52602]}]))


def test_bullets_and_table_rows():
    assert ok(run_checks("- a\n- b\n* c", [{"min_bullets": 3}]))
    table = "| F | E |\n|---|---|\n| a | b |\n| c | d |"
    assert ok(run_checks(table, [{"min_table_rows": 2}]))
    assert not ok(run_checks(table, [{"min_table_rows": 3}]))


def test_unknown_check_is_failure():
    assert not ok(run_checks("x", [{"nope": 1}]))


def test_aggregate_stats_only_on_success():
    runs = [
        {"model": "m", "harness": "h", "status": "success", "latency_s": 1.0, "passed": 1},
        {"model": "m", "harness": "h", "status": "success", "latency_s": 3.0, "passed": 0},
        {"model": "m", "harness": "h", "status": "error", "latency_s": None, "passed": None},
    ]
    (row,) = aggregate(runs)
    assert row["runs"] == 3 and row["success"] == 2 and row["errors"] == 1
    assert row["latency_s"]["mean"] == 2.0 and row["latency_s"]["median"] == 2.0
    assert round(row["latency_s"]["stdev"], 3) == 1.414
    assert row["pass_rate"] == 0.5


def test_numbers_all_finance_values():
    ok_txt = "Trésorerie : 57 362 / 55 486 / 51 372 / 51 020 / 51 430 / 52 602 ; revenus 40 602, dépenses 48 000, net -7 398"
    nums = [57362, 55486, 51372, 51020, 51430, 52602]
    assert ok(run_checks(ok_txt, [{"numbers_all": nums}, {"numbers_all": [40602, 48000, 7398]}]))
    assert not ok(run_checks("52 602", [{"numbers_all": nums}]))
    assert not ok(run_checks("157362", [{"numbers_all": [57362]}]))  # pas un morceau d'un nombre plus long


def test_keys_exact_and_bool():
    good = '[{"outil":"GitHub","acces":true,"niveau_droits":"read","justification":"x"}]'
    spec = [{"keys_exact": ["outil", "acces", "niveau_droits", "justification"]}, {"bool_field": "acces"}]
    assert ok(run_checks(good, spec))
    assert not ok(run_checks(good.replace("true", '"oui"'), spec))
    assert not ok(run_checks(good.replace('"justification":"x"', '"justification":"x","extra":1'), spec))


def test_sql_sqlite_executes_script():
    sql = """```sql
CREATE TABLE cliniques(id INTEGER PRIMARY KEY, nom TEXT);
INSERT INTO cliniques(nom) VALUES ('a'),('b'),('c');
```"""
    spec = {"cliniques": [3, ["clini"]]}
    assert ok(run_checks(sql, [{"sql_sqlite": spec}]))
    assert not ok(run_checks(sql.replace("('c')", "('c'"), [{"sql_sqlite": spec}]))  # SQL invalide
    assert not ok(run_checks(sql, [{"sql_sqlite": {"cliniques": [4, ["clini"]]}}]))


def test_landing_and_info_checks():
    page = ("<!DOCTYPE html><html><head><meta name='viewport'><style>:root{--a:#1F3F6E;--b:#4A86C5}"
            "@media(max-width:600px){}</style></head><body><header></header>FAQ RGPD HDS 2,90 €"
            "<script>1</script><footer></footer></body></html>")
    assert ok(run_checks(page, [{"landing_html": True}]))
    assert not ok(run_checks("<html></html>", [{"landing_html": True}]))
    res = run_checks("| a | b |\n|--|--|\n| 1 | 2 |", [{"table_rows_info": 18}])
    assert res[0]["ok"] is None and verdict(res) is None  # informatif -> note manuelle


def test_verdict():
    assert verdict([{"ok": True}, {"ok": None}]) == 1
    assert verdict([{"ok": True}, {"ok": False}]) == 0
    assert verdict([]) is None


def test_opencode_text_keeps_only_final_message():
    import json
    from app.runner import opencode_text
    ev = lambda mid, pid, t: json.dumps({"type": "text", "part": {"id": pid, "messageID": mid, "type": "text", "text": t}})
    out = "\n".join([ev("m1", "p1", "Je cherche dans le code…"),
                     json.dumps({"type": "tool_use", "part": {"type": "tool", "tool": "grep"}}),
                     ev("m2", "p2", "- Finalités"), ev("m2", "p3", "\n- Droits"), ev("m2", "p3", "\n- Droits d'accès")])
    assert opencode_text(out) == "- Finalités\n- Droits d'accès"
    assert opencode_text("texte brut sans JSON") is None


def test_checks_on_harness_files():
    page = "<!DOCTYPE html><html><head><style>a{}</style></head><body>x</body></html>"
    files = {"site/index.html": page, "notes.md": "court"}
    # sans `file` : échec sur la réponse, retenté sur les fichiers
    res = run_checks("J'ai écrit la page.", [{"contains_all": ["<style"]}], files)
    assert res[0]["ok"] and "site/index.html" in res[0]["detail"]
    # `file` : seulement les fichiers visés (motif sur le chemin ou le nom)
    assert run_checks("<style", [{"contains_all": ["<style"], "file": "*.md"}], files)[0]["ok"] is False
    assert run_checks("", [{"contains_all": ["<style"], "file": "index.html"}], files)[0]["ok"]
    assert "aucun fichier" in run_checks("", [{"regex": "x", "file": "*.sql"}], files)[0]["detail"]
    assert run_checks("", [{"file_exists": "*.html"}], files)[0]["ok"]
    assert run_checks("", [{"file_exists": "*.sql"}], files)[0]["ok"] is False


def test_limits_never_pass_thanks_to_another_file():
    files = {"court.txt": "deux mots", "data.json": '["a"]'}
    assert run_checks("mot " * 200, [{"max_words": 150}], files)[0]["ok"] is False
    # la réponse contient du JSON : c'est lui qui est jugé, pas celui d'un fichier
    assert run_checks('["a", "b"]', [{"json_array": {"len": 1}}], files)[0]["ok"] is False
    # pas de JSON dans la réponse : le JSON du fichier compte
    assert run_checks("Voir data.json", [{"json_array": {"len": 1}}], files)[0]["ok"]


def test_collect_files_skips_ours_links_and_binaries(tmp_path):
    from app.runner import collect_files
    (tmp_path / "AGENTS.md").write_text("contexte")
    (tmp_path / "opencode.json").write_text("{}")
    ours = {"AGENTS.md": b"contexte", "opencode.json": b"{}"}
    (tmp_path / "opencode.json").write_text('{"modifié": true}', encoding="utf-8")  # modifié par le harnais : gardé
    (tmp_path / "src").mkdir()
    (tmp_path / "src" / "app.sql").write_text("CREATE TABLE t(x);")
    (tmp_path / "img.png").write_bytes(b"\x89PNG\xff\xfe")
    (tmp_path / "gros.txt").write_text("x" * 400_000)
    (tmp_path / ".config").mkdir()
    (tmp_path / ".config" / "cfg").write_text("ignoré")
    try:
        (tmp_path / "lien").symlink_to("/etc/hostname")
    except OSError:  # Windows sans mode développeur : pas le droit de créer un lien symbolique
        pass
    files, skipped = collect_files(tmp_path, ours)
    assert sorted(files) == ["opencode.json", "src/app.sql"]
    assert any("img.png" in x for x in skipped) and any("gros.txt" in x for x in skipped)


def test_collect_files_never_reads_huge_files(tmp_path, monkeypatch):
    from pathlib import Path
    from app import runner
    (tmp_path / "gros.log").write_bytes(b"x" * (runner.MAX_FILE_BYTES + 1))
    (tmp_path / "index.html").write_text("<h1>ok</h1>")
    read = []
    orig = Path.read_bytes
    monkeypatch.setattr(Path, "read_bytes", lambda self: (read.append(self.name), orig(self))[1])
    files, skipped = runner.collect_files(tmp_path, {})
    assert files == {"index.html": "<h1>ok</h1>"} and "gros.log" not in read and skipped


def test_parse_output_each_harness():
    """Formats de sortie relevés sur les vrais harnais (23/11/2026) : seule la réponse finale est gardée."""
    import json
    from app.runner import parse_output
    ans = "- Finalités\n- Droits"
    cases = {
        "result-json": json.dumps([{"type": "system", "subtype": "init"}, {"type": "assistant"},
                                   {"type": "result", "subtype": "success", "result": ans}]),
        "vibe-json": json.dumps([{"type": "message", "role": "user", "content": [{"type": "text", "text": "q"}]},
                                 {"type": "message", "role": "assistant", "content": [{"type": "text", "text": ans}]}]),
        "codex-jsonl": "\n".join(json.dumps(e) for e in [
            {"type": "thread.started"}, {"type": "item.completed", "item": {"type": "error", "message": "x"}},
            {"type": "item.completed", "item": {"type": "agent_message", "text": ans}}, {"type": "turn.completed"}]),
        "pi-jsonl": "\n".join(json.dumps(e) for e in [
            {"type": "turn_start"}, {"type": "agent_end", "messages": [
                {"role": "user", "content": [{"type": "text", "text": "q"}]},
                {"role": "assistant", "content": [{"type": "text", "text": ans}]}]}]),
        "openhands-jsonl": "bannière\n" + "\n".join(json.dumps(e) for e in [
            {"source": "user", "llm_message": {"role": "user", "content": [{"type": "text", "text": "q"}]}},
            {"source": "agent", "llm_message": {"role": "assistant", "content": [{"type": "text", "text": ans}]}}]) + "\nGoodbye",
        "hermes-text": f"  ⚠ tirith security scanner enabled but not available\n{ans}\n\nsession_id: 20261123_x",
    }
    for kind, out in cases.items():
        assert parse_output(kind, out) == ans, kind
        assert parse_output(kind, "rien d'attendu") in (None, "rien d'attendu" if kind == "hermes-text" else None), kind


def test_parse_output_ignores_warnings_around_json():
    import json
    from app.runner import parse_output
    out = ("Warning: Node.js 24 can cause high memory usage\n"
           + json.dumps([{"type": "result", "result": "ok"}], indent=2) + "\nReading API keys from the system keyring\n")
    assert parse_output("result-json", out) == "ok"


def test_remove_tree_handles_read_only_files(tmp_path):
    import os
    from app.runner import remove_tree
    d = tmp_path / "essai" / ".home" / "plugins"
    d.mkdir(parents=True)
    (d / "plugin.json").write_text("{}")
    os.chmod(d / "plugin.json", 0o444)
    os.chmod(d, 0o555)  # dossier en lecture seule, comme ceux de Mistral Vibe
    remove_tree(tmp_path / "essai")
    assert not (tmp_path / "essai").exists()


def test_timeout_message_explains_cause():
    from app.runner import timeout_message
    slow = timeout_message(300, 301, {"calls": 2, "out": 0, "chunks": 2400, "active": 1, "first_byte": 1.0,
                                       "cut": 0, "num_ctx": 16384})
    assert "HARNESS_TIMEOUT=300" in slow and "2 appel(s)" in slow and "2400 tokens" in slow
    assert "encore en train de répondre" in slow and "coupé" not in slow
    cut = timeout_message(300, 300, {"calls": 3, "out": 2300, "chunks": 0, "active": 0, "cut": 2, "num_ctx": 8192})
    assert "coupé 2 fois" in cut and "8192 tokens" in cut and "encore en train" not in cut
    assert "jamais appelé" in timeout_message(300, 300, {})


def test_windows_npm_shim_runs_node_directly(tmp_path, monkeypatch):
    """Windows : un raccourci npm (.cmd) est remplacé par `node script.js`, pour que cmd.exe ne coupe pas le prompt
    au premier retour à la ligne."""
    from app import compat
    monkeypatch.setattr(compat, "IS_WINDOWS", True)
    script = tmp_path / "node_modules" / "@qwen-code" / "qwen-code" / "cli.js"
    script.parent.mkdir(parents=True)
    script.write_text("")
    (tmp_path / "node.exe").write_text("")
    shim = tmp_path / "qwen.cmd"
    shim.write_text("@ECHO off\r\nGOTO start\r\n:start\r\nSETLOCAL\r\nCALL :find_dp0\r\n"
                    'endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  '
                    r'"%dp0%\node_modules\@qwen-code\qwen-code\cli.js" %*' "\r\n")
    prompt = "ligne 1\nligne 2"
    assert compat.resolve_command([str(shim), "-p", prompt]) == [str(tmp_path / "node.exe"), str(script.resolve()), "-p", prompt]
    assert compat.resolve_command(["/usr/bin/qwen", "-p"]) == ["/usr/bin/qwen", "-p"]  # pas un raccourci : inchangé
    monkeypatch.setattr(compat, "IS_WINDOWS", False)
    assert compat.resolve_command([str(shim), "x"]) == [str(shim), "x"]                # hors Windows : inchangé


def test_windows_harness_home_sets_userprofile(monkeypatch):
    from app import compat
    monkeypatch.setattr(compat, "IS_WINDOWS", True)
    env = compat.harness_env({"HOME": "C:/tmp/bench-1/.home", "PATH": "x"})
    assert env["USERPROFILE"] == env["HOME"] == r"C:\tmp\bench-1\.home"
    monkeypatch.setattr(compat, "IS_WINDOWS", False)
    assert "USERPROFILE" not in compat.harness_env({"HOME": "/tmp/h"})


def test_machine_description_is_filled():
    from app import machine
    m = machine.describe("http://127.0.0.1:9")  # Ollama injoignable : seul ce champ reste vide
    assert m["cpu"] and m["cores"] and m["ram_gb"] and m["os"] and m["ollama"] is None
