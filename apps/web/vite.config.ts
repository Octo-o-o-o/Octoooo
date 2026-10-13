import { personalDraftOfflineShell } from "./draft-offline-plugin.js";
import { defineConfig, type Plugin } from "vite";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";

function offlineShell(): Plugin {
  return { name: "device-public-shell", generateBundle(_options, bundle) {
    for (const file of ["manifest.webmanifest", "offline.html", "favicon.svg", "icons/icon.svg", "icons/icon-192.png", "icons/icon-512.png", "icons/icon-maskable-512.png"]) this.emitFile({ type: "asset", fileName: file, source: readFileSync(resolve(import.meta.dirname, "legacy", file)) });
    this.emitFile({ type: "asset", fileName: "sw.js", source: "/* Retire octoooo-shell caches; application upgrade owns the replacement. */ self.addEventListener('install',()=>self.skipWaiting());self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('octoooo-shell-')).map(k=>caches.delete(k)))).then(()=>self.registration.unregister())));" });
    const files = ["./", "./index.html", "./pcm-capture.js", ...Object.keys(bundle).filter(name => name !== "index.html" && /\.(?:html|js|css|woff2?|svg|png)$/.test(name)).map(name => `./${name}`)];
    const revision = createHash("sha256").update(JSON.stringify(files)).digest("hex").slice(0, 16);
    const source = `const CACHE = ${JSON.stringify(`anyvia-device-shell-${revision}`)};
const FILES = ${JSON.stringify(files)};
const urls = new Set(FILES.map(path => new URL(path, self.registration.scope).href));
self.addEventListener('install', event => event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', event => event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('anyvia-device-shell-') && key !== CACHE).map(key => caches.delete(key)))).then(() => self.clients.claim())));
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || request.headers.has('Authorization') || !urls.has(request.url)) return;
  event.respondWith(fetch(request).then(response => {
    if (response.ok && response.type !== 'opaque') event.waitUntil(caches.open(CACHE).then(cache => cache.put(request, response.clone())));
    return response;
  }).catch(() => caches.match(request).then(response => response || Response.error())));
});`;
    this.emitFile({ type: "asset", fileName: "anyvia-device-sw.js", source });
  } };
}
export default defineConfig(({ mode }) => {
  if (mode !== "device" && mode !== "owner" && mode !== "execution") throw new Error("Build mode must be device or owner");
  return {
    root: resolve(import.meta.dirname, mode),
    base: "./",
    publicDir: resolve(import.meta.dirname, "public"),
    plugins: [...(mode === "owner" ? [personalDraftOfflineShell()] : []),...(mode === "device" ? [offlineShell()] : []), { name: "runtime-notice-inputs", generateBundle() {
      const directory = resolve(import.meta.dirname, "dist"); mkdirSync(directory, { recursive: true });
      writeFileSync(resolve(directory, `${mode}-inputs.json`), JSON.stringify([...this.getModuleIds()].filter(id => id.includes("node_modules/") && !id.startsWith("\0"))));
    } }],
    build: { assetsInlineLimit: mode === "owner" ? 0 : undefined, rollupOptions: mode === "owner" ? { input: { owner: resolve(import.meta.dirname, "owner/index.html"), offline: resolve(import.meta.dirname, "owner/offline/index.html") } } : undefined, outDir: resolve(import.meta.dirname, "dist", mode), emptyOutDir: true, sourcemap: true },
    server: { host: "127.0.0.1", strictPort: true, port: mode === "device" ? 4173 : 4174 },
    preview: { host: "127.0.0.1", strictPort: true, port: mode === "device" ? 4173 : 4174 },
  };
});
