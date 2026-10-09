import {test} from 'node:test';import assert from 'node:assert/strict';import {createRequire} from 'node:module';
import {spawnSync} from 'node:child_process';
test('UPGRADE.T04.870 real Mac Node22 unsigned parent cannot access dedicated credential channel',()=>{
 const channel=createRequire(import.meta.url)('./mcp-private-channel.node');assert.equal(channel.available(),false);
 assert.throws(()=>channel.request(Buffer.from('{"version":1,"operation":"load","bindingDigest":"'+'0'.repeat(64)+'"}')),/unavailable/);
 assert.equal(channel.available(),false);
 const helper=spawnSync('./McpCredentialHelper',[],{input:'{}',encoding:'utf8'});
 assert.equal(helper.status,3);assert.equal(JSON.parse(helper.stdout).state,'unavailable');
});
