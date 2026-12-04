// Compare tab, advanced view: filters, leaderboard, with/without harness, hardware, failures, exports.
// Duel A / B, details of one configuration and answers per prompt are in compare-runs.js.
import { state } from "../state.js";
import { $, $$, STALE_TIP, api, esc, mname, nf } from "../core.js";
import { scDur, scModel, showCompareTab, showSub } from "./compare-simple.js";
import { DEP, loadVerdicts } from "./criteria.js";
import { fillCfgSelects, loadCompareResponses, loadDetail, loadDuel } from "./compare-runs.js";

// ---------- Comparer ----------
export const who = a => `${a.who}${a.machine ? " · " + a.machine : ""}`;
export const staleTag = a => (a.stale ? T` <span class="stale" title="${STALE_TIP}">⚠ à refaire</span>` : "");
// ---------- Compare: shared filters and leaderboard ----------
const ALL = "*"; // filter "every machine"
export let sum = null,
  sSort = { k: "score", dir: -1 };
export const pcArg = () => {
  const v = $("#c-pc").value;
  return v && v !== ALL ? v : "";
};
const hlabel = h => (h === "direct" ? T("sans harnais") : h);
export const DSHORT = {
  engineering: T("Dév."),
  marketing: T("Marketing"),
  legal: T("Juridique"),
  finance: T("Finance"),
  operations: T("Opérations"),
  product: T("Produit"),
  sales: T("Ventes"),
  support: T("Support"),
};
export const dshort = d => DSHORT[d] || DEP(d);
export const allPcs = () => sum && sum.pc === ALL;
export const cfgName = r =>
  `${mname(r.model)} · ${hlabel(r.harness)}${allPcs() ? " · " + r.who : ""}${r.stale ? T(" · à refaire") : ""}`;
export const pct = x => (x == null ? null : Math.round(100 * x));
export const promptsShown = () => sum.prompts.filter(p => !$("#c-dom").value || p.domain === $("#c-dom").value);
// Median of the numbers of xs (nulls ignored); null when there is none.
export const med = xs => {
  xs = xs.filter(x => x != null).sort((a, b) => a - b);
  if (!xs.length) return null;
  const i = xs.length >> 1;
  return xs.length % 2 ? xs[i] : (xs[i - 1] + xs[i]) / 2;
};
const hmCls = p => (p == null ? "u" : p >= 80 ? "g" : p >= 40 ? "a" : "r");
export const keepSel = (id, opts, first) => {
  const el = $(id),
    cur = el.value;
  el.innerHTML = (first || "") + opts.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join("");
  if ([...el.options].some(o => o.value === cur)) el.value = cur;
};

export async function loadCompare(quiet) {
  const q = new URLSearchParams();
  if ($("#c-group").value) q.set("group", $("#c-group").value);
  if ($("#c-pc").value) q.set("pc", $("#c-pc").value); // empty on first opening: the server picks (this PC, else the machine with the most runs)
  if ($("#c-harn").value) q.set("harness", $("#c-harn").value);
  if ($("#c-dom").value) q.set("domain", $("#c-dom").value);
  if ($("#c-stale").checked) q.set("stale", "1");
  if ($("#c-orig").value) q.set("origin", $("#c-orig").value);
  let d;
  try {
    d = await api("/api/summary?" + q);
  } catch (e) {
    $("#s-table").innerHTML = `<tr><td class="msg">${esc(e.message)}</td></tr>`;
    return;
  }
  sum = d;
  keepSel(
    "#c-group",
    d.groups.map(g => [g.id, groupLabel(g, d.groups)])
  );
  if (d.group) $("#c-group").value = d.group;
  $("#c-group-l").classList.toggle("hide", d.groups.length < 2);
  $("#c-warn").classList.toggle("hide", d.groups.length < 2);
  const sameP = new Set(d.groups.map(g => g.version)).size < 2;
  $("#c-warn").innerHTML =
    T`ⓘ Les essais ont été faits dans ${d.groups.length} conditions différentes : on n'en compare qu'une à la fois. ` +
    (sameP
      ? T(
          "Ici, seule la <b>fenêtre de contexte</b> change : c'est la mémoire de travail donnée au modèle (en tokens), choisie au lancement de la campagne. Elle change la vitesse, la mémoire vidéo utilisée et le risque de réponse coupée."
        )
      : T(
          "Ce qui change : la <b>fenêtre de contexte</b> (mémoire de travail du modèle, choisie au lancement) et/ou la <b>version des prompts</b> (elle change dès que quelqu'un modifie un prompt ou le contexte DoctoAnimo du dépôt)."
        ));
  keepSel("#c-pc", [
    ...d.pcs.map(p => [p.pc, T`${p.who}${p.machine ? " · " + p.machine : ""} (${p.runs} essais)`]),
    [ALL, T("Toutes les machines")],
  ]);
  $("#c-pc").value = d.pc;
  keepSel(
    "#c-harn",
    d.harnesses.map(h => [h, hlabel(h)]),
    T('<option value="">tous</option>')
  );
  keepSel(
    "#c-dom",
    d.domains.map(x => [x, DEP(x)]),
    T('<option value="">tous</option>')
  );
  keepSel(
    "#c-orig",
    d.origins.map(o => [o, ORIGIN[o] || o]),
    T('<option value="">toutes</option>')
  );
  $("#c-pcwarn").classList.toggle("hide", !(d.pc === ALL && d.pcs.length > 1));
  renderSummary();
  fillCfgSelects();
  if (!$("#sub-harn").classList.contains("hide")) renderHarnessView();
  if (!$("#sub-hw").classList.contains("hide")) renderHardware();
  if (!$("#sub-fail").classList.contains("hide")) renderFailures();
  keepSel(
    "#c-prompt",
    d.prompts.map(p => [p.id, p.title])
  );
  if (quiet) return;
  if (!$("#sub-res").classList.contains("hide")) {
    loadCompareResponses();
    loadVerdicts();
  }
  if (!$("#sub-duel").classList.contains("hide")) loadDuel();
  if (!$("#sub-det").classList.contains("hide")) loadDetail();
}

