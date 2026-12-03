"""Builds the page served at "/": app/static/index.html with the HTML of every tab and dialog put in.

index.html is only the frame (sidebar, top bar, scripts). Each tab lives in app/static/pages/<tab>.html and each
dialog in app/static/dialogs/<name>.html; index.html includes them with a line such as

    <!-- include pages/overview.html -->

No template engine and no build step: the files are read on every request (a few KB), so an edit shows up after a
simple reload of the page.
"""
from __future__ import annotations

import re
from pathlib import Path

INCLUDE = re.compile(r"^([ \t]*)<!-- include ([\w./-]+\.html) -->[ \t]*$", re.M)


def assemble(static_dir: Path) -> str:
    """index.html with every `<!-- include … -->` line replaced by the file it names (relative to static_dir)."""
    index = (static_dir / "index.html").read_text(encoding="utf-8")

    def put(m: re.Match) -> str:
        path = (static_dir / m.group(2)).resolve()
        if static_dir.resolve() not in path.parents:
            raise ValueError(f"include outside app/static: {m.group(2)}")
        return path.read_text(encoding="utf-8").rstrip("\n")

    return INCLUDE.sub(put, index)
