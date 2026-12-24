(() => {
  // EvenUp is quitz now: move what this browser saved under the old name (tab identities, admin access) once.
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith("evenup:")) {
      const q = "quitz:" + k.slice(7);
      if (localStorage.getItem(q) == null) localStorage.setItem(q, localStorage.getItem(k));
      localStorage.removeItem(k);
    }
  } catch {}
})();
