import {Ajv2020} from 'ajv/dist/2020.js';
import standalone from 'ajv/dist/standalone/index.js';
import formats from 'ajv-formats';
import {readdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {gzipSync} from 'node:zlib';
import {transform} from 'esbuild';
const files=(dir:string):string[]=>readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?files(join(dir,e.name)):[join(dir,e.name)]);
const schemas=files('protocol/docs/contracts').filter(f=>f.endsWith('.schema.json')).map(f=>({f,s:JSON.parse(readFileSync(f,'utf8'))}));
for(const allErrors of [true,false]) {
 const ajv=new Ajv2020({strict:true,allErrors,inlineRefs:false,code:{source:true}}); formats(ajv);
 for(const {s} of schemas)ajv.addSchema(s);
 const refs=Object.fromEntries(schemas.filter(({f})=>f.includes('/owner/')&&!f.endsWith('/common.schema.json')).map(({s})=>[s.$id,s.$id]));
 const code=standalone(ajv,refs);const min=await transform(code,{minify:true});
 writeFileSync(`test-results/ux-followup/owner-${allErrors}.cjs`,code);
 console.log(JSON.stringify({allErrors,source:code.length,min:min.code.length,gzip:gzipSync(min.code).length}));
}
