import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { gzipSync, gunzipSync, brotliCompressSync } from "node:zlib";
import { createHash } from "node:crypto";
import { afterEach, expect, it } from "vitest";
import { scanSessionTokens, SessionTokenCache } from "../apps/gateway/src/adapters/session-tokens.js";
import { staticFile } from "../apps/gateway/src/gateway/static.js";
import { regularFileLinesSync } from "../apps/gateway/src/private-fs.js";
const dirs: string[] = [];
function temp() { const path = fs.mkdtempSync(join(tmpdir(), "anyvia-perf-test-")); dirs.push(path); return path; }
afterEach(() => { for (const path of dirs.splice(0)) fs.rmSync(path,{recursive:true,force:true}); });

it("cached file facts keep exact window edges, detect same-length replacement, and survive eviction without losing facts", () => {
  const root = temp(), directory = join(root,"project"); fs.mkdirSync(directory);
  const file = join(directory,"session.jsonl"), now = Date.now(), day = 86400000;
  const write = (tokens: number) => fs.writeFileSync(file, JSON.stringify({type:"assistant",timestamp:new Date(now-day).toISOString(),usage:{input_tokens:tokens,output_tokens:1}})+"\n");
  write(4); const cache = new SessionTokenCache(1, 4096), input = { roots:{qoderProjects:[root]}, now, cache };
  const original = fs.readFileSync; let reads = 0;
  fs.readFileSync = ((path: Parameters<typeof original>[0], ...args: unknown[]) => {
    if (String(path) === file) reads++;
    return (original as (...input: unknown[]) => unknown)(path,...args);
  }) as typeof original; syncBuiltinESMExports();
  try {
    const first = scanSessionTokens(input); expect(first.find(f=>f.window==="token:24h")?.value).toBe(5);
    const before = reads, second = scanSessionTokens({...input,now:now+1});
    expect(reads).toBe(before); expect(second.find(f=>f.window==="token:24h")?.value).toBe(0); expect(second.find(f=>f.window==="token:7d")?.value).toBe(5);
    write(8); expect(scanSessionTokens(input).find(f=>f.window==="token:7d")?.value).toBe(9); expect(reads).toBeGreaterThan(before);
    const uncached = new SessionTokenCache(0,0); expect(scanSessionTokens({...input,cache:uncached})).toEqual(scanSessionTokens(input));
    fs.unlinkSync(file); expect(scanSessionTokens(input)).toEqual([]);
  } finally { fs.readFileSync=original; syncBuiltinESMExports(); }
});

it("static representations are bounded to the public allowlist and honor encoding exclusions and final HTML bytes", () => {
  const root=temp(), device=join(root,"device"), assets=join(device,"assets"); fs.mkdirSync(assets,{recursive:true});
  fs.writeFileSync(join(device,"index.html"),"<head></head><body>public</body>");
  const name="assets/app-12345678.js", content=Buffer.from("public data;".repeat(1000)), gzip=gzipSync(content), br=brotliCompressSync(content), hash=(data:Buffer)=>createHash("sha256").update(data).digest("hex");
  fs.writeFileSync(join(device,name),content);fs.writeFileSync(join(device,name+".gz"),gzip);fs.writeFileSync(join(device,name+".br"),br);
  fs.writeFileSync(join(device,"public-assets.json"),JSON.stringify({version:1,assets:{[name]:{bytes:content.length,sha256:hash(content),gzip:{file:name+".gz",sha256:hash(gzip)},br:{file:name+".br",sha256:hash(br)}}}}));
  const url=pathToFileURL(root+"/");
  const compressed=staticFile("/"+name,url,"gzip, br;q=0")!; expect(compressed.encoding).toBe("gzip");expect(gunzipSync(compressed.content)).toEqual(content);expect(compressed.cacheControl).toContain("immutable");
  expect(staticFile("/"+name,url,"gzip;q=0, br;q=0, identity;q=0")?.notAcceptable).toBe(true);
  expect(staticFile("/"+name,url,"gzip;q=0, br;q=0")?.encoding).toBeUndefined();
  expect(staticFile("/public-assets.json",url)).toBeNull();expect(staticFile("/assets/../../private.json",url)).toBeNull();
  const html=staticFile("/",url)!; expect(html.content.toString()).toContain("anyvia-embedded-gateway");expect(html.etag).toBe(`"${hash(html.content)}"`);expect(html.cacheControl).toBe("no-store");
  // Rebuild/replacement invalidates the identity cache and rejects the stale compression manifest.
  fs.writeFileSync(join(device,name),"new asset");expect(staticFile("/"+name,url,"gzip")?.content.toString()).toBe("new asset");
});

it("streaming journal lines preserve large Unicode records and close on early cancellation", () => {
  const root=temp(), file=join(root,"events.jsonl"), large=JSON.stringify({text:"界".repeat(50000)});
  fs.writeFileSync(file,large+"\n{bad}\n"+JSON.stringify({id:"last"})+"\n",{mode:0o600});
  expect([...regularFileLinesSync(file)]).toEqual([large,"{bad}",'{"id":"last"}']);
  const iterator=regularFileLinesSync(file);expect(iterator.next().value).toBe(large);iterator.return(undefined);
  fs.renameSync(file,file+".moved");expect([...regularFileLinesSync(file+".moved")]).toHaveLength(3);
});

it("failed file reads suppress the whole source aggregate and recover without caching partial data", () => {
  const root = temp(), dir = join(root,"project"); fs.mkdirSync(dir);
  const file = join(dir,"bad.jsonl"), now = Date.now();
  const event = (tokens:number) => JSON.stringify({type:"assistant",timestamp:new Date(now).toISOString(),usage:{input_tokens:tokens}})+"\n";
  fs.writeFileSync(join(dir,"good.jsonl"),event(100));fs.writeFileSync(file,event(200));
  const cache = new SessionTokenCache(), incomplete:string[] = [], input = {roots:{qoderProjects:[root],codebuddyProjects:[root]},now,cache,onIncomplete:(source:string)=>incomplete.push(source)};
  expect(scanSessionTokens(input).find(f=>f.provider==="qoder"&&f.window==="token:7d")?.value).toBe(300);
  cache.clear();const original=fs.readFileSync;
  fs.readFileSync=((path:Parameters<typeof original>[0],...args:unknown[])=>{if(String(path)===file)throw Error("EIO");return (original as (...args:unknown[])=>unknown)(path,...args);}) as typeof original;syncBuiltinESMExports();
  try{expect(scanSessionTokens(input).filter(f=>f.provider==="qoder")).toEqual([]);expect(incomplete).toContain("qoder");}
  finally{fs.readFileSync=original;syncBuiltinESMExports();}
  expect(scanSessionTokens(input).find(f=>f.provider==="qoder"&&f.window==="token:7d")?.value).toBe(300);
});
