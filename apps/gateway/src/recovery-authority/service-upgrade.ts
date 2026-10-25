import {createHash,randomUUID} from 'node:crypto';
import {closeSync,existsSync,fsyncSync,openSync,readdirSync,renameSync} from 'node:fs';
import {join} from 'node:path';
import {HostError} from '@anyvia/contracts/host';
import {ensurePrivateDirectory,readPrivateFileSnapshotSync,readPrivateFileSync,readRegularFileBuffer,writePrivateFileExclusive} from '../private-fs.js';
import {RuntimeWriterLease} from '../runtime-writer-lease.js';
import {recoveryPath} from './paths.js';
import {recoveryServiceDefinition,transitionRecoveryService,type Launchctl} from './install.js';

const sha=(bytes:string|Buffer)=>createHash('sha256').update(bytes).digest('hex');
interface UpgradeIntent{format:'anyvia.recovery-authority.service-upgrade/1';id:string;home:string;entry:string;entrySha256:string;previousPinSha256:string;configurationSha256:string;installationSha256:string;previousPin:string;previousPlist:string;nextPin:string;nextPlist:string}
export interface RecoveryServiceUpgrade{home:string;entry:string;entrySha256:string;previousPinSha256:string;upgradeId:string}
/** Phase observer is for fault injection/diagnostics; it never supplies service
 * identity or permits restoring a key, database or monotone witness. */
type UpgradePhase='intent_staged'|'intent'|'stopped'|'pin'|'plist'|'fenced'|'started'|'completion_staged';
function syncDirectory(path:string){if(process.platform==='win32')return;const fd=openSync(path,'r');try{fsyncSync(fd);}finally{closeSync(fd);}}
function publishJournal(path:string,value:string,directory:string,staged?:()=>void){
  // The writer lease excludes another publisher. A process exit during write
  // leaves only an uncommitted random staging file, never an empty intent.
  const temporary=join(directory,'staged-'+randomUUID());writePrivateFileExclusive(temporary,value);syncDirectory(directory);staged?.();
  if(existsSync(path))throw new HostError('IDEMPOTENCY_CONFLICT');
  renameSync(temporary,path);syncDirectory(directory);
  if(readPrivateFileSync(path)!==value)throw new HostError('RESTORE_QUARANTINED');
}
function replaceManagedFile(path:string,previous:string,next:string,directory:string){
  const before=readPrivateFileSnapshotSync(path),value=before.content.toString('utf8');
  if(value===next)return;
  if(value!==previous)throw new HostError('IDEMPOTENCY_CONFLICT');
  const temporary=join(directory,'replace-'+randomUUID());writePrivateFileExclusive(temporary,next);
  const current=readPrivateFileSnapshotSync(path);
  if(current.dev!==before.dev||current.ino!==before.ino||!current.content.equals(before.content))throw new HostError('IDEMPOTENCY_CONFLICT');
  renameSync(temporary,path);syncDirectory(directory);
  if(readPrivateFileSync(path)!==next)throw new HostError('RESTORE_QUARANTINED');
}
/** The same immutable intent resumes all acknowledgement-loss/crash phases.
 * Only the managed entry/pin/plist change. Old releases remain untouched. */
