import {createHash,generateKeyPairSync,sign} from 'node:crypto';
import {describe,it,expect} from 'vitest';
import {a2aDpopJkt,verifyA2ADpop} from '../apps/gateway/src/adapters/host-transport/integration-a2a-dpop.js';

// Synthetic cryptographic profile only: no Native identity, registry, Source
// permit, credential issuance, transport replay fence or real UV evidence.
const pair=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
const jwk=pair.publicKey.export({format:'jwk'});
const token='synthetic-not-a-valid-credential';
const resource='https://gateway.invalid/v3/a2a';
const now=1900000000000;
const encode=(v:unknown)=>Buffer.from(JSON.stringify(v)).toString('base64url');
const ath=createHash('sha256').update(token).digest('base64url');
const claims={jti:'synthetic-jti',htm:'POST',htu:resource,iat:now/1000,ath,nonce:'synthetic-nonce'};
function signed(payload:unknown=claims,header:unknown={typ:'dpop+jwt',alg:'ES256',jwk}){
 const input=encode(header)+'.'+encode(payload);
 return input+'.'+sign('sha256',Buffer.from(input),{key:pair.privateKey,dsaEncoding:'ieee-p1363'}).toString('base64url');
}
function read(proof:string,overrides:Partial<Parameters<typeof verifyA2ADpop>[0]>={}){
 return verifyA2ADpop({proof,token,jkt:a2aDpopJkt(jwk),method:'POST',resource,now,...overrides});
}
describe('A2A ES256 DPoP cryptographic profile',()=>{
 it('verifies an exact method, URI, token hash and public key; returns nonce for the durable caller fence',()=>{
  expect(read(signed())).toEqual(claims);
  expect(a2aDpopJkt(jwk)).toBe(createHash('sha256').update(JSON.stringify({crv:'P-256',kty:'EC',x:jwk.x,y:jwk.y})).digest('base64url'));
 });
 it.each([
  {htm:'GET'},{htu:'https://other.invalid/v3/a2a'},{ath:'wrong'},
  {iat:now/1000-31},{iat:now/1000+6},{iat:now/1000+0.5},
  {jti:''},{jti:'😀'.repeat(33)},{nonce:''},
 ])('rejects signed claims outside the exact deployment constraints: %j',change=>{
  expect(()=>read(signed({...claims,...change}))).toThrow();
 });
 it('rejects a valid signature under an unbound key and a proof for another token',()=>{
  expect(()=>read(signed(),{jkt:a2aDpopJkt(generateKeyPairSync('ec',{namedCurve:'prime256v1'}).publicKey.export({format:'jwk'}))})).toThrow();
  expect(()=>read(signed(),{token:token+'other'})).toThrow();
 });
 it('rejects private-key and unsupported algorithm headers',()=>{
  expect(()=>read(signed(claims,{typ:'dpop+jwt',alg:'ES256',jwk:pair.privateKey.export({format:'jwk'})}))).toThrow();
  expect(()=>read(signed(claims,{typ:'dpop+jwt',alg:'none',jwk}))).toThrow();
 });
 it('rejects duplicate JSON members, noncanonical base64 and signature corruption',()=>{
  const header=encode({typ:'dpop+jwt',alg:'ES256',jwk});
  const payload=Buffer.from(JSON.stringify(claims).replace('"jti":"synthetic-jti"','"jti":"first","jti":"synthetic-jti"')).toString('base64url');
  const input=header+'.'+payload;
  expect(()=>read(input+'.'+sign('sha256',Buffer.from(input),{key:pair.privateKey,dsaEncoding:'ieee-p1363'}).toString('base64url'))).toThrow();
  expect(()=>read(signed().replace('.', '=.' ))).toThrow();
  const pieces=signed().split('.'),sig=Buffer.from(pieces[2]!,'base64url');sig[0]=sig[0]!^1;
  expect(()=>read(pieces[0]+'.'+pieces[1]+'.'+sig.toString('base64url'))).toThrow();
 });
 it('makes no replay or body-authorization claim: repeating a cryptographically valid proof still needs caller fencing',()=>{
  const proof=signed();expect(read(proof)).toEqual(read(proof));
 });
});
