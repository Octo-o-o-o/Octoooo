import {Ajv2020} from 'ajv/dist/2020.js';
import standalone from 'ajv/dist/standalone/index.js';
import formats from 'ajv-formats';
import {readdirSync,readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {gzipSync,brotliCompressSync,constants} from 'node:zlib';
import {build} from 'esbuild';
const files=(dir:string):string[]=>readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?files(join(dir,e.name)):[join(dir,e.name)]);
const schemas=files('protocol/docs/contracts').filter(f=>f.endsWith('.schema.json')).map(f=>({f,s:JSON.parse(readFileSync(f,'utf8'))}));
const initial=['devices','pairings','personal-vault','personal-spaces','personal-workspace-history'];
const groups={initial,remaining:schemas.filter(({f})=>f.includes('/owner/')&&!f.endsWith('/common.schema.json')).map(({s})=>s.$id.replace('urn:octoooo:schema:owner-','').replace(':1','')).filter(k=>!initial.includes(k))};
const ajv=new Ajv2020({strict:true,allErrors:true,inlineRefs:false,code:{source:true}});formats(ajv);for(const {s} of schemas)ajv.addSchema(s);
const result=[];
for(const [name,kinds] of Object.entries({...groups,full:[...groups.initial,...groups.remaining]})){
 const dir=resolve('test-results/contracts-split',name);mkdirSync(dir,{recursive:true});
 const refs=Object.fromEntries(kinds.map(kind=>[`urn:octoooo:schema:owner-${kind}:1`,`urn:octoooo:schema:owner-${kind}:1`]));
 writeFileSync(join(dir,'validators.cjs'),standalone(ajv,refs));
 writeFileSync(join(dir,'index.js'),`import validators from './validators.cjs'; export function validOwnerHttpContract(kind,value){const validator=validators['urn:octoooo:schema:owner-'+kind+':1'];if(!validator)throw new Error('Unknown contract');return validator(value)}`);
 const built=await build({entryPoints:[join(dir,'index.js')],bundle:true,platform:'browser',format:'esm',minify:true,write:false});const code=built.outputFiles[0].contents;
 result.push({name,kinds,bytes:code.length,gzip:gzipSync(code).length,br:brotliCompressSync(code,{params:{[constants.BROTLI_PARAM_QUALITY]:6}}).length});
}
writeFileSync('test-results/contracts-split/groups.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result.map(({kinds,...row})=>({...row,kinds:kinds.length})),null,2));
