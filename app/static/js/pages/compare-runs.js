// Compare tab, advanced view: the views that show the runs themselves. Duel A / B (two configurations prompt by
// prompt), details of one configuration, and answers per prompt side by side. Filters and leaderboard: compare.js.

import { $, $$, api, cname, esc, mname, nf } from "../core.js";
import { showSub } from "./compare-simple.js";
import {
  allPcs,
  cfgName,
  dshort,
  keepSel,
  med,
  pcArg,
  pct,
  promptsShown,
  revTxt,
  scored,
  sortRows,
  staleTag,
  sum,
  who,
} from "./compare.js";
import { answer, filesView } from "../render.js";

const cfgCache = {};
async function cfgRuns(key) {
  const k = key + "§" + (sum?.group || "");
  return (cfgCache[k] ??= await api("/api/config-runs?" + new URLSearchParams({ key, group: sum?.group || "" })));
}
export function fillCfgSelects() {
  const rows = sortRows(scored()),
    opts = rows.map(r => [r.key, cfgName(r)]);
  for (const id of ["#d-a", "#d-b", "#t-cfg"]) keepSel(id, opts);
  if (rows.length > 1 && $("#d-a").value === $("#d-b").value) {
    $("#d-a").value = rows[0].key;
    $("#d-b").value = rows[1].key;
  }
}
const byPrompt = rs => {
  const m = {};
  for (const r of rs) (m[r.prompt_id] ??= []).push(r);
  return m;
};
function stat(rs) {
  const ck = rs.filter(r => r.passed != null);
  return {
    n: rs.length,
    checked: ck.length,
    passed: ck.filter(r => r.passed === 1).length,
    rate: ck.length ? ck.filter(r => r.passed === 1).length / ck.length : null,
    lat: med(rs.map(r => r.latency_s)),
    latMin: Math.min(...rs.map(r => r.latency_s ?? Infinity)),
    latMax: Math.max(...rs.map(r => r.latency_s ?? -Infinity)),
    tps: med(rs.map(r => r.tokens_per_s)),
    out: med(rs.map(r => r.tokens_out)),
    cut: rs.filter(r => r.finish_reason === "length").length,
  };
}
const confTxt = s =>
  s.checked ? `${s.passed === s.checked ? "✔" : "✘"} ${s.passed}/${s.checked}` : s.n ? T("à noter") : "—";
const confCls = s => (s.checked ? (s.passed === s.checked ? "s-success" : "s-error") : "mut");
const rowByKey = k => sum.rows.find(r => r.key === k);
// Runs card (answer, checks, files) with buttons 1, 2, 3… to switch from one run to another.
const RB = {};
let rbN = 0;
const rbInner = (rs, i) => cmpCard(rs, i).replaceAll("data-rep=", "data-rb=");
function rbox(rs, title) {
  const id = "rb" + rbN++;
  RB[id] = rs;
  return (
    `<div class="cmpc rbox" id="${id}">` +
    `${title ? `<p class="ptitle mt-0 mb-6">${esc(title)}</p>` : ""}<div class="rbi">` +
    `${rbInner(rs, 0)}</div></div>`
  );
}

