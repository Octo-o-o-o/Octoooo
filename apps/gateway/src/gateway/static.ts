import { compatibilityResourceUrl } from "../entrypoint.js";
import { existsSync } from "node:fs";
import { cachedStaticFile, staticRepresentation, type StaticAsset } from "./static-assets.js";

export function staticFile(pathname: string, root = new URL("../../apps/web/dist/", compatibilityResourceUrl(import.meta.url)), acceptEncoding?: string): StaticAsset | null {
    const product = pathname === "/owner" || pathname.startsWith("/owner-assets/") ? "owner" : "device";
    const productRoot = new URL(`${product}/`, root);
    if (existsSync(new URL("index.html", productRoot))) {
      const asset = product === "owner" ? pathname.replace(/^\/owner-assets\//, "") : pathname.slice(1);
      const html = pathname === "/" || pathname === "/index.html" || pathname === "/owner";
      const publicAssets: Record<string, string> = { "sw.js": "text/javascript", "manifest.webmanifest": "application/manifest+json", "offline.html": "text/html", "favicon.svg": "image/svg+xml", "icons/icon.svg": "image/svg+xml", "icons/icon-192.png": "image/png", "icons/icon-512.png": "image/png", "icons/icon-maskable-512.png": "image/png" };
      // Vite keeps dotted worker names (including pdf.worker.min-<hash>.mjs).
      const allowed = html || (product === "device" && !!publicAssets[asset]) || /^(?:assets\/[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*\.(?:m?js|css|svg)|pcm-capture\.js|anyvia-device-sw\.js)$/.test(asset);
      if (!allowed || (product === "owner" && asset === "anyvia-device-sw.js")) return null;
      const file = new URL(html ? "index.html" : asset, productRoot);
      if (!existsSync(file)) return null;
      let content = cachedStaticFile(file).content;
      if (html) {
        let text = content.toString();
        if (product === "owner") text = text.replaceAll('"./assets/', '"/owner-assets/assets/');
        // Empty metadata is resolved to this verified same-origin Gateway by the product entrypoint.
        text = text.replace("<head>", '<head><meta name="anyvia-embedded-gateway" content="1">');
        content = Buffer.from(text);
      }
      return staticRepresentation({ contentType: html ? "text/html; charset=utf-8" : publicAssets[asset] ?? (asset.endsWith(".svg") ? "image/svg+xml; charset=utf-8" : asset.endsWith(".css") ? "text/css; charset=utf-8" : "text/javascript; charset=utf-8"), content,
        ...(html ? { cacheControl: "no-store" } : {}) }, productRoot, html ? "index.html" : asset, acceptEncoding);
    }
    const files: Record<string, { name: string; contentType: string }> = {
      "/owner": { name: "index.html", contentType: "text/html; charset=utf-8" },
      "/client.js": { name: "client.js", contentType: "text/javascript; charset=utf-8" },
      "/gateway-url.js": { name: "gateway-url.js", contentType: "text/javascript; charset=utf-8" },
      "/presentation.js": { name: "presentation.js", contentType: "text/javascript; charset=utf-8" },
      "/usage-consumption.js": { name: "usage-consumption.js", contentType: "text/javascript; charset=utf-8" },
      "/tasks.js": { name: "tasks.js", contentType: "text/javascript; charset=utf-8" },
      "/": { name: "index.html", contentType: "text/html; charset=utf-8" },
      "/offline.html": {
        name: "offline.html",
        contentType: "text/html; charset=utf-8",
      },
      "/app.js": {
        name: "app.js",
        contentType: "text/javascript; charset=utf-8",
      },
      "/sw.js": {
        name: "sw.js",
        contentType: "text/javascript; charset=utf-8",
      },
      "/device-id.js": {
        name: "device-id.js",
        contentType: "text/javascript; charset=utf-8",
      },
      "/ui-palette.css": {name:"ui-palette.css",contentType:"text/css; charset=utf-8"},
      "/styles.css": {
        name: "styles.css",
        contentType: "text/css; charset=utf-8",
      },
      "/manifest.webmanifest": {
        name: "manifest.webmanifest",
        contentType: "application/manifest+json; charset=utf-8",
      },
      "/favicon.svg": { name: "favicon.svg", contentType: "image/svg+xml" },
      "/icons/icon.svg": { name: "icons/icon.svg", contentType: "image/svg+xml" },
      "/icons/icon-192.png": { name: "icons/icon-192.png", contentType: "image/png" },
      "/icons/icon-512.png": { name: "icons/icon-512.png", contentType: "image/png" },
      "/icons/icon-maskable-512.png": {
        name: "icons/icon-maskable-512.png",
        contentType: "image/png",
      },
    };
    const file = files[pathname];
    if (file === undefined) {
      return null;
    }
    return staticRepresentation({ contentType: file.contentType, content: cachedStaticFile(new URL(file.name, root)).content }, root, file.name, acceptEncoding);
  }
