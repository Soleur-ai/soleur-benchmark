// Compare tab: our criteria and manual reviews against the criteria.
import { state } from "../state.js";
import { $, $$, api, ask, cname, esc, mname, nf } from "../core.js";
import { pcArg, staleTag, sum } from "./compare.js";
import { loadCompareResponses } from "./compare-runs.js";
import { checkText } from "../render.js";

export const DEP = d => state.crit?.departements?.[d]?.label || d;
const MES = {
  controles: T("Automatique : contrôles du benchmark"),
  complete: T("Automatique"),
  vitesse: T("Mesuré (tokens/s)"),
  duree: T("Mesuré (secondes)"),
  surcout: T("Calculé : tokens lus avec ÷ sans harnais"),
  modele: T("Automatique (proxy de l'app)"),
  manuel: T("À la main, par l'équipe"),
  aucune: T("Pas encore mesuré"),
  bench: T("Automatique (benchmark)"),
};
const POUR = p => (p || []).map(x => (x === "modele" ? T("Modèles") : T("Harnais"))).join(" · ") || "–";
const seuil = c =>
  c.min != null ? `≥ ${nf(c.min, 0)} ${c.unite || ""}` : c.max != null ? `≤ ${nf(c.max, 0)} ${c.unite || ""}` : "–";
const statut = c =>
  c.valide ? T('<span class="badge ok">validé</span>') : '<span class="badge warn">provisoire</span>';
const ckey = c => Object.keys(c).find(k => k !== "file");
export async function loadCriteria() {
  try {
    state.crit = await api("/api/criteria");
  } catch (e) {
    $("#cr-list").innerHTML = `<div class="card"><p class="msg">${esc(e.message)}</p></div>`;
    return;
  }
  renderCriteria();
  fillVPrompt();
  if (!$("#sub-res").classList.contains("hide")) loadVerdicts();
}
function depOrder() {
  return [...new Set(state.crit.prompts.map(p => p.domain))];
}
// Criteria section: "communs", "harnais" or "dep:<domain>" -> the matching list in crit.
const critList = (cfg, key) =>
  key.startsWith("dep:")
    ? ((cfg.departements[key.slice(4)] ??= { label: DEP(key.slice(4)), criteres: [] }).criteres ??= [])
    : (cfg[key] ??= []);
