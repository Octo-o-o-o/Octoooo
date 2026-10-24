import { isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { HostError } from '@anyvia/contracts/host';
import { installRecoveryAuthority, finishRecoveryAuthorityInstallation, recoveryService } from './install.js';
import { composeRecoveryAuthority } from './main.js';
import {issueRecoveryPairBundle} from './pair-install.js';
import {upgradeRecoveryService} from './service-upgrade.js';
async function main() {
  const [operation, ...args] = process.argv.slice(2);
  if (operation === 'install') {
    const options = new Map<string, string[]>();
    for (let i = 0; i < args.length; i += 2) { const k = args[i]!, v = args[i + 1]; if (!k.startsWith('--') || !v || !['--home','--openssl','--bind','--port','--san','--tenant','--client-csr','--client-certificate-output','--business-backup-root'].includes(k)) throw new HostError('INVALID_REQUEST'); options.set(k, [...(options.get(k) ?? []), v]); }
    const one = (k: string) => { const v = options.get(k); if (v?.length !== 1) throw new HostError('INVALID_REQUEST'); return v[0]!; };
    console.log(JSON.stringify(installRecoveryAuthority({ home: one('--home'), openssl: one('--openssl'), bind: one('--bind'), port: Number(one('--port')), sans: options.get('--san') ?? [], tenant: one('--tenant'), clientCsr: one('--client-csr'), clientCertificateOutput: one('--client-certificate-output'), businessBackupRoots: options.get('--business-backup-root') ?? [] })));
  } else if (operation === 'finish-install' && args.length === 3) {
    console.log(JSON.stringify(finishRecoveryAuthorityInstallation(args[0]!,args[1]!,args[2]!)));
  } else if(operation==='pair'&&args.length===5){
    console.log(JSON.stringify(issueRecoveryPairBundle(args[0]!,args[1]!,args[2]!,args[3]!,args[4]!)));
  } else if (operation === 'run' && args.length === 1 && isAbsolute(args[0]!)) {
    const service = composeRecoveryAuthority(args[0]!), address = await service.start(); console.log(JSON.stringify({ event: 'recovery.authority.started', ...address }));
    for (const signal of ['SIGINT','SIGTERM'] as const) process.once(signal, () => { void service.stop().then(() => process.exit(0), () => { process.exitCode = 1; }); });
  } else if(operation==='service-upgrade'&&args.length===4&&process.platform==='darwin'){
    console.log(JSON.stringify(upgradeRecoveryService({home:args[0]!,upgradeId:args[1]!,previousPinSha256:args[2]!,entry:fileURLToPath(import.meta.url),entrySha256:args[3]!},'gui/'+process.getuid!())));
  } else if (operation === 'service' && args.length === 2 && ['install','start','stop','status','uninstall'].includes(args[0]!)) console.log(JSON.stringify(recoveryService(args[1]!, fileURLToPath(import.meta.url), args[0] as 'install' | 'start' | 'stop' | 'status' | 'uninstall')));
  else throw new Error('Usage: authority install --home <new-private-home> --openssl <executable> --bind <IP> --port <port> --san <host> --tenant <tenant> --client-csr <public-CSR> --client-certificate-output <new-file>; authority pair <authority-home> <public-request-file> <new-public-bundle-file> <https-endpoint> <absolute-openssl>; authority run <private-config>; authority service <install|start|stop|status|uninstall> <home>; authority service-upgrade <home> <immutable-upgrade-id> <previous-pin-sha256> <new-entry-sha256>');
}
void main().catch(error => { console.error(JSON.stringify({ event: 'recovery.authority.failed', code: error instanceof HostError ? error.code : 'CHECK_INSTALLATION_AND_RECOVERY_STATE' })); process.exitCode = 1; });
