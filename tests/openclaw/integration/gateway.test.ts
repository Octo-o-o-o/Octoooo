import {test,expect} from "vitest";
import {ownerFixture} from "./owner-fixture.js";
import {randomUUID} from "node:crypto";
import {join} from "node:path";
import {writePrivateFileExclusive} from "../../../apps/gateway/src/private-fs.js";
import {createBackup,prepareRestore,verifyBackup} from "../../../apps/gateway/src/backup.js";
import {Store} from "../../../apps/gateway/src/store.js";
import {PersonalVault} from "../../../apps/gateway/src/adapters/sqlite/personal-vault.js";
import {PersonalCases} from "../../../apps/gateway/src/adapters/sqlite/personal-cases.js";
import {PersonalDispatch} from "../../../apps/gateway/src/adapters/sqlite/personal-dispatch.js";
import {PersonalOpenClawInvocations} from "../../../apps/gateway/src/adapters/sqlite/personal-openclaw-invocations.js";
for(const [transport,id] of [["node","712"],["fastify","713"]] as const)test(`UPGRADE.T08.${id} ${transport} prepare ACK retry reuses exact live scope and old boundary cannot rebind`,async()=>{
 const f=await ownerFixture(transport,false);try{
  const request={action:"prepare",spaceId:"unified",connectionId:f.connection.id,connectionRevision:f.connection.revision,expected:f.expected};
  const first=await f.post("openclaw-invocations",request);expect(first.status).toBe(200);const original=await first.json();
  // Simulate response not retained by caller; same captured request must not
  // create a second process, transport identity, or any model/task request.
  const retry=await f.post("openclaw-invocations",request);expect(retry.status).toBe(200);expect(await retry.json()).toEqual(original);expect(f.peer.methods).toEqual(["connect"]);
  expect((await f.post("openclaw-invocations",{...request,expected:{...f.expected,authorityEpoch:f.expected.authorityEpoch+1}})).status).toBe(409);expect(f.peer.methods).toEqual(["connect"]);
 }finally{await f.close();}
},30000);
test("UPGRADE.T08.715 actual backup restore retains native facts and unknown reservation but quarantines old task authority",async()=>{
 const f=await ownerFixture("node",false);try{
  const base={spaceId:"unified",expected:f.expected};expect((await f.post("openclaw-invocations",{...base,action:"prepare",connectionId:f.connection.id,connectionRevision:f.connection.revision})).status).toBe(200);
  const preview=await f.post("openclaw-invocations",{...base,action:"preview",clientId:randomUUID(),caseId:f.c.id,caseRevision:f.c.revision,connectionId:f.connection.id,prompt:"PRIVATE software backup prompt"});expect(preview.status).toBe(200);const p=await preview.json();expect((await f.post("openclaw-invocations",{...base,action:"submit",id:p.id,previewDigest:p.previewDigest,usageConsent:true})).status).toBe(200);
  await expect.poll(async()=>{const r=await fetch(f.address.url+"/v3/owner/personal/openclaw-invocations?"+new URLSearchParams({spaceId:"unified",id:p.id}),{headers:{Authorization:"Bearer "+f.owner}});return (await r.json()).observation?.runId;}).toBe("synthetic-actual-run");
  expect((await f.post("openclaw-invocations",{...base,action:"refreshHistory",id:p.id,offset:0})).status).toBe(200);await f.gateway.stop();
  writePrivateFileExclusive(join(f.root,".env"),"\n");const backup=await createBackup({DOTENV_CONFIG_PATH:join(f.root,".env"),OCTO_DB_PATH:join(f.root,"node.sqlite"),OCTO_EVENT_LOG:join(f.root,"events.jsonl"),OCTO_BACKUP_DIR:join(f.root,"backups")},process.cwd());expect(verifyBackup(backup.backup).status).toBe("verified");
  const destination=join(f.root,"restored");expect(prepareRestore(backup.backup,destination).status).toBe("prepared");const store=new Store(join(destination,"octoooo.sqlite")),vault=new PersonalVault(store.database),cases=new PersonalCases(store.database,vault),dispatch=new PersonalDispatch(store.database,vault);let writes=0;
  const service=new PersonalOpenClawInvocations(store.database,vault,dispatch,{binding(){throw Error("No revived runtime");},assertBinding(){throw Error("No revived runtime");},begin(){writes++;},async history(){throw Error("No revived runtime");},async interrupt(){throw Error("No revived runtime");},stopConnection(){}},cases);
  try{expect(vault.status()).toMatchObject({state:"locked",restoreQuarantined:true});await vault.unlock("openclaw-software-recovery");expect(service.get("unified",p.id)).toMatchObject({quarantined:true,state:"queued",observation:{runId:"synthetic-actual-run",execution:"unknown"}});expect(service.history("unified",p.id).entries).toHaveLength(1);expect(dispatch.inspect(p.id).state).toBe("unknown");const row=store.database.prepare("SELECT object_id FROM personal_dispatches WHERE id=?").get(p.id) as {object_id:string};const intent=vault.readServiceObject<{binding:{grantId:string}}>("dispatch",row.object_id)!;expect(dispatch.inspectBudget(intent.value.binding.grantId)).toMatchObject({callsReserved:1,costReservedMicros:123,callsSettled:0,costSettledMicros:0});expect(()=>service.deliver("unified",p.id,f.expected)).toThrow();expect(()=>service.enqueue("unified",p.id,p.previewDigest,f.expected)).toThrow();expect(writes).toBe(0);expect(f.peer.methods.filter(m=>m==="chat.send")).toHaveLength(1);}finally{service.dispose();vault.dispose();store.close();}
 }finally{await f.close();}
},60000);
