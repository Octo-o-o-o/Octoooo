import {join} from "node:path";
import type {BackupConfiguration} from "./types.js";

/** Installer-owned private destinations; creating a backup still needs an
 * explicit action and a phrase. No account or credential discovery. */
export function localBackupConfiguration(home:string):BackupConfiguration {
  return {root:join(home,"backup-control"),profiles:[{
    id:"local",label:"本机加密备份",provider:"directory",directory:join(home,"backups"),
    maxBytes:1024*1024*1024,maxTotalBytes:10*1024*1024*1024,retentionCount:14,
  }]};
}
