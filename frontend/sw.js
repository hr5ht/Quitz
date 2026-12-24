// Opens a tab with no signal. Pages and files always come from the network when there is one; the last copy of each is
// kept for when there isn't. Every tab is the same page, so one copy does for all of them. The tab's data isn't here:
// split.js keeps that (offline.js).
// shortcut: a very weak signal waits for the browser to give up first; add a time limit if that feels slow
const KEEP = "quitz-1";
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (ev) => ev.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (ev) => {
  const url = new URL(ev.request.url), page = ev.request.mode === "navigate" && url.pathname.startsWith("/g/");
  if (ev.request.method !== "GET" || url.origin !== self.location.origin || !(page || url.pathname.startsWith("/static/"))) return;
  const key = page ? "/g/" : url.pathname;
  ev.respondWith(fetch(ev.request).then((res) => {
    if (res.status === 200) {
      const copy = res.clone();
      ev.waitUntil(caches.open(KEEP).then((c) => c.put(key, copy)));
    }
    return res;
  }).catch(async () => (await caches.match(key)) || Response.error()));
});
