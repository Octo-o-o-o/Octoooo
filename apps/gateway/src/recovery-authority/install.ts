import { generateKeyPairSync, createHash, X509Certificate, createPrivateKey, createPublicKey } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync, readdirSync } from 'node:fs';
import { isIP } from 'node:net';
import { isAbsolute, join, dirname } from 'node:path';
import { hostname } from 'node:os';
import { HostError } from '@anyvia/contracts/host';
import { ensurePrivateDirectory, assertDedicatedDirectoryOrCreatable, readPrivateFileSync, readRegularFileBuffer, writePrivateFileExclusive } from '../private-fs.js';
import type { RecoveryAuthorityConfiguration } from './main.js';
import { assertRecoveryIsolation, containsRecoveryPath, recoveryPath } from './paths.js';
import {RuntimeWriterLease} from '../runtime-writer-lease.js';
export interface RecoveryInstallInput {
  home: string; openssl: string; bind: string; port: number; sans: string[];
  tenant: string; clientCsr: string; clientCertificateOutput: string; businessBackupRoots: string[];
}
const sha = (bytes: string | Buffer) => createHash('sha256').update(bytes).digest('hex');
/** Installs an independent authority, with its own CA/key/witness and no business database access. */
export function installRecoveryAuthority(input: RecoveryInstallInput) {
  if (![input.home, input.openssl, input.clientCsr, input.clientCertificateOutput, ...input.businessBackupRoots].every(isAbsolute) || existsSync(input.home) || existsSync(input.clientCertificateOutput) || !/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,127}$/.test(input.tenant) || !Number.isSafeInteger(input.port) || input.port < 1024 || input.port > 65535 || !isIP(input.bind) || !input.sans.length || input.sans.length > 16 || input.sans.some(v => !isIP(v) && !/^[a-zA-Z0-9](?:[a-zA-Z0-9.-]{0,251}[a-zA-Z0-9])?$/.test(v))) throw new HostError('INVALID_REQUEST');
  const home = input.home, secrets = join(home, 'authority-keys'), witnessDirectory = join(home, 'monotone-witness'), data = join(home, 'database'), tls = join(home, 'tls');
  // Validate the whole layout before generating even a single secret or directory.
  for (const path of [home, input.openssl, input.clientCsr, input.clientCertificateOutput]) recoveryPath(path);
  if (containsRecoveryPath(home, input.clientCertificateOutput) || containsRecoveryPath(input.clientCertificateOutput, home)) throw new HostError('INVALID_REQUEST');
  assertDedicatedDirectoryOrCreatable(dirname(input.clientCertificateOutput));
  assertRecoveryIsolation(join(data, 'authority.sqlite'), witnessDirectory, [join(secrets, 'authority.key'), join(secrets, 'ca.key'), join(secrets, 'server.key')], input.businessBackupRoots);
  ensurePrivateDirectory(home); for (const path of [secrets, witnessDirectory, data, tls]) ensurePrivateDirectory(path);
  const openssl = (args: string[]) => { execFileSync(input.openssl, args, { timeout: 60000, windowsHide: true, stdio: 'pipe' }); };
  const caKey = join(secrets, 'ca.key'), ca = join(tls, 'ca.pem'), key = join(secrets, 'server.key'), cert = join(tls, 'server.pem'), serverCsr = join(tls, 'server.csr');
  // Generate private keys in-process so OpenSSL never creates a broadly readable key.
  for (const path of [caKey, key]) writePrivateFileExclusive(path, generateKeyPairSync('rsa', { modulusLength: 3072 }).privateKey.export({ format: 'pem', type: 'pkcs8' }).toString());
  const caCsr = join(tls, 'ca.csr'), caExtensions = join(tls, 'ca.ext');
  writePrivateFileExclusive(caExtensions, 'basicConstraints=critical,CA:TRUE\nkeyUsage=critical,keyCertSign,cRLSign\n');
  openssl(['req', '-new', '-key', caKey, '-out', caCsr, '-subj', '/CN=Anyvia Private Recovery Authority CA']);
  openssl(['x509', '-req', '-in', caCsr, '-signkey', caKey, '-set_serial', '1', '-out', ca, '-days', '3650', '-sha256', '-extfile', caExtensions]);
  openssl(['req', '-new', '-key', key, '-out', serverCsr, '-subj', '/CN=Anyvia Recovery Authority']);
  const serverExtensions = join(tls, 'server.ext'), clientExtensions = join(tls, 'client.ext');
  writePrivateFileExclusive(serverExtensions, 'basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\nsubjectAltName=' + input.sans.map(v => (isIP(v) ? 'IP:' : 'DNS:') + v).join(',') + '\n');
  writePrivateFileExclusive(clientExtensions, 'basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=clientAuth\nsubjectAltName=URI:urn:anyvia:recovery-client:' + input.tenant + '\n');
  openssl(['x509', '-req', '-in', serverCsr, '-CA', ca, '-CAkey', caKey, '-set_serial', '2', '-out', cert, '-days', '365', '-sha256', '-extfile', serverExtensions]);
  // CSR is public. Pin a checked local snapshot; never read a remote private key.
  const publicCsr = join(tls, 'bootstrap-client.csr'); writePrivateFileExclusive(publicCsr, readRegularFileBuffer(input.clientCsr).toString('utf8'));
  openssl(['req', '-in', publicCsr, '-verify', '-noout']);
  const client = join(tls, 'bootstrap-client.pem'); openssl(['x509', '-req', '-in', publicCsr, '-CA', ca, '-CAkey', caKey, '-set_serial', '3', '-out', client, '-days', '365', '-sha256', '-extfile', clientExtensions]);
  const fingerprint = new X509Certificate(readFileSync(client)).fingerprint256;
  const authorityKey = generateKeyPairSync('ed25519'), signingKey = join(secrets, 'authority.key'), authorityPublic = join(tls, 'authority.pub');
  writePrivateFileExclusive(signingKey, authorityKey.privateKey.export({ format: 'pem', type: 'pkcs8' }).toString());
  writePrivateFileExclusive(authorityPublic, authorityKey.publicKey.export({ format: 'pem', type: 'spki' }).toString());
  const config: RecoveryAuthorityConfiguration = { format: 'anyvia.recovery-authority/1', bind: input.bind, port: input.port, database: join(data, 'authority.sqlite'), witnessDirectory, signingKey, faultDomain: { name: hostname(), independentOfBusinessBackup: true, businessBackupRoots: input.businessBackupRoots }, tls: { key, cert, ca }, clients: [{ tenant: input.tenant, fingerprint, administrator: true }] };
  const configPath = join(home, 'authority.json'); writePrivateFileExclusive(configPath, JSON.stringify(config, null, 2) + '\n');
  return completeInstallation(home, input.clientCertificateOutput, fingerprint);
}
function completeInstallation(home: string, clientCertificateOutput: string, fingerprint: string) {
  const configPath = join(home,'authority.json'), config = JSON.parse(readPrivateFileSync(configPath)) as RecoveryAuthorityConfiguration;
  const authorityPublic = join(home,'tls','authority.pub'), ca = join(home,'tls','ca.pem');
  ensurePrivateDirectory(dirname(clientCertificateOutput));
  const certificate = readRegularFileBuffer(join(home,'tls','bootstrap-client.pem')).toString('utf8');
  if (existsSync(clientCertificateOutput)) { if (readRegularFileBuffer(clientCertificateOutput).toString('utf8') !== certificate) throw new HostError('IDEMPOTENCY_CONFLICT'); }
  else writePrivateFileExclusive(clientCertificateOutput, certificate);
  const installation = { format: 'anyvia.recovery-authority.installation/1', home, config: configPath, node: realpathSync(process.execPath), nodeVersion: process.version, nodeSha256: sha(readFileSync(process.execPath)), platform: process.platform, architecture: process.arch, faultDomain: hostname(), authorityPublicKeySha256: sha(readFileSync(authorityPublic)), caSha256: sha(readFileSync(ca)), bootstrapClientFingerprint: fingerprint, schemaVersion: 1, businessDataIncluded: false, backupPolicy: 'DB backup only; keys and monotone witness retained independently' };
  const installed = join(home,'installation.json');
  if (existsSync(installed)) { if (readPrivateFileSync(installed) !== JSON.stringify(installation,null,2)+'\n') throw new HostError('IDEMPOTENCY_CONFLICT'); }
  else writePrivateFileExclusive(installed, JSON.stringify(installation,null,2)+'\n');
  return { ...installation, authorityPublic, ca, clientCertificate: clientCertificateOutput, endpoint: 'https://' + (isIP(config.bind) === 6 ? '[' + config.bind + ']' : config.bind) + ':' + config.port + '/' };
}
/** Finish a crash after all keys/certificates/config were durably generated.
 * The caller pins the public authority key; no key, witness or DB is replaced. */