export async function loadDuel() {
  const ka = $("#d-a").value,
    kb = $("#d-b").value;
  if (!ka || !kb) {
    $("#d-head").innerHTML = T('<p class="mut mt-12 mb-0">Il faut au moins deux configurations avec ces filtres.</p>');
    $("#d-table").innerHTML = "";
    $("#d-cols").innerHTML = "";
    return;
  }
  let A, B;
  try {
    [A, B] = await Promise.all([cfgRuns(ka), cfgRuns(kb)]);
  } catch (e) {
    $("#d-head").innerHTML = `<p class="msg">${esc(e.message)}</p>`;
    return;
  }
  const ps = promptsShown(),
    ids = new Set(ps.map(p => p.id));
  A = A.filter(r => ids.has(r.prompt_id));
  B = B.filter(r => ids.has(r.prompt_id));
  const ra = rowByKey(ka),
    rb = rowByKey(kb),
    sa = stat(A),
    sb = stat(B);
  const kcard = (lbl, r, s) =>
    `<div class="kpi"><div class="k">${lbl}</div><div class="s c-strong fw-510 fs14">` +
    `${esc(r ? cfgName(r) : "?")}</div>` +
    T`<div class="row gap-4-18 mt-6"><span><span class="k">Conformité</span><br><b class="${confCls(s)}">${s.checked ? pct(s.rate) + " %" : "–"}</b></span>` +
    T`<span><span class="k">Durée médiane</span><br><b class="c-strong">${nf(s.lat)} s</b></span><span><span class="k">Tokens/s</span><br><b class="c-strong">${nf(s.tps)}</b></span>` +
    T`<span><span class="k">Essais</span><br><b class="c-strong">${s.n}</b></span></div></div>`;
  // Verdict in one sentence.
  const parts = [];
  if (sa.lat && sb.lat) {
    const f = sa.lat / sb.lat;
    parts.push(
      f >= 1.05
        ? T`<b>B</b> répond <b>${nf(f)}×</b> plus vite que A`
        : f <= 0.95
          ? T`<b>A</b> répond <b>${nf(1 / f)}×</b> plus vite que B`
          : T("durées équivalentes")
    );
  }
  if (sa.checked && sb.checked) {
    const d = pct(sb.rate) - pct(sa.rate);
    parts.push(
      d > 0
        ? T`<b>B</b> est plus conforme (+${d} points)`
        : d < 0
          ? T`<b>A</b> est plus conforme (+${-d} points)`
          : T("même conformité")
    );
  }
  if (allPcs() && ra && rb && ra.pc !== rb.pc)
    parts.push(T('<span class="warn">machines différentes : la durée compare surtout les machines</span>'));
  $("#d-head").innerHTML =
    `<div class="duel">${kcard("A", ra, sa)}${kcard("B", rb, sb)}</div>` +
    (parts.length ? `<p class="verdict">${parts.join(" · ")}.</p>` : "");
  const pa = byPrompt(A),
    pb = byPrompt(B);
  const cell = s =>
    s.n
      ? `<span class="${confCls(s)}">${confTxt(s)}</span> <span class="mut">· ${nf(s.lat)} s</span>`
      : T('<span class="mut">pas testé</span>');
  $("#d-table").innerHTML =
    T`<tr><th>Prompt</th><th>Domaine</th><th>A</th><th>B</th><th class="n">Écart de durée</th><th>Avantage</th></tr>` +
    ps
      .map(p => {
        const x = stat(pa[p.id] || []),
          y = stat(pb[p.id] || []);
        let adv = "=";
        if (!x.n || !y.n) adv = x.n ? "A" : y.n ? "B" : "–";
        else if (x.checked && y.checked && x.rate !== y.rate) adv = x.rate > y.rate ? "A" : "B";
        else if (x.lat && y.lat && Math.abs(x.lat - y.lat) / Math.max(x.lat, y.lat) > 0.05)
          adv = x.lat < y.lat ? "A" : "B";
        const gap =
          x.lat && y.lat
            ? `${y.lat >= x.lat ? "+" : "−"}${nf(Math.abs(y.lat - x.lat))} s <span class="rng">B ${y.lat >= x.lat ? T("plus lent") : T("plus rapide")} (${nf((100 * (y.lat - x.lat)) / x.lat, 0)} %)</span>`
            : "–";
        return (
          `<tr class="click" tabindex="0" data-p="${esc(p.id)}"><td class="ws-normal">${esc(p.title)}` +
          `</td><td class="mut">${esc(dshort(p.domain))}</td><td>${cell(x)}</td><td>${cell(y)}</td>` +
          `<td class="n">${gap}</td><td class="${adv === "A" || adv === "B" ? "win" : "mut"}">${adv}</td></tr>`
        );
      })
      .join("");
  const open = pid => {
    $$("#d-table tr").forEach(t => t.classList.toggle("sel", t.dataset.p === pid));
    const t = ps.find(p => p.id === pid)?.title || pid;
    $("#d-cols").innerHTML =
      (pa[pid]
        ? rbox(pa[pid], "A — " + t)
        : T`<div class="cmpc"><p class="mut">A n'a pas d'essai réussi pour ce prompt.</p></div>`) +
      (pb[pid]
        ? rbox(pb[pid], "B — " + t)
        : T`<div class="cmpc"><p class="mut">B n'a pas d'essai réussi pour ce prompt.</p></div>`);
  };
  $$("#d-table tr[data-p]").forEach(tr => {
    tr.onclick = () => open(tr.dataset.p);
    tr.onkeydown = e => {
      if (e.key === "Enter") open(tr.dataset.p);
    };
  });
  $("#d-cols").innerHTML = "";
}

