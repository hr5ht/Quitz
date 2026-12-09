// Light or dark, set before the page paints: your pick from a header switch, else your device's setting.
// Loaded without defer on every page so nothing flashes the wrong colour.
(() => {
  // EvenUp is quitz now: move what this browser saved under the old name (tab identities, admin access) once.
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith("evenup:")) {
      const q = "quitz:" + k.slice(7);
      if (localStorage.getItem(q) == null) localStorage.setItem(q, localStorage.getItem(k));
      localStorage.removeItem(k);
    }
  } catch {}
  const root = document.documentElement, key = "quitz:theme", device = matchMedia("(prefers-color-scheme: dark)");
  const apply = (dark) => {
    root.classList.toggle("dark", dark);
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#12110e" : "#f5f0e6");
    document.querySelector('meta[name="color-scheme"]')?.setAttribute("content", dark ? "dark" : "light");
    for (const b of document.querySelectorAll(".theme-toggle")) b.setAttribute("aria-pressed", dark);
  };
  // Dark for everyone while the toggle is hidden. To bring the choice back, unhide .theme-toggle in app.css and use:
  // apply(localStorage.getItem(key) ? localStorage.getItem(key) === "dark" : device.matches);
  apply(true);
  document.addEventListener("click", (e) => {
    if (!e.target.closest(".theme-toggle")) return;
    const dark = !root.classList.contains("dark");
    localStorage.setItem(key, dark ? "dark" : "light");
    apply(dark);
  });
  document.addEventListener("DOMContentLoaded", () => apply(root.classList.contains("dark")));
})();
