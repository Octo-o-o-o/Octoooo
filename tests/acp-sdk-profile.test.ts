import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {test,expect} from 'vitest';
import {OwnedAcpConnections} from '../apps/gateway/src/gateway/personal-acp-runtime.js';

test('UPGRADE.T06.977 advertised ACP schema digest matches the SDK actually resolved by Gateway',async()=>{
 const require=createRequire(resolve('apps/gateway/package.json'));
 const schema=readFileSync(require.resolve('@agentclientprotocol/sdk/schema/schema.json'));
 const runtime=new OwnedAcpConnections([{id:'public-profile',provider:'generic-acp',hostId:'public-host',root:resolve('artifacts/acp-profile-unused'),executable:process.execPath,args:[],version:'public-software-fixture',files:[{path:process.execPath,sha256:createHash('sha256').update(readFileSync(process.execPath)).digest('hex')}],maxRuntimes:1}]);
 try{expect(runtime.profile('public-profile').schemaDigest).toBe(createHash('sha256').update(schema).digest('hex'));}finally{await runtime.dispose();}
});