export async function loadDetail() {
  const key = $("#t-cfg").value;
  if (!key) {
    $("#t-head").innerHTML = T('<p class="mut">Pas de configuration avec ces filtres.</p>');
    $("#t-table").innerHTML = "";
    $("#t-resp").innerHTML = "";
    return;
  }
  let rs;
  try {
    rs = await cfgRuns(key);
  } catch (e) {
    $("#t-head").innerHTML = `<p class="msg">${esc(e.message)}</p>`;
    return;
  }
  const ps = promptsShown(),
    ids = new Set(ps.map(p => p.id));
  rs = rs.filter(r => ids.has(r.prompt_id));
  const r0 = rowByKey(key) || {},
    s = stat(rs),
    by = byPrompt(rs);
  const k = (l, v, sub = "") =>
    `<div class="kpi"><div class="k">${l}</div><div class="v">${v}</div>` +
    `${sub ? `<div class="s mut">${sub}</div>` : ""}</div>`;
  $("#t-head").innerHTML =
    k(
      T("Conformité"),
      s.checked ? pct(s.rate) + " %" : "–",
      s.checked ? T`${s.passed}/${s.checked} essais contrôlés` : T("pas de contrôle automatique")
    ) +
    k(
      T("Durée d'une réponse"),
      s.lat == null ? "–" : nf(s.lat) + " s",
      s.n > 1 ? T`de ${nf(s.latMin)} à ${nf(s.latMax)} s` : ""
    ) +
    k(
      T("Vitesse"),
      s.tps == null ? "–" : nf(s.tps) + " tok/s",
      s.tps == null ? T("non mesurée avec un harnais") : T("médiane")
    ) +
    k(
      T("Prompts couverts"),
      `${Object.keys(by).length}/${ps.length}`,
      T`${s.n} essai(s)${s.cut ? T` · ${s.cut} coupé(s)` : ""}`
    ) +
    k(T("Avis de l'équipe"), r0.reviews ? revTxt(r0.reviews) : "–", r0.who ? esc(who(r0)) : "");
  $("#t-table").innerHTML =
    T`<tr><th>Prompt</th><th>Domaine</th><th class="n">Essais</th><th>Conformité</th><th class="n">Durée</th><th class="n">Tokens écrits</th><th>Contrôles ratés</th></tr>` +
    ps
      .map(p => {
        const x = by[p.id] || [],
          t = stat(x);
        const bad = [...new Set(x.flatMap(r => (r.checks || []).filter(c => c.ok === false).map(c => cname(c.name))))];
        return (
          `<tr class="${x.length ? "click" : ""}" tabindex="${x.length ? 0 : -1}" data-p="${esc(p.id)}">` +
          `<td class="ws-normal">${esc(p.title)}</td><td class="mut">${esc(dshort(p.domain))}</td>` +
          `<td class="n ${t.n && t.n < 3 ? "few" : ""}">` +
          `${t.n || '<span class="warn" title="Pas d\'essai réussi : erreur, ou pas lancé">0</span>'}` +
          `</td><td class="${confCls(t)}">${confTxt(t)}</td>` +
          `<td class="n">` +
          `${t.n ? `${nf(t.lat)} s${t.n > 1 ? `<span class="rng">${nf(t.latMin)} – ${nf(t.latMax)}</span>` : ""}` : "–"}` +
          `</td><td class="n">${nf(t.out, 0)}</td>` +
          `<td class="ck">` +
          `${bad.map(esc).join(", ")}${t.cut ? T`${bad.length ? " · " : ""}<span class="warn">coupée</span>` : ""}` +
          `</td></tr>`
        );
      })
      .join("");
  const open = pid => {
    $$("#t-table tr").forEach(t => t.classList.toggle("sel", t.dataset.p === pid));
    $("#t-resp").innerHTML = rbox(by[pid], ps.find(p => p.id === pid)?.title || pid);
  };
  $$("#t-table tr.click").forEach(tr => {
    tr.onclick = () => open(tr.dataset.p);
    tr.onkeydown = e => {
      if (e.key === "Enter") open(tr.dataset.p);
    };
  });
  $("#t-resp").innerHTML = "";
}
let cmpRuns = [],
  cmpSel = null,
  cmpSeen = new Set();
