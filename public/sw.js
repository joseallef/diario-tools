// Offline support. Only the app's own GET files are cached; user PDFs never pass through here.
const CACHE = "diariotools-v1";

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;

  const fromCache = () => caches.match(request, { ignoreVary: true });
  const fromNetwork = () =>
    fetch(request).then((response) => {
      if (response.ok) {
        const copy = response.clone();
        caches.open(CACHE).then((cache) => cache.put(request, copy));
      }
      return response;
    });

  // Hashed build files never change; everything else prefers the network.
  event.respondWith(
    url.pathname.startsWith("/_next/static/")
      ? fromCache().then((hit) => hit || fromNetwork())
      : fromNetwork().catch(() => fromCache().then((hit) => hit || Response.error()))
  );
});
