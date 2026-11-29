// SK Chicken service worker: makes the app installable and shows a friendly
// offline page. Business data (pages and /api) is never cached, so nobody sees
// stale balances.
const CACHE = "skc-shell-v2";
const SHELL = ["/offline.html", "/brand/icons/icon-192.png"];
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)));
  self.skipWaiting();
});
self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});
self.addEventListener("fetch", (e) => {
  const r = e.request;
  if (r.method !== "GET") return;
  const url = new URL(r.url);
  if (url.origin !== location.origin) return;
  if (r.mode === "navigate") {
    e.respondWith(fetch(r).catch(() => caches.match("/offline.html")));
    return;
  }
  if (SHELL.includes(url.pathname))
    e.respondWith(caches.match(r).then((hit) => hit || fetch(r)));
});
