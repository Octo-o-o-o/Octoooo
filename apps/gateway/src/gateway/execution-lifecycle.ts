import {randomUUID} from 'node:crypto';
import {existsSync,unlinkSync} from 'node:fs';
import {isAbsolute,join,resolve} from 'node:path';
import {HostError} from '@anyvia/contracts/host';
import {ensurePrivateDirectory,readPrivateFileSnapshotSync,readPrivateFileSync,writePrivateFileExclusive} from '../private-fs.js';
import {RuntimeWriterLease} from '../runtime-writer-lease.js';

interface WriterMarker{format:'anyvia.gateway-writer/1';id:string;pid:number;config:string;tenants:string[]}
/** Process exclusion is separate from business locks. Retain the old marker so
 * pre-upgrade binaries cannot start alongside this lifecycle. A dead legacy
 * marker is archived only after the OS confirms that its PID no longer exists. */
export class ExecutionLifecycleLease{
  private closed=false;
  private constructor(private readonly lease:RuntimeWriterLease,private readonly markerPath:string,private readonly id:string){}
  static acquire(home:string,config:string,tenants:string[]):ExecutionLifecycleLease{
    if(!isAbsolute(home)||!isAbsolute(config))throw new HostError('INVALID_REQUEST');ensurePrivateDirectory(home);
    const lease=RuntimeWriterLease.acquire(join(home,'gateway-lifecycle.sqlite'));if(!lease)throw new HostError('RESTORE_QUARANTINED');
    const markerPath=join(home,'gateway-writer.lock');
    try{
      if(existsSync(markerPath)){
        const snapshot=readPrivateFileSnapshotSync(markerPath),source=snapshot.content.toString('utf8'),old=JSON.parse(source) as WriterMarker;
        if(old.format!=='anyvia.gateway-writer/1'||!/^([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/i.test(old.id)||!Number.isSafeInteger(old.pid)||old.pid<1||old.pid>2147483647)throw new HostError('RESTORE_QUARANTINED');
        try{process.kill(old.pid,0);throw new HostError('AUTH_REVOKED');}catch(error){if((error as NodeJS.ErrnoException).code!=='ESRCH')throw new HostError('RESTORE_QUARANTINED');}
        const archive=join(home,'gateway-writer.retired-'+old.id+'.json');if(existsSync(archive)){if(readPrivateFileSync(archive)!==source)throw new HostError('RESTORE_QUARANTINED');}else writePrivateFileExclusive(archive,source);
        const current=readPrivateFileSnapshotSync(markerPath);if(current.dev!==snapshot.dev||current.ino!==snapshot.ino||!current.content.equals(snapshot.content))throw new HostError('RESTORE_QUARANTINED');
        unlinkSync(markerPath);
      }
      const id=randomUUID();writePrivateFileExclusive(markerPath,JSON.stringify({format:'anyvia.gateway-writer/1',id,pid:process.pid,config:resolve(config),tenants} satisfies WriterMarker)+'\n');
      return new ExecutionLifecycleLease(lease,markerPath,id);
    }catch(error){lease.close();throw error;}
  }
  assertCurrent(){if(this.closed)throw new HostError('RESTORE_QUARANTINED');this.lease.assertCurrent();if((JSON.parse(readPrivateFileSync(this.markerPath)) as WriterMarker).id!==this.id)throw new HostError('RESTORE_QUARANTINED');}
  close(){if(this.closed)return;this.assertCurrent();unlinkSync(this.markerPath);this.lease.close();this.closed=true;}
}
