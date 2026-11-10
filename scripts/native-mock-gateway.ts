import { consumptionConfig, consumptionReader } from "../tests/helpers/consumption.js";
import { createServer } from "node:http";
import { createServer as createTcpServer, connect, type Socket } from "node:net";
import { rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { randomUUID } from "node:crypto";
import { Gateway } from "../src/gateway.js";
import { UsageFacts, usageKey } from "../src/usage-facts.js";
import { sourceIdentityKey } from "../src/source-observations.js";
import { validR6Contract } from "../src/contracts-r6.js";
import { ensurePrivateDirectory } from "../apps/gateway/src/private-fs.js";

// Standalone synthetic server. Never imports local-env or connects a provider.
// 真实 Gateway 已提供 POST /v1/assistant/turns 与 /v1/assistant/confirmations，配对后即可给 App Intents 使用。
const dir = join(tmpdir(), `octoooo-native-mock-${randomUUID()}`);
ensurePrivateDirectory(dir);
const owner = "native-fixture-owner-0123456789012345";
const source = "native-fixture-source-0123456789012345";
const faultProxy = process.argv.includes("--fault-proxy");
const gateway = new Gateway({ host:"127.0.0.1", port:faultProxy ? 0 : 19341, databasePath:join(dir,"state.sqlite"), eventLogPath:join(dir,"events.jsonl"), providerInventoryPath:resolve("devices.yaml"), ownerToken:owner, sourceToken:source, pairingTtlMs:120000, maxBodyBytes:32768, callback:null, ntfy:null, consumption:consumptionConfig }, { consumptionReader });
const address = await gateway.start();
let offline = false;
const proxySockets = new Set<Socket>();
const proxy = faultProxy ? createTcpServer((socket) => {
  if (offline) { socket.destroy(); return; }
  const upstream = connect(address.port, "127.0.0.1");
  for (const connection of [socket, upstream]) {
    proxySockets.add(connection);
    connection.on("close", () => { proxySockets.delete(connection); socket.destroy(); upstream.destroy(); });
    connection.on("error", () => { socket.destroy(); upstream.destroy(); });
  }
  socket.pipe(upstream); upstream.pipe(socket);
}) : null;
if (proxy) await new Promise<void>((resolve, reject) => { proxy.once("error", reject); proxy.listen(19341, "127.0.0.1", resolve); });
const consumptionCatalog = await (await fetch(address.url+"/v2/owner/management",{headers:{Authorization:`Bearer ${owner}`,"Octoooo-Consumption-Version":"1","Octoooo-Protocol-Version":"1.1.0"}})).json() as {consumption_keys:Array<{key:string}>};
const now = new Date().toISOString();
const activityIDs: string[] = [];
for (let i = 0; i < 51; i++) {
  const id = `00000000-0000-4000-8000-${String(i + 1).padStart(12,"0")}`; activityIDs.push(id);
  gateway.store.createActivity({schema_version:"1.1.0",id,owner:"owner",correlation_id:randomUUID(),title:`原生合成事项 ${i+1}`,body:"来自隔离核心的真实 HTTP/WS 数据；不是提供商数据。",source:{id:"native-fixture",kind:"source"},urgency:"normal",sensitivity:"low",presentation_request:"full",actions:[],status:"unread",created_at:now,updated_at:now,read_at:null,dismissed_at:null,deliveries:[]});
}
const observation = {schema_version:"1.2.0" as const,source_id:"codex",instance_id:"native-fixture",host_id:"synthetic-host",native_id:"fixture-thread",source_observed_at:now,observation_id:"native-observation",status:"running" as const,capability:"observe" as const,availability:"healthy" as const,reason:null,title:"原生合成运行任务"};
gateway.observations.ingest(observation);
const usage = {provider:"Codex",account:"synthetic-account",window:"5 小时",metric:"used_percent" as const,observer:"fixture",observed_at:now,received_at:now,value:42,resets_at:null,window_minutes:300};
new UsageFacts(gateway.store).ingest(usage);
const exportIndex = process.argv.indexOf("--export-golden");
const exportDir = exportIndex < 0 ? null : resolve(process.argv[exportIndex + 1] ?? "");
if (exportDir !== null) mkdirSync(exportDir, { recursive: true });
const goldenBindings = new Map<string, { token: string; cursor: string }>();
const granted = new Set<string>(); let pairingApprovals = 0; let pairingBusy = false; let pairingPaused = false; let shuttingDown = false;
const grant = {source_ids:[],activity_ids:activityIDs,source_keys:[sourceIdentityKey(observation,observation.native_id),usageKey(usage)],include_history:true};
async function ownerRequest(path: string, method: string, body: unknown) {
  const response = await fetch(address.url+path,{method,headers:{Authorization:`Bearer ${owner}`,"Content-Type":"application/json","Octoooo-Protocol-Version":"1.1.0"},body:JSON.stringify(body)});
  if (!response.ok) throw new Error(`fixture owner request failed: ${response.status}`);
  return response;
}
const timer = setInterval(() => { void (async () => {
  if (pairingBusy || pairingPaused || shuttingDown) return; pairingBusy = true;
  try {
    const pendingResponse = await fetch(address.url+"/v1/pairings",{headers:{Authorization:`Bearer ${owner}`}});
    if (!pendingResponse.ok) throw new Error("fixture pairing list failed");
    const pending = await pendingResponse.json() as {pairings:Array<{code:string}>};
    const liveCodes = new Set(pending.pairings.map(row=>row.code));
    for (const pairing of gateway.store.listPendingPairings(new Date().toISOString())) {
      if (!liveCodes.has(pairing.code)) continue;
      if (!["apple-", "android-", "display-", "harmony-"].some(prefix => pairing.device_id.startsWith(prefix))) continue;
      const profile = pairing.requested_profile === null ? {} : JSON.parse(pairing.requested_profile) as Record<string,string>;
      const readonly = ["wearable","ambient","iot"].includes(profile.form_factor ?? "");
      const capabilities = JSON.parse(pairing.requested_capabilities ?? "[]") as string[];
      const canRead = !readonly || pairing.device_id.startsWith("display-");
      const consumption = !readonly && capabilities.includes("consumption_v1");
      if (consumption) { profile.occasion = "work"; profile.auth_class = "strong"; profile.presentation_cap = "full"; }
      const approved = await ownerRequest(`/v1/pairings/${pairing.code}/approve`,"POST",{role:"surface",target:"web-surface",scopes:!canRead ? ["activity:view","quota:view"] : ["activity:view","activity:read","quota:view",...(consumption ? ["consumption:view"] : [])],profile});
      const binding = await approved.json() as {token:string};
      pairingApprovals++;
      await ownerRequest(`/v1/owner/devices/${pairing.device_id}/query-grant`,"PUT",{...grant,source_keys:[...grant.source_keys,...(consumption ? consumptionCatalog.consumption_keys.map(row=>row.key) : [])]});
      granted.add(pairing.device_id);
      const sample = await fetch(address.url+"/v2/sync/snapshot?limit=200",{headers:{Authorization:`Bearer ${binding.token}`,"x-octo-device-id":pairing.device_id}});
      const page: unknown = await sample.json();
      if (!validR6Contract("snapshot-page",page)) throw new Error("Invalid native golden fixture");
      writeFileSync(join(dir,"golden-snapshot.json"),JSON.stringify(page,null,2));
      if (exportDir !== null && !readonly && goldenBindings.size === 0) {
        const pages: unknown[] = []; let next: string | null = null; let cursor = "";
        do {
          const path: string = next === null ? "/v2/sync/snapshot?limit=30" : `/v2/sync/snapshot?page=${encodeURIComponent(next)}&limit=30`;
          const response = await fetch(address.url + path, { headers: { Authorization: `Bearer ${binding.token}`, "x-octo-device-id": pairing.device_id } });
          const part = await response.json() as { next_page: string | null; cursor: string | null };
          if (!response.ok || !validR6Contract("snapshot-page", part)) throw new Error("Invalid exported snapshot");
          pages.push(part); next = part.next_page; cursor = part.cursor ?? "";
        } while (next !== null);
        goldenBindings.set(pairing.device_id, { token: binding.token, cursor });
        writeFileSync(join(exportDir,"snapshot-pages.json"),JSON.stringify(pages,null,2));
        writeFileSync(join(exportDir,"metadata.json"),JSON.stringify({schema_version:"1.2.0",synthetic:true,captured_at:new Date().toISOString(),expected_items:53,expected_activities:51},null,2));
      }
    }
  } catch { process.stderr.write("Synthetic pairing failed\n"); }
  finally { pairingBusy = false; }
})(); },200);
const control = createServer((req,res)=>{ void (async()=>{
  res.setHeader("Content-Type","application/json");res.setHeader("Cache-Control","no-store");
  if (req.method === "POST" && ["/pairing-pause", "/pairing-resume"].includes(req.url ?? "")) {
    pairingPaused = req.url === "/pairing-pause";
    res.end(JSON.stringify({ pairingPaused })); return;
  }
  if (faultProxy && req.method === "POST" && ["/offline", "/online"].includes(req.url ?? "")) {
    offline = req.url === "/offline";
    if (offline) for (const socket of proxySockets) socket.destroy();
    res.end(JSON.stringify({ offline })); return;
  }
  if(req.method === "GET" && req.url === "/evidence") {
    if (exportDir !== null) for (const [id, binding] of goldenBindings) {
      const response = await fetch(address.url + `/v2/sync/delta?cursor=${encodeURIComponent(binding.cursor)}`, { headers: { Authorization: `Bearer ${binding.token}`, "x-octo-device-id": id } });
      const delta: unknown = await response.json();
      if (!response.ok || !validR6Contract("delta-page",delta)) throw new Error("Invalid exported delta");
      writeFileSync(join(exportDir,"delta-read.json"),JSON.stringify(delta,null,2));
    }
    const pendingResponse=await fetch(address.url+"/v1/pairings",{headers:{Authorization:`Bearer ${owner}`}});
    if(!pendingResponse.ok)throw new Error("fixture pairing list failed");
    const pending=await pendingResponse.json() as {pairings:unknown[]};
    res.end(JSON.stringify({paired:granted.size,pairing_approvals:pairingApprovals,pending_pairings:pending.pairings.length,read:activityIDs.filter(id=>gateway.store.getActivity(id)?.read_at!=null).length,dismissed:activityIDs.filter(id=>gateway.store.getActivity(id)?.status==="dismissed").length,source_status:gateway.observations.list()[0]?.status}));return;
  }
  if(req.method === "POST" && req.url === "/revoke") {
    for(const id of granted) await ownerRequest(`/v1/owner/devices/${id}/query-grant`,"PUT",{source_ids:[],activity_ids:[],source_keys:[],include_history:false});
    res.end(JSON.stringify({cleared:true}));return;
  }
  res.statusCode=404;res.end("{}");
})().catch(()=>{res.statusCode=500;res.end("{}");});});
await new Promise<void>((resolve,reject)=>{control.once("error",reject);control.listen(19342,"127.0.0.1",resolve);});
process.stdout.write(JSON.stringify({ready:true,url:address.url,control:"http://127.0.0.1:19342",synthetic:true})+"\n");
async function close() { if(shuttingDown)return;shuttingDown=true;clearInterval(timer);control.close();for (const socket of proxySockets) socket.destroy();proxy?.close();await gateway.stop();rmSync(dir,{recursive:true,force:true});process.exit(0); }
process.on("SIGTERM",()=>{void close();});process.on("SIGINT",()=>{void close();});
