import { createHash } from "node:crypto";
/** Real production-bundle browser fixture. Optional explicit isolated bundle; never a synthetic offline shell. */
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { readFileSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { resolve, relative, isAbsolute, join } from "node:path";
import { expect } from "vitest";
import { owner, r6Gateway } from "./r6-gateway.js";
export function profileDirectory(label:string){const root=resolve("artifacts/pd");mkdirSync(root,{recursive:true});return mkdtempSync(join(root,label.slice(0,2)+"-"));}
function artifactHash(root:string){const hash=createHash("sha256");const walk=(path:string)=>{for(const item of readdirSync(path,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name))){const file=join(path,item.name);if(item.isDirectory())walk(file);else hash.update(relative(root,file)).update(readFileSync(file));}};walk(root);return hash.digest("hex");}
export async function rotationFixture(){
 const root=process.env.ANYVIA_ROTATION_CANDIDATE_DIST??resolve("apps/web/dist/owner");if(!isAbsolute(root))throw new Error("Rotation bundle path must be absolute.");
 const evidence=profileDirectory("evidence-"+(process.env.OCTO_BROWSER_ENGINE??"unknown"));const fingerprint=artifactHash(root);writeFileSync(join(evidence,"candidate.json"),JSON.stringify({root,artifactSHA256:fingerprint},null,2));console.info("ROTATION_CANDIDATE",JSON.stringify({root,artifactSHA256:fingerprint}));
 const requests:Array<{method:string|undefined;url:string|undefined}>=[];
 const server=createServer((request,response)=>{requests.push({method:request.method,url:request.url});const pathname=new URL(request.url!,"http://localhost").pathname;const file=resolve(root,"."+(pathname.endsWith("/")?pathname+"index.html":pathname)),inside=relative(root,file);if(inside.startsWith("..")||isAbsolute(inside)){response.writeHead(404).end();return;}
  try{response.setHeader("Cache-Control","no-store");response.setHeader("Content-Type",file.endsWith(".js")?"text/javascript":file.endsWith(".css")?"text/css":file.endsWith(".svg")?"image/svg+xml":"text/html");response.end(readFileSync(file));}catch{response.writeHead(404).end();}});
 let gateway:Awaited<ReturnType<typeof r6Gateway>>|null=null,closed=false;
 const close=async()=>{if(closed)return;closed=true;const failures:unknown[]=[];try{await gateway?.close();}catch(error){failures.push(error);}try{server.closeAllConnections();await new Promise<void>(done=>server.close(()=>done()));}catch(error){failures.push(error);}try{if(artifactHash(root)!==fingerprint)throw new Error("Isolated candidate artifact changed during check");}catch(error){failures.push(error);}if(failures.length)throw new AggregateError(failures,"Candidate fixture cleanup failed");};
 try{await new Promise<void>(done=>server.listen(0,"127.0.0.1",done));const url=`http://127.0.0.1:${(server.address() as AddressInfo).port}`;gateway=await r6Gateway(undefined,{allowedOrigins:[url]});const init=await gateway.request("/v3/owner/personal/vault",owner,"POST",{action:"initialize",passphrase:"synthetic-node-recovery-distinct-password"});expect(init.status).toBe(200);return{url,gateway,close,evidence,requests};}catch(error){await close();throw error;}
}
