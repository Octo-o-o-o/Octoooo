import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {chromium} from 'playwright';

const root=resolve(import.meta.dirname,'..'),out=resolve(root,'artifacts/brand01-ui-20261022');
const read=path=>readFileSync(resolve(root,path));
const hash=value=>createHash('sha256').update(value).digest('hex');
const checks=[];
function checked(name,detail){checks.push({name,passed:true,...detail});}
const source='docs/brand/source/brand01/',manifest=JSON.parse(read('docs/brand/asset-manifest.json'));
const approved=JSON.parse(read(source+'manifest.json'));
for(const file of approved){const value=read(source+file.path);assert.equal(value.length,file.bytes);assert.equal(hash(value),file.sha256);}
checked('approved-source-checksums',{files:approved.length,masterSHA256:manifest.masterSHA256});
for(const file of manifest.outputs){const value=read(file.path);assert.equal(value.length,file.bytes,file.path);assert.equal(hash(value),file.sha256,file.path);}
checked('generated-output-checksums',{files:manifest.outputs.length});
for(const variant of ['color','reverse','mono-black','mono-white'])for(const role of ['micro','small','compact']){
 const original=read(source+`core/ui/svg/${variant}/A-${role}.svg`);
 for(const folder of ['apps/web/src/shared/brand','apps/web/public/brand','anyvia-site/assets/brand/anyvia'])assert(read(`${folder}/A-${role}-${variant}.svg`).equals(original));
 assert(!/\bid=|<mask\b/.test(original.toString()),'Repeated mark must not introduce duplicate mask IDs');
 if(variant==='reverse'){assert(original.includes('#B76546'));assert(!original.includes('#D99270'));}
}
checked('geometry-locked-and-inline-id-safe',{roles:['micro','small','compact'],copies:36,reverseCopper:'#B76546'});
const browser=await chromium.launch({headless:true});const page=await browser.newPage();
async function pixels(data){return page.evaluate(async data=>{const image=new globalThis.Image();image.src='data:image/png;base64,'+data;await image.decode();const canvas=globalThis.document.createElement('canvas');canvas.width=image.width;canvas.height=image.height;const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0);const bytes=ctx.getImageData(0,0,image.width,image.height).data;let transparent=0,opaque=0,copper=0;for(let i=0;i<bytes.length;i+=4){if(!bytes[i+3])transparent++;if(bytes[i+3]===255)opaque++;if(bytes[i+3]>240&&Math.abs(bytes[i]-183)<3&&Math.abs(bytes[i+1]-101)<3&&Math.abs(bytes[i+2]-70)<3)copper++;}return {width:image.width,height:image.height,transparent,opaque,copper,corner:Array.from(bytes.slice(0,4))};},data.toString('base64'));}
try{
 for(const size of [16,24,32,48,64]){const result=await pixels(read(`docs/brand/export/anyvia-favicon-${size}.png`));assert.equal(result.width,size);assert.equal(result.height,size);assert(result.transparent>size*size/3);assert(result.copper>0);assert.equal(result.corner[3],0);checked('transparent-png-'+size,result);}
 for(const size of [192,512]){const result=await pixels(read(`web/icons/icon-${size}.png`));assert.equal(result.opaque,size*size);assert.equal(result.transparent,0);assert.deepEqual(result.corner,[247,245,240,255]);checked('opaque-app-square-'+size,result);}
 const expected=[16,20,24,30,32,36,40,48,60,64,72,80,96,128,256];
 for(const name of ['anyvia.ico','anyvia-tray-light.ico','anyvia-tray-dark.ico']){
  const data=read('surfaces/desktop/windows/Anyvia/Assets/'+name);assert.equal(data.readUInt16LE(2),1);assert.equal(data.readUInt16LE(4),expected.length);
  for(const [index,size]of expected.entries()){const at=6+index*16,width=data[at]||256,offset=data.readUInt32LE(at+12),length=data.readUInt32LE(at+8);assert.equal(width,size);const image=data.subarray(offset,offset+length);assert.equal(image.subarray(1,4).toString(),'PNG');const result=await pixels(image);assert.equal(result.width,size);assert(result.transparent>0&&result.copper>0);}
  checked('ico-'+name,{sizes:expected,encoding:'32-bit transparent PNG frames'});
 }
 for(const name of ['anyvia-app.ico','anyvia-app-dark.ico']){
  const data=read('surfaces/desktop/windows/Anyvia/Assets/'+name);assert.equal(data.readUInt16LE(2),1);assert.equal(data.readUInt16LE(4),expected.length);
  const dark=name.includes('dark');
  for(const [index,size]of expected.entries()){const at=6+index*16,width=data[at]||256,offset=data.readUInt32LE(at+12),length=data.readUInt32LE(at+8);assert.equal(width,size);const image=data.subarray(offset,offset+length);assert.equal(image.subarray(1,4).toString(),'PNG');const result=await pixels(image);assert.equal(result.width,size);assert(result.copper>0);if(size>=20){assert(result.transparent>0);assert.equal(result.corner[3],0);}else assert(result.corner[3]<255);if(size>=128)assert(result.opaque>size*size*0.8);}
  checked('ico-'+name,{sizes:expected,encoding:'32-bit plated PNG frames',plate:dark?'#202320':'#F7F5F0'});
 }
 const iconJson=JSON.parse(read('surfaces/desktop/macos/Assets/AppIcon.icon/icon.json'));
 assert.equal(iconJson['supported-platforms'].squares[0],'macOS');
 for(const name of ['mark-light.svg','mark-dark.svg','mark-tinted.svg'])assert(existsSync(resolve(root,'surfaces/desktop/macos/Assets/AppIcon.icon/Assets/'+name)));
 assert(!read('surfaces/desktop/macos/Assets/AppIcon.icon/Assets/mark-light.svg').toString().includes('rx='),'Icon Composer marks must not pre-bake rounded plates');
 checked('macos-icon-composer',{appearances:['light','dark','tinted'],preBakedCorners:false});
 for(const app of ['app','wear']){
  assert(read(`surfaces/mobile/android/${app}/src/main/res/drawable-night/ic_launcher_background.xml`).toString().includes('#202320'));
  assert(read(`surfaces/mobile/android/${app}/src/main/res/drawable-night/ic_launcher_foreground.xml`).toString().includes('#F7F5F0'));
 }
 checked('android-night-launcher',{apps:['app','wear'],background:'#202320',foreground:'reverse'});
 const faviconDark=await pixels(read('anyvia-site/assets/favicon-32-dark.png'));
 assert.equal(faviconDark.width,32);assert(faviconDark.transparent>0);assert(faviconDark.copper>0);assert.equal(faviconDark.corner[3],0);
 checked('favicon-32-dark',faviconDark);
 const brand=JSON.parse(read('surfaces/desktop/windows/Anyvia/Assets/windows-brand.json'));
 assert.equal(brand.shell.file,'anyvia-app.ico');assert.equal(brand.mark.file,'anyvia.ico');
 checked('windows-shell-uses-plated-app-icon',{shell:brand.shell,mark:brand.mark.file});

 const icns=read('surfaces/desktop/macos/Assets/Anyvia.icns');assert.equal(icns.subarray(0,4).toString(),'icns');assert.equal(icns.readUInt32BE(4),icns.length);assert(icns.equals(read(source+'platforms/macos/A/app.icns')));let position=8;const chunks=[];while(position<icns.length){const length=icns.readUInt32BE(position+4);assert(length>=8&&position+length<=icns.length);chunks.push(icns.subarray(position,position+4).toString());position+=length;}assert.equal(position,icns.length);checked('icns-approved-bytes',{chunks});
 for(const role of ['Micro','Small','Compact']){const assets='surfaces/mobile/apple/Assets.xcassets/AnyviaMark'+role+'.imageset/';const content=JSON.parse(read(assets+'Contents.json'));assert.equal(content.images.length,6);for(const image of content.images){assert(existsSync(resolve(root,assets+image.filename)));assert.equal(image.appearances?.[0]?.value,image.filename.includes('reverse')?'dark':undefined);}}
 checked('apple-dynamic-image-sets',{roles:3,images:18,density:'1x/2x/3x; logical role retained'});
 const reverseHeader=await pixels(read('surfaces/desktop/windows/Anyvia/Assets/anyvia-header-dark.png'));assert(reverseHeader.transparent>0&&reverseHeader.copper>0);checked('windows-high-contrast-dark-header',{...reverseHeader,role:'compact'});
 const dark=await pixels(read('surfaces/mobile/harmonyos/AppScope/resources/dark/media/background.png'));assert.deepEqual(dark.corner,[23,28,24,255]);assert.equal(JSON.parse(read('surfaces/mobile/harmonyos/entry/src/main/resources/dark/element/color.json')).color[0].value,'#171C18');checked('harmony-dark-startup-pair',{background:'#171C18',mark:'reverse',deviceAcceptance:'NOT_RUN'});
 for(const file of ['web/manifest.webmanifest','apps/web/legacy/manifest.webmanifest']){const value=JSON.parse(read(file));for(const icon of value.icons){const [path,query]=icon.src.split('?v=');assert.equal(query,hash(read(file.replace('/manifest.webmanifest',path))).slice(0,12));}}
 for(const file of ['anyvia-site/index.html','anyvia-site/guide.html','anyvia-site/404.html']){const html=read(file).toString();assert(html.includes('assets/favicon.svg?v='),file);assert(!/<img\b[^>]*src="assets\/(?:brand\/)?anyvia-mark\.svg/.test(html));}
 checked('cache-versioned-entrypoints',{websitePages:3,manifests:2,legacyCache:read('web/sw.js').toString().match(/const CACHE_NAME = "([^"]+)"/)[1]});
 mkdirSync(out,{recursive:true});writeFileSync(resolve(out,'asset-checks.json'),JSON.stringify({passed:true,checks,platformBoundary:'File/raster/browser checks; no target-device or signed-package acceptance'},null,2));console.log(JSON.stringify({passed:true,checks:checks.length,generatedAssets:manifest.outputs.length}));
}finally{await browser.close();}