// Label of a comparable group: what sets it apart (context window, prompts version), then volume and dates.
function groupLabel(g, all) {
  const fr = x => (x ? x.slice(8, 10) + "/" + x.slice(5, 7) : "?"),
    sameP = new Set(all.map(x => x.version)).size < 2;
  const ctx = T`contexte ${g.num_ctx ? Number(g.num_ctx).toLocaleString(T("fr-FR")) : T("par défaut")} tokens`;
  const pr = g.current ? T("prompts actuels") : T`anciens prompts (${String(g.version || "?").slice(0, 6)})`;
  const when = g.first ? (g.first === g.last ? T` · le ${fr(g.first)}` : T` · du ${fr(g.first)} au ${fr(g.last)}`) : "";
  return T`${sameP ? ctx[0].toUpperCase() + ctx.slice(1) : pr[0].toUpperCase() + pr.slice(1) + " · " + ctx} — ${g.runs} essai${g.runs > 1 ? "s" : ""}${when}`;
}
// Score 0–100: weight w on compliance, the rest on speed (shortest duration of the table = 100).
export function scored() {
  const w = +$("#s-w").value / 100,
    rows = sum.rows.map(r => ({ ...r }));
  const lats = rows.map(r => r.latency_s.median).filter(x => x != null),
    best = Math.min(...lats);
  for (const r of rows) {
    const speed = r.latency_s.median ? best / r.latency_s.median : null;
    r.score =
      r.pass_rate == null && w > 0
        ? null
        : speed == null && w < 1
          ? null
          : Math.round(100 * (w * (r.pass_rate ?? 0) + (1 - w) * (speed ?? 0)));
  }
  return rows;
}
const SORTS = {
  name: r => cfgName(r).toLowerCase(),
  runs: r => r.runs,
  fail: r => r.failed,
  tok: r => r.tokens_total,
  prompts: r => r.prompts,
  pass: r => r.pass_rate,
  lat: r => r.latency_s.median,
  tps: r => r.tokens_per_s.median,
  out: r => r.tokens_out.median,
  score: r => r.score,
  rev: r => r.reviews.ok - r.reviews.ko,
  judge: r => (r.judge ? r.judge.score : null),
};
// AI judge column: mean score /5 of the latest grade of each answer, and the verdicts behind it.
function judgeCell(j) {
  if (!j || !j.graded) return `<td class="n mut" title="${T("No answer graded by an AI judge")}">–</td>`;
  const tip = T`${j.graded} answer(s) graded by ${j.judges.join(", ")}`;
  return (
    `<td class="n" title="${esc(tip)}">${j.score == null ? "–" : nf(j.score) + " /5"}` +
    `<span class="rng">${T`${j.pass} pass · ${j.partial} partial · ${j.fail} fail`}</span></td>`
  );
}
export function sortRows(rows) {
  const f = sSort.k.startsWith("dom:")
    ? (d => r => {
        const x = r.domains[d];
        return x.checked ? x.passed / x.checked : null;
      })(sSort.k.slice(4))
    : SORTS[sSort.k];
  return rows.sort((a, b) => {
    const x = f(a),
      y = f(b);
    if (x == null && y == null) return 0;
    if (x == null) return 1;
    if (y == null) return -1;
    return (typeof x === "string" ? x.localeCompare(y) : x - y) * sSort.dir;
  });
}
function domCell(x) {
  if (!x || !x.runs) return `<td class="hm x" title="Pas testé">—</td>`;
  if (!x.checked)
    return T`<td class="hm u" title="Pas de contrôle automatique pour ce domaine : à noter à la main (onglet Par prompt)">à noter</td>`;
  const p = pct(x.passed / x.checked);
  return (
    `<td class="hm ${hmCls(p)}" title="${T`${x.passed} essai(s) conforme(s) sur ${x.checked} · ${x.prompts}/${x.prompts_total} prompt(s) testé(s)`}">` +
    `${p} %<small>${x.passed}/${x.checked}</small></td>`
  );
}
const latCell = s =>
  s.n ? `${nf(s.median)} s${s.n > 1 ? `<span class="rng">${nf(s.min)} – ${nf(s.max)}</span>` : ""}` : "–";
export const revTxt = v =>
  v.ok + v.ko + v.doute
    ? [
        v.ok && `<span class="s-success">✔ ${v.ok}</span>`,
        v.ko && `<span class="s-error">✘ ${v.ko}</span>`,
        v.doute && `<span class="warn">? ${v.doute}</span>`,
      ]
        .filter(Boolean)
        .join(" ")
    : '<span class="mut">–</span>';
