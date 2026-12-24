// Accounts, the same way the website does it: Neon Auth through our /auth proxy keeps the session in a cookie,
// and /auth/token turns it into a short-lived token for our own API.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useSyncExternalStore } from "react";
import { api, ApiError, BASE, forgetTab, loadIdentity, savedTabs, saveIdentity, type Identity } from "@/lib/api";
import { forgetCopies, forgetPrivate, openTab, sendAll } from "@/lib/offline";

const FLAG = "quicktab:signed-in"; // only for which screens to show; the session itself is the cookie
const JAR = "quicktab:session";
const LIST = "quicktab:list"; // Home as it last was, to show while the new one is on its way
const TOKEN_MS = 10 * 60 * 1000; // Neon's last 15 minutes
let token: string | null = null, tokenAt = 0;

// The session cookie, kept here rather than in the phone's cookie store: Android's drops Neon's (it's Partitioned).
let jar: Record<string, string> | null = null;
const loadJar = async () => (jar ??= JSON.parse((await AsyncStorage.getItem(JAR).catch(() => null)) || "{}") as Record<string, string>);

// "a=1; Path=/; Expires=Sun, 15 Nov 2026 ..., b=2; Max-Age=0" -> sets a, deletes b. Only a name right after the
// start or a comma counts, so attributes and the comma inside a date don't.
export function takeCookies(header: string, into: Record<string, string>) {
  for (const part of header.split(/,\s*(?=[^;,=\s]+=)/)) {
    const [, name, value] = part.match(/^\s*([^=;\s]+)=([^;]*)/) || [];
    if (!name) continue;
    if (!value || /max-age=0\b/i.test(part)) delete into[name];
    else into[name] = value;
  }
  return into;
}

// Neon checks where a request comes from, and an app has no page to come from: say it's the website.
async function authApi<T = any>(method: string, path: string, body?: unknown): Promise<T> {
  const cookies = await loadJar();
  const cookie = Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join("; ");
  let res: Response;
  try {
    res = await fetch(`${BASE}/auth/${path}`, {
      method, credentials: "omit", body: body ? JSON.stringify(body) : undefined,
      headers: { "Content-Type": "application/json", Origin: BASE, ...(cookie ? { Cookie: cookie } : {}) },
    });
  } catch {
    throw new ApiError("No connection. Check your internet and try again.", 0);
  }
  const set = res.headers.get("set-cookie");
  if (set) await AsyncStorage.setItem(JAR, JSON.stringify(takeCookies(set, cookies)));
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(data.message || data.detail || "Something went wrong. Try again.", res.status);
  return data as T;
}

export type Me = { email: string; name: string; upi_id: string | null };

// The app needs an account, so the whole app watches this: signed out, only Welcome and Sign in exist (app/_layout).
let flag: boolean | undefined; // undefined: not read yet
const watching = new Set<() => void>();
export async function isSignedIn() {
  if (flag === undefined) {
    const kept = !!(await AsyncStorage.getItem(FLAG).catch(() => null));
    flag ??= kept;
  }
  return flag;
}
async function setFlag(on: boolean) {
  forgetCopies();
  if (on) await AsyncStorage.setItem(FLAG, "1");
  else await AsyncStorage.multiRemove([FLAG, LIST]);
  flag = on;
  watching.forEach((f) => f());
}
const watch = (f: () => void) => { watching.add(f); return () => { watching.delete(f); }; };
export function useSignedIn() {
  useEffect(() => { isSignedIn().then(() => watching.forEach((f) => f())); }, []);
  return useSyncExternalStore(watch, () => flag);
}

type Entered = { token?: string | null; user?: { emailVerified?: boolean } } | null;
// True: you're in. False: the email has to be confirmed first, and a code is on its way to it.
async function enter(email: string, r: Entered, sent: boolean) {
  if (r?.user && r.user.emailVerified !== false) { await setFlag(true); return true; }
  if (!sent) await sendCode(email);
  return false;
}

export async function signIn(email: string, password: string) {
  return enter(email, await authApi<Entered>("POST", "sign-in/email", { email, password }).catch((err: ApiError) => {
    if (err.status === 403 && /verif/i.test(err.message)) return null; // Neon's "Email not verified"
    throw err;
  }), false);
}

export async function signUp(name: string, email: string, password: string) {
  const r = await authApi<Entered>("POST", "sign-up/email", { name, email, password });
  return enter(email, r, !r?.token); // no session yet: Neon has sent the code itself
}

export const sendCode = (email: string) => authApi("POST", "send-verification-email", { email, callbackURL: BASE });

export async function confirmEmail(email: string, code: string, password: string) {
  await authApi("POST", "email-otp/verify-email", { email, otp: code }).catch((err: ApiError) => {
    throw err.status >= 400 && err.status < 500 && err.status !== 429 ? new ApiError("That code is wrong or too old. Check it, or send a new one.", err.status) : err;
  });
  await signIn(email, password);
}

export async function forgotPassword(email: string) {
  await authApi("POST", "request-password-reset", { email, redirectTo: `${BASE}/login` }); // the reset itself happens on the website
}

async function forget() {
  token = null;
  jar = {};
  await AsyncStorage.removeItem(JAR);
  await setFlag(false);
}

export async function signOut() {
  await forgetPrivate();
  await authApi("POST", "sign-out", {}).catch(() => {}); // offline: the phone forgets you anyway
  await forget();
}

// Like the website: Neon checks the password and deletes the login, then our side lets go of everything else.
export async function deleteAccount(password: string) {
  await authToken(true); // the session ends with the login, so take the token for our own delete first
  await authApi("POST", "delete-user", { password });
  await authed("DELETE", "/api/me");
  await forgetPrivate();
  await forget();
}

