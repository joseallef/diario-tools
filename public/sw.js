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
  // "no-store" asks for what the server has now: never answer it from, or into, the offline cache.
  if (request.cache === "no-store") return;

  const fromCache = () => caches.match(request, { ignoreVary: true });
  const fromNetwork = () =>
    fetch(request).then((response) => {
      // Browsers refuse a redirected response as the answer to a navigation: never store one.
      if (response.ok && !response.redirected) {
        const copy = response.clone();
        caches.open(CACHE).then((cache) => cache.put(request, copy));
      }
      return response;
    });

  // The server redirects between "/", "/pt" and "/en"; offline, do it here.
  const offline = async () => {
    const hit = await fromCache();
    if (hit) return hit;
    if (request.mode === "navigate") {
      if (url.pathname === "/pt") return Response.redirect("/", 302);
      if (url.pathname === "/" && (await caches.match("/en", { ignoreVary: true }))) {
        return Response.redirect("/en", 302);
      }
    }
    return Response.error();
  };

  // Hashed build files never change; everything else prefers the network.
  event.respondWith(
    url.pathname.startsWith("/_next/static/")
      ? fromCache().then((hit) => hit || fromNetwork())
      : fromNetwork().catch(offline)
  );
});