export function upgradeRecoveryService(input:RecoveryServiceUpgrade,domain:string,run?:Launchctl,phase?:(phase:UpgradePhase)=>void){
  if(!/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(input.upgradeId)||![input.entrySha256,input.previousPinSha256].every(v=>/^[a-f0-9]{64}$/.test(v))||!/^gui\/[0-9]+$/.test(domain))throw new HostError('INVALID_REQUEST');
  const home=recoveryPath(input.home),entry=recoveryPath(input.entry);
  ensurePrivateDirectory(home);
  const lease=RuntimeWriterLease.acquire(join(home,'service-lifecycle.sqlite'))!;
  let stopOnFailure=false;
  const label='org.anyvia.recovery.'+sha(home).slice(0,16),plistPath=join(home,'authority.plist');
  try{
    const directory=join(home,'service-upgrades');ensurePrivateDirectory(directory);
    const intentPath=join(directory,input.upgradeId+'.json'),donePath=join(directory,input.upgradeId+'.completed.json'),pinPath=join(home,'service-pin.json');
    if(existsSync(intentPath)&&!existsSync(donePath)){
      const owned=JSON.parse(readPrivateFileSync(intentPath)) as UpgradeIntent;
      stopOnFailure=owned.format==='anyvia.recovery-authority.service-upgrade/1'&&owned.id===input.upgradeId&&owned.home===home&&owned.entry===entry&&owned.entrySha256===input.entrySha256&&owned.previousPinSha256===input.previousPinSha256;
    }
    const definition=recoveryServiceDefinition(home,entry);
    const installationSha256=sha(readPrivateFileSync(join(home,'installation.json'))),configurationSha256=sha(readPrivateFileSync((JSON.parse(definition.pin) as {config:string}).config));
    if(sha(readRegularFileBuffer(entry))!==input.entrySha256)throw new HostError('PROTOCOL_INCOMPATIBLE');
    // One unresolved switch owns the service. A different ID cannot bypass it.
    for(const name of readdirSync(directory).filter(name=>name.endsWith('.json')&&!name.endsWith('.completed.json'))){
      if(name!==input.upgradeId+'.json'&&!existsSync(join(directory,name.replace(/\.json$/,'.completed.json'))))throw new HostError('DELIVERY_UNKNOWN');
    }
    let intent:UpgradeIntent;
    if(existsSync(intentPath)){
      intent=JSON.parse(readPrivateFileSync(intentPath)) as UpgradeIntent;
      if(intent.format!=='anyvia.recovery-authority.service-upgrade/1'||intent.id!==input.upgradeId||intent.home!==home||intent.entry!==entry||intent.entrySha256!==input.entrySha256||intent.previousPinSha256!==input.previousPinSha256||intent.configurationSha256!==configurationSha256||intent.installationSha256!==installationSha256||intent.nextPin!==definition.pin||intent.nextPlist!==definition.plist||sha(intent.previousPin)!==input.previousPinSha256)throw new HostError('IDEMPOTENCY_CONFLICT');
    }else{
      const previousPin=readPrivateFileSync(pinPath),previousPlist=readPrivateFileSync(plistPath);
      if(sha(previousPin)!==input.previousPinSha256)throw new HostError('IDEMPOTENCY_CONFLICT');
      const previous=JSON.parse(previousPin) as {node:string;nodeSha256:string;entry:string;entrySha256:string;config:string;powerPolicy?:unknown},next=JSON.parse(definition.pin) as typeof previous;
      // An entry update cannot silently replace the interpreter/configuration.
      if(previous.node!==next.node||previous.nodeSha256!==next.nodeSha256||previous.config!==next.config||typeof previous.entry!=='string'||typeof previous.entrySha256!=='string')throw new HostError('PROTOCOL_INCOMPATIBLE');
      const legacy=Object.keys(previous).sort().join(',')==='config,entry,entrySha256,node,nodeSha256';
      if(!legacy&&(Object.keys(previous).sort().join(',')!=='config,entry,entrySha256,node,nodeSha256,powerPolicy'||previous.powerPolicy!=='ac_service_lifetime'))throw new HostError('PROTOCOL_INCOMPATIBLE');
      const previousDefinition=recoveryServiceDefinition(home,previous.entry,legacy?'legacy_no_assertion':'ac_service_lifetime');
      if(previousDefinition.pin!==previousPin||previousDefinition.plist!==previousPlist)throw new HostError('IDEMPOTENCY_CONFLICT');
      intent={format:'anyvia.recovery-authority.service-upgrade/1',id:input.upgradeId,home,entry,entrySha256:input.entrySha256,previousPinSha256:input.previousPinSha256,configurationSha256,installationSha256,previousPin,previousPlist,nextPin:definition.pin,nextPlist:definition.plist};
      publishJournal(intentPath,JSON.stringify(intent)+'\n',directory,()=>phase?.('intent_staged'));stopOnFailure=true;phase?.('intent');
    }
    const intentDigest=sha(readPrivateFileSync(intentPath));
    const assertCurrent=()=>{
      lease.assertCurrent();
      if(sha(readPrivateFileSync(join(home,'installation.json')))!==intent.installationSha256)throw new HostError('IDEMPOTENCY_CONFLICT');
      const current=recoveryServiceDefinition(home,entry);
      if(current.pin!==intent.nextPin||current.plist!==intent.nextPlist||sha(readPrivateFileSync((JSON.parse(intent.nextPin) as {config:string}).config))!==intent.configurationSha256||sha(readRegularFileBuffer(entry))!==intent.entrySha256||readPrivateFileSync(pinPath)!==intent.nextPin||readPrivateFileSync(plistPath)!==intent.nextPlist)throw new HostError('IDEMPOTENCY_CONFLICT');
    };
    if(existsSync(donePath)){
      const done=JSON.parse(readPrivateFileSync(donePath)) as {format:string;intentDigest:string};
      if(done.format!=='anyvia.recovery-authority.service-upgrade-completed/1'||done.intentDigest!==intentDigest||readPrivateFileSync(pinPath)!==intent.nextPin||readPrivateFileSync(plistPath)!==intent.nextPlist)throw new HostError('IDEMPOTENCY_CONFLICT');
      // Retrying a completed update must respect a subsequent deliberate stop.
      return{upgradeId:input.upgradeId,entrySha256:input.entrySha256,completed:true,...transitionRecoveryService(domain,definition.label,plistPath,'status',run)};
    }
    for(const [path,old,next]of [[pinPath,intent.previousPin,intent.nextPin],[plistPath,intent.previousPlist,intent.nextPlist]]){
      const value=readPrivateFileSync(path!);if(value!==old&&value!==next)throw new HostError('IDEMPOTENCY_CONFLICT');
    }
    transitionRecoveryService(domain,definition.label,plistPath,'stop',run);phase?.('stopped');
    replaceManagedFile(pinPath,intent.previousPin,intent.nextPin,home);phase?.('pin');
    replaceManagedFile(plistPath,intent.previousPlist,intent.nextPlist,home);phase?.('plist');
    // Fence a legacy CLI that raced the first stop before the new pin existed.
    transitionRecoveryService(domain,definition.label,plistPath,'stop',run);phase?.('fenced');
    assertCurrent();
    transitionRecoveryService(domain,definition.label,plistPath,'start',run);phase?.('started');
    assertCurrent();
    const status=transitionRecoveryService(domain,definition.label,plistPath,'status',run);
    if(!status.loaded)throw new HostError('NODE_UNAVAILABLE');
    assertCurrent();
    publishJournal(donePath,JSON.stringify({format:'anyvia.recovery-authority.service-upgrade-completed/1',intentDigest})+'\n',directory,()=>{phase?.('completion_staged');assertCurrent();});
    return{upgradeId:input.upgradeId,entrySha256:input.entrySha256,completed:true,...status};
  }catch(error){
    // bootstrap may have succeeded even when its acknowledgement was lost.
    // An owned unresolved intent must never leave a drifted service running,
    // including when a subsequent retry fails before reaching the start phase.
    if(stopOnFailure)try{transitionRecoveryService(domain,label,plistPath,'stop',run);}catch(stopError){throw new AggregateError([error,stopError],'Recovery service upgrade remains unknown; stop could not be confirmed',{cause:stopError});}
    throw error;
  }finally{lease.close();}
}
