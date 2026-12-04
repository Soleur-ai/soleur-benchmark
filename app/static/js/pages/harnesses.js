// Harnesses tab: installed harnesses, then the catalog as a grid of cards (install, cancel, manual install link).
import { state } from "../state.js";
import { $, $$, JSON_POST, ORIG, api, ask, cfgText, esc, segInit, segValue } from "../core.js";
import { HARNESS_LOGO, brandLogo, shortMaker } from "../ui/logos.js";

let hPoll = null,
  hData = null;
const METHOD = { npm: "npm", uv: "uv (Python)", github: T("Verified GitHub archive"), manual: T("Manual install") };
// Is the harness wired in config/harnesses.yaml (usable in New campaign)?
function campaignState(h) {
  if (h.campaign_why) return { cls: "warn", txt: T("Not ready to test yet") };
  if (h.campaigns === "oui") return { cls: "ok", txt: T("✓ Ready for campaigns") };
  if (h.campaigns === "prévu") return { cls: "warn", txt: T("Wiring in progress") };
  return { cls: "", txt: T("Not in campaigns yet") };
}
export async function loadHarnesses() {
  try {
    hData = await api("/api/harness-catalog");
  } catch (e) {
    $("#h-msg").textContent = e.message;
    return;
  }
  $("#h-msg").textContent = "";
  renderHarnessCatalog();
  const running = hData.harnesses.some(h => h.job && h.job.status === "running");
  clearTimeout(hPoll);
  if (running)
    hPoll = setTimeout(() => {
      if (state.curTab === "harnesses") loadHarnesses();
    }, 2000);
}
// "opencode v2.1.2" -> "v2.1.2" (the tool name is already in the row)
const shortVersion = v => {
  const m = String(v ?? "").match(/v?\d+(\.\d+)+[\w.+-]*/);
  return m ? m[0] : v || "?";
};
function harnessCard(h) {
  const j = h.job,
    run = j && j.status === "running",
    st = campaignState(h);
  let status = `<span class="icard-status ${st.cls}">${st.txt}</span>`,
    act = "";
  if (h.campaign_why) {
    /* the reason is shown as the note */
  } else if (h.method === "manual") {
    status = `<span class="icard-status">${T("Manual install")}</span>`;
    if (h.url)
      act = `<a class="link-btn" href="${esc(h.url)}" target="_blank" rel="noopener noreferrer">${T("Official site ↗")}</a>`;
  } else if (run) {
    status = `<span class="icard-status warn">${T("Installing…")}</span>`;
    act = `<button type="button" class="sec btn-s" data-hcancel="${esc(h.id)}">${T("Cancel")}</button>`;
  } else if (h.missing) status = `<span class="icard-status warn">${cfgText(h.missing)}</span>`;
  else {
    if (j && j.status === "error")
      status = `<span class="icard-status err icard-log" title="${esc(j.log.slice(-800))}">${T("Install failed (hover for details)")}</span>`;
    else if (j && j.status === "cancelled") status = `<span class="icard-status">${T("Install cancelled")}</span>`;
    act = `<button type="button" class="sec btn-s" data-hinst="${esc(h.id)}" data-name="${esc(h.name)}">${T("Install")}</button>`;
  }
  const note = h.campaign_why || h.note || (h.method === "manual" ? h.why : "");
  return (
    `<article class="icard${h.campaign_why ? " off" : ""}"><div class="icard-top">` +
    `${brandLogo(h.maker, HARNESS_LOGO[h.id])}` +
    `<div><h3>${esc(h.name)}</h3><p class="icard-maker" title="${esc(h.maker)}">` +
    `${esc(shortMaker(h.maker))}</p></div></div>` +
    `<div class="icard-tags"><span class="itag">${esc(ORIG[h.origin] || h.origin)}</span>` +
    `${cfgText(h.license, "itag")}` +
    `<span class="itag">${esc(METHOD[h.method] || h.method)}${h.version ? ` ${esc(h.version)}` : ""}</span>` +
    `${h.doc ? `<span class="itag team" title="${T("In the team's list of harnesses to test")}">${T("Team list")}</span>` : ""}` +
    `</div>` +
    `${note ? `<p class="icard-note">${cfgText(note)}</p>` : ""}` +
    `<div class="icard-foot">${status}${act ? `<span class="acts">${act}</span>` : ""}</div></article>`
  );
}
function renderHarnessCatalog() {
  const d = hData;
  if (!d) return;
  const inst = d.harnesses.filter(h => h.installed);
  $("#h-imeta").textContent = T`${inst.length} installed`;
  $("#h-installed").innerHTML = inst.length
    ? `<div class="tr th"><span></span><span>${T("Harness")}</span><span>${T("Version")}</span>` +
      `<span>${T("Location")}</span><span>${T("Campaigns")}</span></div>` +
      inst
        .map(h => {
          const st = campaignState(h);
          return (
            `<div class="tr">${brandLogo(h.maker, HARNESS_LOGO[h.id], true)}` +
            `<span class="who"><span class="name">${esc(h.name)}</span><small>` +
            `${esc(shortMaker(h.maker))} · ${esc(ORIG[h.origin] || h.origin)}</small></span>` +
            `<span class="ver" title="${esc(h.installed_version || "")}">` +
            `${esc(shortVersion(h.installed_version))}</span><span class="dim" title="${esc(h.path)}">` +
            `${esc(h.path)}</span>` +
            `<span class="act"><span class="pill ${st.cls === "ok" ? "s-success" : ""}">` +
            `${st.cls === "ok" ? T("Ready") : st.txt}</span></span></div>`
          );
        })
        .join("")
    : `<div class="empty"><p>${T("No harness from the catalog is installed on this PC yet. Pick one below.")}</p></div>`;
  $("#h-meta").textContent = d.in_container
    ? T("App running in a container: harnesses are installed on the PC itself (MODE=local ./start.sh).")
    : T`Installed without admin rights in ${d.prefix}. Same pinned version for the whole team. Gold tag = in the team's list.`;
  const o = segValue("h-origin"),
    ready = $("#h-ready").checked;
  const cards = d.harnesses
    .filter(h => !h.installed && (!o || h.origin === o) && (!ready || campaignState(h).cls === "ok"))
    .map(harnessCard)
    .join("");
  $("#h-grid").innerHTML =
    cards || `<div class="empty icard-empty"><p>${T("Nothing left to install for these filters.")}</p></div>`;
  $$("#h-grid [data-hinst]").forEach(
    b =>
      (b.onclick = async () => {
        if (
          !(await ask(
            T`Install ${b.dataset.name}?`,
            T("It will be installed on this PC, in your home folder (no admin rights needed)."),
            T("Install")
          ))
        )
          return;
        b.disabled = true;
        $("#h-msg").textContent = "";
        try {
          await api("/api/harness/install", JSON_POST({ id: b.dataset.hinst }));
        } catch (e) {
          $("#h-msg").textContent = T("Install failed: ") + e.message;
        }
        loadHarnesses();
      })
  );
  $$("#h-grid [data-hcancel]").forEach(
    b =>
      (b.onclick = async () => {
        b.disabled = true;
        await api("/api/harness/cancel", JSON_POST({ id: b.dataset.hcancel })).catch(() => {});
        setTimeout(loadHarnesses, 500);
      })
  );
}
export function initHarnessesPage() {
  segInit("h-origin", renderHarnessCatalog);
  $("#h-ready").onchange = renderHarnessCatalog;
}
