// Working without signal: the last copy of each tab, and expenses waiting to be sent. The app does the same (offline.ts).

// ---------- money: the server's own sums (services/money.py), checked against it in test_offline.py ----------

// Split by whole shares, e.g. nights stayed; leftover paise one each from the top. One share each is an equal split.
function splitShares(amount, ids, weights) {
  const some = ids.filter((id) => weights[id]), total = some.reduce((t, id) => t + weights[id], 0);
  const out = Object.fromEntries(some.map((id) => [id, Math.floor((amount * weights[id]) / total)]));
  const extra = amount - Object.values(out).reduce((a, b) => a + b, 0);
  some.slice(0, extra).forEach((id) => out[id]++);
  return out;
}

// Who pays whom: exact matches first, then the largest debtor pays the largest creditor.
function settle(balances) {
  const all = Object.entries(balances).map(([id, b]) => [Number(id), b]);
  const owed = new Map(all.filter(([, b]) => b > 0)), owing = new Map(all.filter(([, b]) => b < 0).map(([id, b]) => [id, -b]));
  const pays = [], pay = (from, to, amount_paise) => pays.push({ from, to, amount_paise });
  for (const [d, amount] of [...owing]) {
    const c = [...owed.keys()].find((id) => owed.get(id) === amount);
    if (c === undefined) continue;
    pay(d, c, amount);
    owing.delete(d);
    owed.delete(c);
  }
  const biggest = (m) => [...m].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const debtors = biggest(owing), creditors = biggest(owed);
  while (debtors.length && creditors.length) {
    const d = debtors[0], c = creditors[0], amount = Math.min(d[1], c[1]);
    pay(d[0], c[0], amount);
    if (!(d[1] -= amount)) debtors.shift();
    if (!(c[1] -= amount)) creditors.shift();
  }
  return pays;
}

// The tab as it will be once everything waiting is sent. One the server refused stays in the list with the reason, but
// counts for nothing: deleted keeps it out of every total.
function withWaiting(tab, waiting) {
  waiting = waiting.filter((w) => !tab.expenses.some((e) => e.client_id === w.client_id)); // it got there, the reply didn't
  if (!waiting.length) return tab;
  const ids = tab.members.map((m) => m.id), balances = { ...tab.balances };
  const extra = waiting.map((w, i) => {
    const weights = w.split === "shares" ? w.weights : Object.fromEntries((w.participants || []).map((id) => [id, 1]));
    const shares = w.split === "exact" ? w.shares : splitShares(w.amount_paise, ids, weights);
    if (!w.error) {
      balances[w.paid_by] = (balances[w.paid_by] || 0) + w.amount_paise;
      for (const [id, s] of Object.entries(shares)) balances[id] = (balances[id] || 0) - s;
    }
    return { id: -1 - i, client_id: w.client_id, paid_by: w.paid_by, amount_paise: w.amount_paise, description: w.description,
      kind: "expense", category: w.category, version: 0, created_at: w.added_at, deleted: !!w.error, shares,
      weights: w.split === "shares" ? weights : {}, waiting: true, error: w.error };
  });
  return { ...tab, balances, settlement: settle(balances), expenses: [...extra.reverse(), ...tab.expenses] };
}

// ---------- kept in this browser ----------

const offline = {
  read(key) { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } },
  tab: (slug) => offline.read(`offline:tab:${slug}`),
  waiting: (slug) => offline.read(`offline:queue:${slug}`) || [],
  keepTab(slug, tab) { try { localStorage.setItem(`offline:tab:${slug}`, JSON.stringify(tab)); } catch {} }, // full or private: just no offline copy
  dropTab(slug) { try { localStorage.removeItem(`offline:tab:${slug}`); } catch {} },
  // Throws when the browser won't store it: better an error than an expense that silently goes missing.
  setWaiting(slug, list) {
    if (list.length) localStorage.setItem(`offline:queue:${slug}`, JSON.stringify(list));
    else localStorage.removeItem(`offline:queue:${slug}`);
  },
  add: (slug, item) => offline.setWaiting(slug, [...offline.waiting(slug), item]),
  drop: (slug, id) => offline.setWaiting(slug, offline.waiting(slug).filter((w) => w.client_id !== id)),
  mark: (slug, id, error) => offline.setWaiting(slug, offline.waiting(slug).map((w) => (w.client_id === id ? { ...w, error } : w))),
  newId: () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join(""),
};

// No reply, or one that says try later: keep it waiting. Anything else is the server saying no.
const tryLater = (err) => !err.status || err.status === 401 || err.status === 429 || err.status >= 500;

// Sends what's waiting, oldest first. send(item) posts one.
let sending = null;
function sendWaiting(slug, send) {
  return (sending ??= (async () => {
    for (const w of offline.waiting(slug)) {
      if (w.error) continue;
      try {
        await send(w);
        offline.drop(slug, w.client_id);
      } catch (err) {
        if (tryLater(err)) break;
        offline.mark(slug, w.client_id, err.message);
      }
    }
  })().finally(() => (sending = null)));
}
