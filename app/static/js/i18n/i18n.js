// Interface translation: English by default, EN / FR button in the sidebar (choice kept in the browser).
//
// The interface is written in two languages: older texts in French, newer ones in English. So there are two
// dictionaries, one per direction, and the page only loads the one of the chosen language:
//   i18n-en.js (English mode): French text -> English, sections
//     js   : JavaScript texts passed through T("...") or T`... ${x} ...` ({0}, {1}… = values)
//     html : blocks of the fixed HTML (HTML content of the block, spaces collapsed)
//     srv  : messages of the Python server and texts of config/*.yaml ({0}, {1}… = variable parts)
//   i18n-fr.js (French mode): English text -> French, sections
//     js   : same as above, for English texts passed through T(...)
//     html : same as above, for English blocks of the fixed HTML (including the ones marked translate="no")
//     text : any English text shown in the page (written by the JavaScript, sent by the server, title / placeholder
//            attributes), matched on the whole text; {0}, {1}… = variable parts
// A text without a translation stays as written: nothing breaks, just add the entry.
// Never translate a value compared in code or sent to the server (statuses, ids).
(function () {
  "use strict";
  let lang = "en";
  try { lang = localStorage.getItem("lang") === "fr" ? "fr" : "en"; } catch (e) { /* storage blocked: English */ }
  const EN = lang === "en";
  const D = (EN ? window.I18N_EN : window.I18N_FR) || {};
  const JS = D.js || {}, HTML = D.html || {}, SRV = (EN ? D.srv : D.text) || {};
  document.documentElement.lang = lang;

  const fill = (s, vals) => s.replace(/\{(\d+)\}/g, (m, i) => (+i < vals.length ? String(vals[+i]) : m));

  // T("text") or T`text ${value}`: the translation in the chosen language if there is one, else the text as written.
  function T(strs, ...vals) {
    if (typeof strs === "string") return JS[strs] != null ? JS[strs] : strs;
    const key = strs.map((s, i) => s + (i < vals.length ? "{" + i + "}" : "")).join("");
    if (JS[key] != null) return fill(JS[key], vals);
    let out = strs[0];
    for (let i = 0; i < vals.length; i++) out += String(vals[i]) + strs[i + 1];
    return out;
  }

  // Messages du serveur : correspondance exacte, puis modèles avec parties variables ({0} -> n'importe quel texte).
  const norm = s => s.replace(/\s+/g, " ").trim();
  const exact = new Map(), pats = [];
  // French mode: whole-text matches only (exact, or a model with {0}… covering the whole text), so English data shown
  // in the page (prompt titles, model names) is never translated by accident in the middle of a sentence.
  if (!EN) {
    for (const [src, fr] of Object.entries(SRV)) {
      if (!/\{\d+\}/.test(src)) { exact.set(norm(src), fr); continue; }
      const order = [];
      const re = norm(src).split(/(\{\d+\})/).map(p => {
        const m = p.match(/^\{(\d+)\}$/);
        if (m) { order.push(+m[1]); return "([\\s\\S]*?)"; }
        return p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      }).join("");
      const probe = norm(src).split(/\{\d+\}/).sort((a, b) => b.length - a.length)[0];
      pats.push({ lit: src.replace(/\{\d+\}/g, "").length, re: new RegExp("^" + re + "$"), order, en: fr, probe, whole: true });
    }
  }
  for (const [fr, en] of EN ? Object.entries(SRV) : []) {
    // Modèle = texte avec {0}…, morceau de phrase (commence ou finit par une espace, ou par « ; », « ( »…), ou
    // message assez long pour être reconnu au milieu d'une phrase (ex. « Partage indisponible : <message> »).
    const long = norm(fr).length >= 12;
    if (long && !/\{\d+\}/.test(fr)) exact.set(norm(fr), en);
    if (/\{\d+\}/.test(fr) || fr !== fr.trim() || /^[;,(—]/.test(fr) || long) {
      const lit = fr.replace(/\{\d+\}/g, "");
      if (lit.replace(/[\s\W]/g, "").length < 4) continue;  // presque que des variables : trop risqué
      const order = [];
      const src = fr.replace(/\s+/g, " ").split(/(\{\d+\})/).map(p => {
        const m = p.match(/^\{(\d+)\}$/);
        if (m) { order.push(+m[1]); return "([\\s\\S]*?)"; }
        return p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      }).join("");
      // probe : plus long morceau fixe, pour écarter vite les textes qui ne peuvent pas correspondre.
      const probe = fr.replace(/\s+/g, " ").split(/\{\d+\}/).sort((a, b) => b.length - a.length)[0];
      pats.push({ lit: lit.length, re: new RegExp(src, "g"), order, en, probe });
    } else exact.set(norm(fr), en);
  }
  pats.sort((a, b) => b.lit - a.lit);

  function TS(text, depth) {
    const n = norm(text);
    if (!n) return text;
    if (exact.has(n)) return exact.get(n);
    // Variable part that is a list ("complete HTML, inline JS, GDPR"): each item on its own, unknown ones as written.
    if (depth && n.includes(", ")) {
      const parts = n.split(", "), tr = parts.map(x => (exact.has(x) ? exact.get(x) : x));
      if (tr.some((x, i) => x !== parts[i])) return tr.join(", ");
    }
    if ((depth || 0) > 1) return text;
    let out = n, hit = false;
    for (const p of pats) {
      if (!out.includes(p.probe)) continue;
      if (p.whole) {
        const m = out.match(p.re);
        if (!m) continue;
        const vals = [];
        p.order.forEach((idx, k) => { vals[idx] = TS(m[k + 1], (depth || 0) + 1); });
        return fill(p.en, vals);
      }
      p.re.lastIndex = 0;
      if (!p.re.test(out)) continue;
      p.re.lastIndex = 0;
      out = out.replace(p.re, (...m) => {
        const vals = [];
        p.order.forEach((idx, k) => { vals[idx] = TS(m[k + 1], (depth || 0) + 1); });
        return fill(p.en, vals);
      });
      hit = true;
    }
    return hit && out !== n ? out : text;  // seuls les espaces changent : texte d'origine (évite une boucle)
  }

  // Zones never translated: model answers, code, input fields. translate="no" marks the blocks written in English: left
  // alone in English mode, translated in French mode (only texts that have an entry in i18n-fr.js change).
  const SKIP_BASE = "pre,code,textarea,script,style,iframe,.ans";
  const SKIP = EN ? SKIP_BASE + ",[translate=no]" : SKIP_BASE;
  const ATTRS = ["title", "placeholder", "aria-label", "alt"];

  function translateNode(node) {
    if (node.nodeType === 3) {
      const p = node.parentElement;
      if (!p || p.closest(SKIP)) return;
      const t = node.nodeValue, r = TS(t);
      if (r === t) return;
      const nv = (/^\s/.test(t) ? " " : "") + r + (/\s$/.test(t) ? " " : "");
      // Réécrire une valeur identique relancerait l'observateur (MutationObserver) : boucle infinie.
      if (nv !== t) node.nodeValue = nv;
      return;
    }
    if (node.nodeType !== 1 || node.matches(SKIP)) return;
    translateAttrs(node);
    node.querySelectorAll("[title],[placeholder],[aria-label],[alt]").forEach(el => { if (!el.closest(SKIP)) translateAttrs(el); });
    const w = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (w.nextNode()) nodes.push(w.currentNode);
    nodes.forEach(translateNode);
  }
  function translateAttrs(el) {
    for (const a of ATTRS) {
      const v = el.getAttribute(a);
      if (v) { const r = TS(v); if (r !== v) el.setAttribute(a, r); }
    }
  }

  // HTML fixe de la page : bloc par bloc (élément qui contient du texte et seulement des balises « en ligne »),
  // pour garder l'ordre des mots. Appelé avant le script principal, qui pose ensuite ses écouteurs.
  const BLOCK = "div,p,table,thead,tbody,tr,td,th,ul,ol,li,section,details,summary,select,textarea,h1,h2,h3,h4,h5,h6," +
    "fieldset,form,nav,header,main,footer,article,aside,dl,dt,dd,blockquote,pre,canvas,svg,iframe,figure,label,button";
  function units(root, cb) {
    for (const el of root.children) {
      if (el.matches(EN ? "script,style,pre,code,textarea,[translate=no]" : "script,style,pre,code,textarea")) continue;
      const ownText = [...el.childNodes].some(c => c.nodeType === 3 && c.nodeValue.trim());
      if (ownText && !el.querySelector(BLOCK)) { cb(el, "unit"); continue; }
      if (ownText) cb(el, "text");
      units(el, cb);
    }
  }
  const htmlKey = el => el.innerHTML.replace(/\s+/g, " ").trim();
  function translateStatic(root) {
    units(root, (el, kind) => {
      if (kind === "unit") {
        const tr = HTML[htmlKey(el)];
        if (tr != null) el.innerHTML = tr;
      } else {
        for (const c of el.childNodes) {
          if (c.nodeType !== 3 || !c.nodeValue.trim()) continue;
          const tr = HTML[norm(c.nodeValue)];
          if (tr != null) c.nodeValue = " " + tr + " ";
        }
      }
    });
    root.querySelectorAll("[title],[placeholder],[aria-label],[alt]").forEach(el => {
      for (const a of ATTRS) {
        const v = el.getAttribute(a);
        if (v && HTML[norm(v)] != null) el.setAttribute(a, HTML[norm(v)]);
      }
    });
    if (HTML[document.title] != null) document.title = HTML[document.title];
    if (!EN) translateNode(root);  // French mode: short English texts of the fixed HTML, through the "text" section
  }

  // Everything the scripts add later (server messages, config texts, English texts of the JavaScript) goes through TS.
  function watch() {
    translateNode(document.body);
    new MutationObserver(muts => {
      for (const m of muts) {
        if (m.type === "attributes") { if (!m.target.closest(SKIP)) translateAttrs(m.target); }
        else if (m.type === "characterData") translateNode(m.target);
        else m.addedNodes.forEach(translateNode);
      }
    }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  }

  function setLang(l) {
    try { localStorage.setItem("lang", l); } catch (e) { /* stockage bloqué : le choix ne sera pas gardé */ }
    location.reload();
  }

  window.T = T;
  window.I18N = { lang, T, TS, translateStatic, watch, setLang, units, htmlKey, norm };
})();
