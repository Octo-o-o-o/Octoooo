import { dirname, isAbsolute, relative, sep } from 'node:path';
import { HostError } from '@anyvia/contracts/host';
import { inspectPersistentPath } from '../private-fs.js';

/** Resolve existing parents without following user supplied symlinks/reparse points. */
export function recoveryPath(path: string): string {
  if (!isAbsolute(path)) throw new HostError('INVALID_REQUEST');
  const inspected = inspectPersistentPath(path);
  if (inspected.stats?.isSymbolicLink()) throw new HostError('RESTORE_QUARANTINED');
  return inspected.realpath ?? inspected.canonical;
}
export function containsRecoveryPath(parent: string, child: string): boolean {
  const r = relative(recoveryPath(parent), recoveryPath(child));
  return r === '' || !isAbsolute(r) && r !== '..' && !r.startsWith('..' + sep);
}
/** Must run before directory/key creation and again when opening an installation. */
export function assertRecoveryIsolation(database: string, witness: string, keys: string[], businessBackupRoots: string[]): void {
  for (const path of [database, witness, ...keys, ...businessBackupRoots]) recoveryPath(path);
  const backups = [dirname(database), ...businessBackupRoots];
  for (const root of backups) {
    if (containsRecoveryPath(root, witness) || containsRecoveryPath(witness, root)) throw new HostError('RESTORE_QUARANTINED');
    for (const key of keys) if (containsRecoveryPath(root, key)) throw new HostError('RESTORE_QUARANTINED');
  }
}
