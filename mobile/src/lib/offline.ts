// Working without signal: the last copy of each tab, and expenses waiting to be sent. The website's twin is offline.js.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { api, ApiError, forgetTab, loadIdentity, savedTabs, type Tab } from "./api";
import { withWaiting, type Waiting } from "./waiting";

const tabKey = (slug: string) => `quicktab:tab:${slug}`;
const queueKey = (slug: string) => `quicktab:queue:${slug}`;

async function read<R>(key: string): Promise<R | null> {
  try {
    return JSON.parse((await AsyncStorage.getItem(key)) || "null");
  } catch {
    return null;
  }
}

const waitingIn = async (slug: string) => (await read<Waiting[]>(queueKey(slug))) ?? [];

// One change at a time: the phone's storage is slow enough for adding and sending to overwrite each other.
let last: Promise<unknown> = Promise.resolve();
function change(slug: string, fn: (list: Waiting[]) => Waiting[]) {
  const next = last.then(async () => {
    const list = fn(await waitingIn(slug));
    if (list.length) await AsyncStorage.setItem(queueKey(slug), JSON.stringify(list));
    else await AsyncStorage.removeItem(queueKey(slug));
  });
  last = next.catch(() => {});
  return next;
}
export const keepWaiting = (slug: string, w: Waiting) => change(slug, (l) => [...l, w]);
export const dropWaiting = (slug: string, id: string) => change(slug, (l) => l.filter((w) => w.client_id !== id));
export const markWaiting = (slug: string, id: string, error?: string) => change(slug, (l) => l.map((w) => (w.client_id === id ? { ...w, error } : w)));

// Only has to be different from the tab's other expenses.
export const newId = () => [Date.now(), Math.random(), Math.random()].map((n) => n.toString(36).replace("0.", "")).join("-");

// Sends what's waiting, oldest first. No reply, or one that says try later, keeps it; anything else is the server saying no.
// True: the phone's session on a password tab has ended, so nothing goes until its password is entered again.
const sending: Record<string, Promise<boolean> | undefined> = {};
function sendWaiting(slug: string, headers?: Record<string, string>) {
  return (sending[slug] ??= (async () => {
    const list = await waitingIn(slug);
    if (!list.length) return false;
    const id = await loadIdentity(slug);
    for (const w of list) {
      if (w.error) continue;
      try {
        await api("POST", `/api/splits/${slug}/expenses`, w, { ...headers, ...(id.token && { "X-Member-Token": id.token }) });
        await dropWaiting(slug, w.client_id);
      } catch (err) {
        const s = err instanceof ApiError ? err.status : 0;
        if (s === 401) return !!id.token;
        if (!s || s === 429 || s >= 500) break;
        await markWaiting(slug, w.client_id, (err as Error).message);
      }
    }
    return false;
  })().finally(() => { sending[slug] = undefined; }));
}

// Everything waiting on this phone, in every tab. Returns the tabs that still have some.
export async function sendAll(headers: Record<string, string>) {
  const slugs: string[] = [];
  await Promise.all((await savedTabs()).map(async ({ slug }) => {
    if (!(await waitingIn(slug)).length) return;
    await sendWaiting(slug, headers);
    if ((await waitingIn(slug)).length) slugs.push(slug);
  }));
  return slugs;
}

// The last answer for each tab since the app opened: when nothing changed, the server says only that.
let seen: Record<string, Tab> = {};
// The same with what's waiting counted in, as the screen last had it: a tab opened before shows at once, and one that
// hasn't changed is the same object, so nothing is drawn again.
let shown: Record<string, { tab: Tab; waiting: string }> = {};
export const lastCopy = (slug: string): Tab | null => shown[slug]?.tab ?? null;
export function forgetCopies() { seen = {}; shown = {}; } // another account mustn't see them, or be told it's you in them

// A tab from the server, or this phone's last copy when there's no signal (offline: true). What's waiting goes up first
// and is counted in. Gone for good: the phone forgets it, unless expenses added offline never made it.
export async function openTab(slug: string, headers?: Record<string, string>): Promise<Tab> {
  const signedOut = await sendWaiting(slug, headers);
  try {
    const had = seen[slug], got = await api<Tab & { same?: true }>("GET", `/api/splits/${slug}${had?.version ? `?have=${had.version}` : ""}`, undefined, headers);
    const tab = got.same ? had : (seen[slug] = got);
    if (!tab.group && !got.same) await AsyncStorage.setItem(tabKey(slug), JSON.stringify(tab)).catch(() => {}); // groups stay on the account
    const list = await waitingIn(slug), waiting = JSON.stringify(list), was = shown[slug];
    if (got.same && was?.waiting === waiting && !signedOut) return was.tab;
    const made = { ...withWaiting(tab, list), signedOut };
    if (!signedOut) shown[slug] = { tab: made, waiting };
    return made;
  } catch (err) {
    const status = err instanceof ApiError ? err.status : 0, gone = status === 404;
    const waiting = await waitingIn(slug), kept = await read<Tab>(tabKey(slug)), now = Date.now() / 1000;
    if (kept && (waiting.length || (!gone && kept.deletes_at > now))) {
      return withWaiting({ ...kept, offline: !status, ended: kept.ended || gone || kept.expires_at < now }, waiting);
    }
    if (gone) { delete shown[slug]; await forgetTab(slug); }
    throw err;
  }
}

// Signing out: the next account on this phone mustn't find your trips. One with unsent expenses stays, or they'd be lost.
export async function forgetPrivate() {
  for (const { slug } of await savedTabs()) {
    if ((await read<Tab>(tabKey(slug)))?.private && !(await waitingIn(slug)).length) await forgetTab(slug);
  }
}