const colKey = r => [r.model, r.harness, r.pc, r.group, r.stale ? "x" : ""].join("|");
export async function loadCompareResponses() {
  const pid = $("#c-prompt").value;
  if (!pid) {
    $("#c-cols").innerHTML = "";
    $("#c-pick").innerHTML = "";
    return;
  }
  // Every answer to this prompt, whatever the model, harness, machine or group: pick which ones to compare.
  try {
    cmpRuns = await api("/api/compare/responses?" + new URLSearchParams({ prompt_id: pid }));
  } catch (e) {
    $("#c-cols").innerHTML = `<p class="msg">${esc(e.message)}</p>`;
    return;
  }
  const cols = {};
  for (const r of cmpRuns) {
    (cols[colKey(r)] ??= []).push(r);
  }
  const groups = new Set(cmpRuns.map(r => r.group)),
    cur = $("#c-group").value,
    pcF = pcArg(),
    hF = $("#c-harn").value,
    stOk = $("#c-stale").checked;
  if (!cmpSel) cmpSel = new Set();
  for (const [k, rs] of Object.entries(cols)) {
    if (!cmpSeen.has(k)) {
      cmpSeen.add(k);
      if (
        (!cur || rs[0].group === cur) &&
        (!pcF || rs[0].pc === pcF) &&
        (!hF || rs[0].harness === hF) &&
        (stOk || !rs[0].stale)
      )
        cmpSel.add(k);
    }
  }
  const name = r =>
    `${mname(r.model)} · ${r.harness} · ${r.who}${r.machine ? " · " + r.machine : ""}${groups.size > 1 ? T(" · contexte ") + (r.num_ctx || T("défaut")) : ""}${r.stale ? T(" · ⚠ à refaire") : ""}`;
  $("#c-pick").innerHTML = Object.entries(cols)
    .map(
      ([k, rs]) =>
        `<label class="chip ${cmpSel.has(k) ? "on" : ""}">` +
        `<input type="checkbox" data-pick="${esc(k)}" ${cmpSel.has(k) ? "checked" : ""}> ${esc(name(rs[0]))}` +
        `</label>`
    )
    .join("");
  $$("#c-pick [data-pick]").forEach(
    c =>
      (c.onchange = () => {
        c.checked ? cmpSel.add(c.dataset.pick) : cmpSel.delete(c.dataset.pick);
        c.parentElement.classList.toggle("on", c.checked);
        renderCols(cols);
      })
  );
  renderCols(cols);
}
function renderCols(cols) {
  const sel = Object.entries(cols).filter(([k]) => cmpSel.has(k));
  $("#c-cols").innerHTML =
    sel
      .map(
        ([k, rs]) => `<div class="cmpc ${rs[0].stale ? "is-stale" : ""}" data-col="${esc(k)}">${cmpCard(rs, 0)}</div>`
      )
      .join("") ||
    `<p class="mut">` +
      `${Object.keys(cols).length ? T("Cocher au moins une réponse ci-dessus.") : T("Aucune réponse pour ce prompt.")}` +
      `</p>`;
  bindReps();
}
function cmpCard(rs, i) {
  const r = rs[i],
    bad = (r.checks || []).filter(c => c.ok === false);
  return (
    `<h3>${esc(mname(r.model))}${staleTag(r)}</h3><div class="sub">` +
    `${esc(r.harness)} · ${esc(r.who)}${r.machine ? " · " + esc(r.machine) : ""}` +
    (rs.length > 1
      ? `<span class="reps">` +
        `${rs.map((_, j) => `<button class="${j === i ? "on" : ""}" data-rep="${j}" title="${T`Essai ${j + 1}`}">${j + 1}</button>`).join("")}` +
        `</span>`
      : "") +
    `</div>` +
    `<div class="row gap-6-12 fs125">` +
    `${r.passed == null ? T('<span class="mut">à noter à la main</span>') : r.passed ? T('<span class="s-success">✔ conforme</span>') : T('<span class="s-error">✘ non conforme</span>')}` +
    T`<span class="mut">${nf(r.latency_s)} s · ${esc(r.tokens_out ?? "–")} tokens${r.tokens_per_s ? " · " + nf(r.tokens_per_s) + " tokens/s" : ""}</span>` +
    (r.finish_reason === "length" ? T('<span class="warn">coupée</span>') : "") +
    `</div>` +
    (bad.length
      ? `<ul class="s-error mt-6 mb-0 pl-18 fs12">` +
        `${bad.map(c => `<li>${esc(cname(c.name))}${c.detail ? ` <span class="mut">— ${esc(c.detail)}</span>` : ""}</li>`).join("")}` +
        `</ul>`
      : "") +
    answer(r.response) +
    filesView(r.files)
  );
}
function bindReps() {
  $$("#c-cols [data-rep]").forEach(
    b =>
      (b.onclick = () => {
        const box = b.closest(".cmpc"),
          k = box.dataset.col;
        const rs = cmpRuns.filter(r => colKey(r) === k);
        box.innerHTML = cmpCard(rs, +b.dataset.rep);
        bindReps();
      })
  );
}

// Runs once, from main.js: event bindings of this file.
export function initCompareRuns() {
  $("#d-a").onchange = () => loadDuel();
  $("#d-b").onchange = () => loadDuel();
  $("#d-swap").onclick = () => {
    const a = $("#d-a").value;
    $("#d-a").value = $("#d-b").value;
    $("#d-b").value = a;
    loadDuel();
  };
  $("#t-cfg").onchange = () => loadDetail();
  $("#t-duel").onclick = () => {
    $("#d-a").value = $("#t-cfg").value;
    if ($("#d-b").value === $("#d-a").value) {
      const o = [...$("#d-b").options].find(o => o.value !== $("#d-a").value);
      if (o) $("#d-b").value = o.value;
    }
    showSub("duel");
  };
  $("#c-prompt").onchange = loadCompareResponses;
  document.addEventListener("click", e => {
    const b = e.target.closest("[data-rb]");
    if (!b) return;
    const box = b.closest(".rbox");
    box.querySelector(".rbi").innerHTML = rbInner(RB[box.id], +b.dataset.rb);
  });
}