function critItem(c, key, i) {
  return (
    T`<div class="cri"><div class="cri-h"><b>${esc(c.label)}</b>${statut(c)}${c.modifie ? T`<span class="mut fs12">modifié le ${esc(new Date(c.modifie).toLocaleDateString(T("fr-FR")))}</span>` : ""}<button class="sec" data-cedit="${esc(key)}" data-ci="${i}">Modifier</button></div>` +
    (c.description
      ? `<p>${esc(c.description)}</p>`
      : T(
          '<p class="mut">Pas encore expliqué : « Modifier » pour écrire ce que ce critère regarde concrètement.</p>'
        )) +
    T`<div class="cri-m"><span>Mesure : <b>${MES[c.mesure] || esc(c.mesure)}</b></span><span>Seuil : <b>${esc(seuil(c))}</b></span><span>Sert à départager : <b>${POUR(c.pour)}</b></span></div>` +
    (c.note ? `<p class="src">${esc(c.note)}</p>` : "") +
    `</div>`
  );
}
function renderCriteria() {
  const sec = (key, title, sub, items, extra = "") =>
    `<div class="card"><div class="row row-between mb-4"><h2 class="m0">${title}</h2>` +
    T`<button class="sec" data-cadd="${esc(key)}">+ Ajouter un critère</button></div>${sub ? `<p class="mut mt-2 mb-6 fs13">${sub}</p>` : ""}` +
    `<div class="crl">` +
    `${items.map((c, i) => critItem(c, key, i)).join("") || T('<p class="mut my-10">Pas encore de critère ici.</p>')}` +
    `</div>${extra}</div>`;
  let html =
    sec(
      "communs",
      T("Critères communs"),
      T("Appliqués à tous les départements, pour les modèles comme pour les harnais."),
      state.crit.communs || []
    ) +
    sec(
      "harnais",
      T("Critères propres aux harnais"),
      T("Pour départager les harnais à modèle égal. « Sans harnais » n'est pas concerné."),
      state.crit.harnais || []
    );
  let all = [...(state.crit.communs || []), ...(state.crit.harnais || [])],
    nBench = 0;
  for (const d of depOrder()) {
    const ps = state.crit.prompts.filter(p => p.domain === d),
      own = state.crit.departements?.[d]?.criteres || [];
    all = all.concat(own);
    const bench = ps
      .map(p => {
        const cs = [...(p.checks || []), ...(p.harness_checks || [])].filter(c => ckey(c) !== "table_rows_info");
        nBench += cs.length;
        return (
          `<li><b>${esc(p.title)}</b>` +
          `${cs.length ? `<ul>${cs.map(c => `<li>${esc(checkText(c))}</li>`).join("")}</ul>` : T(' <span class="mut">— pas de contrôle automatique : à noter à la main</span>')}` +
          `</li>`
        );
      })
      .join("");
    html += sec(
      "dep:" + d,
      esc(DEP(d)),
      T`Prompts : ${ps.map(p => esc(p.title)).join(" · ")}`,
      own,
      T`<details class="bench-ck"><summary>Contrôles automatiques du benchmark pour ce département</summary><ul>${bench}</ul>` +
        T`<p class="hint">Définis avec chaque prompt dans <code>prompts/benchmark.yaml</code> (onglet Benchmark). Les modifier change la version des prompts : les nouvelles campagnes ne sont plus comparées aux anciennes.</p></details>`
    );
  }
  $("#cr-list").innerHTML = html;
  const prov = all.filter(c => !c.valide).length,
    undesc = all.filter(c => !c.description).length;
  const src = state.crit.source || {},
    sh = state.crit.share || {},
    when = src.saved_at
      ? new Date(src.saved_at).toLocaleString(T("fr-FR"), { dateStyle: "short", timeStyle: "short" })
      : "";
  const srcTxt =
    src.origin === "equipe"
      ? T`Version en vigueur : modifiée par <b class="c-strong">${esc(src.author)}</b> (${esc(src.pc)}) le ${when}.`
      : src.origin === "local"
        ? T`Version en vigueur : modifiée sur ce PC le ${when}.`
        : T("Version en vigueur : celle du dépôt, pas encore modifiée dans l'application.");
  const shTxt = sh.available
    ? T`<span class="warn">Modifications gardées sur ce PC seulement : ${esc(sh.available)}.</span>`
    : sh.status === "ok"
      ? T('<span class="s-success">Envoyé à l\'équipe.</span>')
      : sh.status === "en cours"
        ? T("Envoi à l'équipe…")
        : sh.status === "erreur"
          ? T`<span class="warn">Pas encore envoyé à l'équipe (${esc(sh.error)}) : nouvel essai au prochain enregistrement.</span>`
          : "";
  $("#cr-meta").innerHTML =
    T`${all.length} critères, dont <span class="badge warn">${prov} provisoires</span> (à valider par l'équipe)${undesc ? T` et ${undesc} pas encore expliqué(s)` : ""}, plus ${nBench} contrôles automatiques du benchmark.<br>` +
    T`${srcTxt} Une modification est <b>partagée avec toute l'équipe</b> (les autres la reçoivent à la prochaine récupération des résultats) ; la plus récente l'emporte. ` +
    T`Les critères automatiques sont recalculés sur tous les essais, anciens compris. Les avis donnés à la main avant qu'un critère change de sens sont signalés « ancienne version ». ${shTxt}` +
    (critMsg ? `<br><span class="s-success">${critMsg}</span>` : "");
  $$("#cr-list [data-cedit]").forEach(b => (b.onclick = () => openCrit(b.dataset.cedit, +b.dataset.ci)));
  $$("#cr-list [data-cadd]").forEach(b => (b.onclick = () => openCrit(b.dataset.cadd, null)));
}
let critMsg = "",
  critCur = null;
