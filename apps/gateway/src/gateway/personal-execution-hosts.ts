import {createPublicKey,randomUUID,type KeyObject} from 'node:crypto';
import {TLSSocket} from 'node:tls';
import {join} from 'node:path';
import {existsSync} from 'node:fs';
import {isIP} from 'node:net';
import {networkInterfaces} from 'node:os';
import {HostError} from '@anyvia/contracts/host';
import {hostDigest,signTicket} from '@anyvia/contracts/host-ticket';
import {integrationKeyFingerprint} from '@anyvia/contracts/integration-digest';
import type {ExecutionDatabase} from '../modules/execution/ports/database.js';
import type {PayloadEncryption,RecoveryAnchor} from '../modules/execution/ports/security.js';
import type {IntegrationCommands} from '../modules/personal/application/integration-commands.js';
import type {IntegrationExecutionTransactions} from '../modules/execution/application/integration-transactions.js';
import {ExecutionTransactions} from '../modules/execution/application/transactions.js';
import {HostDirectory} from '../modules/execution/application/host-directory.js';
import {IntegrationHostDirectory} from '../modules/execution/application/integration-host-directory.js';
import {CollaborationService} from '../modules/execution/application/collaboration.js';
import {ExecutionManagement} from '../modules/execution/application/management.js';
import {ArtifactService} from '../modules/execution/application/artifacts.js';
import {HostDeliveryReader} from '../adapters/host-transport/delivery.js';
import {EnrollmentService} from '../adapters/host-transport/enrollment.js';
import {ExecutionServer} from '../adapters/host-transport/server.js';
import {PrivateArtifactStore} from '../adapters/host-transport/artifact-store.js';
import type {PasskeySessions} from '../adapters/host-transport/passkey.js';
import {PersonalExecutionPki} from './personal-execution-pki.js';
import {readPrivateFileSync,writePrivateFileExclusive} from '../private-fs.js';
import {hostEnrollmentNeedsReauthorization} from '../modules/execution/domain/host-enrollment.js';
import type {OriginalMemoryPrivateAuthority} from '../modules/personal/ports/integration-memory-exchange.js';
import type {OriginalIntegrationStrongAuthority} from '../modules/personal/ports/integration-strong-exchange.js';

interface HostResources {home:string;installationId:string;tenant:string;database:ExecutionDatabase;encryption:PayloadEncryption;signing:KeyObject;sessions:PasskeySessions;recovery:RecoveryAnchor&{assertFresh():Promise<void>};integration:IntegrationExecutionTransactions;commands:IntegrationCommands;memory?:OriginalMemoryPrivateAuthority;strongAuthentication?:OriginalIntegrationStrongAuthority;network?:{bind:string;port:number}}
/** The ordinary Gateway composes the original execution services and mTLS node
 * listener. The Owner BFF remains on its existing origin and session authority. */
