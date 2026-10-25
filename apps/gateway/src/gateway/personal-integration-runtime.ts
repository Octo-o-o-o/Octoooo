import {createPublicKey,type KeyObject} from 'node:crypto';
import type Database from 'better-sqlite3';
import {HostError} from '@anyvia/contracts/host';
import {integrationDigest,integrationBindingDigest,signHost2Ticket} from '@anyvia/contracts/integration-digest';
import type {ExecutionDatabase} from '../modules/execution/ports/database.js';
import type {PayloadEncryption} from '../modules/execution/ports/security.js';
import {IntegrationExecutionTransactions} from '../modules/execution/application/integration-transactions.js';
import {IntegrationCommands,type IntegrationActorAuthority} from '../modules/personal/application/integration-commands.js';
import type {PersonalVault} from '../adapters/sqlite/personal-vault.js';
import type {PersonalDispatch} from '../adapters/sqlite/personal-dispatch.js';
import {PersonalIntegrationIntents} from '../adapters/sqlite/personal-integration.js';
import {PersonalIntegrationPermissions,type IntegrationMemoryGrantCompiler} from '../adapters/sqlite/personal-integration-permissions.js';

/** An empty original data grant only for work without a local Memory body.
 * The production Memory compiler must validate actual original contexts and
 * all dispatch participants. Never turn an unprepared packet/record into an
 * empty grant or claim that this guard implements the required Memory path. */
export const unpreparedIntegrationMemoryCompiler:IntegrationMemoryGrantCompiler={grant(_actor,connection,draft){
  const inspect=(value:unknown):void=>{
    if(!value||typeof value!=='object')return;if(Array.isArray(value)){for(const item of value)inspect(item);return;}
    const row=value as Record<string,unknown>;
    if(Array.isArray(row.memoryPackets)&&row.memoryPackets.length||typeof row.packetId==='string'&&Array.isArray(row.records)||row.ownerSystem==='anyvia'&&typeof row.recordId==='string')throw new HostError('CAPABILITY_UNVERIFIED');
    for(const child of Object.values(row))inspect(child);
  };inspect(draft.payload);
  return{recordIds:[],purpose:connection.approval.purposes[0]??'integration-control'};
}};

/** Ordinary installation uses the SAME original Personal objects as its
 * Owner product. No grants/budget mirror and no independently granting port.
 * Execution's transaction remains pure; its pre-transaction reference points
 * to the original intent, while final dispatch performs the actual handoff. */
export function composePersonalIntegrationCommands(resources:{personalDb:Database.Database;personal:PersonalVault;dispatch:PersonalDispatch;database:ExecutionDatabase;encryption:PayloadEncryption;identities:IntegrationActorAuthority;installationId:string;signing:KeyObject;memory?:IntegrationMemoryGrantCompiler}) {
  const {personalDb,personal,dispatch,database,encryption,identities,installationId,signing}=resources;
  const permissions=new PersonalIntegrationPermissions(personal,dispatch,identities,new Map([[installationId,createPublicKey(signing)]]),resources.memory??unpreparedIntegrationMemoryCompiler);
  const intents=new PersonalIntegrationIntents(personalDb,personal,dispatch,permissions);
  const integration=new IntegrationExecutionTransactions(database,encryption,{digest:integrationDigest,binding:integrationBindingDigest,sign:ticket=>signHost2Ticket(ticket,installationId,signing)},{reference:(command,refs)=>intents.executionReference(command,refs)});
  const commands=new IntegrationCommands(intents,integration,identities);
  return{permissions,intents,integration,commands};
}
