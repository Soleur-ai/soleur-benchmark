// Traduction de l'interface : anglais par défaut, bouton EN / FR dans l'en-tête (choix gardé dans le navigateur).
//
// Le code est écrit en français ; les traductions anglaises sont dans i18n-en.js, rangées par texte français :
//   js   : textes du JavaScript (app/static/js/), passés par T("...") ou T`... ${x} ...` ({0}, {1}… = valeurs)
//   html : blocs du HTML fixe de index.html (contenu HTML du bloc, espaces réduits)
//   srv  : messages du serveur Python et textes des fichiers config/*.yaml ({0}, {1}… = parties variables)
// Un texte sans traduction reste en français : rien ne casse, il suffit d'ajouter l'entrée dans i18n-en.js.
// Ne jamais traduire une valeur comparée dans le code ou envoyée au serveur (statuts, identifiants).
(function () {
  "use strict";
  let lang = "en";
  try { lang = localStorage.getItem("lang") === "fr" ? "fr" : "en"; } catch (e) { /* stockage bloqué : anglais */ }
  const EN = lang === "en";
  const D = window.I18N_EN || {};
  const JS = D.js || {}, HTML = D.html || {}, SRV = D.srv || {};
  document.documentElement.lang = lang;

  const fill = (s, vals) => s.replace(/\{(\d+)\}/g, (m, i) => (+i < vals.length ? String(vals[+i]) : m));

  // T("texte") ou T`texte ${valeur}` : renvoie la traduction anglaise si elle existe, sinon le texte d'origine.
  function T(strs, ...vals) {
    if (typeof strs === "string") return EN && JS[strs] != null ? JS[strs] : strs;
    if (EN) {
      const key = strs.map((s, i) => s + (i < vals.length ? "{" + i + "}" : "")).join("");
      if (JS[key] != null) return fill(JS[key], vals);
    }
    let out = strs[0];
    for (let i = 0; i < vals.length; i++) out += String(vals[i]) + strs[i + 1];
    return out;
  }

  // Messages du serveur : correspondance exacte, puis modèles avec parties variables ({0} -> n'importe quel texte).
  const norm = s => s.replace(/\s+/g, " ").trim();
  const exact = new Map(), pats = [];
  for (const [fr, en] of Object.entries(SRV)) {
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
    if ((depth || 0) > 1) return text;
    let out = n, hit = false;
    for (const p of pats) {
      if (!out.includes(p.probe)) continue;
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

  // Zones jamais traduites : réponses des modèles, code, champs de saisie.
  const SKIP = "pre,code,textarea,script,style,iframe,.ans,[translate=no]";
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
      if (el.matches("script,style,pre,code,textarea,[translate=no]")) continue;
      const ownText = [...el.childNodes].some(c => c.nodeType === 3 && c.nodeValue.trim());
      if (ownText && !el.querySelector(BLOCK)) { cb(el, "unit"); continue; }
      if (ownText) cb(el, "text");
      units(el, cb);
    }
  }
  const htmlKey = el => el.innerHTML.replace(/\s+/g, " ").trim();
  function translateStatic(root) {
    if (!EN) return;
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
  }

  // Tout ce que le script ajoute ensuite (messages du serveur, textes des config) passe par TS.
  function watch() {
    if (!EN) return;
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
