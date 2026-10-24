import {stdin,stdout} from 'node:process';
import {createInterface} from 'node:readline/promises';
import {homedir} from 'node:os';
import {join,resolve} from 'node:path';
import {existsSync} from 'node:fs';
import {setTimeout as pause} from 'node:timers/promises';
import {HostError} from '@anyvia/contracts/host';
import {decodePersonalHostBootstrap} from '@anyvia/contracts/host-bootstrap';
import {readHostFile,createHostDirectory,assertHostDirectory} from './private-file.js';
import {initializeHostSetup,readHostSetup} from './host-setup.js';
import {startHostSetupPairing,pollHostSetupPairing,hostSetupPairingStatus,queryHostSetupPairing,renewHostSetupPairing} from './host-enrollment.js';

/** Foreground personal setup. No service registration or model starts. The
 * human's trusted Owner view supplies the CA pin independently of the file. */
export async function hostSetupWizard(path:string,resume=false){
  if(!stdin.isTTY||!stdout.isTTY)throw new HostError('INVALID_REQUEST');
  const terminal=createInterface({input:stdin,output:stdout}),controller=new AbortController();let home:string|undefined;
  const interrupt=()=>controller.abort();process.once('SIGINT',interrupt);
  try{
    if(resume){home=path;readHostSetup(home);}
    else{
      const bootstrap=decodePersonalHostBootstrap(JSON.parse(readHostFile(path,false,32768).toString('utf8')));
      stdout.write('将连接：'+bootstrap.gatewayUrl+'\n安装标识：'+bootstrap.installationId+'\n');
      const expectedCaFingerprint=(await terminal.question('从已登录的 Anyvia Owner 页面复制完整证书指纹：',{signal:controller.signal})).trim().toUpperCase();
      const base=join(homedir(),'.anyvia-hosts');
      const selected=(await terminal.question('本机私有目录（回车采用 '+join(base,bootstrap.installationId)+'）：',{signal:controller.signal})).trim();
      if(!selected){if(!existsSync(base))createHostDirectory(base);else assertHostDirectory(base);}
      home=resolve(selected||join(base,bootstrap.installationId));
      initializeHostSetup({home,bootstrap,expectedCaFingerprint});
    }
    let pairing=await startHostSetupPairing(home,controller.signal);
    if(resume){
      const status=await queryHostSetupPairing(home,controller.signal);
      stdout.write('原登记状态：'+status.state+' · '+status.operationId+'\n');
      if(status.state==='expired_unapproved'){
        stdout.write('网关已确认原登记到期且从未批准。旧记录与本机密钥保留；新的登记仍需 Owner 核对同一指纹批准。\n');
        const path=(await terminal.question('在原 Owner 页面重新下载公开设备连接文件，输入其绝对路径（留空退出）：',{signal:controller.signal})).trim();
        if(!path)throw new HostError('AUTH_REVOKED');
        pairing=await renewHostSetupPairing(home,JSON.parse(readHostFile(resolve(path),false,32768).toString('utf8')),controller.signal);
      }else if(status.state==='superseded')throw new HostError('RECEIPT_CONFLICT');
    }
    stdout.write('配对码：'+pairing.userCode+'\n本机公钥指纹：'+pairing.keyThumbprint+'\n请在原 Owner 页面核对以上内容并批准。关闭向导不会产生执行权限。\n');
    const deadline=Math.min(pairing.expiresAt,Date.now()+600000);
    while(!controller.signal.aborted){
      const result=await pollHostSetupPairing(home,controller.signal);
      if(result.state==='paired'){
        stdout.write('Host 配对完成：'+result.nodeId+'\nOctoDesk 尚未配对；执行目标、Memory 与预算仍需原授权。\n配置已保存：'+result.configPath+'\n');return result;
      }
      if(Date.now()>=deadline)throw new HostError('AUTH_REVOKED');
      await pause(Math.min(result.retryAfterMs,Math.max(1,deadline-Date.now())),undefined,{signal:controller.signal});
    }
    throw new HostError('NODE_UNAVAILABLE');
  }catch(error){
    if(home){try{stdout.write(JSON.stringify({...hostSetupPairingStatus(home),resumeHome:home})+'\n');}catch{/* Incomplete setup is retained for diagnosis, never replaced. */}}
    throw error;
  }finally{terminal.close();process.removeListener('SIGINT',interrupt);}
}