// Matrix: one row per prompt, one column per configuration (model + harness). Cell = runs that passed / checked runs.
function renderMatrix(rows) {
  const tb = $("#s-matrix"),
    ps = promptsShown();
  if (!rows.length || !ps.length) {
    tb.innerHTML = "";
    return;
  }
  const cols = rows.slice().sort((a, b) => (b.pass_rate || 0) - (a.pass_rate || 0));
  const best = Math.max(...cols.map(r => (r.checked ? pct(r.pass_rate) : -1))),
    fastest = Math.min(...cols.map(r => r.latency_s.median ?? Infinity));
  const cell = (r, p) => {
    const c = r.by_prompt[p.id];
    if (!c || !c.checked) return `<span class="mx-cell na" title="${T("No automatic check (grade by hand)")}">–</span>`;
    const k = c.passed === c.checked ? "ok" : c.passed ? "part" : "ko";
    return `<span class="mx-cell ${k}">${k === "ok" ? "✔" : k === "ko" ? "✘" : "◐"} ${c.passed}/${c.checked}</span>`;
  };
  tb.innerHTML =
    `<thead><tr><th class="mx-p">${T("Prompt")}</th>` +
    cols
      .map(
        r =>
          `<th class="mx-col"><b>${esc(scModel(r.model))}</b><span>` +
          `${esc(r.harness === "direct" ? T("no harness") : hlabel(r.harness))}</span></th>`
      )
      .join("") +
    `</tr></thead>` +
    `<tbody>` +
    `${ps
      .map(
        p =>
          `<tr data-prompt="${esc(p.id)}" tabindex="0"><td class="mx-p"><b>${esc(p.title)}</b><span>${esc(p.domain)}</span></td>` +
          cols.map(r => `<td>${cell(r, p)}</td>`).join("") +
          `</tr>`
      )
      .join("")}` +
    `</tbody>` +
    `<tfoot><tr><td class="mx-p">${T("Pass rate")}</td>${cols
      .map(r => {
        const v = r.checked ? pct(r.pass_rate) : null;
        return `<td><b class="${v != null && v === best ? "best" : ""}">${v == null ? "–" : v + " %"}</b></td>`;
      })
      .join("")}</tr>` +
    `<tr><td class="mx-p">${T("Median time")}</td>` +
    cols
      .map(r => {
        const m = r.latency_s.median;
        return `<td><b class="${m != null && m === fastest ? "best" : ""}">${m == null ? "–" : esc(scDur(m))}</b></td>`;
      })
      .join("") +
    `</tr></tfoot>`;
  // Click a row: open the Answers tab on that prompt.
  $$("#s-matrix tbody tr").forEach(tr => {
    const go = () => {
      state.scRep = {};
      showCompareTab("answers");
      $("#sc-prompt").value = tr.dataset.prompt;
    };
    tr.onclick = go;
    tr.onkeydown = e => {
      if (e.key === "Enter") go();
    };
  });
}
export function renderSummary() {
  const d = sum,
    rows = scored(),
    doms = $("#c-dom").value ? [$("#c-dom").value] : d.domains;
  const nRuns = rows.reduce((a, r) => a + r.runs, 0),
    nFail = rows.reduce((a, r) => a + r.failed, 0),
    mach = d.pc === ALL ? T("toutes les machines") : d.pcs.find(p => p.pc === d.pc) || {};
  // Cards: best compliance, fastest, best trade-off.
  const top = (f, better) => rows.filter(r => f(r) != null).sort((a, b) => better(f(a), f(b)) || b.runs - a.runs)[0];
  const conf = top(
      r => (r.checked ? r.pass_rate : null),
      (x, y) => y - x
    ),
    fast = top(
      r => r.latency_s.median,
      (x, y) => x - y
    ),
    comp = top(
      r => r.score,
      (x, y) => y - x
    );
  const card = (k, r, v, s, best) =>
    `<div class="kpi ${best ? "best" : ""}"><div class="k">${k}</div>` +
    `${r ? `<div class="v">${v}</div><div class="s" title="${esc(cfgName(r))}">${esc(cfgName(r))}</div><div class="s mut">${s}</div>` : '<div class="v mut">–</div>'}` +
    `</div>`;
  $("#s-cards").innerHTML = rows.length
    ? card(
        T("Le plus conforme"),
        conf,
        conf && pct(conf.pass_rate) + " %",
        conf && T`${conf.passed}/${conf.checked} essais contrôlés conformes`
      ) +
      card(
        T("Le plus rapide"),
        fast,
        fast && nf(fast.latency_s.median) + " s",
        fast && T`par réponse (médiane de ${fast.latency_s.n} essais)`
      ) +
      card(
        T("Meilleur compromis"),
        comp,
        comp && comp.score + " / 100",
        comp && T`score avec ${$("#s-w").value} % conformité / ${100 - $("#s-w").value} % rapidité`,
        true
      ) +
      T`<div class="kpi"><div class="k">Sur quoi porte la comparaison</div><div class="v">${nRuns} essais réussis</div><div class="s">${rows.length} configuration(s)${nFail ? T` · <span class="s-error">${nFail} échec(s)</span>` : ""}</div>` +
      `<div class="s mut">` +
      `${d.pc === ALL ? T("toutes les machines") : esc(mach.who || d.pc) + (mach.machine ? " · " + esc(mach.machine) : "")}` +
      `</div></div>`
    : "";
  const th = (k, l, cls = "") =>
    `<th class="sort ${cls} ${sSort.k === k ? "on" + (sSort.dir > 0 ? " asc" : "") : ""}" data-sort="${k}">${l}</th>`;
  $("#s-meta").innerHTML = !rows.length
    ? ""
    : (d.pc === ALL && d.pcs.length > 1
        ? T(
            '<span class="warn">Machines mélangées : le score de rapidité n\'a pas de sens, choisissez une machine.</span> '
          )
        : "") +
      (d.stale_hidden ? T`${d.stale_hidden} essai(s) « à refaire » masqué(s). ` : "") +
      T("Cliquer sur un titre de colonne pour trier.");
  if (!rows.length) {
    $("#s-table").innerHTML =
      T`<tr><td class="mut ws-normal">Pas encore de résultats avec ces filtres : lancer une campagne, choisir une autre machine, ou « Récupérer » dans l'onglet Historique et partage.</td></tr>`;
    $("#s-prof-card").classList.add("hide");
    $("#s-matrix").innerHTML = "";
    return;
  }
  sortRows(rows);
  renderMatrix(rows);
  $("#s-table").innerHTML =
    `<tr><th class="n">#</th>` +
    `${th("name", T("Configuration"))}${th("runs", T("Réussis"), "n")}${th("fail", T("Échecs"), "n")}${th("prompts", T("Prompts"), "n")}` +
    doms.map(x => th("dom:" + x, esc(dshort(x)), "hm")).join("") +
    th("pass", T("Conformité"), "n") +
    th("judge", T("AI judge"), "n") +
    th("lat", T("Durée"), "n") +
    th("tok", T("Tokens utilisés"), "n") +
    th("rev", T("Avis équipe")) +
    th("score", T("Score")) +
    `</tr>` +
    rows
      .map(
        (r, i) =>
          `<tr class="click" tabindex="0" data-key="${esc(r.key)}"><td class="n mut">${i + 1}</td>` +
          `<td class="cfg"><b>${esc(mname(r.model))}</b>` +
          `<span class="tag ${r.harness === "direct" ? "" : "h"}">${esc(hlabel(r.harness))}</span>` +
          `${r.cut ? T`<span class="tag w" title="Réponse coupée par la fenêtre de contexte">coupée ×${r.cut}</span>` : ""}${staleTag(r)}` +
          `<span class="rng">${esc(metaTxt(r.meta))}${allPcs() ? " · " + esc(who(r)) : ""}</span>` +
          `</td>` +
          `<td class="n ${r.runs < 3 ? "few" : ""}" title="${r.runs < 3 ? T("Moins de 3 essais : résultat fragile") : r.runs + T(" essais")}">` +
          `${r.runs}</td>` +
          `<td class="n">` +
          `${r.failed ? `<button class="lnk s-error" data-fail="${esc(r.key)}" title="${T("Voir les causes")}">${r.failed}</button>` : '<span class="mut">0</span>'}` +
          `</td>` +
          `<td class="n ${r.prompts < r.prompts_total ? "warn" : ""}" title="${r.prompts < r.prompts_total ? T("Prompts sans essai réussi (erreur, ou pas lancés)") : T("Tous les prompts ont au moins un essai réussi")}">` +
          `${r.prompts}/${r.prompts_total}</td>` +
          doms.map(x => domCell(r.domains[x])).join("") +
          `<td class="hm ${r.checked ? hmCls(pct(r.pass_rate)) : "u"}">` +
          `${r.checked ? pct(r.pass_rate) + " %" : "–"}</td>` +
          judgeCell(r.judge) +
          `<td class="n">${latCell(r.latency_s)}</td><td class="n">` +
          `${r.tokens_total == null ? "–" : kfmt(r.tokens_total)}${r.tokens_per_success ? `<span class="rng">${kfmt(r.tokens_per_success)}${T(" / réussite")}</span>` : ""}` +
          `</td>` +
          `<td>${revTxt(r.reviews)}</td><td>` +
          `${r.score == null ? '<span class="mut">–</span>' : `<span class="score"><i><b style="width:${r.score}%"></b></i>${r.score}</span>`}` +
          `</td></tr>`
      )
      .join("");
  $$("#s-table th[data-sort]").forEach(
    h =>
      (h.onclick = () => {
        const k = h.dataset.sort;
        sSort = sSort.k === k ? { k, dir: -sSort.dir } : { k, dir: ["name", "lat"].includes(k) ? 1 : -1 };
        renderSummary();
      })
  );
  $$("#s-table [data-fail]").forEach(
    b =>
      (b.onclick = e => {
        e.stopPropagation();
        fCause = "";
        showSub("fail");
      })
  );
  $$("#s-table tr[data-key]").forEach(tr => {
    const go = () => {
      $("#t-cfg").value = tr.dataset.key;
      showSub("det");
    };
    tr.onclick = go;
    tr.onkeydown = e => {
      if (e.key === "Enter") go();
    };
  });
  // Same model on several machines (without harness).
  const prof = d.machine_profile,
    pcs = d.pcs.filter(p => prof.some(m => m.pcs[p.pc]));
  $("#s-prof-card").classList.toggle("hide", !prof.length);
  if (prof.length)
    $("#s-prof").innerHTML =
      T`<tr><th>Modèle</th>${pcs.map(p => `<th class="n">` + `${esc(p.who)}${p.machine ? `<span class="rng">${esc(p.machine)}</span>` : ""}</th>`).join("")}</tr>` +
      prof
        .map(m => {
          const best = Math.max(...Object.values(m.pcs).map(x => x.tokens_per_s || 0));
          return (
            `<tr><td><b class="c-strong fw-510">${esc(mname(m.model))}</b></td>` +
            `${pcs
              .map(p => {
                const x = m.pcs[p.pc];
                return x
                  ? T`<td class="n ${x.tokens_per_s === best ? "win" : ""}">${nf(x.tokens_per_s)} tok/s<span class="rng">${nf(x.latency_s)} s · ${x.runs} essai(s)</span></td>`
                  : '<td class="n mut">—</td>';
              })
              .join("")}` +
            `</tr>`
          );
        })
        .join("");
}
function summaryTable() {
  const rows = sortRows(scored()),
    doms = $("#c-dom").value ? [$("#c-dom").value] : sum.domains;
  const head = [
    T("Configuration"),
    T("Machine"),
    T("Essais"),
    T("Prompts"),
    ...doms.map(dshort),
    T("Conformité (%)"),
    T("AI judge (/5)"),
    T("Durée médiane (s)"),
    T("Durée min (s)"),
    T("Durée max (s)"),
    T("Tokens/s"),
    T("Avis ✔"),
    T("Avis ✘"),
    T("Score"),
  ];
  const body = rows.map(r => [
    cfgName(r),
    who(r),
    r.runs,
    `${r.prompts}/${r.prompts_total}`,
    ...doms.map(x => {
      const c = r.domains[x];
      return !c.runs ? "—" : !c.checked ? T("à noter") : `${pct(c.passed / c.checked)} % (${c.passed}/${c.checked})`;
    }),
    r.checked ? pct(r.pass_rate) : "",
    r.judge && r.judge.score != null ? nf(r.judge.score) : "",
    r.latency_s.median == null ? "" : nf(r.latency_s.median),
    r.latency_s.min == null ? "" : nf(r.latency_s.min),
    r.latency_s.max == null ? "" : nf(r.latency_s.max),
    r.tokens_per_s.median == null ? "" : nf(r.tokens_per_s.median),
    r.reviews.ok,
    r.reviews.ko,
    r.score ?? "",
  ]);
  return { head, body };
}
function download(name, text, type) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function filtersText() {
  const sel = id => {
    const el = $(id);
    return el.selectedOptions[0]?.textContent || T("tous");
  };
  return T`Machine : ${sel("#c-pc")} · Harnais : ${sel("#c-harn")} · Domaine : ${sel("#c-dom")} · Version : ${sel("#c-group")}`;
}
export function exportMd() {
  const { head, body } = summaryTable(),
    cell = x => String(x).replace(/\|/g, "\\|");
  const md =
    T`# Soleur Bench — synthèse de la comparaison\n\n${new Date().toLocaleString(T("fr-FR"))}\n\n${filtersText()}\n\n` +
    T`Score : ${$("#s-w").value} % conformité, ${100 - $("#s-w").value} % rapidité. Conformité = part des essais qui passent les contrôles automatiques de format.\n\n` +
    `| ${head.map(cell).join(" | ")} |\n|${head.map(() => " --- ").join("|")}|\n` +
    body.map(r => `| ${r.map(cell).join(" | ")} |`).join("\n") +
    "\n";
  download(T("soleur-bench-synthese.md"), md, T("text/markdown;charset=utf-8"));
}
export function exportCsv() {
  const { head, body } = summaryTable(),
    cell = x => {
      let s = String(x);
      if (/^[=+\-@]/.test(s)) s = "'" + s;
      return `"${s.replace(/"/g, '""')}"`;
    };
  download(
    T("soleur-bench-synthese.csv"),
    "﻿" + [head, ...body].map(r => r.map(cell).join(";")).join("\r\n"),
    T("text/csv;charset=utf-8")
  );
}

