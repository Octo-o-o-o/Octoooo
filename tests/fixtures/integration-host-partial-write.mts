// Controlled process-crash boundary, not a production hook or a power-loss
// simulator. Only public synthetic enrollment data is used by the parent test.
import {createRequire,syncBuiltinESMExports} from 'node:module';
const fs=createRequire(import.meta.url)('node:fs') as typeof import('node:fs');
const original=fs.writeFileSync,home=process.argv[2]!,mode=process.argv[3]!;
fs.writeFileSync=((...args:Parameters<typeof fs.writeFileSync>)=>{
  const text=typeof args[1]==='string'?args[1]:Buffer.isBuffer(args[1])?args[1].toString('utf8'):'';
  if(typeof args[0]==='number'&&((mode==='receipt'&&text.includes('"format":"anyvia.host.enrollment-receipt/2"'))||(mode==='certificate'&&text.startsWith('-----BEGIN CERTIFICATE-----')))){
    original(args[0],text.slice(0,13));fs.fsyncSync(args[0]);process.exit(77);
  }
  return original(...args);
}) as typeof fs.writeFileSync;
syncBuiltinESMExports();
const {startHostSetupPairing,pollHostSetupPairing}=await import('../../apps/agent-host/src/host-enrollment.js');
if(mode==='receipt')await startHostSetupPairing(home);else if(mode==='certificate')await pollHostSetupPairing(home);else throw Error('Unknown fixture boundary');
throw Error('Expected partial staging-file process exit did not occur');
