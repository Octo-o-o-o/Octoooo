import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs';
import {resolve,join,dirname,isAbsolute,relative} from 'node:path';
import {homedir} from 'node:os';
import {execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
const root=resolve(import.meta.dirname,'..'),version='1.0.0-local.1',sha=path=>createHash('sha256').update(readFileSync(path)).digest('hex');
export function buildHostPrivatePublisher(output=join(root,'artifacts/host-native/private-publish-1'),explicitHeaders){
  output=resolve(output);if(!['win32','linux','darwin'].includes(process.platform))throw Error('Current platform native publication build required');
  const runtimeVersion=process.versions.node.split('-')[0],windows=process.platform==='win32',napi=8;
  if(Number(process.versions.napi)<napi)throw Error('Node-API v8 runtime required');
  const candidates=explicitHeaders?[explicitHeaders]:windows?[join(root,'artifacts/windows-tools','node-v'+runtimeVersion,'include/node'),join(root,'artifacts/windows-tools/node-v22.23.2/include/node')]:[resolve(dirname(process.execPath),'../include/node'),join(homedir(),'.cache/node-gyp',runtimeVersion,'include/node'),'/usr/include/node','/usr/local/include/node','/opt/homebrew/include/node'];
  const headerVersion=path=>['MAJOR','MINOR','PATCH'].map(part=>new RegExp('#define NODE_'+part+'_VERSION\\s+(\\d+)').exec(readFileSync(join(path,'node_version.h'),'utf8'))?.[1]).join('.');
  const headers=candidates.find(path=>{
    if(!isAbsolute(path)||!existsSync(join(path,'node_version.h')))return false;const value=readFileSync(join(path,'node_version.h'),'utf8');
    return headerVersion(path).split('.')[0]===runtimeVersion.split('.')[0]&&new RegExp('#define NODE_MODULE_VERSION\\s+'+process.versions.modules+'(?:\\D|$)').test(value)&&['node_api.h','js_native_api.h','js_native_api_types.h'].every(file=>existsSync(join(path,file)));
  });
  if(!headers)throw Error('Compatible local Node-API headers required; pass an absolute header directory. No automatic runtime or dependency update.');
  const source=join(root,windows?'apps/agent-host/native/private-publish-windows.cc':'apps/agent-host/native/private-publish.cc'),common=windows?join(root,'surfaces/desktop/windows/native/private_fs_common.h'):null,binary=join(output,'anyvia-private-publish.node'),manifestPath=join(output,'private-publish-manifest.json');
  if(/#include\s*[<"](?:uv|v8|node\.h)[>"/]|\buv_\w+\s*\(/.test(readFileSync(source,'utf8')+(common?readFileSync(common,'utf8'):'')))throw Error('Publisher must use the stable Node-API surface only');
  if(existsSync(output))throw Error('Native candidate already exists; preserve it and choose a new output directory');
  mkdirSync(output,{recursive:true});
  const request={format:'anyvia.host.private-publication-build/1',version,source:relative(root,source).replaceAll('\\','/'),sourceSha256:sha(source),...(common?{commonHeader:relative(root,common).replaceAll('\\','/'),commonHeaderSha256:sha(common)}:{}),platform:process.platform,arch:process.arch,node:process.version,abi:process.versions.modules,napi,runtimeSha256:sha(process.execPath),headers,headersVersion:headerVersion(headers),headersFiles:['node_version.h','node_api.h','node_api_types.h','js_native_api.h','js_native_api_types.h'].map(file=>({file,sha256:sha(join(headers,file))}))};
  writeFileSync(join(output,'build-request.json'),JSON.stringify(request,null,2)+'\n',{flag:'wx'});
  if(windows){
    const locator=join(process.env['ProgramFiles(x86)']??'C:/Program Files (x86)','Microsoft Visual Studio/Installer/vswhere.exe'),vs=execFileSync(locator,['-latest','-products','*','-requires','Microsoft.VisualStudio.Component.VC.Tools.x86.x64','-property','installationPath'],{encoding:'utf8'}).trim(),vc=join(vs,'VC/Auxiliary/Build/vcvars64.bat'),library=join(root,'artifacts/windows-tools',`node-v${runtimeVersion}-win-${process.arch}.lib`);
    request.linkLibrarySha256=sha(library);
    for(const path of [root,output,headers,vc,source,library])if(/["%&|<>^!\r\n]/.test(path))throw Error('Build path contains batch metacharacters');
    const batch=join(output,'compile.cmd'),command='@echo off\r\ncall "'+vc+'"\r\nif errorlevel 1 exit /b 1\r\ncl /nologo /LD /MT /EHsc /std:c++17 /DNAPI_VERSION=8 /DNODE_GYP_MODULE_NAME=anyvia_private_publish /I"'+headers+'" "'+source+'" /Fo"'+join(output,'private_publish.obj')+'" /link "'+library+'" advapi32.lib /OUT:"'+binary+'" /IMPLIB:"'+join(output,'private_publish.lib')+'" /PDB:"'+join(output,'private_publish.pdb')+'"\r\n';
    writeFileSync(batch,command,{flag:'wx'});execFileSync(join(process.env.SystemRoot??'C:/Windows','System32/cmd.exe'),['/d','/s','/c',batch],{stdio:'inherit',timeout:60000});
  }else execFileSync('c++',['-std=c++17','-O2','-Wall','-Wextra','-Werror','-shared','-fPIC','-DNAPI_VERSION=8','-DNODE_GYP_MODULE_NAME=anyvia_private_publish','-I'+headers,source,'-o',binary,...(process.platform==='darwin'?['-undefined','dynamic_lookup']:[])],{stdio:'inherit',timeout:60000});
  const binding=createRequire(import.meta.url)(binary);if(typeof binding.publish!=='function')throw Error('Native publisher entry missing');
  const manifest={...request,format:'anyvia.host.private-publication/1',binary:'anyvia-private-publish.node',binarySha256:sha(binary),guarantee:'ATOMIC_NO_REPLACE_COMPLETE_STAGING_FILE',platformSigning:'NOT_RUN',realPowerFailure:'NOT_RUN'};
  writeFileSync(manifestPath,JSON.stringify(manifest,null,2)+'\n',{flag:'wx'});return{output,binarySha256:manifest.binarySha256,manifestSha256:sha(manifestPath),version,platform:process.platform,arch:process.arch,abi:process.versions.modules};
}
if(process.argv[1]&&resolve(process.argv[1])===resolve(import.meta.filename))process.stdout.write(JSON.stringify(buildHostPrivatePublisher(process.argv[2],process.argv[3]))+'\n');
