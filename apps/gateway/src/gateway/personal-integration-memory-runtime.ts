import {composeMemoryOwnerIntents} from './personal-memory-owner-runtime.js';
import type Database from 'better-sqlite3';
import {HostError} from '@anyvia/contracts/host';
import type {PersonalVault} from '../adapters/sqlite/personal-vault.js';
import type {PersonalDispatch} from '../adapters/sqlite/personal-dispatch.js';
import type {PersonalDataAccess} from '../adapters/sqlite/personal-data-access.js';
import type {PersonalIntegrationIdentities} from '../adapters/sqlite/personal-integration-identities.js';
import type {PersonalIntegrationIntents} from '../adapters/sqlite/personal-integration.js';
import type {IntegrationCommands} from '../modules/personal/application/integration-commands.js';
import type {OriginalMemoryRecoveryAuthority} from '../modules/personal/ports/integration-memory-source.js';
import type {OriginalMemoryPrivateAuthority} from '../modules/personal/ports/integration-memory-exchange.js';
import {PersonalIntegrationMemoryDirectory} from '../adapters/sqlite/personal-integration-memory-directory.js';
import {PersonalIntegrationMemoryAuthorityDirectory} from '../adapters/sqlite/personal-integration-memory-authority-directory.js';
import {PersonalIntegrationMemoryRegistry} from '../adapters/sqlite/personal-integration-memory-registry.js';
import {PersonalIntegrationMemorySources} from '../adapters/sqlite/personal-integration-memory-sources.js';
import {PersonalIntegrationMemorySigning} from '../adapters/sqlite/personal-integration-memory-signing.js';
import {PersonalIntegrationMemoryUses} from '../adapters/sqlite/personal-integration-memory-uses.js';
import {PersonalIntegrationMemoryPolicyQuery} from '../adapters/sqlite/personal-integration-memory-policy-query.js';
import {PersonalIntegrationMemorySourceAuthorizer} from '../adapters/sqlite/personal-integration-memory-source-authorizer.js';

interface MemoryRuntimeResources {
  personalDb:Database.Database;personal:PersonalVault;dispatch:PersonalDispatch;data:PersonalDataAccess;
  identities:PersonalIntegrationIdentities;intents:PersonalIntegrationIntents;commands:IntegrationCommands;
  recovery:OriginalMemoryRecoveryAuthority;
  lifecycle:{assertCurrent():void;run<T>(action:()=>Promise<T>):Promise<T>};
}
/** The ordinary Gateway uses its existing Personal DataAccess and action
 * service. Composing this graph registers metadata readers only; it creates
 * no receiver, Source key, data/action grant or Native effect. */
export function composePersonalIntegrationMemory(resources:MemoryRuntimeResources){
  const {personalDb,personal,dispatch,data,identities,intents,commands,recovery,lifecycle}=resources;
  if(!personal.usesDatabase(personalDb)||!dispatch.usesDatabase(personalDb)||!data.usesDatabase(personalDb))throw new HostError('TENANT_MISMATCH');
  const directory=new PersonalIntegrationMemoryDirectory(intents,commands),authorities=new PersonalIntegrationMemoryAuthorityDirectory(intents,commands);
  const registry=new PersonalIntegrationMemoryRegistry(personalDb,personal,dispatch,identities,directory,Date.now,authorities);
  const sources=new PersonalIntegrationMemorySources(personalDb,personal,data,dispatch,registry,identities),signing=new PersonalIntegrationMemorySigning(personalDb,personal,identities),uses=new PersonalIntegrationMemoryUses(personalDb,personal,data);
  const policies=new PersonalIntegrationMemoryPolicyQuery(registry,uses,identities,commands,authorities),source=new PersonalIntegrationMemorySourceAuthorizer(personalDb,personal,data,sources,signing,uses,policies,identities,recovery);
  const authority:OriginalMemoryPrivateAuthority={authorize:request=>lifecycle.run(async()=>{
    lifecycle.assertCurrent();const result=await source.authorize(request);lifecycle.assertCurrent();
    return{response:result.response,executionIdentity:result.executionIdentity,revalidate:async()=>{lifecycle.assertCurrent();await result.revalidate();lifecycle.assertCurrent();},assertCurrent:()=>{lifecycle.assertCurrent();result.assertCurrent();}};
  })};
  // Keep this fixed for the lifetime of the original DataAccess object. An
  // incoming Native request can never replace this trusted directory.
  data.attachIntegrationPrincipals(registry);
  const ownerIntents=composeMemoryOwnerIntents(personalDb,personal,identities,{registry,sources,signing},id=>intents.connectionMetadata(id));
  return{data,registry,sources,signing,uses,authority,ownerIntents};
}
