import {expect,it} from 'vitest';
import {createHash} from 'node:crypto';
import {existsSync,mkdtempSync,readFileSync,rmSync,unlinkSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {ensurePrivateDirectory,readPrivateFileSync,writePrivateFileExclusive} from '../apps/gateway/src/private-fs.js';
import {recoveryServiceDefinition,type Launchctl} from '../apps/gateway/src/recovery-authority/install.js';
import {upgradeRecoveryService} from '../apps/gateway/src/recovery-authority/service-upgrade.js';

const sha=(value:string|Buffer)=>createHash('sha256').update(value).digest('hex');
function fixture(legacy=false){
  const home=mkdtempSync(join(tmpdir(),'anyvia-recovery-upgrade-'));ensurePrivateDirectory(home);
  const old=join(home,'old.mjs'),entry=join(home,'new.mjs');
  writePrivateFileExclusive(old,'export const release=1;');writePrivateFileExclusive(entry,'export const release=2;');
  // launchctl is simulated; pin a small synthetic interpreter instead of
  // repeatedly hashing the real development binary in each crash scenario.
  const node=join(home,'node.fixture');writePrivateFileExclusive(node,'PUBLIC synthetic interpreter; never executed');
  writePrivateFileExclusive(join(home,'installation.json'),JSON.stringify({node,nodeSha256:sha(readFileSync(node)),config:join(home,'authority.json')}));
  const previous=recoveryServiceDefinition(home,old,legacy?'legacy_no_assertion':'ac_service_lifetime'),next=recoveryServiceDefinition(home,entry);
  writePrivateFileExclusive(join(home,'service-pin.json'),previous.pin);writePrivateFileExclusive(join(home,'authority.plist'),previous.plist);
  for(const file of ['authority.json','authority.key','witness','authority.sqlite'])writePrivateFileExclusive(join(home,file),'original-'+file);
  const original=Object.fromEntries(['authority.json','authority.key','witness','authority.sqlite','old.mjs'].map(file=>[file,sha(readFileSync(join(home,file)))]));
  const input={home,entry,entrySha256:sha(readFileSync(entry)),previousPinSha256:sha(previous.pin),upgradeId:'update-2'};
  let loaded=true;const calls:string[][]=[];
  const run:Launchctl=args=>{calls.push(args);if(args[0]==='print')return loaded?{status:0,stdout:'state = running\npid = 123\nsecret = hidden',stderr:''}:{status:113,stdout:'',stderr:'Could not find service'};if(args[0]==='bootstrap')loaded=true;if(args[0]==='bootout')loaded=false;return{status:0,stdout:'',stderr:''};};
  return{home,next,previous,input,run,calls,setLoaded:(value:boolean)=>{loaded=value;},loaded:()=>loaded,verifyOriginal:()=>{for(const [file,digest]of Object.entries(original))expect(sha(readFileSync(join(home,file)))).toBe(digest);}};
}
it('upgrades only an exact pinned legacy definition to utility-lifetime AC power policy and resumes lost acknowledgements',()=>{
  for(const stopAfter of ['intent','pin','started']){
    const f=fixture(true);try{
      expect(f.previous.plist).not.toContain('/usr/bin/caffeinate');expect(f.next.plist).toContain('<string>/usr/bin/caffeinate</string><string>-s</string>');
      expect(()=>upgradeRecoveryService(f.input,'gui/501',f.run,phase=>{if(phase===stopAfter)throw Error('PUBLIC legacy power upgrade interruption');})).toThrow('PUBLIC legacy power upgrade interruption');
      expect(upgradeRecoveryService(f.input,'gui/501',f.run)).toMatchObject({completed:true,loaded:true});
      expect(JSON.parse(readPrivateFileSync(join(f.home,'service-pin.json')))).toMatchObject({powerPolicy:'ac_service_lifetime'});f.verifyOriginal();
      expect(readPrivateFileSync(join(f.home,'authority.plist'))).toBe(f.next.plist);
    }finally{rmSync(f.home,{recursive:true,force:true});}
  }
});
it('resumes every crash phase with the same intent and preserves original keys, witness, DB and old release',()=>{
  for(const stopAfter of ['intent_staged','intent','stopped','pin','plist','fenced','started','completion_staged']){
    const f=fixture();try{
      expect(()=>upgradeRecoveryService(f.input,'gui/501',f.run,phase=>{if(phase===stopAfter)throw Error('simulated process exit');})).toThrow('simulated process exit');
      const switchCount=f.calls.filter(c=>c[0]==='bootstrap').length;
      expect(upgradeRecoveryService(f.input,'gui/501',f.run)).toMatchObject({completed:true,loaded:true});
      expect(readPrivateFileSync(join(f.home,'service-pin.json'))).toBe(f.next.pin);expect(readPrivateFileSync(join(f.home,'authority.plist'))).toBe(f.next.plist);
      f.verifyOriginal();
      expect(JSON.parse(readPrivateFileSync(join(f.home,'service-upgrades','update-2.json'))).previousPin).toBe(f.previous.pin);
      f.setLoaded(false);const before=f.calls.length;
      expect(upgradeRecoveryService(f.input,'gui/501',f.run)).toMatchObject({completed:true,loaded:false});
      expect(f.calls.slice(before).map(c=>c[0])).toEqual(['print']);
      expect(f.calls.filter(c=>c[0]==='bootstrap').length).toBeGreaterThanOrEqual(switchCount);
    }finally{rmSync(f.home,{recursive:true,force:true});}
  }
});
it('fails closed if configuration changes after fencing or after bootstrap, without recording completion',()=>{
  for(const changedAt of ['fenced','started']){
    const f=fixture();try{
      expect(()=>upgradeRecoveryService(f.input,'gui/501',f.run,phase=>{if(phase===changedAt){unlinkSync(join(f.home,'authority.json'));writePrivateFileExclusive(join(f.home,'authority.json'),'foreign-authority-configuration');}})).toThrow('IDEMPOTENCY_CONFLICT');
      expect(f.loaded()).toBe(false);expect(existsSync(join(f.home,'service-upgrades','update-2.completed.json'))).toBe(false);
      expect(()=>upgradeRecoveryService(f.input,'gui/501',f.run)).toThrow('IDEMPOTENCY_CONFLICT');
    }finally{rmSync(f.home,{recursive:true,force:true});}
  }
});
it('stops after a final status race or an applied bootstrap with a lost acknowledgement, then resumes the original intent',()=>{
  for(const window of ['status','bootstrap_ack']){
    const f=fixture();let activated=false,changed=false;
    const run:Launchctl=args=>{const result=f.run(args);if(args[0]==='bootstrap')activated=true;if(!changed&&activated&&(window==='bootstrap_ack'&&args[0]==='bootstrap'||window==='status'&&args[0]==='print')){changed=true;unlinkSync(join(f.home,'authority.json'));writePrivateFileExclusive(join(f.home,'authority.json'),'changed-after-external-call');if(window==='bootstrap_ack')throw Error('bootstrap acknowledgement lost');}return result;};
    try{
      expect(()=>upgradeRecoveryService(f.input,'gui/501',run)).toThrow();expect(changed).toBe(true);expect(f.loaded()).toBe(false);expect(existsSync(join(f.home,'service-upgrades','update-2.completed.json'))).toBe(false);
      // A retry must also stop a job that was restarted while the owner fixes configuration.
      f.setLoaded(true);expect(()=>upgradeRecoveryService(f.input,'gui/501',run)).toThrow('IDEMPOTENCY_CONFLICT');expect(f.loaded()).toBe(false);
      unlinkSync(join(f.home,'authority.json'));writePrivateFileExclusive(join(f.home,'authority.json'),'original-authority.json');
      expect(upgradeRecoveryService(f.input,'gui/501',run)).toMatchObject({completed:true,loaded:true});f.verifyOriginal();
    }finally{rmSync(f.home,{recursive:true,force:true});}
  }
});
it('reconciles an unknown bootstrap acknowledgement and fences a legacy restart before the pin changes',()=>{
  const f=fixture();let lost=true;
  const run:Launchctl=args=>{const result=f.run(args);if(args[0]==='bootstrap'&&lost){lost=false;throw Error('ack lost');}return result;};
  try{
    expect(()=>upgradeRecoveryService(f.input,'gui/501',run,phase=>{if(phase==='stopped')f.setLoaded(true);})).toThrow('ack lost');
    const firstBootstrap=f.calls.findIndex(c=>c[0]==='bootstrap');expect(f.calls.slice(0,firstBootstrap).filter(c=>c[0]==='bootout')).toHaveLength(2);expect(f.calls.slice(firstBootstrap).filter(c=>c[0]==='bootout')).toHaveLength(1);
    expect(upgradeRecoveryService(f.input,'gui/501',run)).toMatchObject({completed:true,loaded:true});f.verifyOriginal();
  }finally{rmSync(f.home,{recursive:true,force:true});}
});
it('rejects changed binaries, wrong expected pin, conflicting intents and a changed managed file without launching',()=>{
  const f=fixture();try{
    expect(()=>upgradeRecoveryService({...f.input,previousPinSha256:'0'.repeat(64)},'gui/501',f.run)).toThrow('IDEMPOTENCY_CONFLICT');expect(f.calls).toHaveLength(0);
    expect(()=>upgradeRecoveryService({...f.input,entrySha256:'0'.repeat(64)},'gui/501',f.run)).toThrow('PROTOCOL_INCOMPATIBLE');expect(f.calls).toHaveLength(0);
    expect(()=>upgradeRecoveryService(f.input,'gui/501',f.run,phase=>{if(phase==='intent')throw Error('stop');})).toThrow('stop');
    expect(()=>upgradeRecoveryService({...f.input,upgradeId:'other-id'},'gui/501',f.run)).toThrow('DELIVERY_UNKNOWN');
    expect(()=>upgradeRecoveryService({...f.input,previousPinSha256:'0'.repeat(64)},'gui/501',f.run)).toThrow('IDEMPOTENCY_CONFLICT');
    unlinkSync(join(f.home,'authority.plist'));writePrivateFileExclusive(join(f.home,'authority.plist'),'foreign edited definition');
    expect(()=>upgradeRecoveryService(f.input,'gui/501',f.run)).toThrow('IDEMPOTENCY_CONFLICT');expect(f.calls.some(c=>c[0]==='bootstrap')).toBe(false);
    expect(existsSync(join(f.home,'service-upgrades','update-2.completed.json'))).toBe(false);f.verifyOriginal();
  }finally{rmSync(f.home,{recursive:true,force:true});}
});
