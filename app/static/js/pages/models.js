// Models tab: installed Ollama models with disk space, then the installer catalog as a grid of family cards.
import { state } from "../state.js";
import {
  $,
  $$,
  JSON_POST,
  ORIG,
  ROLE,
  api,
  ask,
  cfgText,
  esc,
  gb,
  mname,
  nf,
  params,
  segInit,
  segValue,
} from "../core.js";
import { modelsWarn, plan, renderModels } from "./new-run.js";
import { brandLogo, familyLogo, shortMaker } from "../ui/logos.js";

// ---------- Catalog (install) ----------
let kPoll = null,
  kData = null,
  kWasRunning = false;
async function loadCatalog() {
  try {
    kData = await api("/api/model-catalog");
  } catch (e) {
    $("#k-msg").textContent = e.message;
    return;
  }
  $("#k-msg").textContent = "";
  renderCatalog();
  const running = kData.families.some(f => f.variants.some(v => v.pull_state && v.pull_state.status === "running"));
  clearTimeout(kPoll);
  if (running) {
    kWasRunning = true;
    kPoll = setTimeout(() => {
      if (state.curTab === "models") loadCatalog();
    }, 1500);
  } else if (kWasRunning) {
    // a download just finished: refresh the installed list and the New campaign choices
    kWasRunning = false;
    loadModels(true);
    try {
      state.cat = await api("/api/catalog");
      renderModels();
      modelsWarn();
    } catch {}
  }
}
function variantRow(v, reachable) {
  const ps = v.pull_state,
    run = ps && ps.status === "running";
  const tag = v.pull.split(":")[1] || v.pull;
  // Show the parameter count only when the tag does not already say it ("8b" / "8B")
  const p = String(v.params || ""),
    extra = p && p.toLowerCase() !== tag.toLowerCase() ? `${esc(params(p))} · ` : "";
  let act;
  if (v.installed && !run) act = `<span class="done">${T("✓ Installed")}</span>`;
  else if (run) act = `<button type="button" class="sec btn-s" data-kcancel="${esc(v.pull)}">${T("Cancel")}</button>`;
  else if (v.fit.level === "no")
    act = `<button type="button" class="sec btn-s" disabled title="${T("Too big for this PC")}">${T("Install")}</button>`;
  else
    act = `<button type="button" class="sec btn-s" data-kpull="${esc(v.pull)}" data-size="${v.size_gb}" ${reachable ? "" : `disabled title="${T("Ollama is not responding")}"`}>${T("Install")}</button>`;
  let pull = "";
  if (run) {
    const pct = ps.total ? Math.floor((100 * ps.completed) / ps.total) : 0;
    pull =
      `<div class="pull"><progress max="100" value="${pct}" aria-label="${T`Download ${esc(v.pull)}`}"></progress>` +
      `<span>` +
      `${ps.total ? T`${pct} % · ${nf(ps.completed / 1e9)} / ${nf(ps.total / 1e9)} GB` : T("preparing…")}` +
      `</span></div>`;
  } else if (ps && ps.status === "error")
    pull =
      `<div class="pull">` +
      `<span class="icard-status err" title="${esc(ps.error)}">${T("Download failed (hover for details)")}</span>` +
      `</div>`;
  return (
    `<div class="vrow"><span class="vn">${esc(tag)}<small class="fit-${esc(v.fit.level)}">` +
    `${extra}${cfgText(v.fit.label)}</small></span>` +
    `<span class="vs">${T`${nf(v.size_gb)} GB`}</span>${act}${pull}</div>`
  );
}
function familyCard(f, vs, reachable) {
  const installed = f.variants.some(v => v.installed);
  const body = f.why
    ? `<div class="icard-foot"><span class="icard-status warn">${T("Not installable:")} ${cfgText(f.why)}</span></div>`
    : `<div class="vrows">${vs.map(v => variantRow(v, reachable)).join("")}</div>`;
  return (
    `<article class="icard${f.why ? " off" : ""}"><div class="icard-top">${brandLogo(f.maker, familyLogo(f.family))}` +
    `<div><h3>${esc(f.family)}</h3><p class="icard-maker" title="${esc(f.maker)}">` +
    `${esc(shortMaker(f.maker))}</p></div></div>` +
    `<div class="icard-tags"><span class="itag">${esc(ORIG[f.origin] || f.origin)}</span>` +
    `${cfgText(f.license, "itag")}` +
    `${f.doc ? `<span class="itag team" title="${T("In the team's list of models to test")}">${T("Team list")}</span>` : ""}` +
    `${installed ? `<span class="itag">${T("Installed")}</span>` : ""}` +
    `</div>` +
    `${f.note ? `<p class="icard-note">${cfgText(f.note)}</p>` : ""}${body}</article>`
  );
}
function renderCatalog() {
  const d = kData;
  if (!d) return;
  $("#k-meta").innerHTML =
    (d.reachable
      ? ""
      : `<span class="warn">${T("Ollama is not responding: installing is not possible right now.")} </span>`) +
    T`This PC: ${esc(d.machine)}` +
    (d.free_gb != null ? " · " + T`${nf(d.free_gb)} GB free` : "") +
    ". " +
    T("Gold tag = in the team's list.");
  const o = segValue("k-origin"),
    onlyFit = $("#k-fit").checked,
    q = $("#k-search").value.trim().toLowerCase();
  const cards = d.families
    .map(f => {
      if (o && f.origin !== o) return "";
      if (q && !`${f.family} ${f.maker} ${f.variants.map(v => v.pull).join(" ")}`.toLowerCase().includes(q)) return "";
      const vs = f.variants.filter(v => !onlyFit || v.installed || v.fit.level !== "no");
      if (onlyFit && !vs.length && !f.why) return "";
      return familyCard(f, vs, d.reachable);
    })
    .join("");
  $("#k-grid").innerHTML =
    cards || `<div class="empty icard-empty"><p>${T("No model matches these filters.")}</p></div>`;
  $$("#k-grid [data-kpull]").forEach(
    b =>
      (b.onclick = async () => {
        if (
          !(await ask(
            T`Download ${b.dataset.kpull}?`,
            T`${nf(+b.dataset.size)} GB to download into Ollama.`,
            T("Download")
          ))
        )
          return;
        b.disabled = true;
        $("#k-msg").textContent = "";
        try {
          await api("/api/ollama/pull", JSON_POST({ name: b.dataset.kpull }));
        } catch (e) {
          $("#k-msg").textContent = T("Install failed: ") + e.message;
        }
        loadCatalog();
      })
  );
  $$("#k-grid [data-kcancel]").forEach(
    b =>
      (b.onclick = async () => {
        b.disabled = true;
        await api("/api/ollama/pull/cancel", JSON_POST({ name: b.dataset.kcancel })).catch(() => {});
        setTimeout(loadCatalog, 500);
      })
  );
}

