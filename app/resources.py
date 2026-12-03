"""Ce que coûte un essai à la machine : charge du processeur, mémoire vive, carte graphique (NVIDIA) et place du
modèle dans Ollama (mémoire vidéo / mémoire vive). Relevé toutes les secondes pendant l'essai, dans un fil à part,
avec ou sans harnais, sur Linux, macOS et Windows. Tout est « au mieux » : une mesure impossible vaut None.

Avec MAX_PARALLEL=1 (réglage par défaut, un seul essai à la fois), la charge de la machine est celle de l'essai.
"""
from __future__ import annotations

import shutil
import subprocess
import threading

import httpx

try:
    import psutil
except ImportError:  # dépendance absente (ancienne installation) : processeur et mémoire non mesurés
    psutil = None

_NVSMI = shutil.which("nvidia-smi")


def _gpu() -> tuple[float, float] | None:
    """(utilisation du GPU en %, mémoire vidéo utilisée en Mo) de la première carte NVIDIA."""
    if not _NVSMI:
        return None
    try:
        p = subprocess.run([_NVSMI, "--query-gpu=utilization.gpu,memory.used", "--format=csv,noheader,nounits"],
                           capture_output=True, text=True, timeout=5, encoding="utf-8", errors="replace")
        util, mem = p.stdout.splitlines()[0].split(",")[:2]
        return float(util), float(mem)
    except (OSError, subprocess.SubprocessError, ValueError, IndexError):
        return None


class Sampler:
    """with Sampler(url_ollama, "gemma4:e4b") as s: ... ; s.result -> dict des mesures."""

    def __init__(self, ollama_url: str | None, model_id: str | None, interval: float = 1.0):
        self.url, self.model, self.interval = (ollama_url or "").rstrip("/"), model_id or "", interval
        self.cpu: list[float] = []
        self.gpu_util: list[float] = []
        self.vram_peak = self.ram_peak = None
        self.model_vram = self.model_ram = self.gpu_share = None
        self._stop = threading.Event()
        self._t: threading.Thread | None = None
        self.result: dict = {}

    def __enter__(self):
        if psutil:
            psutil.cpu_percent(None)  # le premier appel sert de point de départ
        self._t = threading.Thread(target=self._loop, daemon=True)
        self._t.start()
        return self

    def __exit__(self, *exc):
        self._stop.set()
        if self._t:
            self._t.join(timeout=10)
        self._sample(force=True)
        avg = lambda xs: round(sum(xs) / len(xs), 1) if xs else None  # noqa: E731
        self.result = {"cpu_pct": avg(self.cpu), "gpu_util_pct": avg(self.gpu_util), "vram_peak_mb": self.vram_peak,
                       "ram_model_mb": self.model_ram, "model_vram_mb": self.model_vram, "gpu_share_pct": self.gpu_share}
        return False

    def _loop(self):
        n = 0
        while not self._stop.wait(self.interval):
            n += 1
            self._sample(ps=n % 3 == 1)

    def _sample(self, force: bool = False, ps: bool = False):
        if psutil:
            try:
                c = psutil.cpu_percent(None)
                if c or not force:
                    self.cpu.append(c)
                used = psutil.virtual_memory().used / 2**20
                self.ram_peak = max(self.ram_peak or 0, round(used))
            except Exception:  # noqa: BLE001
                pass
        g = _gpu()
        if g:
            self.gpu_util.append(g[0])
            self.vram_peak = max(self.vram_peak or 0, round(g[1]))
        if (ps or force) and self.url and self.model:
            self._ollama_ps()

    def _ollama_ps(self):
        """Modèle chargé dans Ollama (le dérivé <modèle>-ctx<N> d'un harnais compte aussi) : mémoire vidéo et vive."""
        try:
            models = httpx.get(self.url + "/api/ps", timeout=2).json().get("models", [])
        except Exception:  # noqa: BLE001
            return
        base = self.model if ":" in self.model else self.model + ":latest"
        for m in models:
            name = m.get("name") or m.get("model") or ""
            if not (name == base or name == self.model or name.startswith(self.model + "-")):
                continue
            size, vram = m.get("size") or 0, m.get("size_vram") or 0
            if size:
                self.model_vram = max(self.model_vram or 0, round(vram / 2**20))
                self.model_ram = max(self.model_ram or 0, round((size - vram) / 2**20))
                self.gpu_share = round(100 * vram / size)