export function finishRecoveryAuthorityInstallation(home: string, clientCertificateOutput: string, expectedAuthorityPublicSha256: string) {
  for (const path of [home,clientCertificateOutput]) recoveryPath(path);
  if (!/^[a-f0-9]{64}$/.test(expectedAuthorityPublicSha256) || containsRecoveryPath(home,clientCertificateOutput)) throw new HostError('INVALID_REQUEST');
  assertDedicatedDirectoryOrCreatable(dirname(clientCertificateOutput));
  const config = JSON.parse(readPrivateFileSync(join(home,'authority.json'))) as RecoveryAuthorityConfiguration;
  if (config.format !== 'anyvia.recovery-authority/1' || config.faultDomain.independentOfBusinessBackup !== true) throw new HostError('RESTORE_QUARANTINED');
  assertRecoveryIsolation(config.database,config.witnessDirectory,[config.signingKey,config.tls.key],config.faultDomain.businessBackupRoots);
  const publicBytes = readRegularFileBuffer(join(home,'tls','authority.pub')), key = createPrivateKey(readPrivateFileSync(config.signingKey));
  if (sha(publicBytes) !== expectedAuthorityPublicSha256 || key.asymmetricKeyType !== 'ed25519' || createPublicKey(key).export({format:'der',type:'spki'}).toString('hex') !== createPublicKey(publicBytes).export({format:'der',type:'spki'}).toString('hex')) throw new HostError('RESTORE_QUARANTINED');
  const ca = new X509Certificate(readRegularFileBuffer(config.tls.ca)), server = new X509Certificate(readRegularFileBuffer(config.tls.cert)), client = new X509Certificate(readRegularFileBuffer(join(home,'tls','bootstrap-client.pem')));
  const now = Date.now();
  if (!server.checkPrivateKey(createPrivateKey(readPrivateFileSync(config.tls.key))) || !server.verify(ca.publicKey) || !client.verify(ca.publicKey) || [server,client].some(cert => Date.parse(cert.validFrom)>now || Date.parse(cert.validTo)<=now) || !config.clients.some(c=>c.administrator && c.fingerprint.toUpperCase()===client.fingerprint256)) throw new HostError('RESTORE_QUARANTINED');
  return completeInstallation(home,clientCertificateOutput,client.fingerprint256);
}
/** Service registration is explicit; installing files alone does not start a daemon. */
export type RecoveryServiceAction = 'install' | 'start' | 'stop' | 'status' | 'uninstall';
export type Launchctl = (args: string[]) => { status: number | null; stdout: string; stderr: string };
const launchctl: Launchctl = args => { const r = spawnSync('/bin/launchctl', args, { timeout: 15000, encoding: 'utf8' }); if (r.error) throw r.error; return { status: r.status, stdout: r.stdout, stderr: r.stderr }; };
/** print distinguishes an unloaded job from an unavailable launchd domain. */
export function transitionRecoveryService(domain: string, label: string, path: string, action: RecoveryServiceAction, run: Launchctl = launchctl) {
  const target = domain + '/' + label, probe = run(['print', target]);
  const loaded = probe.status === 0;
  if (!loaded && !/could not find service|service not found/i.test(probe.stderr)) throw new HostError('NODE_UNAVAILABLE');
  const checked = (args: string[]) => { const result = run(args); if (result.status !== 0) throw new HostError('NODE_UNAVAILABLE'); return result; };
  if (action === 'status') {
    // launchctl print includes inherited environment and must never be returned
    // wholesale by diagnostics. Expose only lifecycle counters.
    const fields=Object.fromEntries([...probe.stdout.matchAll(/^\s*(state|pid|runs|last exit code)\s*=\s*([A-Za-z0-9 _.-]+)\s*$/gm)].map(match=>[match[1]!.replaceAll(' ','_'),match[2]!.trim()]));
    return { label, loaded, status: loaded ? fields : 'stopped', journalAndKeysRetained: true };
  }
  if (action === 'install' || action === 'start') {
    if (!loaded) checked(['bootstrap', domain, path]);
    if (action === 'start') checked(['kickstart', target]);
  } else if (loaded) checked(['bootout', target]);
  return { label, action, journalAndKeysRetained: true };
}
export function recoveryService(home: string, entry: string, action: RecoveryServiceAction) {
  if (!isAbsolute(home) || process.platform !== 'darwin') throw new HostError('PROTOCOL_INCOMPATIBLE');
  recoveryPath(home);
  const label = 'org.anyvia.recovery.' + sha(recoveryPath(home)).slice(0, 16), domain = 'gui/' + process.getuid!(), path = join(home, 'authority.plist');
  // Stopping never executes the installed binary. A damaged/upgraded executable
  // must not remove the owner's ability to stop or inspect the fixed job label.
  if (action === 'stop' || action === 'uninstall' || action === 'status') return transitionRecoveryService(domain, label, path, action);
  const lease=RuntimeWriterLease.acquire(join(home,'service-lifecycle.sqlite'))!;
  try{
  const upgrades=join(home,'service-upgrades');
  if(existsSync(upgrades)&&readdirSync(upgrades).some(name=>name.endsWith('.json')&&!name.endsWith('.completed.json')&&!existsSync(join(upgrades,name.replace(/\.json$/,'.completed.json')))))throw new HostError('DELIVERY_UNKNOWN');
  const {pin,plist}=recoveryServiceDefinition(home,entry);
  const pinPath = join(home, 'service-pin.json');
  if (action === 'install') {
    if (existsSync(pinPath) && readPrivateFileSync(pinPath) !== pin || existsSync(path) && readPrivateFileSync(path) !== plist) throw new HostError('IDEMPOTENCY_CONFLICT');
    if (!existsSync(pinPath)) writePrivateFileExclusive(pinPath, pin);
    if (!existsSync(path)) writePrivateFileExclusive(path, plist);
  }
  if (readPrivateFileSync(pinPath) !== pin || readPrivateFileSync(path) !== plist) throw new HostError('IDEMPOTENCY_CONFLICT');
  return transitionRecoveryService(domain, label, path, action);
  }finally{lease.close();}
}
/** Deterministic managed files shared by initial registration and upgrades. */
export type RecoveryServicePowerPolicy='ac_service_lifetime'|'legacy_no_assertion';
/** macOS service lifetime only: no display wake, global pmset change, or
 * assertion retained after the managed utility exits. Battery sleep remains
 * possible; unavailable authorities continue to fail closed. */