// ---------- Gouvernance, nombres ----------
const ORIGIN = { europe: T("Europe"), usa: T("États-Unis"), chine: T("Chine") };
const metaTxt = m =>
  m && m.origin
    ? [m.maker, ORIGIN[m.origin] || m.origin, m.license].filter(Boolean).join(" · ")
    : T("origine inconnue (absent de config/catalog.yaml)");
const kfmt = v => (v == null ? "–" : v >= 1e6 ? nf(v / 1e6, 1) + " M" : v >= 1e4 ? nf(v / 1e3, 0) + " k" : nf(v, 0));
const mbGo = v => (v == null ? "–" : v >= 1024 ? nf(v / 1024, 1) + T(" Go") : nf(v, 0) + T(" Mo"));
const ratio = (b, a) => (a && b != null && a > 0 ? b / a : null);
const xTxt = x => (x == null ? "" : `×${nf(x, x >= 10 ? 0 : 1)}`);
// Generic sortable table: cols = [{k, l, v: r=>sort value, h: r=>html, cls}], sort state per table.
const tSort = {};
function sortable(el, cols, rows, def, onRow) {
  const st = (tSort[el] ??= { k: def.k, dir: def.dir });
  const c = cols.find(c => c.k === st.k) || cols[0];
  rows = [...rows].sort((a, b) => {
    const x = c.v ? c.v(a) : null,
      y = c.v ? c.v(b) : null;
    if (x == null && y == null) return 0;
    if (x == null) return 1;
    if (y == null) return -1;
    return (typeof x === "string" ? x.localeCompare(y) : x - y) * st.dir;
  });
  $(el).innerHTML =
    `<tr>` +
    `${cols.map(c => `<th class="${c.v ? "sort" : ""} ${c.cls || ""} ${st.k === c.k ? "on" + (st.dir > 0 ? " asc" : "") : ""}" ${c.v ? T`data-sk="${c.k}"` : ""}>${c.l}</th>`).join("")}` +
    `</tr>` +
    rows
      .map(
        (r, i) =>
          `<tr ${onRow ? T`class="click" tabindex="0" data-i="${i}"` : ""}>` +
          `${cols.map(c => `<td class="${c.cls || ""}">${c.h(r)}</td>`).join("")}</tr>`
      )
      .join("");
  $$(el + " th[data-sk]").forEach(
    h =>
      (h.onclick = () => {
        const k = h.dataset.sk;
        tSort[el] = st.k === k ? { k, dir: -st.dir } : { k, dir: def.asc?.includes(k) ? 1 : -1 };
        sortable(el, cols, rows, def, onRow);
      })
  );
  if (onRow)
    $$(el + " tr[data-i]").forEach(tr => {
      const go = () => onRow(rows[+tr.dataset.i]);
      tr.onclick = go;
      tr.onkeydown = e => {
        if (e.key === "Enter") go();
      };
    });
}
const cfgCell = r =>
  `<span class="cfg"><b>${esc(mname(r.model))}</b>` +
  `<span class="tag ${r.harness === "direct" ? "" : "h"}">${esc(hlabel(r.harness))}</span>` +
  `${staleTag(r)}</span>` +
  `<span class="rng">${esc(metaTxt(r.meta))}${allPcs() ? " · " + esc(who(r)) : ""}</span>`;
