/* Octoooo 应用壳 Service Worker：缓存外壳、API 永远走网络。 */
const CACHE_NAME = "octoooo-shell-v1";

const SHELL = [
  "/",
  "/styles.css",
  "/app.js",
  "/device-id.js",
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
            .filter((key) => key !== CACHE_NAME)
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
  // API 与健康检查永远网络优先，绝不缓存
  if (url.pathname.startsWith("/v1/") || url.pathname === "/health") return;
  // WebSocket upgrade 不经过 fetch
  if (url.pathname === "/ws") return;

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
