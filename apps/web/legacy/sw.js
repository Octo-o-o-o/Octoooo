/* Octoooo 应用壳 Service Worker：缓存外壳、API 永远走网络。 */
const CACHE_NAME = "octoooo-shell-brand01-56ddfd4f3314-0ee00a3fa09f";

const SHELL = [
  "/",
  "/styles.css",
  "/ui-palette.css",
  "/app.js",
  "/client.js",
  "/gateway-url.js",
  "/tasks.js",
  "/device-id.js",
  "/presentation.js",
  "/usage-consumption.js",
  "/manifest.webmanifest",
  "/offline.html",
  "/favicon.svg",
  "/icons/icon.svg",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith("octoooo-shell-") && key !== CACHE_NAME)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/v2/presentation/")) return;
  // Only the fixed public application shell may enter Cache Storage.
  if (!SHELL.includes(url.pathname) || url.search || request.headers.has("Authorization")) return;

  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(async () => {
        const cached = await caches.match(request);
        if (cached) return cached;
        if (request.mode === "navigate") {
          const fallback = await caches.match("/offline.html");
          if (fallback) return fallback;
        }
        return Response.error();
      }),
  );
});