export function recoveryServiceProgram(node:string,entry:string,config:string,powerPolicy:RecoveryServicePowerPolicy='ac_service_lifetime'){
  if(!['ac_service_lifetime','legacy_no_assertion'].includes(powerPolicy))throw new HostError('INVALID_REQUEST');
  return[...(powerPolicy==='ac_service_lifetime'?['/usr/bin/caffeinate','-s']:[]),node,entry,'run',config];
}
export function recoveryServiceDefinition(home:string,entry:string,powerPolicy:RecoveryServicePowerPolicy='ac_service_lifetime'){
  home=recoveryPath(home);entry=recoveryPath(entry);
  const label = 'org.anyvia.recovery.' + sha(recoveryPath(home)).slice(0, 16);
  const installed = JSON.parse(readPrivateFileSync(join(home, 'installation.json'))) as { node: string; nodeSha256: string; config: string };
  if (![entry, installed.node, installed.config].every(isAbsolute) || sha(readFileSync(installed.node)) !== installed.nodeSha256) throw new HostError('PROTOCOL_INCOMPATIBLE');
  recoveryPath(entry);
  const xml = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
  const plist = '<?xml version="1.0"?><plist version="1.0"><dict><key>Label</key><string>' + label + '</string><key>ProgramArguments</key><array>' + recoveryServiceProgram(installed.node,entry,installed.config,powerPolicy).map(v => '<string>' + xml(v) + '</string>').join('') + '</array><key>WorkingDirectory</key><string>' + xml(home) + '</string><key>RunAtLoad</key><true/><key>KeepAlive</key><true/><key>ThrottleInterval</key><integer>10</integer><key>StandardOutPath</key><string>' + xml(join(home, 'service.log')) + '</string><key>StandardErrorPath</key><string>' + xml(join(home, 'service-error.log')) + '</string></dict></plist>';
  const pin = JSON.stringify({ node: installed.node, nodeSha256: installed.nodeSha256, entry: recoveryPath(entry), entrySha256: sha(readRegularFileBuffer(entry)), config: installed.config,...(powerPolicy==='ac_service_lifetime'?{powerPolicy}:{}) });
  return {label,pin,plist};
}
