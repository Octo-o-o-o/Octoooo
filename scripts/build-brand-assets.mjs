import {readFileSync,writeFileSync,existsSync,mkdirSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {createHash} from 'node:crypto';
import {chromium} from 'playwright';

const root=resolve(import.meta.dirname,'..'), source=join(root,'docs/brand/source/brand01');
const check=process.argv.includes('--check'),windowsOnly=process.argv.includes('--windows');
const evidence=join(root,'artifacts/brand01-ui-20261022'), outputs=[];
const sha=value=>createHash('sha256').update(value).digest('hex');
const read=path=>{const file=resolve(source,path);if(!file.startsWith(source+String.fromCharCode(92))&&!file.startsWith(source+'/'))throw new Error('Invalid handoff path');return readFileSync(file);};
function put(path,value,from='generated from approved A'){
 if(windowsOnly&&!path.startsWith('surfaces/desktop/windows/'))return;
 const file=join(root,path),data=Buffer.isBuffer(value)?value:Buffer.from(value);
 if(!file.startsWith(root+String.fromCharCode(92))&&!file.startsWith(root+'/'))throw new Error('Outside project: '+path);
 const previous=existsSync(file)?readFileSync(file):null;
 if(!previous?.equals(data)){
  if(check)throw new Error('Brand asset drift: '+path);
  if(previous){const backup=join(evidence,'asset-before',path);if(!existsSync(backup)){mkdirSync(dirname(backup),{recursive:true});writeFileSync(backup,previous);}}
  mkdirSync(dirname(file),{recursive:true});writeFileSync(file,data);
 }
 outputs.push({path,bytes:data.length,sha256:sha(data),source:from});
}
const approved=JSON.parse(read('manifest.json').toString());
for(const entry of approved){const data=read(entry.path);if(data.length!==entry.bytes||sha(data)!==entry.sha256)throw new Error('Handoff checksum mismatch: '+entry.path);}
const standard=variant=>read(`core/standard/svg/${variant}/A.svg`).toString();
const ui=(variant,role)=>read(`core/ui/svg/${variant}/A-${role}.svg`).toString();
const inside=svg=>svg.replace(/^<svg[^>]*>/,'').replace(/<\/svg>\s*$/,'');
const box=svg=>svg.match(/viewBox="([^"]+)"/)[1];
const paths=svg=>[...svg.matchAll(/<path\b[^>]*>/g)].map(match=>({d:match[0].match(/\bd="([^"]+)"/)[1],fill:match[0].match(/\bfill="([^"]+)"/)[1]}));
const role=size=>size<=24?'micro':size<=32?'small':size<=96?'compact':'standard';
const browser=await chromium.launch({headless:true});
const page=await browser.newPage();
const rasters=new Map();
async function png(svg,width,height=width){
 const key=sha(svg)+':'+width+':'+height;if(rasters.has(key))return rasters.get(key);
 const result=await page.evaluate(async({svg,width,height})=>{const image=new globalThis.Image();svg=svg.replace(/width="[^"]*"/,`width="${width}"`).replace(/height="[^"]*"/,`height="${height}"`);image.src='data:image/svg+xml;base64,'+globalThis.btoa(unescape(encodeURIComponent(svg)));await image.decode();const canvas=globalThis.document.createElement('canvas');canvas.width=width;canvas.height=height;const context=canvas.getContext('2d');context.drawImage(image,0,0,width,height);return canvas.toDataURL('image/png').split(',')[1];},{svg,width,height});
 const data=Buffer.from(result,'base64');rasters.set(key,data);return data;
}
function ico(frames){const header=Buffer.alloc(6+16*frames.length);header.writeUInt16LE(1,2);header.writeUInt16LE(frames.length,4);let offset=header.length;for(const [i,{size,data}]of frames.entries()){const at=6+i*16;header[at]=header[at+1]=size===256?0:size;header.writeUInt16LE(1,at+4);header.writeUInt16LE(32,at+6);header.writeUInt32LE(data.length,at+8);header.writeUInt32LE(offset,at+12);offset+=data.length;}return Buffer.concat([header,...frames.map(frame=>frame.data)]);}
function adaptiveFavicon(){return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box(ui('color','micro'))}"><style>.reverse{display:none}@media(prefers-color-scheme:dark){.color{display:none}.reverse{display:inline}}</style><g class="color">${inside(ui('color','micro'))}</g><g class="reverse">${inside(ui('reverse','micro'))}</g></svg>\n`;}
function vector(variant,adaptive=false){const svg=adaptive?standard(variant):ui(variant,'compact'),[x,y,w,h]=box(svg).split(' ').map(Number);const scale=adaptive?64/200:1;const tx=adaptive?22-x*scale:-x,ty=adaptive?22-y*scale:-y;return `<?xml version="1.0" encoding="utf-8"?>\n<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="${adaptive?108:48}dp" android:height="${adaptive?108:48}dp" android:viewportWidth="${adaptive?108:w}" android:viewportHeight="${adaptive?108:h}"><group android:translateX="${tx}" android:translateY="${ty}" android:scaleX="${scale}" android:scaleY="${scale}">${paths(svg).map(path=>`<path android:fillColor="${path.fill}" android:pathData="${path.d}"/>`).join('')}</group></vector>\n`;}
try{
 for(const [name,variant]of [['anyvia-mark.svg','color'],['anyvia-mark-white-on-black.svg','reverse'],['anyvia-mark-black.svg','mono-black'],['anyvia-mark-white.svg','mono-white']])put('docs/brand/'+name,standard(variant),`core/standard/svg/${variant}/A.svg`);
 for(const variant of ['color','reverse','mono-black','mono-white'])for(const name of ['micro','small','compact']){
  const svg=ui(variant,name);
  for(const directory of ['apps/web/src/shared/brand','apps/web/public/brand','anyvia-site/assets/brand/anyvia'])put(`${directory}/A-${name}-${variant}.svg`,svg,`core/ui/svg/${variant}/A-${name}.svg`);
 }
 for(const variant of ['color','reverse','mono-black'])put(`apps/web/src/shared/brand/A-standard-${variant}.svg`,standard(variant));
 put('apps/web/src/owner/anyvia-mark.svg',ui('color','compact'));put('apps/web/src/owner/anyvia-mark-dark.svg',ui('reverse','compact'));
 for(const directory of ['anyvia-site/assets','anyvia-site/assets/brand']){put(directory+'/anyvia-mark.svg',ui('color','small'));put(directory+'/anyvia-mark-reverse.svg',ui('reverse','small'));}
 put('anyvia-site/assets/brand/anyvia-mark-compact.svg',ui('color','compact'));
 for(const directory of ['web','apps/web/legacy','apps/web/public']){
  put(directory+'/favicon.svg',adaptiveFavicon());put(directory+'/icons/icon.svg',read('core/app-square/svg/light/A.svg'));
  for(const size of [192,512])put(directory+`/icons/icon-${size}.png`,read(`core/app-square/light/${size}/A.png`));
  put(directory+'/icons/icon-maskable-512.png',read('core/app-square/light/512/A.png'));
 }
 for(const size of [16,24,32,48,64,180,192,512]){
  const svg=size<=64?ui('color',role(size)):standard('color');
  put(`docs/brand/export/anyvia-favicon-${size}.png`,await png(svg,size));
 }
 put('docs/brand/export/anyvia-favicon.svg',adaptiveFavicon());
 put('anyvia-site/assets/favicon.svg',adaptiveFavicon());put('anyvia-site/assets/favicon-32.png',read('core/ui/png/color/32/A.png'));
 put('anyvia-site/assets/apple-touch-icon.png',read('core/app-square/light/180/A.png'));
 for(const [name,variant]of [['light','light'],['dark','dark']]){put(`docs/brand/export/anyvia-ios-${name}.svg`,read(`core/app-square/svg/${variant}/A.svg`));put(`docs/brand/export/anyvia-ios-${name}-1024.png`,read(`core/app-square/${variant}/1024/A.png`));}
 put('docs/brand/export/anyvia-android-bg-fg.svg',read('platforms/android/A/foreground.svg'));
 put('docs/brand/export/anyvia-watch-mono.svg',standard('mono-white'));put('docs/brand/export/anyvia-watch-mono-1024.png',await png(standard('mono-white'),1024));
 const apple='surfaces/mobile/apple/Assets.xcassets';
 for(const [target,input]of [['AppIcon-iOS-1024.png','icon-1024.png'],['AppIcon-iOS-1024-dark.png','icon-1024-dark.png'],['AppIcon-iOS-1024-tinted.png','icon-1024-tinted.png']])put(`${apple}/AppIcon.appiconset/${target}`,read('platforms/ios/A/AppIcon.appiconset/'+input));
 put(`${apple}/AppIcon.appiconset/AppIcon-watchOS-1024.png`,read('platforms/ios/A/AppIcon.appiconset/icon-1024-tinted.png'));
 for(const [name,size]of [['Micro',24],['Small',32],['Compact',48]]){
  const images=[];for(const variant of ['color','reverse'])for(const scale of [1,2,3]){const filename=`mark-${variant}-${scale}x.png`;put(`${apple}/AnyviaMark${name}.imageset/${filename}`,await png(ui(variant,name.toLowerCase()),size*scale));images.push({filename,idiom:'universal',scale:scale+'x',...(variant==='reverse'?{appearances:[{appearance:'luminosity',value:'dark'}]}:{})});}
  put(`${apple}/AnyviaMark${name}.imageset/Contents.json`,JSON.stringify({images,info:{author:'xcode',version:1}},null,2)+'\n');
 }
 put('surfaces/desktop/macos/Assets/Anyvia.icns',read('platforms/macos/A/app.icns'));
 const mac={};for(const name of ['micro','small','compact'])for(const variant of ['color','reverse','mono-black'])mac[`${name}_${variant.replace('-','_')}`]=(await png(ui(variant,name),name==='compact'?144:96)).toString('base64');
 put('surfaces/desktop/macos/BrandAssets.generated.swift',`// Generated by scripts/build-brand-assets.mjs. Approved A; no geometry reconstruction.\nimport AppKit\nenum AnyviaBrand {\n private static let data: [String:String] = [\n${Object.entries(mac).map(([key,value])=>`  "${key}": "${value}"`).join(',\n')}\n ]\n static func image(size: CGFloat = 20, monochrome: Bool = false, dark: Bool = false) -> NSImage {\n  let role = size <= 24 ? "micro" : size <= 32 ? "small" : "compact"\n  let variant = monochrome ? "mono_black" : dark ? "reverse" : "color"\n  let image = NSImage(data: Data(base64Encoded: data[role + "_" + variant]!)!)!\n  image.size = NSSize(width: size, height: size); image.isTemplate = monochrome\n  return image\n }\n}\n`);
 for(const app of ['app','wear']){
  const directory=`surfaces/mobile/android/${app}/src/main/res/drawable`;
  put(directory+'/ic_launcher_foreground.xml',vector('color',true));put(directory+'/ic_launcher_monochrome.xml',vector('mono-black',true));
  // Keep the existing native background role and platform clipping; no baked corners.
  if(app==='app'){put(directory+'/ic_anyvia.xml',vector('color'));put(directory+'/ic_anyvia_dark.xml',vector('reverse'));}
 }
 const harmony='surfaces/mobile/harmonyos/AppScope/resources';
 put(harmony+'/base/media/foreground.png',await png(standard('color'),512));
 put(harmony+'/base/media/start_icon.png',await png(ui('color','compact'),192));
 put(harmony+'/dark/media/foreground.png',await png(standard('reverse'),512));
 put(harmony+'/dark/media/start_icon.png',await png(ui('reverse','compact'),192));
 // Pair the reverse mark with the existing dark canvas role, including cold start.
 put(harmony+'/dark/media/background.png',await png('<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"><rect width="512" height="512" fill="#171C18"/></svg>',512));
 put('surfaces/mobile/harmonyos/entry/src/main/resources/dark/element/color.json',JSON.stringify({color:[{name:'start_window_background',value:'#171C18'}]},null,2)+'\n');
 for(const variant of ['color','reverse'])put(`surfaces/linux/display/assets/marks/anyvia${variant==='reverse'?'_dark':''}.svg`,ui(variant,'compact'));
 put('surfaces/linux/display/src/ui/BrandAssets.generated.h',`// Generated from approved Brand01 SVG. CSS/Qt logical size selects the role.\n#pragma once\nnamespace anyvia::display::brand01 {\n${['micro','small','compact'].flatMap(name=>['color','reverse'].map(variant=>`inline constexpr const char* ${name}_${variant} = R"ANYVIA(${ui(variant,name)})ANYVIA";`)).join('\n')}\n}\n`);
 const sizes=[16,20,24,30,32,36,40,48,60,64,72,80,96,128,256],win='surfaces/desktop/windows/Anyvia/Assets';
 for(const [name,variant,forceRole]of [['anyvia.ico','color',null],['anyvia-tray-light.ico','color','micro'],['anyvia-tray-dark.ico','reverse','micro']]){
  const frames=[];for(const size of sizes){const selected=forceRole??role(size),svg=selected==='standard'?standard(variant):ui(variant,selected);frames.push({size,data:await png(svg,size)});}put(win+'/'+name,ico(frames));
 }
 put(win+'/anyvia-header.png',await png(ui('color','compact'),256));
 put(win+'/anyvia-header-dark.png',await png(ui('reverse','compact'),256));
 put(win+'/anyvia-header-mono.png',await png(ui('mono-black','compact'),256));
 put(win+'/windows-brand.json',JSON.stringify({schema:3,source:'docs/brand/source/brand01',masterSHA256:sha(standard('color')),transparent:true,geometry:'approved paths and viewBox unchanged',logo:{ink:'#202320',reverse:'#F7F5F0',copper:'#B76546'},shell:{file:'anyvia.ico',roles:'micro <=24, small <=32, compact <=96, standard above'},trayLight:{file:'anyvia-tray-light.ico',logicalRole:'micro'},trayDark:{file:'anyvia-tray-dark.ico',logicalRole:'micro',copperUnchanged:true},header:{file:'anyvia-header.png',darkFile:'anyvia-header-dark.png',monoFile:'anyvia-header-mono.png',logicalRole:'compact',logicalSize:48,exportPixels:256},sizes},null,2)+'\n');
 // Firmware retains its 48x38 layout box; the SVG's aspect ratio is preserved.
 const firmwareFile=join(root,'firmware/tab5/main/octo_brand.h');let firmware=readFileSync(firmwareFile,'utf8');
 for(const index of [0,1]){
  const svg=ui('color','compact').replace(/width="[^"]*"/,'width="48"').replace(/height="[^"]*"/,'height="38"');let pathIndex=0;
  const mask=svg.replace(/<path\b[^>]*>/g,tag=>pathIndex++===index?tag:tag.replace('/>',' opacity="0"/>'));
  const bytes=await page.evaluate(async({svg})=>{const img=new globalThis.Image();img.src='data:image/svg+xml;base64,'+globalThis.btoa(svg);await img.decode();const c=globalThis.document.createElement('canvas');c.width=48;c.height=38;const ctx=c.getContext('2d');ctx.drawImage(img,0,0,48,38);const data=ctx.getImageData(0,0,48,38).data;return Array.from({length:48*38},(_,i)=>data[i*4+3]);},{svg:mask});
  const rows=Array.from({length:Math.ceil(bytes.length/32)},(_,i)=>bytes.slice(i*32,i*32+32).join(',')).join(',\n');
  firmware=firmware.replace(new RegExp(`static const uint8_t octo_brand_mask_${index}\\[\\]=\\{[\\s\\S]*?\\};`),`static const uint8_t octo_brand_mask_${index}[]={\n${rows}\n};`);
 }
 firmware=firmware.replace(/Generated from[^\n]*/,'Generated from approved Brand01 compact SVG; preserve source paths and viewBox. */').replaceAll('octo_theme()->bg==0xF4F1E8?0xB76546:0xD99270','0xB76546').replaceAll('octo_theme()->ink','(octo_theme_skin()==OCTO_SKIN_MIST?0x202320:0xF7F5F0)').replaceAll('octo_theme()->bg==0xF4F1E8','octo_theme_skin()==OCTO_SKIN_MIST');
 put('firmware/tab5/main/octo_brand.h',firmware);
 // A deterministic vector social card replaces the previous bitmap source.
 const social=`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630"><rect width="1200" height="630" fill="#F7F5F0"/><svg x="68" y="70" width="112" height="112" viewBox="${box(standard('color'))}">${inside(standard('color'))}</svg><g fill="#202320" font-family="Microsoft YaHei UI,PingFang SC,Noto Sans SC,sans-serif"><text x="198" y="145" font-size="50" font-weight="700">Anyvia</text><text x="92" y="308" font-size="60" font-weight="700">你的设备，你的 AI 分身。</text><text x="94" y="390" font-size="30" fill="#5E625D">自己的设备、记忆与授权。随处连接，处处执行。</text><text x="94" y="540" font-size="22" fill="#5E625D">anyvia.octoooo.com</text></g></svg>`;
 put('anyvia-site/assets/og.svg',social);put('anyvia-site/assets/og.png',await png(social,1200,630));
 if(!windowsOnly)put('docs/brand/asset-manifest.json',JSON.stringify({schema:1,source:'source/brand01',masterSHA256:sha(standard('color')),geometryLocked:true,uiColorsApplied:existsSync(join(root,'docs/brand/ui-palette.json')),outputs},null,2)+'\n');
 console.log(JSON.stringify({mode:check?'check':'generate',windowsOnly,outputs:outputs.length,masterSHA256:sha(standard('color'))}));
}finally{await browser.close();}