const openDetailOf = r => {
  $("#t-cfg").value = r.key;
  showSub("det");
};

// ---------- With / without harness ----------
export function renderHarnessView() {
  const rows = sum.rows.filter(r => !r.stale),
    pairs = [];
  for (const d of rows.filter(r => r.harness === "direct"))
    for (const h of rows.filter(r => r.harness !== "direct" && r.model === d.model && r.pc === d.pc))
      pairs.push({ d, h });
  if (!pairs.length) {
    $("#h-sum").innerHTML = "";
    $("#h-cards").innerHTML =
      T`<div class="card"><p class="mut m0">Pour comparer, il faut le même modèle lancé <b>sans harnais</b> et <b>avec un harnais</b> sur la même machine (préréglage « Avec / sans harnais » dans Nouvelle campagne).</p></div>`;
    return;
  }
  // Compared on the prompts tested on both sides only.
  const cmp = ({ d, h }) => {
    const ps = Object.keys(d.by_prompt).filter(p => h.by_prompt[p] && d.by_prompt[p].n && h.by_prompt[p].n);
    const agg = (r, k) => med(ps.map(p => r.by_prompt[p][k]));
    const conf = r => {
      const ck = ps.reduce((a, p) => a + r.by_prompt[p].checked, 0),
        ok = ps.reduce((a, p) => a + r.by_prompt[p].passed, 0);
      return ck ? { rate: ok / ck, ok, ck } : null;
    };
    const fail = r => {
      const all = Object.values(r.by_prompt);
      return { f: all.reduce((a, x) => a + x.failed, 0), n: all.reduce((a, x) => a + x.n + x.failed, 0) };
    };
    return {
      ps,
      lat: [agg(d, "latency_s"), agg(h, "latency_s")],
      tin: [agg(d, "tokens_in"), agg(h, "tokens_in")],
      tout: [agg(d, "tokens_out"), agg(h, "tokens_out")],
      calls: [1, agg(h, "llm_calls")],
      conf: [conf(d), conf(h)],
      fail: [fail(d), fail(h)],
    };
  };
  const all = pairs.map(p => ({ ...p, c: cmp(p) }));
  // Summary per harness: mean of the ratios over the models.
  const byH = {};
  for (const x of all) (byH[x.h.harness] ??= []).push(x);
  $("#h-sum").innerHTML = Object.entries(byH)
    .map(([h, xs]) => {
      const avg = f => {
        const v = xs.map(f).filter(v => v != null && isFinite(v));
        return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
      };
      const tin = avg(x => ratio(x.c.tin[1], x.c.tin[0])),
        lat = avg(x => ratio(x.c.lat[1], x.c.lat[0]));
      const dc = avg(x => (x.c.conf[0] && x.c.conf[1] ? 100 * (x.c.conf[1].rate - x.c.conf[0].rate) : null));
      const fl = xs.reduce((a, x) => a + x.c.fail[1].f, 0) - xs.reduce((a, x) => a + x.c.fail[0].f, 0);
      return (
        T`<div class="kpi"><div class="k">${esc(hlabel(h))} comparé à sans harnais (${xs.length} modèle${xs.length > 1 ? "s" : ""})</div>` +
        T`<div class="hx"><span><b>${tin == null ? "–" : xTxt(tin)}</b> tokens lus</span><span><b>${lat == null ? "–" : xTxt(lat)}</b> durée</span>` +
        T`<span><b class="${dc == null ? "" : dc >= 0 ? "s-success" : "s-error"}">${dc == null ? "–" : (dc >= 0 ? "+" : "−") + nf(Math.abs(dc), 0) + T(" pts")}</b> conformité</span>` +
        T`<span><b class="${fl > 0 ? "s-error" : ""}">${fl > 0 ? "+" : ""}${fl}</b> échec(s)</span></div></div>`
      );
    })
    .join("");
  const line = (lbl, a, b, fmt, mode) => {
    const x = ratio(b, a);
    let cls = "";
    if (x != null && mode) cls = (mode === "low" ? x <= 1 : x >= 1) ? "s-success" : "s-error";
    return (
      `<tr><td>${lbl}</td><td class="n">${fmt(a)}</td><td class="n">` +
      `${fmt(b)} ${x != null ? `<span class="${cls}">(${xTxt(x)})</span>` : ""}</td></tr>`
    );
  };
  const confFmt = c => (c ? `${pct(c.rate)} % <span class="rng">${c.ok}/${c.ck}</span>` : "–");
  $("#h-cards").innerHTML = all
    .map(({ d, h, c }) => {
      const dc = c.conf[0] && c.conf[1] ? pct(c.conf[1].rate) - pct(c.conf[0].rate) : null;
      return (
        `<div class="card"><div class="row row-between mb-6"><h2 class="m0">` +
        `${esc(mname(d.model))} <span class="mut fs14">· ${esc(who(d))}</span></h2>` +
        T`<span class="mut fs13">${c.ps.length} prompt(s) testé(s) des deux côtés</span></div>` +
        T`<div class="tw"><table class="st hv"><tr><th></th><th class="n">Sans harnais</th><th class="n">${esc(hlabel(h.harness))}</th></tr>` +
        T`<tr><td>Conformité (contrôles automatiques)</td><td class="n">${confFmt(c.conf[0])}</td><td class="n">${confFmt(c.conf[1])} ${dc != null ? T`<span class="${dc >= 0 ? "s-success" : "s-error"}">(${dc >= 0 ? "+" : "−"}${Math.abs(dc)} pts)</span>` : ""}</td></tr>` +
        T`<tr><td>Échecs (tous prompts)</td><td class="n">${c.fail[0].f}/${c.fail[0].n}</td><td class="n ${c.fail[1].f > c.fail[0].f ? "s-error" : ""}">${c.fail[1].f}/${c.fail[1].n}</td></tr>` +
        line(T("Durée d'une réponse (médiane)"), c.lat[0], c.lat[1], v => (v == null ? "–" : nf(v) + " s"), "low") +
        line(T("Tokens lus par essai (médiane)"), c.tin[0], c.tin[1], kfmt, "low") +
        line(T("Tokens écrits par essai (médiane)"), c.tout[0], c.tout[1], kfmt, "") +
        T`<tr><td>Appels au modèle par essai</td><td class="n">1</td><td class="n">${c.calls[1] == null ? "–" : nf(c.calls[1], 0)}</td></tr>` +
        line(T("Tokens par réussite (tous prompts)"), d.tokens_per_success, h.tokens_per_success, kfmt, "low") +
        `</table></div></div>`
      );
    })
    .join("");
}

