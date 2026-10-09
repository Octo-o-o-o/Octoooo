import {createRequire} from 'node:module';
import {createHash,randomBytes,createCipheriv,createDecipheriv} from 'node:crypto';
type Channel={available():boolean;request(input:Buffer):Buffer};
/** Fixed packaged addon also checks the live signed parent; environment cannot opt in. */
export class MacMcpProtection {
  readonly id='macos-data-protection-mcp-v1';
  private channel:Channel|null=null;
  private closed=false;
  constructor(){if(process.platform==='darwin'){try{this.channel=createRequire(import.meta.url)('./mcp-private-channel.node') as Channel;}catch{/* Absent unsigned/development packaging remains unavailable. */}}}
  status(){return !this.closed&&this.channel?.available()?'available':'blocked_signed_mcp_host_required';}
  private call(operation:'load'|'store'|'remove',bindingDigest:string,key?:Buffer){
    if(this.status()!=='available')throw new Error('Signed MCP host unavailable');
    const input=Buffer.from(JSON.stringify({version:1,operation,bindingDigest,...(key?{key:key.toString('base64')}:{})}));let raw:Buffer|undefined;
    try{raw=this.channel!.request(input);if(raw.length>1024)throw new Error('Invalid OS response');const r=JSON.parse(raw.toString()) as Record<string,unknown>;const fields=operation==='load'&&r.state==='ok'?['key','osStatus','state','version']:['osStatus','state','version'];if(Object.keys(r).sort().join()!==fields.sort().join()||r.version!==1||!Number.isInteger(r.osStatus)||!['ok','not_found','conflict'].includes(String(r.state))||r.state==='ok'&&r.osStatus!==0||r.state==='not_found'&&r.osStatus!==-25300||r.state==='conflict'&&r.osStatus!==-25299)throw new Error('OS credential operation unavailable');return r;}finally{input.fill(0);raw?.fill(0);}
  }
  private key(entropy:Buffer,create:boolean):Buffer{
    const binding=createHash('sha256').update(this.id).update(entropy).digest('hex');let result=this.call('load',binding);
    if(result.state==='not_found'&&create){const key=randomBytes(32);try{this.call('store',binding,key);}finally{key.fill(0);}result=this.call('load',binding);}
    if(result.state!=='ok'||typeof result.key!=='string'||! /^[A-Za-z0-9+/]{43}=$/.test(result.key))throw new Error('Bound Keychain wrapping key unavailable');
    return Buffer.from(result.key,'base64');
  }
  protect(clear:Buffer,entropy:Buffer){if(clear.length>16384||entropy.length>16384)throw new Error('Credential envelope exceeds bound');const key=this.key(entropy,true);try{const nonce=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,nonce);cipher.setAAD(Buffer.concat([Buffer.from(this.id),entropy]));const body=Buffer.concat([cipher.update(clear),cipher.final()]);return Buffer.concat([Buffer.from('AMKC1'),nonce,cipher.getAuthTag(),body]);}finally{key.fill(0);}}
  unprotect(value:Buffer,entropy:Buffer){if(value.length<33||value.length>16417||entropy.length>16384||value.subarray(0,5).toString()!=='AMKC1')throw new Error('Invalid credential envelope');const key=this.key(entropy,false);let clear:Buffer|undefined;try{const cipher=createDecipheriv('aes-256-gcm',key,value.subarray(5,17));cipher.setAAD(Buffer.concat([Buffer.from(this.id),entropy]));cipher.setAuthTag(value.subarray(17,33));clear=cipher.update(value.subarray(33));return Buffer.concat([clear,cipher.final()]);}finally{key.fill(0);clear?.fill(0);}}
  cleanup(entropy:Buffer):'removed'{const binding=createHash('sha256').update(this.id).update(entropy).digest('hex');const result=this.call('remove',binding);if(!['ok','not_found'].includes(String(result.state)))throw new Error('OS credential key retained');return 'removed';}
  close(){this.closed=true;this.channel=null;}
}
