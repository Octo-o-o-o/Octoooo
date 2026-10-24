import 'reflect-metadata';
import {it,expect} from 'vitest';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID,webcrypto,createPublicKey,X509Certificate} from 'node:crypto';
import {createServer,request} from 'node:https';
import {TLSSocket} from 'node:tls';
import {Pkcs10CertificateRequestGenerator} from '@peculiar/x509';
import {PersonalExecutionPki} from '../apps/gateway/src/gateway/personal-execution-pki.js';

it('automatically creates private installation TLS and issues an original node certificate without copying CSR privileges',async()=>{
  const root=mkdtempSync(join(tmpdir(),'integration-personal-pki-')),id=randomUUID();let server:ReturnType<typeof createServer>|undefined;
  try{const pki=await PersonalExecutionPki.open(root,id),saved=pki.publicIdentity();expect((await PersonalExecutionPki.open(root,id)).publicIdentity()).toEqual(saved);await expect(PersonalExecutionPki.open(root,randomUUID())).rejects.toThrow('RESTORE_QUARANTINED');
    const keys=await webcrypto.subtle.generateKey({name:'Ed25519'},true,['sign','verify']) as webcrypto.CryptoKeyPair,csr=await Pkcs10CertificateRequestGenerator.create({name:'CN=PUBLIC untrusted CSR subject',keys:keys as unknown as CryptoKeyPair,signingAlgorithm:{name:'Ed25519'}},webcrypto as unknown as Crypto),privateBytes=await webcrypto.subtle.exportKey('pkcs8',keys.privateKey),privatePem='-----BEGIN PRIVATE KEY-----\n'+Buffer.from(privateBytes).toString('base64').match(/.{1,64}/g)!.join('\n')+'\n-----END PRIVATE KEY-----\n',publicPem=createPublicKey({key:Buffer.from(await webcrypto.subtle.exportKey('spki',keys.publicKey)),format:'der',type:'spki'}).export({type:'spki',format:'pem'}).toString();
    const result=await pki.issue('PUBLIC-tenant','PUBLIC-node',csr.toString('pem'),publicPem),certificate=new X509Certificate(result.certificate);expect(certificate.subject).toBe('CN=Anyvia node PUBLIC-node');expect(certificate.subjectAltName).toBe('URI:urn:anyvia:PUBLIC-tenant:PUBLIC-node');expect(certificate.keyUsage).toEqual(['1.3.6.1.5.5.7.3.2']);expect(certificate.ca).toBe(false);
    await expect(pki.issue('PUBLIC-tenant','PUBLIC-node',csr.toString('pem'),new X509Certificate(pki.tls().cert).publicKey.export({format:'pem',type:'spki'}).toString())).rejects.toThrow('AUTH_REVOKED');
    server=createServer({...pki.tls(),minVersion:'TLSv1.3',requestCert:true,rejectUnauthorized:true},(req,res)=>{res.writeHead(req.socket instanceof TLSSocket&&req.socket.authorized?200:401);res.end('PUBLIC enrolled node');});await new Promise<void>(resolve=>server!.listen(0,'127.0.0.1',resolve));const port=(server.address() as {port:number}).port;
    const status=await new Promise<number>((resolve,reject)=>{const req=request({hostname:'127.0.0.1',port,path:'/',ca:pki.tls().ca,key:privatePem,cert:result.certificate,minVersion:'TLSv1.3',rejectUnauthorized:true},res=>{res.resume();res.once('end',()=>resolve(res.statusCode!));});req.once('error',reject);req.end();});expect(status).toBe(200);
    await expect(new Promise<void>((resolve,reject)=>{const req=request({hostname:'127.0.0.1',port,path:'/',ca:pki.tls().ca,minVersion:'TLSv1.3',rejectUnauthorized:true},res=>{res.resume();res.once('end',resolve);});req.once('error',reject);req.end();})).rejects.toThrow();
  }finally{await new Promise<void>((resolve,reject)=>{if(!server)return resolve();server.close(error=>error?reject(error):resolve());});rmSync(root,{recursive:true,force:true});}
},30000);
