import { createPrivateKey, createPublicKey } from 'node:crypto';
import { isAbsolute } from 'node:path';
import { HostError } from '@anyvia/contracts/host';
import { readPrivateFileSync, readRegularFileBuffer } from '../private-fs.js';
import { RecoveryAuthorityStore } from './store.js';
import { RecoveryAuthorityServer, type RecoveryAuthorityTls } from './server.js';
import { assertRecoveryIsolation } from './paths.js';
export interface RecoveryAuthorityConfiguration {
  format: 'anyvia.recovery-authority/1'; bind: string; port: number; database: string; witnessDirectory: string; signingKey: string;
  faultDomain: { name: string; independentOfBusinessBackup: true; businessBackupRoots: string[] };
  tls: { key: string; cert: string; ca: string }; clients: RecoveryAuthorityTls['clients'];
}
export function composeRecoveryAuthority(path: string,now:()=>number=Date.now) {
  if (!isAbsolute(path)) throw new HostError('INVALID_REQUEST');
  const config = JSON.parse(readPrivateFileSync(path)) as RecoveryAuthorityConfiguration;
  if (config.format !== 'anyvia.recovery-authority/1' || config.faultDomain?.independentOfBusinessBackup !== true || !config.faultDomain.name?.trim() || !Number.isSafeInteger(config.port) || config.port < 0 || config.port > 65535 || ![config.database, config.witnessDirectory, config.signingKey, ...Object.values(config.tls)].every(isAbsolute) || !config.clients.length) throw new HostError('INVALID_REQUEST');
  assertRecoveryIsolation(config.database, config.witnessDirectory, [config.signingKey, config.tls.key], config.faultDomain.businessBackupRoots);
  const key = createPrivateKey(readPrivateFileSync(config.signingKey));
  const store = new RecoveryAuthorityStore(config.database, config.witnessDirectory, key, createPublicKey(key),now);
  const server = new RecoveryAuthorityServer(store, { key: readPrivateFileSync(config.tls.key), cert: readRegularFileBuffer(config.tls.cert), ca: readRegularFileBuffer(config.tls.ca), clients: config.clients });
  return { start: () => server.start(config.bind, config.port), stop: async () => { await server.stop(); store.close(); }, health: () => store.health() };
}
