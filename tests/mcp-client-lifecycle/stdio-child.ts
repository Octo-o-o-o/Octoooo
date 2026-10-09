import {runMcpStdio} from '../../apps/gateway/src/adapters/mcp-stdio.js';
const path=process.argv[2];if(!path)throw new Error('Synthetic credential path required');await runMcpStdio(process.env,{credentialPath:path});
