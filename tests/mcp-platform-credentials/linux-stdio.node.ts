import {test} from 'node:test';import assert from 'node:assert/strict';
import {join} from 'node:path';import {homedir} from 'node:os';import {mkdtempSync,mkdirSync,chmodSync,writeFileSync,rmSync} from 'node:fs';import {randomBytes} from 'node:crypto';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import {fixture} from '../mcp-client-lifecycle/consumer-fixture.js';import {CredentialStore} from '../../apps/gateway/src/adapters/mcp-client-credentials.js';
test('UPGRADE.T04.871 actual Linux Node22 stdio refreshes through real OAuth and consumes unique Dispatch once',async()=>{
 const f=await fixture(),root=mkdtempSync(join(homedir(),'.anyvia-stdio-linux-synthetic-'));chmodSync(root,0o700);mkdirSync(join(root,'keys'),{mode:0o700});mkdirSync(join(root,'ledger'),{mode:0o700});
 const secret=join(root,'keys','key'),path=join(root,'ledger','credentials.sqlite');writeFileSync(secret,randomBytes(32),{mode:0o600});
 const env={...process.env,ANYVIA_MCP_SECRET_MOUNT:secret};const store=new CredentialStore(path,env),client=new Client({name:'synthetic-linux-recipient',version:'1'});
 try{const p=store.create({nodeId:f.vault.status().nodeId!,installationId:f.first.installation.installation.id,clientId:f.first.installation.installation.clientId,issuer:f.config.issuer,resource:f.config.resource,redirectUri:'http://127.0.0.1:49152/anyvia-mcp/callback',requestedScope:'data:read',allowLoopbackDevelopment:true});const ticket=store.begin(p.id,1,'exchange_pending');store.commit(ticket,{...f.first.token,token_type:'Bearer',issuer:p.issuer,expiresAt:Date.now()-1});f.enqueue();
 const transport=new StdioClientTransport({command:process.execPath,args:[join(import.meta.dirname,'linux-stdio-child.mjs'),path],env:{ANYVIA_MCP_CREDENTIAL_REF:p.id,ANYVIA_MCP_SECRET_MOUNT:secret},stderr:'pipe'});
 let errors='';transport.stderr?.on('data',chunk=>errors+=String(chunk));try{await client.connect(transport);}catch{throw new Error('Synthetic child failed: '+errors);}
 assert.ok((await client.listTools()).tools.some(t=>t.name==='anyvia_take_authorized_context'));
 const first=await client.callTool({name:'anyvia_take_authorized_context',arguments:f.args});assert.ok(JSON.stringify(first).includes('public-label'));
 assert.equal((f.db.prepare("SELECT count(*) n FROM personal_mcp_tokens WHERE kind='refresh' AND state='used'").get() as {n:number}).n,1);
 assert.equal(store.status(p.id).state,'ready');const second=await client.callTool({name:'anyvia_take_authorized_context',arguments:f.args});assert.equal(JSON.stringify(second).includes('public-label'),false);assert.equal(f.dispatch.inspect('data:'+f.context.id).state,'unknown');
 }finally{await client.close();store.close();await f.close();rmSync(root,{recursive:true,force:true});}
});
