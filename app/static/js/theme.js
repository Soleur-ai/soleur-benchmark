// Light / dark toggle button in the sidebar. The initial theme is set inline in <head> to avoid a flash:
// the choice saved in this browser, otherwise dark (docs/DESIGN.md).
// Runs once, from main.js, when every module is loaded: event bindings of this file.
export function initTheme() {
  const root = document.documentElement,
    b = document.getElementById("theme-tog");
  const svg = p =>
    `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">` +
    `${p}</svg>`;
  const SUN = svg(
    '<circle cx="12" cy="12" r="4"/>' +
      '<path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'
  );
  const MOON = svg('<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>');
  const paint = () => {
    const light = root.dataset.theme === "light";
    b.innerHTML = light ? MOON : SUN;
    b.title = light ? T("Passer en mode nuit") : T("Passer en mode jour");
    b.setAttribute("aria-label", b.title);
  };
  b.addEventListener("click", () => {
    root.dataset.theme = root.dataset.theme === "light" ? "dark" : "light";
    try {
      localStorage.setItem("theme", root.dataset.theme);
    } catch (e) {}
    paint();
  });
  paint();
}
