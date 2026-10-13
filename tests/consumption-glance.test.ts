import { it, expect } from "vitest";
import { consumptionGateway } from "./helpers/consumption.js";
it("requires separate glance permission, projects only seven source days and rejects full access", async()=>{
 const f=await consumptionGateway();
 try {
  const device=await f.pair("ambient-glance",{scopes:["activity:view","consumption:glance"],profile:{form_factor:"ambient",occasion:"mixed",presentation_cap:"summary",auth_class:"weak"}});
  expect(device.status).toBe(200);
  const catalog=await(await f.request("/v2/owner/management")).json();
  f.gateway.authorization.replace(device.id,{source_ids:[],activity_ids:[],source_keys:[catalog.consumption_keys[0].key],include_history:false});
  const response=await f.request("/v2/consumption/glance",device.token,device.id);expect(response.status).toBe(200);
  const data=await response.json();expect(data.sources).toHaveLength(1);expect(data.sources[0].days).toHaveLength(7);
  expect(data.sources[0].days[6]).toMatchObject({tokens:110,usd_micro:"120000"});
  expect(data.sources[0].days[0]).toMatchObject({tokens:null,usd_micro:null});
  expect(Object.keys(data.sources[0]).sort()).toEqual(["tool","today","time_zone","observed_at","stale","partial","failed","days"].sort());
  expect(Object.keys(data.sources[0].days[6]).sort()).toEqual(["date","tokens","usd_micro"]);
  expect((await f.request("/v2/consumption",device.token,device.id)).status).toBe(403);
  expect((await f.request("/v2/consumption/glance?days=90",device.token,device.id)).status).toBe(400);
  f.gateway.authorization.replace(device.id,{source_ids:[],activity_ids:[],source_keys:[],include_history:false});
  expect((await(await f.request("/v2/consumption/glance",device.token,device.id)).json()).sources).toEqual([]);
  const quotaOnly=await f.pair("quota-no-glance",{scopes:["activity:view","quota:view"]});
  expect((await f.request("/v2/consumption/glance",quotaOnly.token,quotaOnly.id)).status).toBe(403);
 } finally {await f.close();}
});
