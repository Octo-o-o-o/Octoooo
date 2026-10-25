import {createHash} from 'node:crypto';
import {readFileSync,readdirSync} from 'node:fs';
import {canonicalHost} from './host.js';
import {Ajv2020,type ValidateFunction} from 'ajv/dist/2020.js';
import formatsModule,{type FormatsPlugin} from 'ajv-formats';

/** These are actual frozen archive bytes. Adding a version requires copying
 * its original schemas and reviewing the manifest; versions never fall back. */
export const integrationHistoryArchives = Object.freeze({
  '1.23.0':'d6d88f2c60324d0d9b9e1dc645d2807e554ded32efb190829a5291ab8314a75c',
  '1.22.0':'6c73297afd9e2a7170cb7ee9041091f3dbdb2e53d5719ed35fba308186b04893',
  '1.21.0':'db7f9762ff7efeb7c833ba3213b24209d9e83e51cbda354875f66f9dd7a9ae3d',
  '1.20.0':'146f50604d7427fdd9a4e667ba78e67f6f96924b69bc0114adc5db4284eca0cb',
  '1.11.1':'e3bc1712a8e20f730c4c18e9f89fd4c8d8e970d815ef4b206aede40a46f62eae',
  '1.12.1':'c3d4bdaf9e3d9e6d83e1f0a314707896b42843c80a053f50f3e210d6541333b1',
  '1.12.2':'bfc77d55715b225ec9686cafc1f37611399af46a26d2d953728fd0515947f76a',
  '1.13.0':'30ebbdc33f8ddaa9663839a7e85625fd54a41eba5c5d3a7a4c1a7dc418e2f922',
  '1.14.0':'fa2bf1f615459a05ca47843d2f5c1638e91fac5ed383ab3c56d572de61794cdc',
  '1.15.0':'aa6087dd21b225ebd755dd0870c78f14e22e5ca7fabb40056f0282323cc7d847',
  '1.16.0':'cb79cd9694518efe887d25832746e2bfa951cc2d04aac668aaa295a9c62f678f',
  '1.17.0':'6702e2154192fce402b1f8780c2a3fe16677e49bc48df673f7e77cba3879e8e9',
  '1.19.0':'10c839d228133737b9cc1db34e770f927c9807fbbf0f84a830c3ba6306d6338d',
  '1.18.0':'31734cd0e133b8dcf12ffae55bba6db4859e9f86af106715bfe93c3af9d5dac4',
});
interface HistoryArchive {format:string;contractVersion:string;schemaDigest:string;schemaHashes:Record<string,string>;policy:string}
const runtimes=new Map<string,{schemaDigest:string;ajv:Ajv2020}>();
const sha=(bytes:Buffer)=>createHash('sha256').update(bytes).digest('hex');
export function integrationCurrentSchemaDigest():string{
  const base=new URL('../docs/contracts/integration/',import.meta.url),hashes=Object.fromEntries(readdirSync(base).sort().map(name=>[name,sha(readFileSync(new URL(name,base)))]));
  return'sha256:'+createHash('sha256').update(canonicalHost(hashes)).digest('hex');
}
export function integrationArchivedVersionForSchema(schemaDigest:string):string|null{
  for(const version of Object.keys(integrationHistoryArchives) as Array<keyof typeof integrationHistoryArchives>)if(readIntegrationHistoryArchive(version).manifest.schemaDigest===schemaDigest)return version;
  return null;
}
export function readIntegrationHistoryArchive(version:keyof typeof integrationHistoryArchives){
  const base=new URL(`../compatibility/integration/${version}/`,import.meta.url),bytes=readFileSync(new URL('manifest.json',base));
  if(sha(bytes)!==integrationHistoryArchives[version])throw Error('Integration history archive manifest drift');
  const manifest=JSON.parse(bytes.toString('utf8')) as HistoryArchive;
  if(manifest.format!=='anyvia.integration.history-archive/1'||manifest.contractVersion!==version||manifest.policy!=='ORIGINAL_STRICT_SCHEMA_RECEIPTS_QUERY_DRAIN_ONLY_NO_NEW_ADMISSION')throw Error('Integration history archive identity drift');
  const schemas=Object.fromEntries(Object.entries(manifest.schemaHashes).map(([name,digest])=>{
    if(!/^[a-z0-9-]+\.schema\.json$/.test(name))throw Error('Integration history archive path invalid');
    const value=readFileSync(new URL('schemas/'+name,base));if(sha(value)!==digest)throw Error('Integration history archive schema drift: '+version+'/'+name);
    return[name,JSON.parse(value.toString('utf8')) as object];
  }));
  return{manifest,schemas};
}
/** Development implementation. Packaging replaces only the generated runtime
 * with validators compiled from these same separately pinned original bytes. */
export type IntegrationHistorySchemaName='command'|'receipt'|'memory-private-request'|'memory-private-response'|'memory-private-ack'|'pairing-invite'|'pairing-approval';
export function integrationHistoryValidator(version:string,name:IntegrationHistorySchemaName):{schemaDigest:string;validate:ValidateFunction}|null{
  if(!Object.hasOwn(integrationHistoryArchives,version))return null;
  let runtime=runtimes.get(version);
  if(!runtime){
    const {manifest,schemas}=readIntegrationHistoryArchive(version as keyof typeof integrationHistoryArchives),ajv=new Ajv2020({strict:true,allErrors:true});
    (formatsModule as unknown as FormatsPlugin)(ajv);
    for(const schema of Object.values(schemas))ajv.addSchema(schema);
    runtime={schemaDigest:manifest.schemaDigest,ajv};runtimes.set(version,runtime);
  }
  const validate=runtime.ajv.getSchema('https://anyvia.octoooo.com/spec/integration/1.1/'+name);
  if(!validate)return null;
  return{schemaDigest:runtime.schemaDigest,validate};
}
