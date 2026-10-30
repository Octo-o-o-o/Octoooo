import { createHash } from "node:crypto";
import type { Plugin } from "vite";

/** Owner build only. Add owner/offline/index.html as a real Rollup HTML input.
 * The worker's scope is /owner/offline/; its explicit URL allowlist excludes APIs and Owner index.html.
 */
export function personalDraftOfflineShell(): Plugin {
  return { name: "personal-draft-static-offline-shell", enforce: "post", generateBundle(_options, bundle) {
    if (!bundle["offline/index.html"]) throw new Error("Owner offline HTML entry missing; refuse incomplete offline shell");
    // Cache the offline editor's dependency graph, not every management page.
    const files = new Set<string>(["offline/index.html"]);
    function include(name: string) {
      if (files.has(name)) return;
      const output = bundle[name];
      if (!output) throw new Error(`Offline shell dependency missing: ${name}`);
      files.add(name);
      if (output.type !== "chunk") return;
      for (const dependency of [...output.imports, ...output.dynamicImports]) include(dependency);
      for (const css of output.viteMetadata?.importedCss ?? []) include(css);
      for (const asset of output.viteMetadata?.importedAssets ?? []) include(asset);
    }
    const entry = Object.values(bundle).find(output => output.type === "chunk" && output.isEntry && output.name === "offline");
    if (!entry) throw new Error("Offline editor entry chunk missing");
    include(entry.fileName);
    const hash = createHash("sha256"); let size = 0;
    for (const name of [...files].sort()) {
      const output = bundle[name]!, content = output.type === "chunk" ? output.code : output.source;
      size += typeof content === "string" ? Buffer.byteLength(content) : content.byteLength;
      hash.update(name).update(content);
    }
    if (size > 32 * 1024 * 1024) throw new Error("Offline static shell exceeds 32 MiB build budget");
    const urls = [...files].sort().map(name => name.startsWith("offline/") ? `./${name.slice(8)}` : `../${name}`);
    const worker = `const CACHE=${JSON.stringify(`anyvia-personal-draft-shell-${hash.digest("hex").slice(0, 20)}`)};
const FILES=${JSON.stringify(urls)};
const allowed=new Set(FILES.map(file=>new URL(file,self.registration.scope).href));
const landing=new URL('./index.html',self.registration.scope).href;
self.addEventListener('install',event=>event.waitUntil((async()=>{
 const cache=await caches.open(CACHE);
 try { await cache.addAll(FILES); await self.skipWaiting(); }
 catch(error){await caches.delete(CACHE);
  const reason=error instanceof Error?(error.name+': '+error.message).slice(0,240):'unknown cache failure';
  for(const client of await self.clients.matchAll({type:'window',includeUncontrolled:true}))client.postMessage({kind:'anyvia-draft-install-error',reason});
  throw error;
 }
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 await Promise.all((await caches.keys()).filter(key=>key.startsWith('anyvia-personal-draft-shell-')&&key!==CACHE).map(key=>caches.delete(key)));
 await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
 const request=event.request;if(request.method!=='GET'||request.headers.has('Authorization'))return;
 const canonical=request.url===self.registration.scope?landing:request.url;if(!allowed.has(canonical))return;
 event.respondWith((async()=>{
  // Cache contains only the immutable build allowlist. No runtime response is ever written here.
  const cached=await (await caches.open(CACHE)).match(canonical);
  return cached||Response.error();
 })());
});`;
    this.emitFile({ type: "asset", fileName: "offline/drafts-sw.js", source: worker });
  } };
}
