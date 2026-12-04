// Usage tab: tokens burned and money spent on Scaleway by the team, ranking per person and per model (/api/usage).
import { $, $$, api, esc, mname } from "../core.js";

let data = null,
  sortPeople = { k: "total_tokens", dir: -1 },
  sortModels = { k: "total_tokens", dir: -1 };

// 11 128 533 -> "11.1M", 45 210 -> "45.2k": big numbers readable at a glance (exact value in the title).
const tok = n =>
  n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 1 : 2) + "M" : n >= 1e3 ? (n / 1e3).toFixed(n >= 1e4 ? 0 : 1) + "k" : String(n);
const exact = n => Number(n).toLocaleString("en-US");
const usd = v => (v > 0 ? "$" + v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: v < 1 ? 4 : 2 }) : "$0");
const eur = v => "€" + (v / (data.eur_to_usd || 1.15)).toLocaleString("en-US", { maximumFractionDigits: 2, minimumFractionDigits: 2 });
const pct = (a, b) => (b ? Math.round((100 * a) / b) : 0);

export async function loadUsage() {
  try {
    data = await api("/api/usage");
  } catch (e) {
    $("#us-kpis").innerHTML = `<p class="msg">${esc(e.message)}</p>`;
    return;
  }
  renderKpis();
  renderPeople();
  renderModels();
}

function kpi(k, v, s, title = "", best = false) {
  return (
    `<div class="kpi ${best ? "best" : ""}"><div class="k">${k}</div>` +
    `<div class="v"${title ? ` title="${esc(title)}"` : ""}>${v}</div><div class="s">${s}</div></div>`
  );
}

function renderKpis() {
  const t = data.total;
  if (!t.runs) {
    $("#us-kpis").innerHTML = "";
    return;
  }
  const byTok = data.people[0],
    byCost = [...data.people].sort((a, b) => b.total_cost - a.total_cost)[0];
  $("#us-kpis").innerHTML =
    kpi(
      T("Tokens burned"),
      esc(tok(t.total_tokens)),
      T`${esc(tok(t.tokens))} by the models · ${esc(tok(t.judge_tokens))} by the AI judge`,
      exact(t.total_tokens) + " tokens",
      true
    ) +
    kpi(
      T("Spent on Scaleway"),
      esc(usd(t.total_cost)),
      T`≈ ${esc(eur(t.total_cost))} · AI judge ${esc(usd(t.judge_cost))} of it`
    ) +
    kpi(
      T("Biggest burner"),
      esc(byTok.who),
      T`${esc(tok(byTok.total_tokens))} tokens · ${pct(byTok.total_tokens, t.total_tokens)} % of the team`
    ) +
    (byCost && byCost.total_cost > 0
      ? kpi(
          T("Most expensive"),
          esc(byCost.who),
          T`${esc(usd(byCost.total_cost))} · ${pct(byCost.total_cost, t.total_cost)} % of the bill`
        )
      : kpi(T("Most expensive"), "–", T("Nothing paid yet")));
  $("#us-meta").textContent =
    T`${exact(t.runs)} runs · ${t.campaigns} campaign(s) · ${t.people} person(s) · ${t.grades} AI judge grade(s).` +
    " " +
    T("Click a column title to sort.");
}

// Sortable table: cols = [key, header, numeric?]; a click on a header sorts by it (again = other direction).
function head(cols, s) {
  return (
    "<thead><tr>" +
    cols
      .map(
        ([k, h, n]) =>
          `<th class="${n ? "n " : ""}${k ? "sort" : ""}${s.k === k ? " on" + (s.dir > 0 ? " asc" : "") : ""}"` +
          `${k ? ` data-sort="${k}"` : ""}>${h}</th>`
      )
      .join("") +
    "</tr></thead>"
  );
}
const sorted = (rows, s) =>
  [...rows].sort((a, b) => {
    const x = a[s.k],
      y = b[s.k];
    return (typeof x === "string" ? x.localeCompare(y) : x - y) * s.dir;
  });
