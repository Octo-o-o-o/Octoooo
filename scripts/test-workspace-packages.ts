import { npmInvocation, pnpmInvocation } from "../src/test-support/toolchain.js";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
mkdirSync(join(root, "artifacts"), { recursive: true });
const evidence = mkdtempSync(join(root, "artifacts/workspace-packages-"));
const consumer = mkdtempSync(join(tmpdir(), "anyvia-workspace-consumer-"));
const results: Array<{ name: string; exitCode: number }> = [];
function run(name: string, command: string, args: string[], cwd: string): string {
  try {
    if (command === "pnpm") [command, args] = pnpmInvocation(args);
    if (command === "npm") [command, args] = npmInvocation(args);
    const output = execFileSync(command, args, { cwd, encoding: "utf8", timeout: 120_000, stdio: ["ignore", "pipe", "pipe"] });
    writeFileSync(join(evidence, `${name}.log`), output); results.push({ name, exitCode: 0 }); return output;
  } catch (error) {
    const failure = error as { status?: number; stdout?: Buffer; stderr?: Buffer };
    writeFileSync(join(evidence, `${name}.log`), Buffer.concat([Buffer.from(failure.stdout ?? ""), Buffer.from(failure.stderr ?? "")]));
    results.push({ name, exitCode: failure.status ?? -1 }); throw error;
  }
}
let passed = false;
try {
  const dependencies: Record<string, string> = {};
  const contract = JSON.parse(run("pack-contracts", "npm", ["pack", "--ignore-scripts", "--json", "--pack-destination", consumer], join(root, "protocol/generated"))) as Array<{ filename: string }>;
  dependencies["@anyvia/contracts"] = `file:./${contract[0]!.filename}`;
  for (const name of ["client", "connector-api"]) {
    const result = JSON.parse(run(`pack-${name}`, "pnpm", ["pack", "--json", "--pack-destination", consumer], join(root, "packages", name))) as { filename: string };
    assert(result.filename); dependencies[`@anyvia/${name}`] = `file:${result.filename}`;
  }
  // Every private workspace edge must resolve to this exact packed artifact.
  // npm must not query a registry for an unpublished matching peer version.
  const overrides = Object.fromEntries(Object.keys(dependencies).map(name => [name, `$${name}`]));
  writeFileSync(join(consumer, "package.json"), JSON.stringify({ private: true, type: "module", dependencies, overrides }));
  run("install", "npm", ["install", "--ignore-scripts", "--no-audit", "--no-fund", "--prefer-offline"], consumer);
  writeFileSync(join(consumer, "consumer.mjs"), `
import assert from 'node:assert/strict';
import { DeviceClient, SyncCache } from '@anyvia/client';
import { OnDemandClient, OnDemandAudio, pocketProfile, shortResult } from '@anyvia/client/on-demand';
import { activityStatuses } from '@anyvia/contracts/types';
import { validOwnerHttpContract } from '@anyvia/contracts/owner';
assert.equal(validOwnerHttpContract('granted', {granted:true}),true);
assert.equal(validOwnerHttpContract('granted', {granted:false}),false);
assert.deepEqual(activityStatuses,['unread','read','dismissed']);
import { ConnectorRegistry, ConnectorError, acceptedTurn } from '@anyvia/connector-api';
import { SourceConnectors } from '@anyvia/connector-api/sources';
import { HOST_PROTOCOL, decimal, decodeTarget } from '@anyvia/contracts/host';
import { readFileSync } from 'node:fs';
import { decodeIntegrationCommand } from '@anyvia/contracts/integration';
import { decodeIntegrationHistoryCommand, integrationVersionForSchema } from '@anyvia/contracts/integration-history';
// Exercise the installed tarball, including its own immutable schemas. A
// source checkout or neighbouring repository cannot satisfy these imports.
for(const version of ['1.11.1','1.12.1','1.12.2','1.13.0']){
  const archived=JSON.parse(readFileSync(new URL('../docs/integration-history/'+version+'/golden.json',import.meta.resolve('@anyvia/contracts/integration-history')),'utf8'));
  assert.equal(integrationVersionForSchema(archived.schemaDigest),version);
  for(const command of archived.requests){assert.equal(decodeIntegrationHistoryCommand(command).contractVersion,version);assert.throws(()=>decodeIntegrationCommand(command));}
}
import { ExecutionClient, ExecutionSnapshotAssembler } from '@anyvia/client/execution';
import { requireExecution } from '@anyvia/connector-api/execution';
assert.equal(HOST_PROTOCOL,'anyvia.host/1');
assert.equal(decimal('9007199254740993'),'9007199254740993');
assert.throws(()=>decimal(9007199254740993));
assert.throws(()=>decodeTarget({target_kind:'native',allocation_id:'mixed-infrastructure'}));
assert.throws(()=>requireExecution({capabilities:{protocol:'legacy',operations:[]}},'append'),e=>e.code==='unsupported_capability');
const calls=[];const execution=new ExecutionClient({request:async(path,input)=>{calls.push({path,input});return [];}});
await execution.tasks();assert.equal(calls[0].path,'/v1/execution/tasks');
const projection=new ExecutionSnapshotAssembler();
const page={snapshot_id:'s',stream_id:'stream',stream_generation:'1',authorization_generation:'1',authority_id:'authority',base_seq:'7',page:0,pages:2,digest:'fixture',items:[{id:'task'}]};
assert.equal(projection.accept(page,()=>true).complete,false);assert.deepEqual(projection.value(),[]);
assert.throws(()=>projection.accept({...page,page:1,authorization_generation:'2'},()=>true),/CURSOR_EXPIRED/);assert.deepEqual(projection.value(),[]);
const sources = new SourceConnectors();
sources.register({id:'outside-observer',version:'1',nativeCompatibility:'synthetic only',capabilities:['observe'],handlers:{observe:(input,context)=>({...input,...context.identity,observation_id:context.eventId,source_observed_at:context.observedAt})}});
const observation=sources.handler('outside-observer','observe')({schema_version:'1.2.0',native_id:'fixture',status:'unknown',capability:'observe',availability:'unreachable',reason:null,title:'synthetic'}, {identity:{source_id:'fixture',instance_id:'isolated',host_id:'local'},eventId:'event',observedAt:new Date().toISOString()});
assert.equal(observation.capability,'observe');
assert.throws(()=>sources.handler('outside-observer','control'),e=>e.code==='unsupported_capability');
const client = new DeviceClient({baseUrl:'http://127.0.0.1:12345'});
assert.equal(client.socketUrl(),'ws://127.0.0.1:12345/ws');
await assert.rejects(client.request('/v2/owner/usage'),/Not a device API/);
assert.equal(new SyncCache().cursor,null);
let demandFetches=0;
const demandDevice=new DeviceClient({baseUrl:'http://127.0.0.1:1',fetch:async()=>{demandFetches++;throw Error('unexpected network');}});
const demand=new OnDemandClient(demandDevice,{binding:'isolated-consumer',journal:{read:async()=>null,replace:async()=>{throw Error('not submitting');}}});
await demand.restore(); assert.equal(demandFetches,0); assert.equal(pocketProfile.pageSize,16);
assert.deepEqual(shortResult('中文🙂abcd',3),{text:'中文🙂…',truncated:true});
new OnDemandAudio(demandDevice).cancel(); demand.dispose();
const registry = new ConnectorRegistry();
assert.throws(()=>registry.connect('missing'),e=>e instanceof ConnectorError && e.code==='unsupported_capability');
let closed=false;
const connector={id:'external',target:{host:'test',instance:'isolated',target:'ticket'},capabilities:[],handlers:{},checkTarget(){},matches(){return true},diagnostic(){return null},close(){closed=true}};
registry.register('external',()=>connector);
assert.equal(registry.connect('external'),connector);
assert.throws(()=>registry.register('external',()=>connector),e=>e.code==='duplicate_registration');
assert.throws(()=>acceptedTurn(connector,'session',{kind:'accepted',turn:{id:'turn',session:{host:'wrong',instance:'isolated',target:'ticket',id:'session'}}}),e=>e.code==='target_mismatch');
registry.register('invalid',()=>({...connector,capabilities:['append']}));
assert.throws(()=>registry.connect('invalid'),e=>e.code==='unsupported_capability');
assert.equal(closed,true);
console.log('external package exports, denied owner API, capability and receipt boundaries passed');
`);
  run("node", process.execPath, ["consumer.mjs"], consumer);
  cpSync(join(root, "examples/connector-host/server.mjs"), join(consumer, "server.mjs"));
  writeFileSync(join(consumer, "host-consumer.mjs"), `
import assert from 'node:assert/strict';
import { startConnectorHost } from './server.mjs';
import { httpConnector, CONNECTOR_PROTOCOL } from '@anyvia/connector-api/http';
const target={host:'isolated',instance:'pack-consumer',target:'test-only'};
const instance={protocol:CONNECTOR_PROTOCOL,id:'external',revision:crypto.randomUUID(),target,capabilities:[]};
let closed=false;
const adapter={id:'external',target,capabilities:[],handlers:{},prepare:async()=>({ready:true}),checkTarget(){},matches(){return true},diagnostic(){return null},close(){closed=true}};
const token=crypto.randomUUID()+crypto.randomUUID();
const host=await startConnectorHost(instance,adapter,{token});
const client=httpConnector(instance,{endpoint:host.url,token});
try { assert.deepEqual(await client.prepare(),{ready:true}); }
finally {client.close();await host.close();}
assert.equal(closed,true);
console.log('outside-repository host and pinned HTTP client passed; synthetic adapter, not provider acceptance');
`);
  run("external-http-host", process.execPath, ["host-consumer.mjs"], consumer);
  cpSync(join(root, "examples/source-host/server.mjs"), join(consumer, "source-server.mjs"));
  writeFileSync(join(consumer, "source-consumer.mjs"), `
import assert from 'node:assert/strict';
import { startSourceHost } from './source-server.mjs';
import { SOURCE_PROTOCOL, httpSource } from '@anyvia/connector-api/source-http';
const instance={protocol:SOURCE_PROTOCOL,id:'outside-source',revision:crypto.randomUUID(),identity:{source_id:'fixture',instance_id:'outside',host_id:'local'},capabilities:['observe'],usage:[]};
const token=crypto.randomUUID()+crypto.randomUUID();
const host=await startSourceHost(instance,async()=>({observations:[],usage:[]}),{token});
const client=httpSource(instance,{endpoint:host.url,token});
try { assert.deepEqual(await client.sample(),{observations:[],usage:[]}); }
finally {await client.stop();await host.close();}
console.log('outside-repository asynchronous source host and public decoder passed; synthetic sample');
`);
  run("external-source-host", process.execPath, ["source-consumer.mjs"], consumer);

  for (const name of ["opencode.mjs", "opencode.d.mts"]) cpSync(join(root, "examples/connector-host", name), join(consumer, name));
  writeFileSync(join(consumer, "opencode-import.mjs"), `
import assert from 'node:assert/strict';
import { openCodeConnector } from './opencode.mjs';
const connector=openCodeConnector({endpoint:'http://127.0.0.1:1',password:'synthetic-only',directory:'/owned',instance:'outside',revision:'1',version:'1.18.33',target:{host:'test',instance:'outside',target:'/owned'},model:{providerID:'fixture',modelID:'not-called'}});
assert(connector.capabilities.includes('append')); assert(!connector.capabilities.includes('steer'));
connector.close(); assert.throws(()=>connector.checkTarget());
console.log('OpenCode adapter imports outside repository using only public exports; no provider request made');
`);
  run("external-opencode-import", process.execPath, ["opencode-import.mjs"], consumer);

  writeFileSync(join(consumer, "consumer.mts"), `import { DeviceClient } from '@anyvia/client';\nimport type { ControlConnector } from '@anyvia/connector-api';\nimport type { PublicDevice } from '@anyvia/contracts/types';\nimport type { ConnectorDefinition } from '@anyvia/connector-api/sources';\nexport type PublicSource = ConnectorDefinition;\nimport { openCodeConnector } from './opencode.mjs';\nexport type PublicSurface = PublicDevice;\nexport const factory = openCodeConnector;\n// @ts-expect-error private storage fields are not protocol fields\ntype PrivateHash = PublicDevice['token_hash'];\nexport const client = new DeviceClient({baseUrl:'http://127.0.0.1:1'});\nexport type ExternalConnector = ControlConnector;\nimport { OnDemandClient, OnDemandAudio, type OnDemandJournal } from '@anyvia/client/on-demand';\nimport type { AgentInputTarget } from '@anyvia/client';\nexport type PublicJournal = OnDemandJournal;\nexport const demandTypes = [OnDemandClient, OnDemandAudio];\nexport const newTarget: AgentInputTarget = {project_id:'p',workspace_revision:'r'};\nexport const followTarget: AgentInputTarget = {session_id:'s'};\n// @ts-expect-error mutually exclusive targets remain exclusive for external consumers\nexport const mixedTarget: AgentInputTarget = {project_id:'p',workspace_revision:'r',session_id:'s'};\n`);
  writeFileSync(join(consumer, "tsconfig.json"), JSON.stringify({ compilerOptions: { target: "ES2022", module: "NodeNext", strict: true, noEmit: true, types: [] }, files: ["consumer.mts"] }));
  run("declarations", process.execPath, [join(root, "node_modules/@typescript/native/bin/tsc"), "-p", join(consumer, "tsconfig.json")], consumer);
  passed = true;
} finally {
  writeFileSync(join(evidence, "result.json"), JSON.stringify({ passed, results }, null, 2));
  rmSync(consumer, { recursive: true, force: true });
  console.log(JSON.stringify({ passed, evidence, results }));
}
