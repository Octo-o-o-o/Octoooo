import { join } from "node:path";
import { readFileSync, writeSync } from "node:fs";
import { Store } from "../../../apps/gateway/src/store.js";
import { EventJournal } from "../../../apps/gateway/src/events.js";
import { ProviderRegistry } from "../../../apps/gateway/src/providers.js";
import { ActivityService } from "../../../apps/gateway/src/modules/activity/application/service.js";
import { SqliteSourceDeliveryRepository } from "../../../apps/gateway/src/adapters/sqlite/source-delivery.js";
import { SourceDeliveryService } from "../../../apps/gateway/src/modules/source-delivery/application/service.js";
const [dir, mode, id] = process.argv.slice(2);
if (!dir || !id || !["before-routing", "after-claim", "capacity"].includes(mode ?? "")) throw new Error("fixture arguments");
const store = new Store(join(dir,"state.sqlite"),undefined,{providerInventoryPath:join(dir,"inventory.yaml")});
const providers = ProviderRegistry.fromFile(join(dir,"inventory.yaml"));
const journal = new EventJournal(store,join(dir,"events.jsonl"));
const activities = new ActivityService(store,journal,providers);
const repository = new SqliteSourceDeliveryRepository(store);
let now = Date.now();
const service = new SourceDeliveryService(repository,activities,()=>true,async()=>{throw new Error("fixture must not publish");},()=>now);
const body = JSON.parse(readFileSync(join(dir,"request.json"),"utf8"));
const epoch = repository.epoch().epoch;
if (mode === "capacity") {
  const start = performance.now();
  for(let i=0;i<10000;i++) { service.accept("fixture-source",epoch,`00000000-0000-4000-8000-${String(i).padStart(12,"0")}`,body); now += 100; }
  let full = false;
  try { service.accept("fixture-source",epoch,id,body); } catch(error) { full = error instanceof Error && error.message === "capacity_exhausted"; }
  process.stdout.write(JSON.stringify({count:repository.count(),activities:activities.list(true).length,seconds:(performance.now()-start)/1000,full})+"\n"); store.close();
} else {
  service.accept("fixture-source",epoch,id,body);
  if (mode === "after-claim") repository.claim("fixture-source",id);
  writeSync(1,JSON.stringify({mode,reached:true})+"\n");
  process.kill(process.pid,"SIGKILL");
}
