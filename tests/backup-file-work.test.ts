import {it,expect} from 'vitest';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {renameSync,rmSync,statSync} from 'node:fs';
import {mkdtempSync} from '../apps/gateway/src/windows-private-fs.js';
import {BackupFileWork,cleanBackupWork} from '../apps/gateway/src/backup-file-work.js';
import {writePrivateFileExclusive,ensurePrivateDirectory,appendPrivateFile} from '../apps/gateway/src/private-fs.js';
for(const moved of [false,true])it(`durable rename intent releases only owned bytes after a crash ${moved?'after':'before'} rename`,()=>{
 const root=mkdtempSync(join(tmpdir(),'backup-cleanup-'));try{const tracker=new BackupFileWork(root),from=join(root,'partial'),to=join(root,'complete');ensurePrivateDirectory(from);writePrivateFileExclusive(join(from,'db'), 'private fixture contents',{tracker});tracker.rename(from,to);if(moved)renameSync(from,to);tracker.close();expect(cleanBackupWork(root).pending).toEqual([]);expect(statSync(join(moved?to:from,'db')).size).toBe(0);}finally{rmSync(root,{recursive:true,force:true});}
});
it('cleanup refuses replacements and corrupt journal, retaining uncertain data',()=>{
 const root=mkdtempSync(join(tmpdir(),'backup-cleanup-'));try{const tracker=new BackupFileWork(root),file=join(root,'db');writePrivateFileExclusive(file,'owned',{tracker});tracker.close();renameSync(file,join(root,'elsewhere'));writePrivateFileExclusive(file,'replacement');expect(cleanBackupWork(root).pending).toContain('db');expect(statSync(file).size).toBe(11);appendPrivateFile(join(root,'owned-files.jsonl'),'{truncated');expect(()=>cleanBackupWork(root)).toThrow();expect(statSync(file).size).toBe(11);}finally{rmSync(root,{recursive:true,force:true});}
});
