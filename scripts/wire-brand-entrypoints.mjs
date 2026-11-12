import {readFileSync,writeFileSync,mkdirSync,existsSync,copyFileSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {createHash} from 'node:crypto';
const root=resolve(import.meta.dirname,'..'),receipt=resolve(root,'artifacts/brand01-ui-20261022'),check=process.argv.includes('--check');
const hash=path=>createHash('sha256').update(readFileSync(resolve(root,path))).digest('hex').slice(0,12);
function write(path,text){const file=resolve(root,path),before=readFileSync(file,'utf8');if(before===text)return;if(check)throw new Error('Brand entrypoint drift: '+path);const backup=resolve(receipt,'entrypoint-before',path);if(!existsSync(backup)){mkdirSync(dirname(backup),{recursive:true});copyFileSync(file,backup);}writeFileSync(file,text);}
function inHead(text,markup){return text.includes('</head>')?text.replace('</head>',markup+'</head>'):text.replace(/<\/title>/, '</title>'+markup);}
const resource='anyvia-site/assets/brand/anyvia/';
const picture=`<span class="anyvia-site-mark" aria-hidden="true"><img class="mark-color" width="32" height="32" src="assets/brand/anyvia/A-small-color.svg?v=${hash(resource+'A-small-color.svg')}" alt=""><img class="mark-reverse" width="32" height="32" src="assets/brand/anyvia/A-small-reverse.svg?v=${hash(resource+'A-small-reverse.svg')}" alt=""></span>`;
for(const path of ['anyvia-site/index.html','anyvia-site/guide.html','anyvia-site/404.html']){
 let text=readFileSync(resolve(root,path),'utf8');
 if(!/rel=["']icon["']/.test(text))text=inHead(text,'<link rel="icon" href="assets/favicon.svg" type="image/svg+xml">');
 text=text.replace(/<link\b[^>]*(?:rel="icon"[^>]*href="assets\/brand\/anyvia-mark\.svg[^"]*"|href="assets\/brand\/anyvia-mark\.svg[^"]*"[^>]*rel="icon")[^>]*>/g,'<link rel="icon" href="assets/favicon.svg" type="image/svg+xml">');
 text=text.replace(/<img\b(?=[^>]*src="assets\/(?:brand\/)?anyvia-mark\.svg")[^>]*>/g,picture);
 for(const name of ['A-small-color.svg','A-small-reverse.svg'])text=text.replace(new RegExp('assets/brand/anyvia/'+name.replaceAll('.','\\.')+'(?:\\?v=[a-f0-9]+)?','g'),'assets/brand/anyvia/'+name+'?v='+hash(resource+name));
 if(!text.includes('brand-assets.css'))text=inHead(text,'<link rel="stylesheet" href="brand-assets.css">');
 for(const name of ['ui-palette.generated.css','ui-components.css'])if(existsSync(resolve(root,'anyvia-site',name))){
  if(!text.includes(name))text=inHead(text,`<link rel="stylesheet" href="${name}">`);
  text=text.replace(new RegExp(name.replaceAll('.','\\.')+'(?:\\?v=[a-f0-9]+)?','g'),name+'?v='+hash('anyvia-site/'+name));
 }
 if(existsSync(resolve(root,'anyvia-site/assets/favicon-32-dark.png')) && text.includes('favicon-32.png') && !text.includes('favicon-32-dark.png')){
  text=text.replace(/<link\b[^>]*sizes="32x32"[^>]*>/,`<link rel="icon" sizes="32x32" href="assets/favicon-32.png" media="(prefers-color-scheme: light)">\n<link rel="icon" sizes="32x32" href="assets/favicon-32-dark.png" media="(prefers-color-scheme: dark)">`);
 }
 for(const name of ['favicon.svg','favicon-32.png','favicon-32-dark.png','apple-touch-icon.png','og.png']){
  if(!existsSync(resolve(root,'anyvia-site/assets/'+name)))continue;
  text=text.replace(new RegExp(`assets/${name.replace('.','\\.')}(?:\\?v=[a-f0-9]+)?`,'g'),`assets/${name}?v=${hash('anyvia-site/assets/'+name)}`);
 }
 text=text.replace(/href="assets\/brand\/anyvia-mark\.svg"/g,`href="assets/brand/anyvia-mark.svg?v=${hash('anyvia-site/assets/brand/anyvia-mark.svg')}"`);
 write(path,text);
}
for(const path of ['web/manifest.webmanifest','apps/web/legacy/manifest.webmanifest']){
 const manifest=JSON.parse(readFileSync(resolve(root,path),'utf8'));
 for(const icon of manifest.icons){const basename=icon.src.split('?')[0],file=path.replace('/manifest.webmanifest',basename);icon.src=basename+'?v='+hash(file);}
 write(path,JSON.stringify(manifest,null,2)+'\n');
}
for(const path of ['apps/web/owner/index.html','apps/web/device/index.html','apps/web/execution/index.html']){
 let text=readFileSync(resolve(root,path),'utf8');if(!text.includes('favicon.svg'))text=text.replace('<title>','<link rel="icon" href="/favicon.svg"><title>');
 text=text.replace(/href="\/favicon\.svg(?:\?v=[a-f0-9]+)?"/,`href="/favicon.svg?v=${hash('apps/web/public/favicon.svg')}"`);write(path,text);
}
// Legacy shell caches have stable URLs, so the approved icon bytes must change the cache key.
const shellRevision=hash('web/icons/icon.svg')+(existsSync(resolve(root,'web/ui-palette.css'))?'-'+hash('web/ui-palette.css'):'');
for(const path of ['web/sw.js','apps/web/legacy/sw.js']){
 const text=readFileSync(resolve(root,path),'utf8').replace(/const CACHE_NAME = "octoooo-shell-[^"]+";/,`const CACHE_NAME = "octoooo-shell-brand01-${shellRevision}";`);
 write(path,text);
}
console.log(JSON.stringify({mode:check?'check':'generate',wired:true,scope:'Anyvia Brand01 assets and approved UI palette; cache URLs versioned'}));
