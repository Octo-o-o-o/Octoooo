import {stdin,stdout} from 'node:process';
import {createInterface} from 'node:readline/promises';
import {resolve,isAbsolute,join} from 'node:path';
import {HostError,canonicalHost} from '@anyvia/contracts/host';
import {readHostFile,writeHostFileExclusive} from './private-file.js';
import {prepareHostIntegrationInvitation,retainedHostIntegrationInvitations,acceptHostIntegrationApproval,acceptHostIntegrationDisposition,configureHostIntegrationProfile} from './integration-pairing-files.js';
import {probeIntegrationHost} from './integration-probe.js';
import {discoverOctodeskIntegrationEndpoint} from './octodesk-endpoint-discovery.js';

/** Foreground public-file pairing. No daemon registration or model/tool work.
 * Private files are generated only in the already enrolled Host's own home. */
export async function hostIntegrationPairingWizard(home:string){
  if(!stdin.isTTY||!stdout.isTTY||!isAbsolute(home))throw new HostError('INVALID_REQUEST');
  const terminal=createInterface({input:stdin,output:stdout}),controller=new AbortController(),interrupt=()=>controller.abort();process.once('SIGINT',interrupt);
  const ask=async(text:string)=>(await terminal.question(text,{signal:controller.signal})).trim(),file=async(text:string)=>{const path=resolve(await ask(text));return JSON.parse(readHostFile(path,false,262144).toString('utf8'))as unknown;};
  try{
    const pending=retainedHostIntegrationInvitations(home);
    stdout.write('同机 OctoDesk 配对。原有工作不会因退出向导而停止。\n');
    for(const row of pending)stdout.write((row.inviteId??row.bucketHash)+' · '+(row.instanceId??'未提交本机文件')+' · '+(row.state==='preparing'?'本机准备中，请重新导入相同公开文件':row.state==='fenced'?'原邀请已由 Native 封禁':row.state==='fencing'?'原封禁文件导入待恢复':row.approved?'已保存 Native 批准':'等待 Native 批准')+'\n');
    const mode=await ask('1 创建邀请，2 导入已有邀请的 Native 批准，3 导入原邀请的 Native 封禁事实：');
    if(mode==='1'){
      const setup=await file('Anyvia Owner 下载的公开配对文件路径：'),health=await file('同机 OctoDesk 设置 → 系统 → Anyvia 的公开健康 JSON 文件路径：'),pin=await ask('从该 Native 设置页面独立核对并复制完整 sha256 指纹：'),result=prepareHostIntegrationInvitation(home,setup,health,pin);
      if(result.renewalOf)stdout.write('这是原连接的同范围续期，保留原批准与额度历史。请在 Native 原连接卡片选择续期并核对新的有效期。\n');
      stdout.write('已由本机 Host 补签，Host 指纹：'+result.hostFingerprint+'\n在上述 OctoDesk 设置页面导入以下邀请，核对范围后由原用户批准：\n'+result.invitePath+'\n批准后导出公开 approval，再次运行本向导选择 2。\n');return{state:'awaiting_native_approval' as const,inviteId:result.invite.inviteId,invitePath:result.invitePath};
    }
    if(mode==='3'){
      const inviteId=await ask('上方原邀请 ID：');if(!pending.some(p=>p.inviteId===inviteId&&p.state!=='preparing'&&!p.approved))throw new HostError('TARGET_CHANGED');
      const disposition=await file('Native 原界面导出的共享签名封禁 JSON 文件路径：'),manifest=await file('同次 Native 导出的公开目录 manifest JSON 文件路径：'),result=acceptHostIntegrationDisposition(home,inviteId,disposition,manifest);
      stdout.write('已核验并保存原 Native 签名封禁事实。原邀请、原授权期限和连接 ID 均保留；未创建 profile、批准或执行权限。\n将以下公开文件导入原 Owner 配对记录：\n'+result.completionPath+'\n');return result;
    }
    if(mode!=='2')throw new HostError('INVALID_REQUEST');
    const inviteId=await ask('上方邀请 ID：');if(!pending.some(p=>p.inviteId===inviteId&&(p.state==='invited'||p.state==='approved')))throw new HostError('TARGET_CHANGED');
    const approval=await file('Native 导出的公开批准 JSON 文件路径：'),nativeDirectory=resolve(await ask('同机正在使用的 OctoDesk 数据目录（仅读取公开定位文件）：')),located=discoverOctodeskIntegrationEndpoint(nativeDirectory),accepted=acceptHostIntegrationApproval(home,inviteId,approval,located.endpoint),configured=configureHostIntegrationProfile(home,inviteId),completion={format:'anyvia.host.integration-pairing-completion/1',invite:accepted.invite,approval:accepted.approval},completionPath=join(accepted.path,'gateway-approval.json');
    try{writeHostFileExclusive(completionPath,canonicalHost(completion)+'\n');}catch(error){if(readHostFile(completionPath).toString('utf8')!==canonicalHost(completion)+'\n')throw error;}
    stdout.write('本机私有 profile 已生成：'+configured.configPath+'\n将以下公开批准文件导入原 Anyvia Owner 对象：\n'+completionPath+'\n');
    if(await ask('Owner 页面已导入并显示等待本机探测后，输入 probe 开始真实无模型探测：')!=='probe')return{state:'awaiting_host_probe' as const,configPath:configured.configPath,completionPath};
    const probe=await probeIntegrationHost(configured.config as unknown as Parameters<typeof probeIntegrationHost>[0]);
    stdout.write('真实 Native 探测已入账：'+probe.manifestDigest+'\n回到原 Owner 对象确认激活。随后可通过 run 命令以前台运行此配置。\n');return{state:'probe_recorded' as const,configPath:configured.configPath,completionPath,probe};
  }finally{terminal.close();process.removeListener('SIGINT',interrupt);}
}
