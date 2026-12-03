"""Installation d'un harnais depuis une archive : empreinte vérifiée avant de copier la commande."""
import asyncio
import hashlib
import io
import os
import tarfile
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

import pytest

from app import harness_install as hi

BIN = "faux-harnais" + (".exe" if os.name == "nt" else "")  # Windows : la commande de l'archive est un .exe


@pytest.fixture
def archive_server(tmp_path):
    data = io.BytesIO()
    with tarfile.open(fileobj=data, mode="w:gz") as t:
        body = b"#!/bin/sh\necho 'faux-harnais 1.0'\n"
        info = tarfile.TarInfo("paquet/" + BIN)
        info.size = len(body)
        t.addfile(info, io.BytesIO(body))
    (tmp_path / "srv").mkdir()
    (tmp_path / "srv" / "a.tar.gz").write_bytes(data.getvalue())
    srv = ThreadingHTTPServer(("127.0.0.1", 0), partial(SimpleHTTPRequestHandler, directory=str(tmp_path / "srv")))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{srv.server_address[1]}/a.tar.gz", hashlib.sha256(data.getvalue()).hexdigest()
    srv.shutdown()


def _entry(url, sha):
    return {"id": "faux", "bin": "faux-harnais", "method": "github", "assets": {hi.asset_key(): {"url": url, "sha256": sha}}}


def test_github_archive_installed_when_checksum_matches(archive_server, tmp_path, monkeypatch):
    monkeypatch.setattr(hi, "BIN_DIR", tmp_path / "bin")
    (tmp_path / "bin").mkdir()
    url, sha = archive_server
    asyncio.run(hi._install_github(_entry(url, sha), lambda t: None))
    assert (tmp_path / "bin" / BIN).read_bytes().startswith(b"#!/bin/sh")


def test_github_archive_refused_when_checksum_differs(archive_server, tmp_path, monkeypatch):
    monkeypatch.setattr(hi, "BIN_DIR", tmp_path / "bin")
    (tmp_path / "bin").mkdir()
    url, _ = archive_server
    with pytest.raises(RuntimeError, match="empreinte"):
        asyncio.run(hi._install_github(_entry(url, "0" * 64), lambda t: None))
    assert not (tmp_path / "bin" / BIN).exists()


def test_github_zip_archive_installed(tmp_path, monkeypatch):
    """Archives Windows (.zip) : seule la commande est copiée, après vérification de l'empreinte."""
    import zipfile
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("paquet/" + BIN, b"MZ-faux-exe")
        z.writestr("paquet/LISEZMOI.txt", b"x")
    (tmp_path / "srv").mkdir()
    (tmp_path / "srv" / "a.zip").write_bytes(buf.getvalue())
    srv = ThreadingHTTPServer(("127.0.0.1", 0), partial(SimpleHTTPRequestHandler, directory=str(tmp_path / "srv")))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    try:
        monkeypatch.setattr(hi, "BIN_DIR", tmp_path / "bin")
        (tmp_path / "bin").mkdir()
        url = f"http://127.0.0.1:{srv.server_address[1]}/a.zip"
        asyncio.run(hi._install_github(_entry(url, hashlib.sha256(buf.getvalue()).hexdigest()), lambda t: None))
        assert (tmp_path / "bin" / BIN).read_bytes() == b"MZ-faux-exe"
        assert sorted(p.name for p in (tmp_path / "bin").iterdir()) == [BIN]
    finally:
        srv.shutdown()
