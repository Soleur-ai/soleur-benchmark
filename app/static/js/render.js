// Rendering of model answers (JSON, Markdown, HTML preview, files, checks).
import { esc, note } from "./core.js";

// ---------- Answer formatting (JSON, Markdown, HTML) ----------
const label = k => {
  const s = String(k).replace(/_/g, " ");
  return s.charAt(0).toUpperCase() + s.slice(1);
};
const cell = v =>
  v === true
    ? T('<span class="s-success">✔ oui</span>')
    : v === false
      ? T('<span class="s-error">✘ non</span>')
      : v == null
        ? "–"
        : typeof v === "object"
          ? jsonView(v)
          : inline(String(v)).replace(/\n/g, "<br>");
function inline(t) {
  return esc(t)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
    .replace(/(^|[\s(])\*([^*\s][^*]*?)\*(?=[\s).,;:!?]|$)/g, "$1<i>$2</i>")
    .replace(/(^|[\s(])_([^_\s][^_]*?)_(?=[\s).,;:!?]|$)/g, "$1<i>$2</i>");
}
function jsonView(v) {
  if (Array.isArray(v)) {
    if (!v.length) return T('<p class="mut">(liste vide)</p>');
    if (v.every(x => x === null || typeof x !== "object"))
      return `<ol class="ans-l">${v.map(x => `<li>${cell(x)}</li>`).join("")}</ol>`;
    if (v.every(x => x && typeof x === "object" && !Array.isArray(x))) {
      const keys = [...new Set(v.flatMap(Object.keys))];
      const long = keys.filter(k => v.some(x => typeof x[k] === "string" && x[k].length > 90));
      if (!long.length)
        return (
          `<table class="ans-t"><tr>${keys.map(k => `<th>${esc(label(k))}</th>`).join("")}</tr>` +
          v.map(x => `<tr>${keys.map(k => `<td>${cell(x[k])}</td>`).join("")}</tr>`).join("") +
          `</table>`
        );
      const short = keys.filter(k => !long.includes(k));
      return v
        .map(
          (x, i) =>
            `<div class="ans-card"><div class="ans-head"><span class="ans-n">${i + 1}</span>` +
            short.map(k => `<span><span class="mut">${esc(label(k))} :</span> ${cell(x[k])}</span>`).join("") +
            `</div>` +
            long
              .map(k => `<div class="ans-f"><span class="mut">${esc(label(k))}</span><p>${cell(x[k])}</p></div>`)
              .join("") +
            `</div>`
        )
        .join("");
    }
  }
  if (v && typeof v === "object")
    return `<dl class="ans-d">${Object.entries(v)
      .map(([k, x]) => `<dt>${esc(label(k))}</dt><dd>${cell(x)}</dd>`)
      .join("")}</dl>`;
  return cell(v);
}
function md(src) {
  const L = src.replace(/\r/g, "").split("\n"),
    out = [];
  let i = 0,
    para = [];
  const flush = () => {
    if (para.length) {
      out.push(`<p>${para.map(inline).join("<br>")}</p>`);
      para = [];
    }
  };
  const isRow = l => /^\s*\|.*\|\s*$/.test(l),
    cells = l =>
      l
        .trim()
        .replace(/^\||\|$/g, "")
        .split("|")
        .map(c => c.trim());
  while (i < L.length) {
    const l = L[i];
    let m;
    if ((m = l.match(/^\s*```(\w*)/))) {
      flush();
      const buf = [];
      i++;
      while (i < L.length && !/^\s*```/.test(L[i])) buf.push(L[i++]);
      i++;
      out.push(`<pre class="ans-code">${esc(buf.join("\n"))}</pre>`);
      continue;
    }
    if (isRow(l) && i + 1 < L.length && /^\s*\|?\s*:?-{2,}/.test(L[i + 1])) {
      flush();
      const head = cells(l);
      i += 2;
      const rows = [];
      while (i < L.length && isRow(L[i])) rows.push(cells(L[i++]));
      out.push(
        `<table class="ans-t"><tr>${head.map(h => `<th>${inline(h)}</th>`).join("")}</tr>` +
          `${rows.map(r => `<tr>${r.map(c => `<td>${inline(c)}</td>`).join("")}</tr>`).join("")}` +
          `</table>`
      );
      continue;
    }
    if ((m = l.match(/^\s*(#{1,6})\s+(.*)/))) {
      flush();
      out.push(`<h4>${inline(m[2].replace(/#+\s*$/, ""))}</h4>`);
      i++;
      continue;
    }
    if (/^\s*[-*•+]\s+/.test(l)) {
      flush();
      const it = [];
      while (i < L.length && /^\s*[-*•+]\s+/.test(L[i])) it.push(L[i++].replace(/^\s*[-*•+]\s+/, ""));
      out.push(`<ul class="ans-l">${it.map(x => `<li>${inline(x)}</li>`).join("")}</ul>`);
      continue;
    }
    if (/^\s*\d+[.)]\s+/.test(l)) {
      flush();
      const it = [];
      while (i < L.length && /^\s*\d+[.)]\s+/.test(L[i])) it.push(L[i++].replace(/^\s*\d+[.)]\s+/, ""));
      out.push(`<ol class="ans-l">${it.map(x => `<li>${inline(x)}</li>`).join("")}</ol>`);
      continue;
    }
    if (/^\s*(-{3,}|\*{3,})\s*$/.test(l)) {
      flush();
      out.push("<hr>");
      i++;
      continue;
    }
    if (!l.trim()) {
      flush();
      i++;
      continue;
    }
    para.push(l);
    i++;
  }
  flush();
  return out.join("");
}
function parseJSON(t) {
  const f = t.match(/```(?:json)?\s*\n([\s\S]*?)```/i),
    body = (f ? f[1] : t).trim();
  if (!/^[\[{]/.test(body)) return undefined;
  try {
    return JSON.parse(body);
  } catch {
    return undefined;
  }
}
// A preview's links resolve against the app's address (srcdoc frame): clicking "#pricing", "contact.html" or a form
// button would load the app inside the preview. This guard, put first in the page, scrolls to "#anchor" links and
// ignores the other links and form submits. Capture phase: it runs before the page's own scripts.
const PREVIEW_GUARD =
  "<script>(function(){" +
  'document.addEventListener("click",function(e){var a=e.target.closest&&e.target.closest("a[href]");if(!a)return;' +
  'var h=a.getAttribute("href")||"";if(/^javascript:/i.test(h))return;e.preventDefault();' +
  'if(h==="#"){window.scrollTo({top:0,behavior:"smooth"});return;}' +
  'if(h.charAt(0)==="#"){var id=decodeURIComponent(h.slice(1));' +
  'var t=document.getElementById(id)||document.getElementsByName(id)[0];if(t)t.scrollIntoView({behavior:"smooth"});}},true);' +
  'document.addEventListener("submit",function(e){e.preventDefault();},true);' +
  "})();</script>";
// The guard goes right after <head> (or <html>, or the doctype): never before the doctype, which would change how
// the page is drawn (quirks mode).
function previewDoc(html) {
  const s = String(html || "");
  const m = s.match(/<head\b[^>]*>/i) || s.match(/<html\b[^>]*>/i) || s.match(/<!doctype[^>]*>/i);
  return m ? s.slice(0, m.index + m[0].length) + PREVIEW_GUARD + s.slice(m.index + m[0].length) : PREVIEW_GUARD + s;
}
// Formatted answer + "Raw" button to see the exact text sent back by the model.
// Files written by the harness in its work folder (the deliverable is sometimes written instead of printed).
export function filesView(fs) {
  const files = Object.entries((fs && fs.files) || {}),
    skipped = (fs && fs.skipped) || [];
  if (!files.length && !skipped.length) return "";
  return (
    T`<h3 class="mt-12 mb-4 fs14">Fichiers produits par le harnais (${files.length})</h3>` +
    files
      .map(
        ([p, t]) =>
          T`<details class="resp"><summary><code>${esc(p)}</code><span class="meta">${esc(t.length)} caractères</span></summary>` +
          (/\.html?$/i.test(p)
            ? T`<div class="prevwrap"><button class="sec prevopen" data-preview>Ouvrir l'aperçu en grand ↗</button><iframe class="ans-html" sandbox="allow-scripts" loading="lazy" srcdoc="${esc(previewDoc(t))}" title="Aperçu de ${esc(p)}"></iframe></div>`
            : "") +
          `<pre>${esc(t)}</pre></details>`
      )
      .join("") +
    (skipped.length ? T`<p class="mut mt-4 mb-0">Non gardés : ${skipped.map(esc).join(", ")}</p>` : "")
  );
}
export function answer(text) {
  // Old harness answers: color codes and tool log ("> build · …", "✱ Grep", "→ Read").
  const t = String(text || "")
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/(\x1b|␛)\[[0-9;?]*[A-Za-z]/g, "")
    .split("\n")
    .filter(l => !/^\s*(> \S+ · \S+|✱ |→ |\$ )/.test(l))
    .join("\n")
    .trim();
  if (!t) return T('<p class="mut">(réponse vide)</p>');
  let view;
  const j = parseJSON(t),
    html = t.match(/```html\s*\n([\s\S]*?)```/i)?.[1] || (/^\s*(<!doctype html|<html)/i.test(t) ? t : null);
  if (j !== undefined) view = jsonView(j);
  else if (html)
    view =
      T`<div class="prevwrap"><button class="sec prevopen" data-preview title="Ouvre la page générée en plein écran dans un nouvel onglet">Ouvrir l'aperçu en grand ↗</button>` +
      `<iframe class="ans-html" sandbox="allow-scripts" loading="lazy" srcdoc="${esc(previewDoc(html))}" title="Aperçu de la page">` +
      `</iframe></div>`;
  else view = md(t);
  return (
    T`<div class="answ"><button class="rawtog" data-raw title="Voir le texte exact renvoyé par le modèle">Brut</button>` +
    `<div class="ans">${view}</div><pre class="hide">${esc(t)}</pre></div>`
  );
}

const CHECK_LABEL = {
  json_valid: () => T("réponse en JSON valide"),
  json_array: v => (v && v.len ? T`tableau JSON de ${v.len} éléments` : T("tableau JSON")),
  item_max_chars: v => T`chaque élément ≤ ${v} caractères`,
  json_objects_keys: v => T`chaque objet a les clés ${v.join(", ")}`,
  keys_exact: v => T`chaque objet a exactement les clés ${v.join(", ")}`,
  field_max_words: v => T`champ « ${v.field} » ≤ ${v.max} mots`,
  max_words: v => T`réponse ≤ ${v} mots`,
  contains_all: v => T`contient : ${v.join(", ")}`,
  contains_any: v => T`contient au moins un de : ${v.join(", ")}`,
  numbers_all: v => T`contient tous ces nombres : ${v.map(n => n.toLocaleString(T("fr-FR"))).join(" · ")}`,
  numbers_any: v => T`contient au moins un de ces nombres : ${v.join(", ")}`,
  min_bullets: v => T`au moins ${v} lignes à puces`,
  min_table_rows: v => T`au moins ${v} lignes de tableau`,
  table_rows_info: v => T`informatif : nombre de lignes de tableau (${v} attendues), ne compte pas`,
  bool_field: v => T`le champ « ${v} » est un vrai booléen`,
  // Readable pattern: "5\s*(à|a|-|–)\s*10\s*jours" -> "5 à 10 jours".
  regex: v =>
    T`contient une formulation du type « ${String(v)
      .replace(/\\s[*+?]?/g, " ")
      .replace(/\(\?:?/g, "(")
      .replace(/\(([^|()]*)\|[^()]*\)/g, "$1")
      .replace(/[\\^$]/g, "")
      .replace(/\s+/g, " ")
      .trim()} »`,
  sql_sqlite: v =>
    T("script exécuté dans SQLite ; lignes minimales : ") +
    Object.entries(v)
      .map(([t, [n]]) => `${t} ≥ ${n}`)
      .join(", "),
  landing_html: () => T("13 contrôles textuels sur la page HTML (rendu à juger à l'œil)"),
  file_exists: v => T`le harnais a produit un fichier « ${v} »`,
};
export function checkText(c) {
  const [k, v] = Object.entries(c).find(([k]) => k !== "file") || ["?", null];
  return (
    (CHECK_LABEL[k] ? CHECK_LABEL[k](v) : `${k} : ${JSON.stringify(v)}`) +
    (c.file ? T` — dans les fichiers « ${c.file} »` : "")
  );
}

// Runs once, from main.js, when every module is loaded: event bindings of this file.
export function initRender() {
  // HTML page made by a model, opened in a new tab: always in an isolated frame (sandbox without
  // allow-same-origin), so its JavaScript cannot call the API of the app.
  document.addEventListener("click", e => {
    const b = e.target.closest("[data-preview]");
    if (!b) return;
    const src = b.parentElement.querySelector("iframe")?.getAttribute("srcdoc") || "";
    const page =
      T`<!doctype html><meta charset="utf-8"><title>Aperçu — page générée par le modèle</title>` +
      T`<style>html,body{margin:0;height:100%}iframe{border:0;width:100%;height:100%;display:block}</style>` +
      `<iframe sandbox="allow-scripts" srcdoc="${esc(src)}"></iframe>`;
    const url = URL.createObjectURL(new Blob([page], { type: "text/html" }));
    if (!window.open(url, "_blank"))
      note(
        T("Aperçu bloqué"),
        T("Le navigateur a bloqué l'ouverture d'un nouvel onglet : autorisez les fenêtres pour cette page.")
      );
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  });
  document.addEventListener("click", e => {
    const b = e.target.closest("[data-raw]");
    if (!b) return;
    const w = b.parentElement,
      ans = w.querySelector(".ans");
    const showRaw = !ans.classList.contains("hide");
    ans.classList.toggle("hide", showRaw);
    w.querySelector(":scope>pre").classList.toggle("hide", !showRaw);
    b.textContent = showRaw ? T("Mis en forme") : T("Brut");
  });
}
