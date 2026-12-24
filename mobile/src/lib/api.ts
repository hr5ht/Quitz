// The same API the website uses. Money is integer paise everywhere.
import AsyncStorage from "@react-native-async-storage/async-storage";

// Production by default; EXPO_PUBLIC_API_URL=http://<your-lan-ip>:8000 for the local server.
// www: quitz.tech forwards there, and phones drop the sign-in token when they're forwarded to another host.
export const BASE = (process.env.EXPO_PUBLIC_API_URL || "https://www.quitz.tech").replace(/\/$/, "");
export const tabUrl = (slug: string) => `${BASE.replace("//www.", "//")}/g/${slug}`; // links stay short, and open the app

export type Member = { id: number; name: string; upi_id: string | null; has_password: boolean; invited?: boolean; account?: boolean };
export type Expense = {
  id: number; paid_by: number; amount_paise: number; description: string; kind: "expense" | "payment";
  version: number; created_at: number; deleted: boolean; shares: Record<string, number>;
  category?: Category | null; // trips only
  weights?: Record<string, number>; // split by shares: how many each person has. Empty otherwise
  client_id?: string | null; // the phone's own id for it, so a second send is harmless
  waiting?: boolean; error?: string; // added without signal and still on this phone; error: the server refused it, and why
};
export type Activity = { id: number; action: string; expense_id: number | null; details: any; created_at: number };
export type Payment = { from: number; to: number; amount_paise: number };
export type Tab = {
  name: string; expires_at: number; deletes_at: number; ended: boolean; admin_id: number; protected: boolean;
  admin_login: boolean; open_admin: boolean; capacity: number; members: Member[]; expenses: Expense[];
  balances: Record<string, number>; settlement: Payment[]; activity: Activity[];
  group?: boolean; me?: number | null; // me: who your account is here
  private?: boolean; // a group or trip only its members' accounts can open
  trip?: { starts_on: string; ends_on: string } | null; // set: a trip, open until a week after its last day
  code?: string | null; code_on?: boolean; // a quick tab's 6-character join code, and whether the admin left it on
  created_at?: number; // unix seconds
  version?: string; // changes whenever anything here does
  offline?: boolean; // this phone's last copy: no signal
  signedOut?: boolean; // expenses are waiting, but the password has to be entered again first
};

export class ApiError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

export async function api<T = any>(method: string, path: string, body?: unknown, headers?: Record<string, string>): Promise<T> {
  let res: Response;
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 15000); // one bar of signal can hang for minutes
  try {
    res = await fetch(BASE + path, {
      method,
      signal: stop.signal,
      headers: { "Content-Type": "application/json", ...headers },
      body: body ? JSON.stringify(body) : undefined,
      credentials: "include", // the sign-in session is a cookie on /auth, kept by the phone's own cookie store
    });
  } catch {
    throw new ApiError("No connection. Check your internet and try again.", 0);
  } finally {
    clearTimeout(timer);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    let msg = data.detail || data.message; // message: from Neon Auth, through /auth
    if (Array.isArray(msg)) msg = msg.map((d: any) => d.msg).join(", ");
    throw new ApiError(msg || `Request failed (${res.status})`, res.status);
  }
  return data;
}

// ---------- money ----------

export function rupees(paise: number) {
  const sign = paise < 0 ? "-" : "";
  const p = Math.abs(paise);
  return `${sign}₹${Math.floor(p / 100).toLocaleString("en-IN")}.${String(p % 100).padStart(2, "0")}`;
}

// Without the paise when there are none: ₹650, not ₹650.00
export const money = (paise: number) => rupees(paise).replace(/\.00$/, "");

// "12.5" -> 1250. null for anything that isn't a plain amount.
export function toPaise(str: string) {
  const s = String(str).trim().replace(/,/g, "");
  if (!/^\d{1,8}(\.\d{1,2})?$/.test(s)) return null;
  const [r, f = ""] = s.split(".");
  return Number(r) * 100 + Number(f.padEnd(2, "0"));
}

export const plainAmount = (paise: number) => `${Math.floor(paise / 100)}.${String(paise % 100).padStart(2, "0")}`;
// Only a quick tab has a link and a code to send. People are added to a trip or group.
export const hasLink = (t: Tab) => !t.group && !t.trip;
export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
export const UPI_HINT = "That doesn't look like a UPI ID (name@bank).";

