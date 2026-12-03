// Ollama and GitHub status dots at the bottom of the sidebar (green = ready, red = problem, grey = off or unknown).
// Checked at startup, then every 30 seconds.
import { api } from "../core.js";

function setStatus(id, state, title) {
  const el = document.getElementById(id);
  el.querySelector(".dot").className = "dot" + (state ? " " + state : "");
  el.title = title;
}
async function refreshStatus() {
  try {
    const o = await api("/api/ollama/models");
    setStatus(
      "st-ollama",
      o.reachable ? "ok" : "ko",
      o.reachable ? `Ollama: running (${o.url})` : `Ollama: not reachable (${o.url})`
    );
  } catch {
    setStatus("st-ollama", "ko", "Ollama: unknown (server error)");
  }
  try {
    const t = await api("/api/team"),
      g = t.github;
    if (!g || g.kind === "disabled") setStatus("st-github", "", "GitHub: result sharing is off on this PC");
    else
      setStatus(
        "st-github",
        g.ok ? "ok" : "ko",
        g.ok ? "GitHub: results are shared with the team" : "GitHub: results are not shared (see History and sharing)"
      );
  } catch {
    setStatus("st-github", "", "GitHub: unknown");
  }
}
export function startStatus() {
  refreshStatus();
  setInterval(refreshStatus, 30000);
}
