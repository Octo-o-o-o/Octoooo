import { matchesFocusTarget } from "../apps/web/src/shared/focus-context.js";
import { expect, it } from "vitest";
import { DeviceClient } from "../packages/client/src/client.js";
import { PersonalInputClient, type PersonalInputPermission } from "../packages/client/src/personal-input.js";
const id = () => crypto.randomUUID();
function permission(): PersonalInputPermission {
  return { id: id(), revision: 1, label: "精确事项", spaceId: "unified", expected: { nodeId: id(), authorityEpoch: 1, vaultGeneration: 1, restrictionSequence: 0 },
    target: { hostId: "local", connectionId: id(), connectionRevision: 1, connectionEpoch: 1, provider: "claude" },
    caseScope: { caseId: id(), caseRevision: 1, controlGeneration: 1, hardConstraintsRevision: 1 },
    expiresAt: Date.now()+60000, maxSubmissions: 1, perSubmission: { maxRequests: 1, maxCostMicros: 1000000, costUnit: "prompt-request" } };
}
it("allows only exact v3 device POST and keeps Owner routes outside the device client", async () => {
  let calls=0; const device=new DeviceClient({baseUrl:"https://example.test",fetch:async()=>{calls++;return Response.json({version:1,permissions:[]});}});
  device.bind({id:"device",token:"synthetic"});
  for(const path of ["/v3/device/personal/input?other=1","/v3/owner/personal/input","/v3/device/personal/input/","/v3/device/personal/../personal/input"])
    await expect(device.request(path,{method:"POST"})).rejects.toThrow("Not a device API");
  await expect(device.request("/v3/device/personal/input")).rejects.toThrow("Not a device API");
  expect(calls).toBe(0); expect(await new PersonalInputClient(device).catalog()).toEqual([]); expect(calls).toBe(1);
});
it("binds v3 receipts to original submission and queries unknown outcomes without dispatch", async () => {
  const grant=permission(),calls:Record<string,unknown>[]=[]; let wrong=false;
  const device=new DeviceClient({baseUrl:"https://example.test",fetch:async(_url,init)=>{
    const body=JSON.parse(String(init?.body)); calls.push(body);
    if(body.action==="catalog")return Response.json({version:1,permissions:[grant]});
    return Response.json({version:1,requestId:original.requestId,submissionId:wrong?id():original.id,permissionId:grant.id,state:"unknown",dispatchId:null,execution:"not_attested"});
  }}); device.bind({id:"device",token:"synthetic"});
  const client=new PersonalInputClient(device);expect(await client.catalog()).toEqual([grant]);
  const original=client.prepare(grant,{id:id(),revision:2,text:"核对后的原话"});
  expect(calls).toHaveLength(1);
  expect(await client.submit(original,grant)).toMatchObject({state:"unknown",execution:"not_attested"});
  expect(await client.status(original,grant.expected)).toMatchObject({requestId:original.requestId});
  expect(calls.map(x=>x.action)).toEqual(["catalog","submit","status"]);
  expect(calls[1]).toEqual({action:"submit",input:original,expected:grant.expected});
  wrong=true; await expect(client.status(original,grant.expected)).rejects.toThrow("不匹配");
  await expect(client.submit(original,{...grant,target:{...grant.target,connectionId:id()}})).rejects.toThrow("接收方已变化");
});
it("rejects expired grants and late responses from a previous device identity", async () => {
  const grant=permission();let finish!:(response:Response)=>void;
  const device=new DeviceClient({baseUrl:"https://example.test",fetch:()=>new Promise(resolve=>{finish=resolve;})});
  device.bind({id:"old",token:"old"}); const client=new PersonalInputClient(device);
  expect(()=>client.prepare({...grant,expiresAt:1},{id:id(),revision:1,text:"test"})).toThrow("过期");
  const pending=client.catalog(); device.bind({id:"new",token:"new"}); finish(Response.json({version:1,permissions:[grant]}));
  await expect(pending).rejects.toThrow("Obsolete device response");
});

it("navigation context never matches a different node, space, case or revision", () => {
  const grant=permission(), target={nodeId:grant.expected.nodeId,spaceId:grant.spaceId,caseId:grant.caseScope.caseId,caseRevision:grant.caseScope.caseRevision};
  expect(matchesFocusTarget(grant,target)).toBe(true);
  for(const changed of [{nodeId:id()},{spaceId:"other"},{caseId:id()},{caseRevision:2}]) expect(matchesFocusTarget(grant,{...target,...changed})).toBe(false);
});