// ---------- Hardware and cost ----------
export function renderHardware() {
  const rows = sum.rows.filter(r => r.runs);
  const measured = rows.some(r => r.cpu_pct.n || r.gpu_util_pct.n);
  $("#m-meta").innerHTML =
    (measured
      ? ""
      : T(
          "<span class=\"warn\">Charge CPU / GPU pas encore mesurée sur ces essais : elle l'est pour les campagnes lancées avec cette version de l'app.</span> "
        )) +
    T(
      "Tokens utilisés = tokens lus + écrits, sur tous les essais réussis. Par réussite = total ÷ nombre d'essais conformes (le « coût par tâche réussie » du document Benchmark). "
    ) +
    T("Sans carte graphique : regarder la RAM du modèle et la charge CPU.");
  const spr = (s, f) => (s && s.n ? f(s.median) : "–");
  sortable(
    "#m-table",
    [
      { k: "name", l: T("Configuration"), v: r => cfgName(r).toLowerCase(), h: cfgCell },
      {
        k: "runs",
        l: T("Réussis"),
        cls: "n",
        v: r => r.runs,
        h: r => `<span class="${r.runs < 3 ? "few" : ""}">${r.runs}</span>`,
      },
      {
        k: "tot",
        l: T("Tokens utilisés"),
        cls: "n",
        v: r => r.tokens_total,
        h: r =>
          kfmt(r.tokens_total) +
          (r.tokens_estimated
            ? ' <span class="mut" title="Une partie estimée (~4 caractères par token)">~</span>'
            : ""),
      },
      {
        k: "per",
        l: T("Tokens / essai"),
        cls: "n",
        v: r => (r.tokens_in.median || 0) + (r.tokens_out.median || 0),
        h: r =>
          r.tokens_in.n
            ? T`${kfmt((r.tokens_in.median || 0) + (r.tokens_out.median || 0))}<span class="rng">${kfmt(r.tokens_in.median)} lus · ${kfmt(r.tokens_out.median)} écrits</span>`
            : "–",
      },
      {
        k: "succ",
        l: T("Tokens / réussite"),
        cls: "n",
        v: r => r.tokens_per_success,
        h: r =>
          r.tokens_per_success == null
            ? T('<span class="mut" title="Aucun essai conforme, ou pas de contrôle automatique">–</span>')
            : kfmt(r.tokens_per_success),
      },
      { k: "lat", l: T("Durée"), cls: "n", v: r => r.latency_s.median, h: r => latCell(r.latency_s) },
      { k: "tps", l: T("Tokens/s"), cls: "n", v: r => r.tokens_per_s.median, h: r => spr(r.tokens_per_s, v => nf(v)) },
      {
        k: "vram",
        l: T("VRAM du modèle"),
        cls: "n",
        v: r => r.vram_mb.median,
        h: r =>
          r.vram_mb.n
            ? `${mbGo(r.vram_mb.median)}${r.gpu_pct.n ? T`<span class="rng ${r.gpu_pct.median < 100 ? "warn" : ""}">${nf(r.gpu_pct.median, 0)} % sur le GPU</span>` : ""}`
            : "–",
      },
      { k: "ram", l: T("RAM du modèle"), cls: "n", v: r => r.ram_model_mb.median, h: r => spr(r.ram_model_mb, mbGo) },
      { k: "cpu", l: T("CPU moyen"), cls: "n", v: r => r.cpu_pct.median, h: r => spr(r.cpu_pct, v => nf(v, 0) + " %") },
      {
        k: "gpu",
        l: T("GPU moyen"),
        cls: "n",
        v: r => r.gpu_util_pct.median,
        h: r => spr(r.gpu_util_pct, v => nf(v, 0) + " %"),
      },
      {
        k: "peak",
        l: T("VRAM machine (pic)"),
        cls: "n",
        v: r => r.vram_peak_mb.max,
        h: r => (r.vram_peak_mb.n ? mbGo(r.vram_peak_mb.max) : "–"),
      },
    ],
    rows,
    { k: "succ", dir: 1, asc: ["name", "succ", "lat", "per", "tot", "vram", "ram", "cpu", "gpu", "peak"] },
    openDetailOf
  );
}

