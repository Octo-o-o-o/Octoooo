import {createHash} from 'node:crypto';
import {cpSync,existsSync,mkdirSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';

/** Copies only verified original frozen bytes for query/drain decoders. It
 * cannot retag an old schema as current or overwrite an existing archive. */
const root=resolve(import.meta.dirname,'..'),candidate=resolve(process.argv[2]??''),expected=process.argv[3];
const hash=(path:string)=>createHash('sha256').update(readFileSync(path)).digest('hex');
if(!expected||!/^[a-f0-9]{64}$/.test(expected)||hash(join(candidate,'manifest.json'))!==expected)throw Error('Explicit frozen manifest pin required');
const original=JSON.parse(readFileSync(join(candidate,'manifest.json'),'utf8')) as {format:string;contractVersion:string;schemaDigest:string;schemaHashes:Record<string,string>;packageVersion:string;tarball:string;tarballSha256:string};
if(original.format!=='anyvia.integration.contract-artifact/1'||!/^1\.[0-9]+\.[0-9]+$/.test(original.contractVersion)||!/^anyvia-contracts-[a-zA-Z0-9.-]+\.tgz$/.test(original.tarball)||hash(join(candidate,original.tarball))!==original.tarballSha256)throw Error('Original artifact/tarball pin invalid');
for(const [name,sha]of Object.entries(original.schemaHashes))if(!/^[a-z0-9-]+\.schema\.json$/.test(name)||hash(join(candidate,'schemas',name))!==sha)throw Error('Original schema pin invalid: '+name);
if(readdirSync(join(candidate,'schemas')).sort().join('\n')!==Object.keys(original.schemaHashes).sort().join('\n'))throw Error('Original schema set differs');
const golden=join(candidate,'fixtures/golden.json'),manifest={format:'anyvia.integration.history-archive/1',contractVersion:original.contractVersion,schemaDigest:original.schemaDigest,schemaHashes:original.schemaHashes,sourceManifestSha256:expected,packageVersion:original.packageVersion,tarballSha256:original.tarballSha256,goldenSha256:hash(golden),policy:'ORIGINAL_STRICT_SCHEMA_RECEIPTS_QUERY_DRAIN_ONLY_NO_NEW_ADMISSION'};
const output=join(root,'protocol/compatibility/integration',original.contractVersion);
if(existsSync(output))throw Error('Original archive already exists; never overwrite');
mkdirSync(output,{recursive:true});cpSync(join(candidate,'schemas'),join(output,'schemas'),{recursive:true});cpSync(golden,join(output,'golden.json'));writeFileSync(join(output,'manifest.json'),JSON.stringify(manifest,null,2)+'\n');
console.log(JSON.stringify({output,manifestSha256:hash(join(output,'manifest.json')),schemaDigest:manifest.schemaDigest,goldenSha256:manifest.goldenSha256,sourceManifestSha256:expected}));
