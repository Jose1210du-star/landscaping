/* Keeps the app opening with a weak or missing signal. */
const CACHE = "lt-full-1";
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  const runtime = url.origin === "https://cdn.jsdelivr.net"; // fixed version, so the cached copy is safe
  if (e.request.method !== "GET" || (url.origin !== location.origin && !runtime)) return;
  const save = (res) => {
    if (res.ok || res.type === "opaque") { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
    return res;
  };
  e.respondWith(runtime
    ? caches.match(e.request).then((hit) => hit || fetch(e.request).then(save))
    : fetch(e.request).then(save).catch(() => caches.match(e.request)));
});