function openCrit(key, i) {
  const c =
    i == null
      ? { mesure: "manuel", pour: key === "harnais" ? ["harnais"] : ["modele", "harnais"] }
      : critList(state.crit, key)[i];
  critCur = { key, i };
  const where =
    key === "communs"
      ? T("Critères communs")
      : key === "harnais"
        ? T("Critères des harnais")
        : T("Département ") + DEP(key.slice(4));
  $("#ce-title").textContent = i == null ? T("Nouveau critère") : T("Modifier le critère");
  $("#ce-sub").textContent = where;
  $("#ce-label").value = c.label || "";
  $("#ce-desc").value = c.description || "";
  $("#ce-note").value = c.note || "";
  $("#ce-mesure").innerHTML = Object.entries(MES)
    .filter(([k]) => k !== "bench")
    .map(([k, l]) => `<option value="${k}">${esc(l)}</option>`)
    .join("");
  $("#ce-mesure").value = c.mesure || "manuel";
  $("#ce-sk").value = c.min != null ? "min" : c.max != null ? "max" : "";
  $("#ce-sv").value = c.min ?? c.max ?? "";
  $("#ce-su").value = c.unite || "";
  $("#ce-pm").checked = (c.pour || []).includes("modele");
  $("#ce-ph").checked = (c.pour || []).includes("harnais");
  $("#ce-ok").checked = !!c.valide;
  $("#ce-del").classList.toggle("hide", i == null);
  $("#ce-msg").textContent = "";
  critSeuil();
  $("#cedit").showModal();
  $("#ce-label").focus();
}
export function critSeuil() {
  const on = !!$("#ce-sk").value;
  $("#ce-sv").disabled = !on;
  $("#ce-su").disabled = !on;
}
export async function saveCrit(remove) {
  const { key, i } = critCur,
    cfg = JSON.parse(
      JSON.stringify({
        communs: state.crit.communs || [],
        harnais: state.crit.harnais || [],
        departements: state.crit.departements || {},
      })
    );
  const list = critList(cfg, key);
  if (remove) {
    if (
      !(await ask(
        T("Supprimer ce critère ?"),
        T`« ${list[i].label} »\nLes avis déjà donnés sur ce critère ne seront plus affichés.`,
        T("Supprimer"),
        true
      ))
    )
      return;
    list.splice(i, 1);
  } else {
    const old = i == null ? {} : list[i],
      sk = $("#ce-sk").value,
      sv = $("#ce-sv").value.trim().replace(",", ".");
    if (!$("#ce-label").value.trim()) {
      $("#ce-msg").textContent = T("Le libellé est obligatoire.");
      return;
    }
    if (sk && (sv === "" || isNaN(+sv))) {
      $("#ce-msg").textContent = T("Seuil : indiquer un nombre.");
      return;
    }
    const c = {
      id: old.id,
      label: $("#ce-label").value.trim(),
      description: $("#ce-desc").value.trim(),
      mesure: $("#ce-mesure").value,
      unite: sk ? $("#ce-su").value.trim() : "",
      pour: [...($("#ce-pm").checked ? ["modele"] : []), ...($("#ce-ph").checked ? ["harnais"] : [])],
      valide: $("#ce-ok").checked,
      note: $("#ce-note").value.trim(),
    };
    if (sk) c[sk] = +sv;
    if (i == null) list.push(c);
    else list[i] = c;
  }
  const b = $("#ce-save");
  b.disabled = true;
  try {
    state.crit = await api("/api/criteria", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(cfg),
    });
    critMsg = remove ? T("Critère supprimé.") : T("Critère enregistré.");
    $("#cedit").close();
    renderCriteria();
    if (!$("#sub-res").classList.contains("hide")) renderVerdicts();
  } catch (e) {
    $("#ce-msg").textContent = e.message;
  } finally {
    b.disabled = false;
  }
}
function fillVPrompt() {
  const el = $("#v-prompt"),
    cur = el.value || $("#c-prompt").value;
  el.innerHTML = depOrder()
    .map(
      d =>
        `<optgroup label="${esc(DEP(d))}">${state.crit.prompts
          .filter(p => p.domain === d)
          .map(p => `<option value="${esc(p.id)}">${esc(p.title)}</option>`)
          .join("")}</optgroup>`
    )
    .join("");
  if ([...el.options].some(o => o.value === cur)) el.value = cur;
}
export async function loadVerdicts() {
  if (!state.crit) {
    return;
  }
  const pid = $("#v-prompt").value;
  if (!pid) return;
  const vq = { prompt_id: pid };
  if (sum?.group) vq.group = sum.group;
  if (pcArg()) vq.pc = pcArg();
  try {
    [state.vRuns, state.vRev] = await Promise.all([
      api("/api/compare/responses?" + new URLSearchParams(vq)),
      api("/api/reviews?" + new URLSearchParams({ prompt_id: pid })),
    ]);
  } catch (e) {
    $("#v-table").innerHTML = `<tr><td class="msg">${esc(e.message)}</td></tr>`;
    return;
  }
  state.vRuns = state.vRuns.filter(
    r => ($("#c-stale").checked || !r.stale) && (!$("#c-harn").value || r.harness === $("#c-harn").value)
  );
  renderVerdicts();
}
function reviewShare() {
  const s = state.vRev.share || {},
    me =
      `You are grading as <b class="c-strong">${esc(state.vRev.me)}` +
      `</b> (your GitHub account, else the git name of this PC).`;
  const st = s.available
    ? T`<span class="warn">Avis gardés sur ce PC seulement : ${esc(s.available)}.</span>`
    : s.status === "ok"
      ? T`<span class="s-success">Avis partagés avec l'équipe.</span>`
      : s.status === "en cours"
        ? T("Envoi des avis à l'équipe…")
        : s.status === "erreur"
          ? T`<span class="warn">Avis pas encore envoyés (${esc(s.error)}) : nouvel essai au prochain « Récupérer » (onglet Historique et partage).</span>`
          : s.status === "non partagé"
            ? `<span class="warn">${esc(s.error || T("Avis non partagés"))}</span>`
            : "";
  $("#v-share").innerHTML = `${me} ${st}`;
}
function verdictCols() {
  const cols = {};
  for (const r of state.vRuns) {
    const k = [r.model, r.harness, r.pc, r.stale ? "x" : ""].join("|");
    (cols[k] ??= {
      model: r.model,
      harness: r.harness,
      pc: r.pc,
      who: r.who,
      machine: r.machine,
      stale: r.stale,
      runs: [],
    }).runs.push(r);
  }
  return Object.values(cols).sort(
    (a, b) =>
      mname(a.model).localeCompare(mname(b.model)) ||
      (a.harness === "direct" ? -1 : b.harness === "direct" ? 1 : a.harness.localeCompare(b.harness)) ||
      a.pc.localeCompare(b.pc)
  );
}
const mean = xs => (xs.length ? xs.reduce((a, x) => a + x, 0) / xs.length : null);
const NA = (txt = T("Pas d'info"), sub = "") => ({ cls: "na", txt, sub });
function evalCell(c, col) {
  const rs = col.runs,
    direct = col.harness === "direct";
  switch (c.mesure) {
    case "controles": {
      const n = rs.filter(r => r.passed != null);
      if (!n.length) return NA(T("Pas d'info"), T("pas de contrôle automatique"));
      const ok = n.filter(r => r.passed === 1).length;
      return { cls: ok === n.length ? "ok" : "ko", txt: T`${ok}/${n.length} essais` };
    }
    case "complete": {
      if (rs.every(r => r.finish_reason == null))
        return NA(T("Pas sûr"), direct ? T("non mesuré") : T("non mesuré avec un harnais"));
      const cut = rs.filter(r => r.finish_reason === "length").length;
      return cut ? { cls: "ko", txt: T`${cut} coupée(s) sur ${rs.length}` } : { cls: "ok", txt: T("complète") };
    }
    case "vitesse":
    case "duree": {
      const k = c.mesure === "vitesse" ? "tokens_per_s" : "latency_s",
        v = mean(rs.map(r => r[k]).filter(x => x != null));
      if (v == null)
        return NA(T("Pas d'info"), c.mesure === "vitesse" && !direct ? T("non mesuré avec un harnais") : "");
      const txt = `${nf(v)} ${c.unite || ""}`;
      if (c.min == null && c.max == null) return { cls: "nc", txt };
      return { cls: (c.min != null ? v >= c.min : v <= c.max) ? "ok" : "ko", txt, sub: `seuil ${seuil(c)}` };
    }
    case "surcout": {
      if (direct) return { cls: "nc", txt: T("non concerné") };
      if (rs.some(r => r.tokens_estimated)) return NA(T("Pas sûr"), T("tokens estimés, pas mesurés"));
      const ref = mean(
        state.vRuns
          .filter(r => r.model === col.model && r.harness === "direct" && r.pc === col.pc && r.tokens_in != null)
          .map(r => r.tokens_in)
      );
      const v = mean(rs.map(r => r.tokens_in).filter(x => x != null));
      if (ref == null || v == null)
        return NA(T("Pas d'info"), T("pas d'essai sans harnais sur cette machine pour comparer"));
      const x = v / ref;
      return {
        cls: c.max == null || x <= c.max ? "ok" : "ko",
        txt: `× ${nf(x)}`,
        sub: T`${nf(v, 0)} contre ${nf(ref, 0)} tokens lus`,
      };
    }
    case "modele":
      return direct
        ? { cls: "nc", txt: T("non concerné") }
        : col.stale
          ? { cls: "ko", txt: T("autre modèle utilisé"), sub: T("essai à refaire") }
          : { cls: "ok", txt: T("vérifié") };
    case "bench": {
      const res = rs.map(r => (r.checks || []).find(k => k.name === c.name)).filter(k => k && k.ok != null);
      if (!res.length)
        return NA(
          T("Pas d'info"),
          rs.some(r => (r.checks || []).some(k => k.name === c.name))
            ? T("à noter à la main")
            : T("pas vérifié sur ces essais")
        );
      const ok = res.filter(k => k.ok).length,
        bad = res.find(k => !k.ok);
      return { cls: ok === res.length ? "ok" : "ko", txt: T`${ok}/${res.length} essais`, sub: bad ? bad.detail : "" };
    }
    case "manuel":
      return null;
    default:
      return NA(T("Pas d'info"), c.note ? T("mesuré hors de l'application") : "");
  }
}
function revsFor(c, col) {
  return (state.vRev?.reviews || []).filter(
    r => r.criterion === c.id && r.model === col.model && r.harness === col.harness && r.pc === col.pc
  );
}
// Review given before the criterion changed meaning (label, explanation, measure or threshold changed since).
const oldRev = (r, c) => !!(c.modifie && r.updated_at && r.updated_at < c.modifie);
function manualCell(c, col) {
  const all = revsFor(c, col),
    rv = all.filter(r => !oldRev(r, c)),
    old = all.length - rv.length,
    n = { ok: 0, ko: 0, doute: 0 };
  rv.forEach(r => {
    if (r.verdict) n[r.verdict]++;
  });
  const com = rv.filter(r => r.comment).length,
    tot = n.ok + n.ko + n.doute;
  const cls = !tot ? "na" : n.ok && !n.ko && !n.doute ? "ok" : n.ko && !n.ok && !n.doute ? "ko" : "doute";
  const txt = tot
    ? [n.ok && `✔ ${n.ok}`, n.ko && `✘ ${n.ko}`, n.doute && `? ${n.doute}`].filter(Boolean).join(" · ")
    : T("Pas encore noté");
  const mine = rv.find(r => r.mine);
  state.vCtx.push({ c, col });
  return (
    `<td class="vc ${cls}">` +
    `<button class="vrev" data-rev="${state.vCtx.length - 1}" aria-label="Donner mon avis : ${esc(c.label)}, ${esc(mname(col.model))} · ${esc(col.harness)}">` +
    `<span class="vm">${txt}</span>` +
    `<span class="vs">` +
    `${com ? T`${com} commentaire(s)` : ""}${mine ? T`${com ? " · " : ""}mon avis donné` : tot ? "" : T("cliquer pour noter")}${old ? T`<br><span class="warn">${old} avis sur l'ancienne version</span>` : ""}` +
    `</span></button></td>`
  );
}
const ICON = { ok: "✔ ", ko: "✘ ", doute: "? ", na: "", nc: "" };
function renderVerdicts() {
  reviewShare();
  const pid = $("#v-prompt").value,
    p = state.crit.prompts.find(x => x.id === pid),
    cols = verdictCols();
  const machines = new Set(cols.map(c => c.pc)).size;
  $("#v-meta").innerHTML = cols.length
    ? T`${cols.length} configuration(s) modèle × harnais × machine ont répondu à ce prompt (${state.vRuns.length} essais réussis, ${machines} machine(s)).` +
      (machines > 1 ? T` <span class="warn">Vitesse et durée dépendent surtout de la machine.</span>` : "") +
      T` Les cases en pointillés se notent à la main : cliquer dessus.`
    : "";
  if (!cols.length) {
    $("#v-table").innerHTML =
      T`<tr><td class="mut ws-normal">Aucun résultat pour ce prompt : lancer une campagne, ou « Récupérer » dans l'onglet Historique et partage.</td></tr>`;
    return;
  }
  state.vCtx = [];
  // Benchmark checks present in the runs (the prompt's, or the harnesses'), with their readable label.
  const pcs = [...(p?.checks || []), ...(p?.harness_checks || [])],
    names = [];
  for (const r of state.vRuns) for (const k of r.checks || []) if (!names.includes(k.name)) names.push(k.name);
  const bench = names
    .filter(n => n !== "table_rows_info")
    .map(n => {
      const pc = pcs.find(x => ckey(x) === n);
      return { id: "bench:" + n, name: n, label: pc ? checkText(pc) : cname(n), mesure: "bench", valide: true };
    });
  const secs = [
    [T("Critères communs"), state.crit.communs || []],
    [T("Critères des harnais"), state.crit.harnais || []],
    [T("Contrôles du benchmark pour ce prompt"), bench],
    [T`Département ${DEP(p?.domain)}`, state.crit.departements?.[p?.domain]?.criteres || []],
  ];
  let h = T`<tr><th class="vlab">Critère</th>${cols
    .map(
      c =>
        `<th class="vcol"><b>${esc(mname(c.model))}</b><span>` +
        `${c.harness === "direct" ? T("sans harnais") : esc(c.harness)}</span>` +
        T`<span class="mut">${esc(c.who)}${c.machine ? " · " + esc(c.machine) : ""}</span><span class="mut">${c.runs.length} essai(s)</span>${staleTag(c)}</th>`
    )
    .join("")}</tr>`;
  let hidden = 0;
  for (const [title, cs] of secs) {
    let rows = "";
    for (const c of cs) {
      if (c.mesure !== "manuel" && cols.every(col => evalCell(c, col).cls === "na")) {
        hidden++;
        continue;
      } // no data: row hidden
      rows +=
        `<tr><td class="vlab">` +
        `${esc(c.label)} ${c.valide ? "" : '<span class="badge warn">provisoire</span>'}${c.min != null || c.max != null ? `<br><span class="mut fs12">seuil ${esc(seuil(c))}</span>` : ""}` +
        `</td>` +
        cols
          .map(col => {
            if (c.mesure === "manuel") return manualCell(c, col);
            const e = evalCell(c, col);
            return (
              `<td class="vc ${e.cls}"><span class="vm">${ICON[e.cls]}${esc(e.txt)}</span>` +
              `${e.sub ? `<span class="vs">${esc(e.sub)}</span>` : ""}</td>`
            );
          })
          .join("") +
        `</tr>`;
    }
    if (rows) h += `<tr class="vsec"><td class="vlab">${esc(title)}</td><td colspan="${cols.length}"></td></tr>` + rows;
  }
  if (hidden)
    $("#v-meta").innerHTML +=
      T` <span class="mut">${hidden} critère(s) sans aucune donnée pour ces essais : masqués (liste complète dans « Définition des critères »).</span>`;
  $("#v-table").innerHTML = h;
  $$("#v-table [data-rev]").forEach(b => (b.onclick = () => openReview(state.vCtx[+b.dataset.rev])));
}
const VLAB = { ok: T("✔ Respecte"), ko: T("✘ Ne respecte pas"), doute: T("? Pas sûr") };
function openReview(ctx) {
  state.vCur = ctx;
  const { c, col } = ctx,
    rv = revsFor(c, col),
    mine = rv.find(r => r.mine);
  $("#rev-title").textContent = c.label;
  $("#rev-sub").textContent =
    T`${mname(col.model)} · ${col.harness === "direct" ? T("sans harnais") : col.harness} · ${col.who}${col.machine ? " · " + col.machine : ""} · prompt « ${state.crit.prompts.find(x => x.id === $("#v-prompt").value)?.title || ""} »`;
  const others = rv.filter(r => !r.mine);
  $("#rev-list").innerHTML = others.length
    ? T`<p class="ptitle mt-0">Avis de l'équipe</p>` +
      others
        .map(
          r =>
            `<div class="rv-item"><b class="c-strong">${esc(r.author)}` +
            `</b> <span class="mut">(${esc(r.author_pc)})</span> · ` +
            `<span class="${r.verdict === "ok" ? "s-success" : r.verdict === "ko" ? "s-error" : "warn"}">` +
            `${r.verdict ? VLAB[r.verdict] : T("commentaire")}</span>` +
            `${r.updated_at ? ` <span class="mut fs12">· ${esc(new Date(r.updated_at).toLocaleString(T("fr-FR"), { dateStyle: "short", timeStyle: "short" }))}</span>` : ""}` +
            `${oldRev(r, c) ? T(' <span class="warn fs12">· donné avant la modification du critère</span>') : ""}` +
            `${r.comment ? `<p>${esc(r.comment)}</p>` : ""}</div>`
        )
        .join("")
    : T("<p class=\"mut m0\">Personne d'autre n'a encore donné son avis.</p>");
  $("#rev-me").textContent = `(${state.vRev.me})`;
  $$("input[name=rv]").forEach(i => (i.checked = i.value === (mine?.verdict || "")));
  $("#rev-comment").value = mine?.comment || "";
  $("#rev-msg").textContent = "";
  $("#rev").showModal();
  ($("input[name=rv]:checked") || $("input[name=rv]")).focus();
}
export async function saveReview() {
  const { c, col } = state.vCur,
    v = ($("input[name=rv]:checked") || {}).value || null,
    b = $("#rev-save");
  b.disabled = true;
  $("#rev-msg").textContent = "";
  try {
    state.vRev = await api("/api/reviews", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        prompt_id: $("#v-prompt").value,
        model: col.model,
        harness: col.harness,
        pc: col.pc,
        criterion: c.id,
        verdict: v,
        comment: $("#rev-comment").value,
      }),
    });
  } catch (e) {
    $("#rev-msg").textContent = T("Enregistrement impossible : ") + e.message;
    b.disabled = false;
    return;
  }
  b.disabled = false;
  $("#rev").close();
  renderVerdicts();
  setTimeout(async () => {
    try {
      const r = await api("/api/reviews?" + new URLSearchParams({ prompt_id: $("#v-prompt").value }));
      state.vRev = r;
      if (!$("#sub-res").classList.contains("hide")) reviewShare();
    } catch {}
  }, 6000);
}

// Runs once, from main.js, when every module is loaded: event bindings of this file.
export function initCriteria() {
  // Compare: criteria and reviews
  $("#v-prompt").onchange = () => {
    const p = $("#v-prompt").value;
    loadVerdicts();
    if ([...$("#c-prompt").options].some(o => o.value === p)) {
      $("#c-prompt").value = p;
      loadCompareResponses();
    }
  };
  $("#rev-cancel").onclick = () => $("#rev").close();
  $("#rev-save").onclick = saveReview;
  $("#ce-save").onclick = () => saveCrit(false);
  $("#ce-del").onclick = () => saveCrit(true);
  $("#ce-cancel").onclick = () => $("#cedit").close();
  $("#ce-sk").onchange = critSeuil;
}
