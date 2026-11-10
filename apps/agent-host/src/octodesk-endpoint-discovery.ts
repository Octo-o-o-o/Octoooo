import {lstatSync,realpathSync} from 'node:fs';
import {isAbsolute,join,resolve} from 'node:path';
import {closedObject,HostError} from '@anyvia/contracts/host';
import {readHostFile} from './private-file.js';

/** Native original cli-control.handshake.json v1, public source handoff
 * e0f2de1d... (2026-10-23). This is address discovery, never authentication.
 * No token, provider DB or key is read; the later scoped signed probe pins
 * the Native instance. Never remove/repair a stale Native discovery file. */
export function discoverOctodeskIntegrationEndpoint(userData:string):{endpoint:string;brandId:string;pid:number;startedAt:string}{
  if(!isAbsolute(userData)||resolve(userData)!==userData||lstatSync(userData).isSymbolicLink()||realpathSync(userData)!==userData)throw new HostError('AUTH_REVOKED');
  const value=closedObject(JSON.parse(readHostFile(join(userData,'cli-control.handshake.json'),false,16384).toString('utf8')),['socket','version','pid','brandId','startedAt']);
  if(value.version!==1||!Number.isSafeInteger(value.pid)||Number(value.pid)<=0||typeof value.brandId!=='string'||!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/.test(value.brandId)||typeof value.socket!=='string'||typeof value.startedAt!=='string'||!Number.isFinite(Date.parse(value.startedAt))||!/^\d{4}-\d{2}-\d{2}T/.test(value.startedAt))throw new HostError('INVALID_REQUEST');
  let endpoint=value.socket;
  if(process.platform==='win32'){if(!/^\\\\\.\\pipe\\[A-Za-z0-9_.-]+$/.test(endpoint))throw new HostError('INVALID_REQUEST');}
  else{
    if(!isAbsolute(endpoint))throw new HostError('AUTH_REVOKED');
    const canonical=realpathSync(endpoint);
    // macOS publishes sockets under its root-owned /tmp -> /private/tmp alias.
    // Accept only that exact prefix substitution, never another path link.
    if(canonical!==endpoint&&!(process.platform==='darwin'&&endpoint.startsWith('/tmp/')&&canonical==='/private'+endpoint&&realpathSync('/tmp')==='/private/tmp'&&lstatSync('/tmp').isSymbolicLink()&&lstatSync('/tmp').uid===0))throw new HostError('AUTH_REVOKED');
    const socket=lstatSync(endpoint);if(!socket.isSocket()||socket.isSymbolicLink()||socket.uid!==process.getuid?.()||socket.mode&0o077)throw new HostError('AUTH_REVOKED');
    const canonicalSocket=lstatSync(canonical);if(canonicalSocket.dev!==socket.dev||canonicalSocket.ino!==socket.ino)throw new HostError('AUTH_REVOKED');
    endpoint=canonical;
  }
  try{process.kill(Number(value.pid),0);}catch(error){if((error as NodeJS.ErrnoException).code!=='EPERM')throw new HostError('NODE_UNAVAILABLE');}
  return{endpoint,brandId:value.brandId,pid:Number(value.pid),startedAt:value.startedAt};
}
