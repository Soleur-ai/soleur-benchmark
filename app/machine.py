"""Description de la machine qui lance une campagne : carte graphique, processeur, mémoire, système, version
d'Ollama. Enregistrée avec chaque campagne et partagée : sans elle, une différence de vitesse entre deux PC
pourrait être prise pour une différence entre modèles. Tout est best effort : un champ inconnu vaut None."""
from __future__ import annotations

import os
import platform
import re
import shutil
import subprocess

import httpx


IS_WINDOWS = platform.system() == "Windows"


def _run(cmd: list[str], timeout: float = 5) -> str:
    try:
        p = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout, encoding="utf-8", errors="replace")
        return p.stdout.strip() if p.returncode == 0 else ""
    except (OSError, subprocess.SubprocessError):
        return ""


def _cpu_windows() -> str | None:
    """Nom commercial du processeur (« AMD Ryzen 7 7800X3D… ») : platform.processor() ne donne que la famille."""
    try:
        import winreg
        with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, r"HARDWARE\DESCRIPTION\System\CentralProcessor\0") as k:
            return str(winreg.QueryValueEx(k, "ProcessorNameString")[0]).strip() or None
    except OSError:
        return None


def _cpu() -> str | None:
    if IS_WINDOWS:
        return _cpu_windows() or platform.processor() or None
    try:
        with open("/proc/cpuinfo", encoding="utf-8") as f:
            for line in f:
                if line.lower().startswith("model name"):
                    return line.split(":", 1)[1].strip()
    except OSError:
        pass
    if platform.system() == "Darwin":
        return _run(["sysctl", "-n", "machdep.cpu.brand_string"]) or None
    return platform.processor() or None


def _ram_gb_windows() -> float | None:
    import ctypes

    class MemoryStatus(ctypes.Structure):
        _fields_ = [("dwLength", ctypes.c_ulong), ("dwMemoryLoad", ctypes.c_ulong),
                    ("ullTotalPhys", ctypes.c_ulonglong), ("ullAvailPhys", ctypes.c_ulonglong),
                    ("ullTotalPageFile", ctypes.c_ulonglong), ("ullAvailPageFile", ctypes.c_ulonglong),
                    ("ullTotalVirtual", ctypes.c_ulonglong), ("ullAvailVirtual", ctypes.c_ulonglong),
                    ("ullAvailExtendedVirtual", ctypes.c_ulonglong)]

    st = MemoryStatus()
    st.dwLength = ctypes.sizeof(MemoryStatus)
    try:
        if ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(st)):
            return round(st.ullTotalPhys / 1024 ** 3, 1)
    except (AttributeError, OSError):
        pass
    return None


def _ram_gb() -> float | None:
    if IS_WINDOWS:
        return _ram_gb_windows()
    try:
        with open("/proc/meminfo", encoding="utf-8") as f:
            kb = int(re.search(r"MemTotal:\s+(\d+)", f.read()).group(1))
            return round(kb / 1024 / 1024, 1)
    except (OSError, AttributeError, ValueError):
        pass
    try:
        return round(os.sysconf("SC_PAGE_SIZE") * os.sysconf("SC_PHYS_PAGES") / 1024 ** 3, 1)
    except (ValueError, OSError, AttributeError):
        return None


def _gpu_windows() -> str | None:
    """Carte graphique vue par Windows (AMD, Intel…), quand nvidia-smi ne répond pas. Les cartes virtuelles
    (bureau à distance, « Microsoft Basic Display ») sont ignorées."""
    out = _run(["powershell", "-NoProfile", "-NonInteractive", "-Command",
                "Get-CimInstance Win32_VideoController | ForEach-Object { $_.Name }"], timeout=10)
    names = [x.strip() for x in out.splitlines() if x.strip() and not re.search(r"Microsoft|Remote|Virtual", x)]
    # une carte dédiée (NVIDIA / AMD Radeon RX / Intel Arc) passe devant la carte intégrée
    names.sort(key=lambda n: 0 if re.search(r"NVIDIA|RX |Arc", n) else 1)
    return names[0] if names else None


def _gpu() -> tuple[str | None, int | None]:
    """Carte NVIDIA (nvidia-smi) : nom et mémoire vidéo en Mo. Sinon une carte vue par lspci (Linux) ou par
    Windows, sans mémoire."""
    if shutil.which("nvidia-smi"):
        out = _run(["nvidia-smi", "--query-gpu=name,memory.total", "--format=csv,noheader,nounits"])
        if out:
            name, _, mem = out.splitlines()[0].partition(",")
            try:
                return name.strip(), int(float(mem))
            except ValueError:
                return name.strip(), None
    if IS_WINDOWS:
        return _gpu_windows(), None
    if shutil.which("lspci"):
        for line in _run(["lspci"]).splitlines():
            if re.search(r"VGA|3D controller", line):
                return line.split(":", 2)[-1].strip(), None
    return None, None


def _ollama_version(url: str) -> str | None:
    try:
        return httpx.get(url.rstrip("/") + "/api/version", timeout=3).json().get("version")
    except (httpx.HTTPError, ValueError):
        return None


def describe(ollama_url: str) -> dict:
    gpu, vram = _gpu()
    return {"cpu": _cpu(), "cores": os.cpu_count(), "ram_gb": _ram_gb(), "gpu": gpu, "vram_mb": vram,
            "os": _os_name(), "ollama": _ollama_version(ollama_url)}


def _os_name() -> str:
    if IS_WINDOWS:
        # Windows 11 se déclare encore « 10 » : on le reconnaît à son numéro de build (22000 et plus).
        build = platform.version().split(".")[-1]
        rel = "11" if build.isdigit() and int(build) >= 22000 else platform.release()
        return f"Windows {rel}"
    return f"{platform.system()} {platform.release()}"


def label(m: dict | None) -> str:
    """Short label for the interface: "RTX 4060 8 GB" or "no GPU · i5-1335U" (computed when shown, never stored)."""
    if not m:
        return "unknown machine"
    gpu = m.get("gpu") or ""
    if gpu and m.get("vram_mb"):
        short = re.sub(r"^(NVIDIA\s+)?(GeForce\s+)?", "", gpu)
        return f"{short} {round(m['vram_mb'] / 1024)} GB"
    cpu = re.sub(r"\(R\)|\(TM\)|CPU|Processor|\d+th Gen|Intel|AMD|Core", "", m.get("cpu") or "").split("@")[0]
    return "no GPU · " + (" ".join(cpu.split()) or "?")