function bindSort(sel, s, redraw) {
  $$(`${sel} th[data-sort]`).forEach(
    th =>
      (th.onclick = () => {
        const k = th.dataset.sort;
        if (s.k === k) s.dir = -s.dir;
        else Object.assign(s, { k, dir: ["who", "model"].includes(k) ? 1 : -1 });
        redraw();
      })
  );
}
const empty = msg =>
  `<tbody><tr><td><div class="empty"><p>${msg}</p>` +
  `<button class="sec" type="button" data-go="new">${T("New campaign")}</button></div></td></tr></tbody>`;
// Share of the team total, as a small bar (a <meter>: no inline style needed).
const share = (v, total) =>
  `<span class="us-share"><meter min="0" max="100" value="${pct(v, total)}"></meter><span>${pct(v, total)} %</span></span>`;

function renderPeople() {
  const t = data.total;
  if (!data.people.length) {
    $("#us-people").innerHTML = empty(T("No run yet: launch a campaign or fetch the team results."));
    return;
  }
  const cols = [
    ["", "#", true],
    ["who", T("Person")],
    ["campaigns", T("Campaigns"), true],
    ["runs", T("Runs"), true],
    ["tokens", T("Models' tokens"), true],
    ["judge_tokens", T("AI judge tokens"), true],
    ["total_tokens", T("Total tokens")],
    ["total_cost", T("Scaleway cost")],
  ];
  $("#us-people").innerHTML =
    head(cols, sortPeople) +
    "<tbody>" +
    sorted(data.people, sortPeople)
      .map(
        (p, i) =>
          `<tr><td class="n mut">${i + 1}</td>` +
          `<td><b class="c-strong">${esc(p.who)}</b>${p.me ? ` <span class="tag">${T("you")}</span>` : ""}` +
          `<span class="rng">${T`${p.pcs} PC(s)`}</span></td>` +
          `<td class="n">${p.campaigns}</td>` +
          `<td class="n">${exact(p.runs)}${p.errors ? `<span class="rng s-error">${T`${p.errors} failed`}</span>` : ""}</td>` +
          `<td class="n" title="${T`${exact(p.tokens_in)} in · ${exact(p.tokens_out)} out`}">${tok(p.tokens)}</td>` +
          `<td class="n" title="${T`${p.grades} grade(s)`}">${tok(p.judge_tokens)}</td>` +
          `<td title="${exact(p.total_tokens)}"><b>${tok(p.total_tokens)}</b>${share(p.total_tokens, t.total_tokens)}</td>` +
          `<td title="${T`models ${usd(p.cost)} · AI judge ${usd(p.judge_cost)}`}"><b>${usd(p.total_cost)}</b>` +
          `<span class="rng">≈ ${eur(p.total_cost)}</span>${share(p.total_cost, t.total_cost)}</td></tr>`
      )
      .join("") +
    "</tbody>";
  bindSort("#us-people", sortPeople, renderPeople);
}

function renderModels() {
  if (!data.models.length) {
    $("#us-models").innerHTML = "";
    return;
  }
  const cols = [
    ["model", T("Model")],
    ["people", T("People"), true],
    ["runs", T("Runs"), true],
    ["tokens", T("Tokens"), true],
    ["cost", T("Cost of the runs"), true],
    ["judge_cost", T("AI judge on its answers"), true],
  ];
  $("#us-models").innerHTML =
    head(cols, sortModels) +
    "<tbody>" +
    sorted(data.models, sortModels)
      .map(
        m =>
          `<tr><td><b class="c-strong">${esc(mname(m.model))}</b> ` +
          `<span class="tag ${m.cloud ? "h" : ""}">` +
          `${m.paid ? T("Scaleway") : m.cloud ? T("Scaleway, price unknown") : T("local, free")}</span></td>` +
          `<td class="n">${m.people}</td><td class="n">${exact(m.runs)}</td>` +
          `<td class="n" title="${T`${exact(m.tokens_in)} in · ${exact(m.tokens_out)} out`}">${tok(m.tokens)}</td>` +
          `<td class="n">${m.paid ? usd(m.cost) : `<span class="mut">${m.cloud ? "?" : "$0"}</span>`}</td>` +
          `<td class="n" title="${T`${exact(m.judge_tokens)} tokens · ${m.grades} grade(s)`}">` +
          `${m.judge_cost > 0 ? usd(m.judge_cost) : '<span class="mut">–</span>'}</td></tr>`
      )
      .join("") +
    "</tbody>";
  bindSort("#us-models", sortModels, renderModels);
}