// ---------- Installed models and disk space ----------
export async function loadModels(skipCatalog) {
  if (!skipCatalog) await loadCatalog(); // the catalog gives the logo and readable name of each installed model
  let o;
  try {
    o = await api("/api/ollama/models");
  } catch (e) {
    $("#mmsg").textContent = e.message;
    return;
  }
  $("#mmsg").textContent = "";
  const d = o.disk;
  if (d) {
    const used = d.total_bytes - d.free_bytes,
      pm = d.models_bytes || 0,
      other = Math.max(0, used - pm);
    $("#mdisk").innerHTML =
      `<span class="disk-free">${T`${gb(d.free_bytes)} free`}</span> <span class="disk-of">${T`of ${gb(d.total_bytes)}`}</span>` +
      `<div class="disk-bar" role="img" aria-label="${T`Ollama models ${gb(pm)}, other files ${gb(other)}, free ${gb(d.free_bytes)}`}">` +
      `<i class="m"></i><i class="o"></i></div>` +
      `<div class="disk-leg"><span class="lm">${T`Ollama models <b>${gb(pm)}</b>`}</span>` +
      `<span class="lo">${T`Other files <b>${gb(other)}</b>`}</span>` +
      `<span>${T`Free <b>${gb(d.free_bytes)}</b>`}</span>` +
      `<span class="lg-note" title="${esc(d.models_dir)}">${T("A benchmark model weighs about 6–7 GB")}</span>` +
      `</div>` +
      (d.free_bytes < 8e9
        ? `<span class="icard-status warn">${T("Less than 8 GB free: not enough to download one more model. Delete one below.")}</span>`
        : "");
    $("#mdisk .disk-bar .m").style.width = `${(100 * pm) / d.total_bytes}%`;
    $("#mdisk .disk-bar .o").style.width = `${(100 * other) / d.total_bytes}%`;
  } else {
    $("#mdisk").innerHTML =
      `<p class="panel-sub">${T("Disk space unknown: the Ollama models folder is not visible from the app (Ollama on another machine, or app in a container).")}</p>`;
  }
  $("#mmeta").textContent = o.reachable
    ? T`Ollama · ${o.url} · ${o.models.length} model${o.models.length > 1 ? "s" : ""}` +
      (o.campaign_running ? T(" · deleting is blocked while a campaign runs") : "")
    : T`Ollama is not responding on ${o.url}: start it (ollama serve) or restart ${state.launcher}.`;
  // Family of an installed model, found through the catalog (for the logo and the readable name)
  const fam = n =>
    (kData && kData.families.find(f => f.variants.some(v => v.pull === n || `${n}`.startsWith(v.pull + "-ctx")))) ||
    null;
  const miss = o.missing_benchmark
    .map(
      id =>
        `<div class="tr miss">${brandLogo((fam(id) || {}).maker || id, fam(id) && familyLogo(fam(id).family), true)}` +
        `<span class="who"><span class="name">${esc(id)}</span></span><span class="tag">Benchmark</span>` +
        `<span class="dim">${T`Not downloaded: <code>ollama pull ${esc(id)}</code> (or restart ${state.launcher})`}</span>` +
        `<span></span><span></span><span></span></div>`
    )
    .join("");
  const order = { benchmark: 0, other: 1, derived: 2 };
  const rows = [...o.models]
    .sort((a, b) => order[a.role] - order[b.role] || a.name.localeCompare(b.name))
    .map(m => {
      const f = fam(m.name),
        title = m.name.startsWith("hf.co/") ? mname(m.name) : f ? f.family : m.name;
      const size =
        m.role === "derived"
          ? `<span title="${T("Shares the weights of the original model")}">${T("~0 GB more")}</span>`
          : gb(m.size_bytes);
      return (
        `<div class="tr">${brandLogo(f ? f.maker : m.family, f ? familyLogo(f.family) : familyLogo(m.family), true)}` +
        `<span class="who"><span class="name">${esc(title)}</span><small>${esc(m.name)}</small></span>` +
        `<span class="tag">${ROLE[m.role]}</span><span class="dim">${esc(params(m.parameter_size))}</span>` +
        `<span class="dim" title="${T("Weights rounded (e.g. Q4_K_M ≈ 4 bits per weight): smaller and faster, slightly lower quality")}">` +
        `${esc(m.quantization || "–")}</span>` +
        `<span class="num">${size}</span><span class="act">` +
        `<button type="button" class="sec btn-s btn-del" data-del="${esc(m.name)}" ` +
        `data-size="${m.role === "derived" ? 0 : m.size_bytes || 0}" data-role="${m.role}" ${o.campaign_running ? "disabled" : ""}>${T("Delete")}</button>` +
        `</span></div>`
      );
    })
    .join("");
  const head =
    `<div class="tr th"><span></span><span>${T("Model")}</span><span>${T("Role")}</span><span>${T("Params")}</span>` +
    `<span>${T("Quant.")}</span><span class="num">${T("Size")}</span><span></span></div>`;
  $("#mtable").innerHTML =
    miss || rows
      ? head + miss + rows
      : `<div class="empty"><p>${T("No model installed in Ollama yet. Pick one in the catalog below.")}</p></div>`;
  $$("#mtable [data-del]").forEach(b => (b.onclick = () => delModel(b.dataset.del, +b.dataset.size, b.dataset.role)));
}
async function delModel(name, size, role) {
  const warn =
    role === "benchmark"
      ? "\n\n" + T("This is a benchmark model: you will have to download it again to run the tests.")
      : role === "derived"
        ? "\n\n" + T("Derived model created by the app for the harnesses: it will be created again when needed.")
        : "";
  if (
    !(await ask(
      T`Delete ${name}?`,
      (size
        ? T`The model will be removed from Ollama (${gb(size)} freed).`
        : T("The model will be removed from Ollama.")) + warn,
      T("Delete"),
      true
    ))
  )
    return;
  $("#mmsg").textContent = "";
  try {
    await api("/api/ollama/models/delete", JSON_POST({ name }));
  } catch (e) {
    $("#mmsg").textContent = e.message;
    return;
  }
  await loadModels();
  try {
    state.cat = await api("/api/catalog");
    renderModels();
    modelsWarn();
    plan();
  } catch {}
}
export function initModelsPage() {
  segInit("k-origin", renderCatalog);
  $("#k-fit").onchange = renderCatalog;
  $("#k-search").oninput = renderCatalog;
}