async function authToken(fresh: boolean) {
  if (!fresh && token && Date.now() - tokenAt < TOKEN_MS) return token;
  // Only "no session" may read as signed out: a bad signal here must not send you back to Welcome.
  token = (await authApi<{ token?: string }>("GET", "token").catch((err: ApiError) => {
    if (err.status !== 401) throw err;
    return { token: undefined };
  })).token || null;
  tokenAt = Date.now();
  return token;
}

// api() as the signed-in user. A token can go stale before it expires, so a 401 gets one fresh try; a second
// 401 means the session is gone, and the phone forgets it.
export async function authed<T = any>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
  const send = async (fresh: boolean) => api<T>(method, path, body, { ...headers, Authorization: `Bearer ${await authToken(fresh)}` });
  try {
    return await send(false);
  } catch (err) {
    if ((err as ApiError).status !== 401) throw err;
    try {
      return await send(true);
    } catch (again) {
      if ((again as ApiError).status === 401) await setFlag(false);
      throw again;
    }
  }
}

// Signed in, everything is read as you: trips and groups need it, tabs don't mind.
export async function accountHeaders(): Promise<Record<string, string>> {
  const t = (await isSignedIn()) && (await authToken(false).catch(() => null)); // no signal: the tab opens from its last copy
  return t ? { Authorization: `Bearer ${t}` } : {};
}

// Who you are in a tab goes on your account, so it's on your Home on every device. A protected tab needs your session.
export const claimTab = (slug: string, id: Identity) =>
  authed("POST", `/api/splits/${slug}/claim`, { member_id: id.me }, id.token ? { "X-Member-Token": id.token } : {});

export type Listed = {
  kind: "group" | "tab"; slug: string; name: string; ended: boolean; spent: number; balance: number; members: string[];
  expires_at?: number; hours?: number; me?: number; token?: string | null; admin_token?: string | null;
  trip?: boolean; people?: { name: string; amount: number }[]; // who settles with you: + they pay you, - you pay them
  admin?: boolean; // you opened it, so you can delete it. Not known without signal
  waiting?: boolean; // expenses still on this phone
};
// Gone from Home. Yours is deleted for everyone; someone else's only leaves your list (a trip or group: you leave it).
export async function dropTab(t: Listed) {
  const url = `/api/splits/${t.slug}`;
  if (t.admin) await authed("DELETE", url, undefined, t.admin_token ? { "X-Admin-Token": t.admin_token } : {});
  else if (t.kind === "group" || t.trip) await authed("POST", `/api/groups/${t.slug}/leave`);
  else await authed("DELETE", `${url}/claim`);
  await forgetTab(t.slug); // or this phone would put it back on the list
}
const hoursLeft = (t: number) => Math.max(0, Math.round((t - Date.now() / 1000) / 3600));

// Signed in, Home is your account's: your groups and your tabs. Tabs this phone opened before you signed in join it
// first, and trips opened elsewhere teach this phone who you are in them.
export async function myList(): Promise<Listed[]> {
  const waiting = new Set(await sendAll(await accountHeaders())); // added without signal: sent now, so the balances below count them
  const [groups, first] = await Promise.all([authed<Listed[]>("GET", "/api/groups"), authed<Listed[]>("GET", "/api/tabs")]);
  let tabs = first;
  const linked = new Set(tabs.map((t) => t.slug));
  const local = (await savedTabs()).filter((t) => !linked.has(t.slug) && t.me != null);
  if (local.length) {
    await Promise.allSettled(local.map((t) => claimTab(t.slug, t)));
    tabs = await authed<Listed[]>("GET", "/api/tabs");
  }
  for (const t of tabs) {
    if (!t.trip && !t.token) continue; // a quick tab isn't tied to accounts: each phone asks which one is you
    if ((await loadIdentity(t.slug)).me !== t.me) await saveIdentity(t.slug, { me: t.me, token: t.token, adminToken: t.admin_token });
  }
  const list: Listed[] = [...groups.map((g) => ({ ...g, kind: "group" as const })), ...tabs.map((t) => ({ ...t, kind: "tab" as const, hours: hoursLeft(t.expires_at!), waiting: waiting.has(t.slug) }))];
  // without the tabs' sessions: showing the list needs none
  if (flag) await AsyncStorage.setItem(LIST, JSON.stringify(list.map(({ token, admin_token, ...t }) => t))).catch(() => {});
  return list;
}
export const lastList = async (): Promise<Listed[] | null> => JSON.parse((await AsyncStorage.getItem(LIST).catch(() => null)) || "null");

// No signal: the tabs this phone has a copy of. Groups live on the account only.
export async function phoneList(): Promise<Listed[]> {
  const all = await Promise.all((await savedTabs()).map(async ({ slug, me }): Promise<Listed | null> => {
    const t = await openTab(slug).catch(() => null);
    if (!t) return null;
    const name = (id: number) => t.members.find((m) => m.id === id)?.name ?? "?";
    return {
      kind: "tab", slug, name: t.name, ended: t.ended, me, members: t.members.map((m) => m.name), hours: hoursLeft(t.expires_at), trip: !!t.trip,
      spent: t.expenses.reduce((a, e) => a + (e.deleted || e.kind === "payment" ? 0 : e.amount_paise), 0),
      balance: me == null ? 0 : t.balances[me] || 0, waiting: t.expenses.some((e) => e.waiting),
      people: t.settlement.flatMap((p) => (p.to === me ? [{ name: name(p.from), amount: p.amount_paise }] : p.from === me ? [{ name: name(p.to), amount: -p.amount_paise }] : [])),
    };
  }));
  return all.filter((t) => t !== null);
}