export async function composePersonalExecutionHosts(resources:HostResources){
  const {database,tenant,home,encryption,recovery}=resources,networkPath=join(home,'host-listener.json'),saved=existsSync(networkPath)?JSON.parse(readPrivateFileSync(networkPath)) as {format:string;installationId:string;bind:string;port:number}:null,requested=resources.network??saved??{bind:'127.0.0.1',port:0},network={...requested,port:requested.port===0&&saved?saved.port:requested.port};
  if(!Number.isInteger(network.port)||network.port<0||network.port>65535||!['localhost','127.0.0.1','::1'].includes(network.bind)&&(!isIP(network.bind)||!Object.values(networkInterfaces()).flat().some(iface=>iface?.address===network.bind))||saved&&(saved.format!=='anyvia.personal.host-listener/1'||saved.installationId!==resources.installationId||saved.bind!==network.bind||saved.port!==network.port))throw new HostError('RESTORE_QUARANTINED');
  const pki=await PersonalExecutionPki.open(home,resources.installationId,[...new Set(['localhost','127.0.0.1','::1',network.bind])]),directory=new HostDirectory(database),integrationDirectory=new IntegrationHostDirectory(database),management=new ExecutionManagement(database),signer={digest:hostDigest,sign:(ticket:Parameters<typeof signTicket>[0])=>signTicket(ticket,resources.installationId,resources.signing)},transactions=new ExecutionTransactions(database,encryption,signer),collaboration=new CollaborationService(database,hostDigest,recovery),enrollment=new EnrollmentService(database,directory,pki,Date.now,{installationId:resources.installationId,tenant,assertFresh:()=>recovery.assertFresh()}),artifacts=new ArtifactService(database,new PrivateArtifactStore(join(home,'objects')));
  const scope=(node:string)=>({tenant,actor:node,device:null,observedAt:Date.now(),requestId:randomUUID(),service:true});
  let address:{host:string;port:number}|null=null,closing:Promise<void>|undefined;
  const server=new ExecutionServer(pki.tls(),{hostOnly:true,transactions,directory,collaboration,delivery:new HostDeliveryReader(database,encryption),sessions:resources.sessions,management,enrollment,artifacts,integration:{execution:resources.integration,commands:resources.commands,directory:integrationDirectory,...(resources.memory?{memory:resources.memory}:{}),...(resources.strongAuthentication?{strongAuthentication:resources.strongAuthentication}:{})},
    nodeIdentity:async request=>{
      if(!(request.socket instanceof TLSSocket)||!request.socket.authorized||request.headers['x-anyvia-tenant']!==tenant)throw new HostError('AUTH_REVOKED');
      const node=String(request.headers['x-anyvia-node']??''),certificate=request.socket.getPeerCertificate(),path=request.url?.split('?')[0]??'',cleanup=['/v1/execution/host/receipt','/v1/execution/host/receipts','/v1/execution/host/integration/receipt','/v1/execution/host/integration/queries'].includes(path);
      if(!cleanup)await recovery.assertFresh();
      return database.transact(scope(node),{readOnly:true,reads:[{name:'node',table:'nodes',where:{id:node}}],apply:rows=>{const record=rows.get('node')![0],historical=cleanup&&(record?.previous_certificate_thumbprints as string[]??[]).includes(certificate.fingerprint256);if(!record||!historical&&record.certificate_thumbprint!==certificate.fingerprint256||!cleanup&&(record.revoked_at!==null||hostEnrollmentNeedsReauthorization(record)))throw new HostError('AUTH_REVOKED');return{result:{tenant,node,generation:String(record.generation),certificateThumbprint:certificate.fingerprint256},writes:[]};}});
    },
    resolveEffectActor:async(requestTenant,effect)=>{if(requestTenant!==tenant)throw new HostError('TENANT_MISMATCH');return database.transact(scope('original-evidence-reader'),{readOnly:true,reads:[{name:'effect',table:'effects',where:{id:effect}},{name:'messages',table:'agent_messages',idsFrom:{read:'effect',field:'agent_message_id'}},{name:'dispatches',table:'personal_dispatches',idsFrom:{read:'effect',field:'personal_dispatch_id'}}],apply:rows=>{const record=rows.get('effect')![0];if(!record)throw new HostError('DELIVERY_UNKNOWN');const origin=rows.get(record.agent_message_id===null?'dispatches':'messages')!.find(row=>row.id===(record.agent_message_id??record.personal_dispatch_id));if(!origin)throw new HostError('DELIVERY_UNKNOWN');return{result:String(origin.actor_id),writes:[]};}});},
  });
  return{directory,integrationDirectory,management,enrollment,artifacts,publicKey:createPublicKey(resources.signing),publicIdentity:()=>({...pki.publicIdentity(),ticketPublicKey:createPublicKey(resources.signing).export({format:'pem',type:'spki'}).toString(),address}),
    start:async()=>{if(closing||address)throw new HostError('AUTH_REVOKED');if(!['127.0.0.1','::1','localhost'].includes(network.bind))await recovery.assertFresh();try{address=await server.start(network.bind,network.port);return address;}catch(error){await server.stop();throw error;}},
    // The controller calls this synchronously only after its last Original
    // authorization. A rejected first enable must leave no restorable config.
    commitConfiguration:()=>{if(closing||!address)throw new HostError('AUTH_REVOKED');if(!saved)writePrivateFileExclusive(networkPath,JSON.stringify({format:'anyvia.personal.host-listener/1',installationId:resources.installationId,bind:network.bind,port:address.port})+'\n');},
    bootstrap:(identity:{tenantId:string;actorId:string;deviceId:string;authorityId:string;authorityEpoch:string})=>{
      if(closing||!address||identity.tenantId!==tenant)throw new HostError('AUTH_REVOKED');
      const key=createPublicKey(resources.signing),gatewayUrl='https://'+(address.host.includes(':')?'['+address.host+']':address.host)+':'+address.port;
      return{fileName:'anyvia-host.anyvia-host' as const,bootstrap:pki.bootstrap({...identity,gatewayUrl,ticketIssuer:{kid:resources.installationId,publicKey:key.export({format:'pem',type:'spki'}).toString(),fingerprint:integrationKeyFingerprint(key)}})};
    },
    stop:()=>closing??=server.stop(),
  };
}
