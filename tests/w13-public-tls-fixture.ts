import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const cache=new Map<string,{cert:Buffer;key:Buffer}>();
/** Public, generated test identity; never a provider credential. */
export function publicTlsFixture(host:'localhost'|'auth.openai.com'):{cert:Buffer;key:Buffer}{
 const existing=cache.get(host);if(existing)return existing;
 const directory=mkdtempSync(join(tmpdir(),'anyvia-public-tls-'));
 try{const keyPath=join(directory,'key.pem'),certPath=join(directory,'cert.pem');
  execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',keyPath,'-out',certPath,'-days','1','-subj','/CN='+host,'-addext','subjectAltName=DNS:'+host],{stdio:'ignore'});
  const material={cert:readFileSync(certPath),key:readFileSync(keyPath)};cache.set(host,material);return material;
 }finally{rmSync(directory,{recursive:true,force:true});}
}
