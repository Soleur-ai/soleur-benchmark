// Toast notifications (bottom right), instead of browser alert(): toast("Saved"), toast("Failed", "ko").
// kind: "ok" (green), "ko" (red), "live" (blue) or nothing (grey). Disappears after `ms` milliseconds.
export function toast(text, kind, ms) {
  const box = document.getElementById("toasts");
  const el = document.createElement("div");
  el.className = "toast";
  const dot = document.createElement("i");
  dot.className = "dot" + (kind ? " " + kind : "");
  const msg = document.createElement("span");
  msg.textContent = text;
  el.append(dot, msg);
  box.append(el);
  setTimeout(() => {
    el.classList.add("out");
    setTimeout(() => el.remove(), 300);
  }, ms || 4000);
}
