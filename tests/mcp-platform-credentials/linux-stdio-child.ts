import {runMcpStdio} from '../../apps/gateway/src/adapters/mcp-stdio.js';
const credentialPath=process.argv[2];
if(!credentialPath)throw new Error('Managed credential path required');
await runMcpStdio(process.env,{credentialPath});
