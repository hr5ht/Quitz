// The money side of working without signal, with no imports so backend/tests/test_offline.py can run it against the
// server's own sums. The website's twin is frontend/offline.js.
import type { Category, Expense, Payment, Tab } from "./api";

// An expense as the server takes it, kept on the phone until it's sent. error: the server said no, and why.
export type Waiting = {
  client_id: string; added_at: number; paid_by: number; amount_paise: number; description: string; category?: Category | null;
  split: "equal" | "shares" | "exact"; participants?: number[]; weights?: Record<string, number>; shares?: Record<string, number>; error?: string;
};

// Split by whole shares, e.g. nights stayed; leftover paise one each from the top. One share each is an equal split.
export function splitShares(amount: number, ids: number[], weights: Record<number, number>) {
  const some = ids.filter((id) => weights[id]), total = some.reduce((t, id) => t + weights[id], 0);
  const out: Record<number, number> = Object.fromEntries(some.map((id) => [id, Math.floor((amount * weights[id]) / total)]));
  const extra = amount - Object.values(out).reduce((a, b) => a + b, 0);
  some.slice(0, extra).forEach((id) => out[id]++);
  return out;
}

// Who pays whom: exact matches first, then the largest debtor pays the largest creditor.
export function settle(balances: Record<string, number>): Payment[] {
  const all = Object.entries(balances).map(([id, b]) => [Number(id), b] as [number, number]);
  const owed = new Map(all.filter(([, b]) => b > 0)), owing = new Map(all.filter(([, b]) => b < 0).map(([id, b]) => [id, -b] as [number, number]));
  const pays: Payment[] = [], pay = (from: number, to: number, amount_paise: number) => pays.push({ from, to, amount_paise });
  for (const [d, amount] of [...owing]) {
    const c = [...owed.keys()].find((id) => owed.get(id) === amount);
    if (c === undefined) continue;
    pay(d, c, amount);
    owing.delete(d);
    owed.delete(c);
  }
  const biggest = (m: Map<number, number>) => [...m].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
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
export function withWaiting(tab: Tab, list: Waiting[]): Tab {
  const waiting = list.filter((w) => !tab.expenses.some((e) => e.client_id === w.client_id)); // it got there, the reply didn't
  if (!waiting.length) return tab;
  const ids = tab.members.map((m) => m.id), balances = { ...tab.balances };
  const extra = waiting.map((w, i): Expense => {
    const weights = w.split === "shares" ? w.weights! : Object.fromEntries((w.participants ?? []).map((id) => [id, 1]));
    const shares: Record<string, number> = w.split === "exact" ? w.shares! : splitShares(w.amount_paise, ids, weights);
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