// ---------- Échecs ----------
let fCause = "";
export function renderFailures() {
  const rows = sum.rows,
    fl = sum.failures,
    tried = rows.reduce((a, r) => a + r.runs + r.failed, 0),
    nf_ = fl.length;
  const C = Object.fromEntries(sum.causes.map(c => [c.code, c])),
    by = {};
  for (const f of fl) by[f.cause] = (by[f.cause] || 0) + 1;
  const top = Object.entries(by).sort((a, b) => b[1] - a[1]);
  $("#f-cards").innerHTML =
    T`<div class="kpi"><div class="k">Taux d'échec</div><div class="v ${nf_ ? "s-error" : ""}">${tried ? nf((100 * nf_) / tried, 0) + " %" : "–"}</div><div class="s mut">${nf_} essai(s) en échec sur ${tried} tentés</div></div>` +
    T`<div class="kpi"><div class="k">Cause n° 1</div><div class="v fs16">${top.length ? esc(C[top[0][0]].label) : "–"}</div><div class="s mut">${top.length ? top[0][1] + T(" échec(s)") : T("aucun échec")}</div></div>` +
    T`<div class="kpi"><div class="k">Configurations touchées</div><div class="v">${rows.filter(r => r.failed).length}/${rows.length}</div><div class="s mut">modèle × harnais × machine</div></div>`;
  $("#f-causes").innerHTML = top.length
    ? top
        .map(
          ([c, n]) =>
            T`<button class="fc ${fCause === c ? "on" : ""}" data-fc="${c}"><span class="lbl"><b>${esc(C[c].label)}</b><span class="rng">Que faire : ${esc(C[c].todo)}</span></span>` +
            `<span class="track"><i style="width:${(100 * n) / top[0][1]}%"></i></span><span class="v">` +
            `${n} <span class="mut">(${nf((100 * n) / nf_, 0)} %)</span></span></button>`
        )
        .join("")
    : T('<p class="mut m0">Aucun échec avec ces filtres.</p>');
  $$("#f-causes [data-fc]").forEach(
    b =>
      (b.onclick = () => {
        fCause = fCause === b.dataset.fc ? "" : b.dataset.fc;
        renderFailures();
      })
  );
  sortable(
    "#f-table",
    [
      { k: "name", l: T("Configuration"), v: r => cfgName(r).toLowerCase(), h: cfgCell },
      { k: "tried", l: T("Tentés"), cls: "n", v: r => r.runs + r.failed, h: r => r.runs + r.failed },
      {
        k: "failed",
        l: T("Échecs"),
        cls: "n",
        v: r => r.failed,
        h: r => `<span class="${r.failed ? "s-error" : "mut"}">${r.failed}</span>`,
      },
      {
        k: "rate",
        l: T("Taux"),
        cls: "n",
        v: r => r.failed / (r.runs + r.failed || 1),
        h: r => (r.failed ? nf((100 * r.failed) / (r.runs + r.failed), 0) + " %" : "0 %"),
      },
      {
        k: "causes",
        l: T("Causes"),
        h: r =>
          Object.entries(r.causes)
            .map(([c, n]) => `<span class="tag w">${esc(C[c]?.label || c)} ×${n}</span>`)
            .join(" ") || '<span class="mut">–</span>',
      },
    ],
    rows.filter(r => r.failed || !fCause),
    { k: "failed", dir: -1, asc: ["name"] },
    openDetailOf
  );
  const list = fl.filter(f => !fCause || f.cause === fCause),
    titles = Object.fromEntries(sum.prompts.map(p => [p.id, p.title]));
  $("#f-list-t").textContent = fCause ? T`Détail des échecs : ${C[fCause].label}` : T("Détail des échecs");
  $("#f-list").innerHTML = list.length
    ? T`<tr><th>Configuration</th><th>Prompt</th><th class="n">Essai</th><th>Cause</th><th>Message</th></tr>` +
      list
        .map(
          f =>
            `<tr><td>${esc(mname(f.model))} <span class="tag ${f.harness === "direct" ? "" : "h"}">` +
            `${esc(hlabel(f.harness))}</span>` +
            `${allPcs() ? `<span class="rng">${esc(f.who)}</span>` : ""}</td>` +
            `<td class="ws-normal">${esc(titles[f.prompt_id] || f.prompt_id)}</td><td class="n">` +
            `${f.repetition ?? "–"}</td><td><span class="tag w">${esc(f.cause_label)}</span></td>` +
            `<td class="ck c-1">${esc(f.error)}</td></tr>`
        )
        .join("")
    : T('<tr><td class="mut">Aucun échec.</td></tr>');
}

// Runs once, from main.js, when every module is loaded: event bindings of this file.
export function initCompare() {
  // Compare, advanced view: filters, score weight, exports, duel, config details, sub-tabs
  ["c-dom", "c-pc", "c-group", "c-harn", "c-stale", "c-orig"].forEach(
    id => ($("#" + id).onchange = () => loadCompare())
  );
  $("#s-w").oninput = () => {
    renderSummary();
    fillCfgSelects();
  };
  $("#s-md").onclick = exportMd;
  $("#s-csv").onclick = exportCsv;
  $$(".subnav [data-sub]").forEach(b => (b.onclick = () => showSub(b.dataset.sub)));
}
