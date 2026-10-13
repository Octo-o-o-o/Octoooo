import { readFileSync } from "node:fs";

export function staticFile(pathname: string, root = new URL("../../web/", import.meta.url)): { contentType: string; content: Buffer } | null {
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
    return {
      contentType: file.contentType,
      content: readFileSync(new URL(file.name, root)),
    };
  }
