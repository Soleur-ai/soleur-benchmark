// Command palette: Ctrl+K (Cmd+K on Mac) or the search button in the top bar. Jump to a page or run an action.
import { show } from "./router.js";

// Runs once, from main.js, when every module is loaded: event bindings of this file.
export function initCmdk() {
  (function () {
    const dlg = document.getElementById("cmdk"),
      q = document.getElementById("cmdk-q"),
      list = document.getElementById("cmdk-list");
    const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
    document.getElementById("cmdk-kbd").textContent = isMac ? "⌘K" : "Ctrl K";
    let items = [],
      sel = 0;
    const fold = s => String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

    // Pages come from the sidebar (same labels and icons, already translated); actions are listed here.
    function build() {
      const pages = [...document.querySelectorAll(".side-nav button[data-tab]")].map(b => ({
        group: T("Pages"),
        label: b.querySelector("span").textContent.trim(),
        icon: b.querySelector("svg").outerHTML,
        run: () => show(b.dataset.tab),
      }));
      const icon = p =>
        `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">` +
        `${p}</svg>`;
      const light = document.documentElement.dataset.theme === "light";
      const actions = [
        {
          group: T("Actions"),
          label: T("Start a new campaign"),
          icon: icon('<path d="M5 3l14 9-14 9z"/>'),
          run: () => {
            show("new");
            document.getElementById("name")?.focus();
          },
        },
        {
          group: T("Actions"),
          label: light ? T("Switch to dark mode") : T("Switch to light mode"),
          icon: icon(
            light
              ? '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>'
              : '<circle cx="12" cy="12" r="4"/>' +
                  '<path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'
          ),
          run: () => document.getElementById("theme-tog").click(),
        },
        {
          group: T("Actions"),
          label: I18N.lang === "en" ? "Passer en français" : "Switch to English",
          icon: icon('<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>'),
          run: () => document.getElementById("lang").click(),
        },
      ];
      return pages.concat(actions);
    }
    function render() {
      const f = fold(q.value.trim());
      items = build().filter(i => !f || fold(i.label).includes(f) || fold(i.group).includes(f));
      sel = Math.min(sel, Math.max(0, items.length - 1));
      list.innerHTML = "";
      if (!items.length) {
        list.innerHTML = `<li class="cmdk-empty">${T("No result")}</li>`;
        return;
      }
      let group = "";
      items.forEach((it, i) => {
        if (it.group !== group) {
          group = it.group;
          const g = document.createElement("li");
          g.className = "cmdk-group";
          g.setAttribute("role", "presentation");
          g.textContent = group;
          list.append(g);
        }
        const li = document.createElement("li");
        li.className = "cmdk-item";
        li.id = "cmdk-i" + i;
        li.setAttribute("role", "option");
        li.setAttribute("aria-selected", i === sel ? "true" : "false");
        li.innerHTML = it.icon;
        const t = document.createElement("span");
        t.textContent = it.label;
        li.append(t);
        li.onmousemove = () => {
          if (sel !== i) {
            sel = i;
            mark();
          }
        };
        li.onclick = () => pick(i);
        list.append(li);
      });
      mark();
    }
    function mark() {
      list
        .querySelectorAll(".cmdk-item")
        .forEach(li => li.setAttribute("aria-selected", li.id === "cmdk-i" + sel ? "true" : "false"));
      const cur = document.getElementById("cmdk-i" + sel);
      if (cur) {
        cur.scrollIntoView({ block: "nearest" });
        q.setAttribute("aria-activedescendant", cur.id);
      }
    }
    function pick(i) {
      const it = items[i];
      if (!it) return;
      dlg.close();
      it.run();
    }
    function open() {
      if (dlg.open) return;
      q.value = "";
      sel = 0;
      render();
      dlg.showModal();
      q.focus();
    }

    q.addEventListener("input", () => {
      sel = 0;
      render();
    });
    q.addEventListener("keydown", e => {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        sel = (sel + 1) % Math.max(1, items.length);
        mark();
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        sel = (sel - 1 + items.length) % Math.max(1, items.length);
        mark();
      } else if (e.key === "Enter") {
        e.preventDefault();
        pick(sel);
      }
    });
    dlg.addEventListener("click", e => {
      if (e.target === dlg) dlg.close();
    }); // click on the backdrop closes
    document.getElementById("cmdk-btn").onclick = open;
    document.addEventListener("keydown", e => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        dlg.open ? dlg.close() : open();
      }
    });
  })();
}