// Trips: what each expense was for, as on the website. No category counts as Other.
export type Category = "stay" | "travel" | "food" | "activities" | "shopping" | "other";
export const CATS: [Category, string][] = [["stay", "Stay"], ["travel", "Travel"], ["food", "Food"], ["activities", "Activities"], ["shopping", "Shopping"], ["other", "Other"]];
export const catName = (c?: string | null) => CATS.find(([k]) => k === (c || "other"))![1];

// A trip's dates, "12 – 14 Jan" or "30 Jan – 2 Feb", with the year when it isn't this one. Dates are YYYY-MM-DD.
export const calDay = (s: string) => new Date(`${s}T00:00:00`);
export const tripDays = (a: string, b: string) => Math.round((calDay(b).getTime() - calDay(a).getTime()) / 864e5) + 1;
export function tripDates(a: string, b: string) {
  const x = calDay(a), y = calDay(b), f = (t: Date, o: Intl.DateTimeFormatOptions) => t.toLocaleDateString("en-IN", o);
  const end = f(y, { day: "numeric", month: "short", ...(y.getFullYear() !== new Date().getFullYear() && { year: "numeric" }) });
  if (a === b) return end;
  const sameMonth = x.getMonth() === y.getMonth() && x.getFullYear() === y.getFullYear();
  return `${f(x, sameMonth ? { day: "numeric" } : { day: "numeric", month: "short" })} – ${end}`;
}
// "26 days left" a trip's way, "40h left" a quick tab's
export const leftText = (hours: number, short?: boolean) => (hours >= 48 ? `${Math.round(hours / 24)}${short ? "d" : " days"} left` : `${hours}h left`);

// Hours left of the 48 and the time-left bar's width, from the tab's own clock.
export function lifeOf(t: Tab) {
  const now = Date.now() / 1000;
  return { hours: Math.max(0, Math.round((t.expires_at - now) / 3600)), pct: Math.max(2, Math.min(100, ((t.expires_at - now) / (48 * 3600)) * 100)) };
}

// Older tabs are all "Quick tab" or "Tab", so lists tell those apart by who's in them.
export function tabTitle(t: Tab) {
  if (t.name !== "Quick tab" && t.name !== "Tab") return t.name;
  const names = t.members.map((m) => m.name);
  return names.length > 3 ? `${names.slice(0, 3).join(", ")} +${names.length - 3}` : names.join(", ");
}

// A pasted link, or just the slug: ".../g/abc?x" -> "abc".
export const slugFrom = (v: string) => v.trim().split("/g/").pop()!.split(/[?#/\s]/)[0];

// ---------- tabs saved on this phone ----------
// Who you are in each tab lives here, so the link never has to be kept: {me, token, adminToken} per slug.

// picked: chosen on "Which one is you?". A quick tab trusts only that, not a name saved when the tab was made or by an account.
export type Identity = { me?: number; token?: string | null; adminToken?: string | null; picked?: boolean };
type Saved = Record<string, Identity & { addedAt: number }>;
const KEY = "quicktab:tabs";


async function readAll(): Promise<Saved> {
  try {
    return JSON.parse((await AsyncStorage.getItem(KEY)) || "{}");
  } catch {
    return {};
  }
}

export async function savedTabs() {
  const all = await readAll();
  return Object.entries(all).sort((a, b) => b[1].addedAt - a[1].addedAt).map(([slug, v]) => ({ slug, ...v }));
}

export async function loadIdentity(slug: string): Promise<Identity> {
  const { addedAt, ...identity } = (await readAll())[slug] || ({} as Saved[string]);
  return identity;
}

export async function saveIdentity(slug: string, identity: Identity) {
  const all = await readAll();
  all[slug] = { ...identity, addedAt: all[slug]?.addedAt ?? Date.now() };
  await AsyncStorage.setItem(KEY, JSON.stringify(all));
}

export async function forgetTab(slug: string) {
  const all = await readAll();
  delete all[slug];
  await AsyncStorage.setItem(KEY, JSON.stringify(all));
  await AsyncStorage.multiRemove([`quicktab:tab:${slug}`, `quicktab:queue:${slug}`]); // its copy for no signal (offline.ts)
}

// A list with the newest first, a group for each day
export function byDay<X extends { created_at: number }>(list: X[], dayOf: (t: number) => string) {
  const days: { day: string; list: X[] }[] = [];
  for (const x of list) {
    const day = dayOf(x.created_at);
    if (days.at(-1)?.day === day) days.at(-1)!.list.push(x);
    else days.push({ day, list: [x] });
  }
  return days;
}
