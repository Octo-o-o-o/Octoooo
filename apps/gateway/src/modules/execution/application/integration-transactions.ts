import { HostError,identifier, type NativeTarget, type TaskSubmission } from '@anyvia/contracts/host';
import { decodeIntegrationCommand,INTEGRATION_CONTRACT_VERSION,type IntegrationCommand, type Host2ExecutionTicket } from '@anyvia/contracts/integration';
import {decodeIntegrationHistoryCommand,decodeIntegrationHistoryReceipt as decodeIntegrationReceipt,integrationHistoryReceiptDigest as integrationReceiptDigest,integrationHistoryMinimalReceipt as integrationMinimalReceipt,integrationVersionForSchema,type IntegrationHistoryCommand,type IntegrationHistoryReceipt as IntegrationReceipt} from '@anyvia/contracts/integration-history';
import type { ExecutionDatabase, TxScope, StoredEntity, ReadSet } from '../ports/database.js';
import type { PayloadEncryption } from '../ports/security.js';
import { ExecutionUnit, member } from '../domain/transaction.js';
import { nativeGrantIntersection, authorizedGrants, emptyResources,type GrantEntity } from '../domain/policy.js';
import type { IntegrationOperationHandle } from '@anyvia/connector-api';
import { integrationBudgetRequirements } from '../../shared/integration-budget.js';
import {integrationSettlement,integrationReadOperation} from '../../shared/integration-settlement.js';
import type { IntegrationExecutionRefs, IntegrationOffer,IntegrationPersonalAuthority,IntegrationPersonalReference } from '../ports/integration.js';
import {admitIntegrationTarget} from '../domain/integration-admission.js';
export type { IntegrationExecutionRefs, IntegrationOffer } from '../ports/integration.js';
export interface IntegrationTicketSigner { digest(value: unknown): string; binding(command: IntegrationCommand): string; sign(ticket: Host2ExecutionTicket): string }
const readOperations = integrationReadOperation;
/** The original Execution effects table remains the sole native handoff authority.
 * Personal dispatch is an original-authority reference, never a replicated permission. */
export class IntegrationExecutionTransactions {
  private hostSelection:{tenantId:string|null;hostId:string;effectId:string;operationId:string;assertCurrent():void}|null=null;
  get hostPollingRestricted():boolean{return this.hostSelection!==null;}
  constructor(readonly database: ExecutionDatabase, private readonly encryption: PayloadEncryption, private readonly signer: IntegrationTicketSigner,private readonly personalAuthority?:IntegrationPersonalAuthority) {}
  /** A private, irreversible restriction, never a transport-supplied grant. */
  restrictHostPolling(value:{tenantId:string|null;hostId:string;effectId:string;operationId:string;assertCurrent():void}):void{
    if(this.hostSelection||!/^integration:[a-f0-9]{64}$/.test(value.effectId)||typeof value.assertCurrent!=='function')throw new HostError('AUTH_REVOKED');
    identifier(value.hostId);identifier(value.operationId);this.hostSelection=Object.freeze({...value});
  }
  private selectedHostEffect(scope:TxScope,nodeId:string){
    const selected=this.hostSelection;if(!selected)return null;
    if(scope.tenant!==selected.tenantId||nodeId!==selected.hostId||!scope.service||scope.actor!==nodeId||selected.assertCurrent.constructor.name==='AsyncFunction')throw new HostError('AUTH_REVOKED');
    const result:unknown=selected.assertCurrent();if(result!==undefined){if(result instanceof Promise)void result.catch(()=>{});throw new HostError('AUTH_REVOKED');}
    return selected;
  }
  private id(command: IntegrationCommand): string { return 'integration:' + this.signer.digest([command.tenantId, command.actorId, command.connectionId, command.operationId]).slice(7); }
  private payloadScope(scope: TxScope, id: string) { return { tenant: scope.tenant, owner: scope.actor, vault: `private:${scope.actor}`, object: id, revision: '1' }; }
  private receiptOutboxId(effectId:string,revision:string){return'io:'+effectId+':integration:'+revision;}
  private personalReference(value:IntegrationPersonalReference,command:IntegrationCommand,dispatchId:string):IntegrationPersonalReference {
    const keys=['commandDigest','dispatchId','grantId','grantRevision','kind','scopeGrantId','scopeGrantRevision',...(command.workspaceId===null?['namespaceTarget']:[])].sort().join(',');
    if(!value||Object.keys(value).sort().join(',')!==keys||value.kind!=='original_personal_dispatch'||value.dispatchId!==dispatchId||dispatchId!==this.id(command)||value.grantId!==command.grantRef||value.commandDigest!==this.signer.digest(command)||!/^[1-9][0-9]{0,18}$/.test(value.grantRevision)||!/^[1-9][0-9]{0,18}$/.test(value.scopeGrantRevision))throw new HostError('AUTH_REVOKED');
    identifier(value.scopeGrantId);return structuredClone(value);
  }
  async enqueue(scope: TxScope, command: IntegrationCommand, refs: IntegrationExecutionRefs): Promise<{ effectId: string; duplicate: boolean }> {
    scope=structuredClone(scope);command=structuredClone(command);refs=structuredClone(refs);
    decodeIntegrationCommand(command);
    if (scope.tenant !== command.tenantId || scope.actor !== command.actorId || scope.device !== command.deviceId) throw new HostError('TENANT_MISMATCH');
    const effectId = this.id(command), taskId = effectId, payloadDigest = this.signer.digest(command), budget = integrationBudgetRequirements(command.payload);
    // An already accepted identity only queries its original effect. The
    // reference is read outside apply; no cross-database I/O enters that unit.
    if(this.personalAuthority&&await this.existing(scope,command))return{effectId,duplicate:true};
    const personal=this.personalAuthority?this.personalReference(this.personalAuthority.reference(structuredClone(command),structuredClone(refs)),command,refs.personalDispatchId):null;
    const reads: ReadSet[] = [{ name: 'tenant', table: 'tenants', where: { id: scope.tenant } }, { name: 'member', table: 'memberships', where: { id: scope.actor } }, { name: 'device', table: 'devices', where: { id: scope.device } }, { name: 'vault', table: 'vaults', where: { id: `private:${scope.actor}` } }, { name: 'effect', table: 'effects', where: { id: effectId } }, { name: 'node', table: 'nodes', where: { id: refs.nodeId } }, { name: 'instance', table: 'instances', where: { id: refs.instanceId } }, { name: 'checkout', table: 'checkouts', where: { id: refs.checkoutId } }, { name: 'space', table: 'spaces', where: { id: refs.spaceId } }, { name: 'profile', table: 'profiles', where: { id: refs.profileId } }, { name: 'grants', table: 'grants', where: { actor_id: scope.actor, space_id: refs.spaceId } }];
    reads.push({name:'budgetLayers',table:'budgets',where:{owner_id:scope.actor,root_id:null}});
    return this.database.transact<{ effectId: string; duplicate: boolean }>(scope, { reads, apply: (rows, time) => {
      const u = new ExecutionUnit(rows, scope, time); member(u, true);
      const old = rows.get('effect')![0];
      if (old) { if (old.integration_command_digest !== payloadDigest) throw new HostError('IDEMPOTENCY_CONFLICT'); return { result: { effectId, duplicate: true }, writes: [] }; }
      const node = u.one('node'), instance = u.one('instance'), checkout = u.one('checkout'), space = u.one('space'), profile = u.one('profile');
      if (u.one('vault').locked !== false || node.revoked_at !== null || node.draining === true || node.id !== command.hostId || instance.id !== command.octodeskInstanceId || instance.node_id !== node.id || checkout.node_id !== node.id || checkout.space_id !== space.id || profile.space_id !== space.id || !(space.members as string[]).includes(scope.actor) || !(profile.members as string[]).includes(scope.actor) || command.deadline <= time || command.deadline > time + 7200000) throw new HostError('AUTH_REVOKED');
      const registered=admitIntegrationTarget(command,u.one('tenant'),node,instance,checkout,time);
      if(command.workspaceId===null&&(!personal||this.signer.digest(personal.namespaceTarget)!==this.signer.digest(registered.binding.namespaceTarget)))throw new HostError('TARGET_CHANGED');
      if(!(profile.providers as string[]).includes('octodesk')||!(profile.node_pool as string[]).includes(node.id)||!(profile.trust_profiles as string[]).includes(String(node.trust_profile)))throw new HostError('AUTH_REVOKED');
      if(budget.hardCostCap && registered.manifest.capabilities.hardBudget!=='enforced')throw new HostError('BUDGET_UNENFORCEABLE');
      const target: NativeTarget = { target_kind: 'native', authority_id: String(u.one('tenant').authority_id), authority_epoch: command.authorityEpoch, authorization_scope: '', authorization_revision: '1', node_id: node.id, node_generation: String(node.generation), instance_id: instance.id, connector_revision: String(instance.connector_revision), checkout_id: checkout.id, checkout_generation: String(checkout.generation), resource_fence: String(node.resource_fence), native_session_id: null, native_request_id: null };
      let grants:GrantEntity[]=[],layers:StoredEntity[]=[];
      if(personal){
        // Original Personal scope already binds this exact actor/device,
        // host/instance/workspace and native approval. No grant is copied into
        // Execution and no zero installation budget is widened. Actual quota
        // reservation occurs once in original Dispatch at final admission.
        target.authorization_scope='personal:'+personal.scopeGrantId;target.authorization_revision=personal.scopeGrantRevision;
      }else{
        const candidates = authorizedGrants(u, readOperations.test(command.operation) ? 'source.observe' : 'agent.invoke', space.id, target);
        target.authorization_scope = candidates[0]!.scope;
        grants = readOperations.test(command.operation) ? candidates.slice(0, 1) : nativeGrantIntersection(u, space.id, target, String(instance.account_owner));
        if (!grants.length || grants.length > 4) throw new HostError('AUTH_REVOKED'); target.authorization_scope = grants[0]!.scope;
        layers=u.list('budgetLayers').filter(b=>b.scope_kind!=='space'||b.space_id===space.id);
        if(!layers.some(b=>b.scope_kind==='tenant')||!layers.some(b=>b.scope_kind==='space'&&b.space_id===space.id)||!layers.some(b=>b.scope_kind===undefined))throw new HostError('QUOTA_EXHAUSTED');
      }
      if ([...grants,...layers].some(g => g.scope!==undefined&&g.scope !== target.authorization_scope || BigInt(String(g.calls_reserved)) + BigInt(String(g.calls_settled)) >= BigInt(String(g.max_calls)) || BigInt(String(g.cost_reserved_micros))+BigInt(String(g.cost_settled_micros))+budget.maximumCost>BigInt(String(g.max_cost_micros)))) throw new HostError('QUOTA_EXHAUSTED');
      for (const grant of grants) u.update('grants', grant, { calls_reserved: String(BigInt(grant.calls_reserved) + 1n), cost_reserved_micros:String(BigInt(String(grant.cost_reserved_micros))+budget.maximumCost), authorization_revision: String(grant.authorization_revision ?? grant.revision) });
      for(const layer of layers)u.update('budgets',layer,{calls_reserved:String(BigInt(String(layer.calls_reserved))+1n),cost_reserved_micros:String(BigInt(String(layer.cost_reserved_micros))+budget.maximumCost)});
      const taskInput: TaskSubmission = { client_request_id: effectId, space_id: space.id, text: `OctoDesk ${command.operation}`, profile_id: profile.id, target: { mode: 'fixed', node_id: node.id, instance_id: instance.id, checkout_id: checkout.id }, resources: emptyResources(), deadline: command.deadline, max_cost_micros: String(budget.maximumCost), hard_cost_cap: budget.hardCostCap, source_refs: [], recipients: [scope.actor], trust_domains: [], root_id: null, predecessor_ids: [], session_id: null };
      const make = (id: string, data: Record<string, unknown>): StoredEntity => ({ id, revision: '1', ...data });
      u.insert('tasks', make(taskId, { actor_id: scope.actor, device_id: scope.device, device_generation: u.one('device').credential_generation, space_id: space.id, client_request_id: effectId, root_id: null, session_root_id: taskId, state: 'integration_pending', input: taskInput, node_id: node.id, instance_id: instance.id, checkout_id: checkout.id, native_session_id: null, reason: '', execution: 'queued', billing: 'pending_reconciliation', estimated_cost_micros: null, artifact_refs: [], approval_ids: [], context_trace_complete: false, required_effect_ids: [effectId], deadline: command.deadline, integration: true }));
      u.insert('personal_dispatches', make(refs.personalDispatchId, { task_id: taskId, actor_id: scope.actor, state: 'pending', vault_id: `private:${scope.actor}`, original_personal_dispatch_id: refs.personalDispatchId, payload: this.encryption.seal(this.payloadScope(scope, refs.personalDispatchId), command), integration_payload_digest: command.payloadDigest }));
      u.insert('effects', make(effectId, { agent_message_id: null, personal_dispatch_id: refs.personalDispatchId, action_id: null, operation: `integration:${command.operation}`, suboperation_index: '0', target_kind: 'native', scope: target.authorization_scope, node_id: node.id, instance_id: instance.id, checkout_id: checkout.id, allocation_id: null, binding_digest: this.signer.binding(command), state: 'integration_pending', ticket: { protocol: 'anyvia.host/2', target, task_id: taskId, authorization_refs: grants.map(g => ({ id: g.id, scope: g.scope, revision: String(g.authorization_revision ?? g.revision) })) }, integration_command_digest: payloadDigest, integration_operation_id: command.operationId, integration_grant_refs: grants.map(g => ({ id: g.id, revision: String(g.authorization_revision ?? g.revision) })), actor_id: scope.actor, device_id: scope.device, device_generation: u.one('device').credential_generation, deadline: command.deadline }));
      if(personal)Object.assign(u.writes.find(w=>w.table==='effects')!.value,{integration_personal_reference:personal});
      if(command.workspaceId===null)Object.assign(u.writes.find(w=>w.table==='effects')!.value,{integration_namespace_target:structuredClone(registered.binding.namespaceTarget)});
      Object.assign(u.writes.find(w => w.table === 'effects')!.value, { integration_contract_version:command.contractVersion,integration_profile_id:profile.id,integration_connection_id: command.connectionId, integration_schema_digest: command.schemaDigest, integration_cost_reservation:String(budget.maximumCost),integration_budget_ids:layers.map(b=>b.id), integration_handle: Object.fromEntries(['contractVersion','schemaDigest','connectionId','connectionEpoch','tenantId','actorId','deviceId','hostId','octodeskInstanceId','workspaceId','operationId','operation','payloadDigest','authorityEpoch'].map(k => [k, command[k as keyof IntegrationCommand]])) });
      for (const [slot, grant] of grants.entries()) u.insert('effect_authorizations', make(`${effectId}:${slot}`, { effect_id: effectId, grant_id: grant.id, scope: grant.scope, slot }));
      u.insert('audit', make(effectId + ':intent', { actor_id: scope.actor, operation: 'integration.intent', object_id: effectId, at: time }));
      return { result: { effectId, duplicate: false }, writes: u.writes };
    } });
  }
  async offer(scope: TxScope, nodeId: string): Promise<IntegrationOffer[]> {
    if (!scope.service || scope.actor !== nodeId) throw new HostError('AUTH_REVOKED');
    const selected=this.selectedHostEffect(scope,nodeId);
    return this.database.transact(scope, { reads: [{name:'tenant',table:'tenants',where:{id:scope.tenant}},{ name: 'node', table: 'nodes', where: { id: nodeId } }, { name: 'effects', table: 'effects', where: { node_id: nodeId, state: 'integration_pending', ...(selected?{id:selected.effectId}:{}) }, limit: 1, truncate: true }, { name: 'origins', table: 'personal_dispatches', idsFrom: { read: 'effects', field: 'personal_dispatch_id' } }, { name: 'members', table: 'memberships', idsFrom: { read: 'effects', field: 'actor_id' } }, { name: 'devices', table: 'devices', idsFrom: { read: 'effects', field: 'device_id' } }, { name: 'vaults', table: 'vaults', idsFrom: { read: 'effects', field: 'actor_id', prefix: 'private:' } }, { name: 'grants', table: 'grants', idsFrom: { read: 'effects', field: 'integration_grant_refs.id' } },{name:'instances',table:'instances',idsFrom:{read:'effects',field:'instance_id'}},{name:'checkouts',table:'checkouts',idsFrom:{read:'effects',field:'checkout_id'}},{name:'profiles',table:'profiles',idsFrom:{read:'effects',field:'integration_profile_id'}},{name:'spaces',table:'spaces',idsFrom:{read:'checkouts',field:'space_id'}}], apply: (rows, time) => {
      const u = new ExecutionUnit(rows, scope, time), node = u.one('node');
      if (node.revoked_at !== null || node.draining === true) throw new HostError('AUTH_REVOKED');
      const transport=node.integration_transport as {protocol?:string;connectionEpoch?:string;bootId?:string}|undefined;if(transport?.protocol!=='anyvia.host/2'||transport.connectionEpoch!==node.connection_epoch||transport.bootId!==node.boot_id)throw new HostError('PROTOCOL_INCOMPATIBLE');
      const offers: IntegrationOffer[] = [];
      for (const effect of rows.get('effects')!) {
        const origin = u.one('origins', String(effect.personal_dispatch_id)), member = u.one('members', String(effect.actor_id)), device = u.one('devices', String(effect.device_id)), vault = u.one('vaults', `private:${effect.actor_id}`);
        const actorScope = { ...scope, actor: String(effect.actor_id), device: String(effect.device_id) };
        const stored=decodeIntegrationHistoryCommand(this.encryption.open(this.payloadScope(actorScope,origin.id),String(origin.payload)));
        if(stored.contractVersion!==INTEGRATION_CONTRACT_VERSION){
          u.update('effects',effect,{state:'integration_unknown',reason:'previous_contract_drain_only',integration_contract_version:stored.contractVersion,integration_handle:{...effect.integration_handle as IntegrationOperationHandle,contractVersion:stored.contractVersion,schemaDigest:stored.schemaDigest}});continue;
        }
        const command=decodeIntegrationCommand(stored);
        if(selected&&(command.operationId!==selected.operationId||command.operation!=='task.create'||this.id(command)!==selected.effectId))throw new HostError('TARGET_CHANGED');
        if(effect.integration_personal_reference){
          try{if(!this.personalAuthority)throw new HostError('AUTH_REVOKED');this.personalReference(effect.integration_personal_reference as IntegrationPersonalReference,command,origin.id);}
          catch(error){if(!(error instanceof HostError))throw error;u.update('effects',effect,{state:'integration_unknown',reason:'original_personal_reference_unavailable'});continue;}
        }
        const refs = effect.integration_grant_refs as Array<{ id: string; revision: string }>;
        if(!Array.isArray(refs)||(effect.integration_personal_reference?refs.length!==0:refs.length<1||refs.length>4)){
          u.update('effects',effect,{state:'integration_unknown',reason:'final_scope_changed'});continue;
        }
        if (member.status !== 'active' || device.revoked_at !== null || device.credential_generation !== effect.device_generation || vault.locked !== false || command.deadline <= time || refs.some(r => !rows.get('grants')!.some(g => g.id === r.id && (g.authorization_revision ?? g.revision) === r.revision && g.active === true && Number(g.expires_at) > time))) {
          u.update('effects', effect, { state: 'integration_unknown', reason: 'final_scope_changed' }); continue;
        }
        try{
          const instance=u.one('instances',String(effect.instance_id)),checkout=u.one('checkouts',String(effect.checkout_id)),profile=u.one('profiles',String(effect.integration_profile_id)),space=u.one('spaces',String(checkout.space_id));
          const target=(effect.ticket as {target:{node_generation:string;checkout_generation:string;connector_revision:string;resource_fence:string}}).target;
          const registered=admitIntegrationTarget(command,u.one('tenant'),node,instance,checkout,time);
          if(command.workspaceId===null&&this.signer.digest(effect.integration_namespace_target)!==this.signer.digest(registered.binding.namespaceTarget))throw new HostError('TARGET_CHANGED');
          if(target.node_generation!==node.generation||target.checkout_generation!==checkout.generation||target.connector_revision!==instance.connector_revision||target.resource_fence!==node.resource_fence||profile.space_id!==space.id||!(space.members as string[]).includes(command.actorId)||!(profile.members as string[]).includes(command.actorId)||!(profile.providers as string[]).includes('octodesk')||!(profile.node_pool as string[]).includes(node.id)||!(profile.trust_profiles as string[]).includes(String(node.trust_profile))||integrationBudgetRequirements(command.payload).hardCostCap&&registered.manifest.capabilities.hardBudget!=='enforced')throw new HostError('TARGET_CHANGED');
        }catch(error){if(!(error instanceof HostError))throw error;u.update('effects',effect,{state:'integration_unknown',reason:'final_target_changed'});continue;}
        const ticket: Host2ExecutionTicket = { format: 'anyvia.host.ticket/2', effectId: effect.id, origin: { kind: 'personal_dispatch', id: origin.id }, tenantId: command.tenantId, actorId: command.actorId, deviceId: command.deviceId, hostId: command.hostId, connectionId: command.connectionId, connectionEpoch: command.connectionEpoch, octodeskInstanceId: command.octodeskInstanceId, workspaceId: command.workspaceId, operationId: command.operationId, grantRef: command.grantRef, authorityEpoch: command.authorityEpoch, commandDigest: this.signer.digest(command), bindingDigest: this.signer.binding(command), issuedAt: time, expiresAt: Math.min(time + 10000, command.deadline) };
        if(command.workspaceId===null)ticket.namespaceTarget=structuredClone(effect.integration_namespace_target) as NonNullable<Host2ExecutionTicket['namespaceTarget']>;
        const signedTicket = this.signer.sign(ticket);
        u.update('effects', effect, { state: 'integration_offered', integration_signed_ticket: signedTicket });
        offers.push({ effectId: effect.id, dispatchId: origin.id, command, signedTicket });
      }
      return { result: offers, writes: u.writes };
    } });
  }
  async receipt(scope: TxScope, nodeId: string, effectId: string, receipt: IntegrationReceipt): Promise<void> {
    decodeIntegrationReceipt(receipt);
    if(receipt.contractVersion!==INTEGRATION_CONTRACT_VERSION)receipt=integrationMinimalReceipt(receipt);
    if (!scope.service || scope.actor !== nodeId) throw new HostError('AUTH_REVOKED');
    const selected=this.selectedHostEffect(scope,nodeId);if(selected&&(effectId!==selected.effectId||receipt.operationId!==selected.operationId||receipt.operation!=='task.create'))throw new HostError('AUTH_REVOKED');
    return this.database.transact(scope, { reads: [{ name: 'effect', table: 'effects', where: { id: effectId } }, { name: 'origin', table: 'personal_dispatches', idsFrom: { read: 'effect', field: 'personal_dispatch_id' } }, { name: 'task', table: 'tasks', idsFrom: { read: 'origin', field: 'task_id' } }, { name: 'receipt', table: 'receipts', where: { id: effectId + ':integration:' + receipt.revision } }, { name: 'grants', table: 'grants', idsFrom: { read: 'effect', field: 'integration_grant_refs.id' } },{name:'budgetLayers',table:'budgets',idsFrom:{read:'effect',field:'integration_budget_ids'}}], apply: (rows, time) => {
      const u = new ExecutionUnit(rows, scope, time), effect = u.one('effect'), origin = u.one('origin'), task = u.one('task');
      if(receipt.contractVersion!==(effect.integration_contract_version??integrationVersionForSchema(String(effect.integration_schema_digest))))throw new HostError('RECEIPT_CONFLICT');
      if(!['integration_offered','integration_received','integration_unknown','integration_final'].includes(String(effect.state)))throw new HostError('RECEIPT_CONFLICT');
      if (effect.node_id !== nodeId || origin.actor_id !== receipt.actorId || receipt.tenantId !== scope.tenant || origin.integration_payload_digest !== receipt.payloadDigest || receipt.operationId !== effect.integration_operation_id || receipt.connectionId !== effect.integration_connection_id || receipt.schemaDigest !== effect.integration_schema_digest || effect.operation !== `integration:${receipt.operation}`) throw new HostError('RECEIPT_CONFLICT');
      const handle=effect.integration_handle as IntegrationOperationHandle|undefined;
      if(!handle||(['connectionId','connectionEpoch','tenantId','actorId','operationId','operation','payloadDigest'] as const).some(key=>receipt[key]!==handle[key]))throw new HostError('RECEIPT_CONFLICT');
      const digest = integrationReceiptDigest(receipt),minimal=integrationMinimalReceipt(receipt),old = rows.get('receipt')![0];
      if (old) { if (old.source_digest !== digest) throw new HostError('RECEIPT_CONFLICT'); return { result: undefined, writes: [] }; }
      const actorScope = { ...scope, actor: receipt.actorId };
      const prior = effect.integration_minimal_receipt?decodeIntegrationReceipt(effect.integration_minimal_receipt):typeof effect.integration_receipt === 'string' ? this.encryption.open(this.payloadScope(actorScope, effectId + ':receipt'), effect.integration_receipt) as IntegrationReceipt : undefined;
      if (prior && BigInt(prior.revision) >= BigInt(receipt.revision)) throw new HostError('RECEIPT_CONFLICT');
      if(prior?.deliveryState==='accepted'&&receipt.deliveryState!=='accepted')throw new HostError('RECEIPT_CONFLICT');
      if(prior?.deliveryState==='rejected'&&receipt.deliveryState!=='rejected')throw new HostError('RECEIPT_CONFLICT');
      if(prior?.operationUsage.billingFinal&&(!receipt.operationUsage.billingFinal||prior.operationUsage.observedCostMicros!==receipt.operationUsage.observedCostMicros))throw new HostError('RECEIPT_CONFLICT');
      if(prior)for(const key of Object.keys(prior.nativeIds) as Array<keyof IntegrationReceipt['nativeIds']>)if(prior.nativeIds[key]!==null&&prior.nativeIds[key]!==receipt.nativeIds[key])throw new HostError('RECEIPT_CONFLICT');
      if (prior && ['succeeded', 'failed', 'cancelled'].includes(prior.executionState ?? '') && prior.executionState !== receipt.executionState) throw new HostError('RECEIPT_CONFLICT');
      let sealed:string|null=null;
      try{sealed=this.encryption.seal(this.payloadScope(actorScope,effectId+':receipt'),receipt);}catch(error){if(!(error instanceof HostError)||error.code!=='AUTH_REVOKED')throw error;}
      // Immutable history retains only the original operation's minimal proof.
      // Mutable encrypted projection bodies can be erased on Memory withdrawal.
      u.insert('receipts', { id: effectId + ':integration:' + receipt.revision, revision: '1', effect_id: effectId, event_id: effectId + ':' + receipt.revision, phase: 'integration', outcome: receipt.deliveryState, source_digest: digest, receipt: minimal,format:'anyvia.integration.minimal-receipt/1' });
      const outboxId=this.receiptOutboxId(effectId,receipt.revision);
      u.insert('integration_receipt_outbox',{id:outboxId,revision:'1',effect_id:effectId,native_receipt_id:effectId+':integration:'+receipt.revision,node_id:nodeId,state:'pending',format:'anyvia.integration.personal-receipt-outbox/1'});
      const settle = effect.integration_calls_settled !== true && receipt.deliveryState !== 'unknown';
      const terminal=['succeeded','failed','cancelled'].includes(receipt.executionState??'');
      const settlement=integrationSettlement(receipt),actualCost=settlement?BigInt(settlement.actualCostMicros):null;
      const costSettles=effect.integration_cost_settled!==true&&actualCost!==null,reserved=BigInt(String(effect.integration_cost_reservation??'0'));
      if(effect.integration_cost_settled===true&&actualCost!==null&&String(effect.integration_final_cost)!==String(actualCost))throw new HostError('RECEIPT_CONFLICT');
      for(const [table,values]of [['grants',u.list('grants')],['budgets',u.list('budgetLayers')]]as const)for(const value of values){
        if(settle&&BigInt(String(value.calls_reserved))<1n||costSettles&&BigInt(String(value.cost_reserved_micros))<reserved)throw new HostError('RECEIPT_CONFLICT');
        if(settle||costSettles)u.update(table,value,{...(settle?{calls_reserved:String(BigInt(String(value.calls_reserved))-1n),calls_settled:String(BigInt(String(value.calls_settled))+(receipt.deliveryState==='accepted'?1n:0n))}:{}),...(costSettles?{cost_reserved_micros:String(BigInt(String(value.cost_reserved_micros))-reserved),cost_settled_micros:String(BigInt(String(value.cost_settled_micros))+actualCost!)}:{})});
      }
      const final=(terminal||receipt.deliveryState==='rejected'||readOperations.test(receipt.operation)&&receipt.resultDigest!==null)&&(effect.integration_cost_settled===true||costSettles),costKnown=effect.integration_cost_settled===true||costSettles,finalCost=costSettles?String(actualCost):costKnown?String(effect.integration_final_cost):null;
      u.update('effects', effect, { state: final?'integration_final':receipt.deliveryState === 'unknown' ? 'integration_unknown' : 'integration_received', integration_receipt: sealed,integration_minimal_receipt:minimal, integration_calls_settled: effect.integration_calls_settled === true || settle,integration_cost_settled:costKnown,...(costSettles?{integration_final_cost:finalCost}:{}) });
      // The legacy scheduler must never pick up this native task as a fresh Host1 dispatch.
      u.update('tasks', task, { state: `integration_${receipt.deliveryState}`, execution: receipt.executionState ?? receipt.deliveryState, native_session_id: receipt.nativeIds.sessionId, integration_native_ids: receipt.nativeIds, reason: minimal.reason,billing:costKnown?'observed':'pending_reconciliation',observed_cost_micros:finalCost });
      u.update('personal_dispatches', origin, { state: receipt.deliveryState === 'rejected' ? 'rejected' : 'admitted' });
      u.insert('audit', { id: effectId + ':receipt:' + receipt.revision, revision: '1', actor_id: receipt.actorId, operation: 'integration.receipt', object_id: effectId, at: time });
      return { result: undefined, writes: u.writes };
    } });
  }
  async personalReceipts(scope:TxScope,nodeId:string):Promise<Array<{effectId:string;dispatchId:string;receipt:IntegrationReceipt}>>{
    if(!scope.service||scope.actor!==nodeId)throw new HostError('AUTH_REVOKED');
    const selected=this.selectedHostEffect(scope,nodeId);
    return this.database.transact(scope,{readOnly:true,reads:[{name:'outbox',table:'integration_receipt_outbox',where:{node_id:nodeId,state:'pending',...(selected?{effect_id:selected.effectId}:{})},limit:64,truncate:true},{name:'effects',table:'effects',idsFrom:{read:'outbox',field:'effect_id'}},{name:'receipts',table:'receipts',idsFrom:{read:'outbox',field:'native_receipt_id'}}],apply:rows=>({result:rows.get('outbox')!.map(row=>{const effect=rows.get('effects')!.find(e=>e.id===row.effect_id),native=rows.get('receipts')!.find(r=>r.id===row.native_receipt_id);if(!effect||!native||effect.node_id!==nodeId||native.effect_id!==effect.id||row.format!=='anyvia.integration.personal-receipt-outbox/1')throw new HostError('RECEIPT_CONFLICT');const receipt=native.format==='anyvia.integration.minimal-receipt/1'?decodeIntegrationReceipt(native.receipt):decodeIntegrationReceipt(this.encryption.open(this.payloadScope({...scope,actor:String(effect.actor_id)},effect.id+':receipt'),String(native.receipt)));if(native.source_digest!==integrationReceiptDigest(receipt)||row.id!==this.receiptOutboxId(effect.id,receipt.revision))throw new HostError('RECEIPT_CONFLICT');return{effectId:effect.id,dispatchId:String(effect.personal_dispatch_id),receipt:receipt.contractVersion===INTEGRATION_CONTRACT_VERSION?receipt:integrationMinimalReceipt(receipt)};}),writes:[]})});
  }
  async confirmPersonalReceipt(scope:TxScope,nodeId:string,effectId:string,revision:string):Promise<void>{
    if(!scope.service||scope.actor!==nodeId)throw new HostError('AUTH_REVOKED');
    const selected=this.selectedHostEffect(scope,nodeId);if(selected&&effectId!==selected.effectId)throw new HostError('AUTH_REVOKED');
    return this.database.transact(scope,{reads:[{name:'effect',table:'effects',where:{id:effectId}},{name:'outbox',table:'integration_receipt_outbox',where:{id:this.receiptOutboxId(effectId,revision)}}],apply:(rows,time)=>{const u=new ExecutionUnit(rows,scope,time),effect=u.one('effect'),outbox=u.one('outbox');if(effect.node_id!==nodeId||outbox.effect_id!==effectId||outbox.node_id!==nodeId||outbox.format!=='anyvia.integration.personal-receipt-outbox/1')throw new HostError('AUTH_REVOKED');if(outbox.state==='pending')u.update('integration_receipt_outbox',outbox,{state:'confirmed'});return{result:undefined,writes:u.writes};}});
  }
  async queries(scope: TxScope, nodeId: string): Promise<Array<{ effectId: string; handle: IntegrationOperationHandle }>> {
    if (!scope.service || scope.actor !== nodeId) throw new HostError('AUTH_REVOKED');
    const id='integration-query:'+nodeId,states=['integration_offered','integration_unknown','integration_received'];
    const selected=this.selectedHostEffect(scope,nodeId);
    if(selected)return this.database.transact(scope,{readOnly:true,reads:[{name:'effect',table:'effects',where:{id:selected.effectId,node_id:nodeId}}],apply:rows=>{
      const effect=rows.get('effect')![0];if(!effect||!states.includes(String(effect.state)))return{result:[],writes:[]};
      const handle=effect.integration_handle as IntegrationOperationHandle|undefined,schemaDigest=String(effect.integration_schema_digest),contractVersion=effect.integration_contract_version??integrationVersionForSchema(schemaDigest);
      if(!handle||handle.operationId!==selected.operationId||handle.operation!=='task.create'||effect.integration_operation_id!==selected.operationId)throw new HostError('TARGET_CHANGED');
      if(typeof contractVersion!=='string'||integrationVersionForSchema(schemaDigest)!==contractVersion)throw new HostError('PROTOCOL_INCOMPATIBLE');
      return{result:[{effectId:effect.id,handle:{...handle,contractVersion,schemaDigest}}],writes:[]};
    }});
    // This is a fair, bounded scan position, not an acknowledgement. A crash
    // after advancing it leaves every original effect eligible on the next
    // wrap. No unknown, quota reservation or receipt is removed here.
    for(let attempt=0;attempt<8;attempt++){
      const cursor=await this.database.transact(scope,{readOnly:true,reads:[{name:'cursor',table:'integration_query_cursors',where:{id}}],apply:rows=>({result:rows.get('cursor')![0]??null,writes:[]})});
      if(cursor&&(cursor.format!=='anyvia.integration.query-cursor/1'||cursor.node_id!==nodeId||typeof cursor.last_effect_id!=='string'))throw new HostError('RESTORE_QUARANTINED');
      const after=cursor?String(cursor.last_effect_id):'';if(after)identifier(after);
      const reads:ReadSet[]=[{name:'cursor',table:'integration_query_cursors',where:{id}},...states.map(state=>({name:state,table:'effects' as const,where:{node_id:nodeId,state},...(after?{after:{id:after}}:{}),limit:128,truncate:true}))];
      if(after){for(const state of states)reads.push({name:'wrap:'+state,table:'effects',where:{node_id:nodeId,state},before:{id:after},limit:128,truncate:true});reads.push({name:'cursorEffect',table:'effects',where:{id:after,node_id:nodeId}});}
      const result=await this.database.transact(scope,{reads,apply:(rows,time)=>{
        const current=rows.get('cursor')![0];if((current?.revision??null)!==(cursor?.revision??null))return{result:null,writes:[]};
        const order=(a:StoredEntity,b:StoredEntity)=>a.id<b.id?-1:a.id>b.id?1:0;
        const ahead=states.flatMap(state=>rows.get(state)!).sort(order),wrap=after?[...states.flatMap(state=>rows.get('wrap:'+state)!),...rows.get('cursorEffect')!.filter(e=>states.includes(String(e.state)))].sort(order):[];
        const selected=[...ahead,...wrap].slice(0,128);
        const batch=selected.map(e=>{
          if(!e.integration_handle)throw new HostError('RESTORE_QUARANTINED');
          const schemaDigest=String(e.integration_schema_digest),contractVersion=e.integration_contract_version??integrationVersionForSchema(schemaDigest);
          if(typeof contractVersion!=='string'||integrationVersionForSchema(schemaDigest)!==contractVersion)throw new HostError('PROTOCOL_INCOMPATIBLE');
          return{effectId:e.id,handle:{...e.integration_handle as IntegrationOperationHandle,contractVersion,schemaDigest}};
        });
        const u=new ExecutionUnit(rows,scope,time),last=selected.at(-1)?.id??'';
        if(current){if(current.last_effect_id!==last)u.update('integration_query_cursors',current,{last_effect_id:last});}
        else u.insert('integration_query_cursors',{id,revision:'1',format:'anyvia.integration.query-cursor/1',node_id:nodeId,last_effect_id:last});
        return{result:batch,writes:u.writes};
      }});
      if(result!==null)return result;
    }
    throw new HostError('CAPACITY_EXHAUSTED');
  }
  async inspect(scope: TxScope, operationId: string, connectionId: string): Promise<IntegrationReceipt | null> {
    return(await this.readExisting(scope,operationId,connectionId))?.receipt??null;
  }
  /** A missing row after any attempted cross-store call is unknown. This read
   * never grants admission or reconstructs an effect from an older backup. */
  existing(scope:TxScope,command:IntegrationHistoryCommand):Promise<{effectId:string;receipt:IntegrationReceipt|null}|null>{
    decodeIntegrationHistoryCommand(command);
    if(scope.tenant!==command.tenantId||scope.actor!==command.actorId||scope.device!==command.deviceId)throw new HostError('TENANT_MISMATCH');
    return this.readExisting(scope,command.operationId,command.connectionId,command);
  }
  private async readExisting(scope:TxScope,operationId:string,connectionId:string,expected?:IntegrationHistoryCommand):Promise<{effectId:string;receipt:IntegrationReceipt|null}|null>{
    const effectId = 'integration:' + this.signer.digest([scope.tenant, scope.actor, connectionId, operationId]).slice(7);
    return this.database.transact(scope, { readOnly: true, reads: [{ name: 'tenant', table: 'tenants', where: { id: scope.tenant } }, { name: 'member', table: 'memberships', where: { id: scope.actor } }, ...(scope.device ? [{ name: 'device', table: 'devices' as const, where: { id: scope.device } }] : []), { name: 'vault', table: 'vaults', where: { id: `private:${scope.actor}` } }, { name: 'effect', table: 'effects', where: { id: effectId } }], apply: (rows, time) => {
      const u = new ExecutionUnit(rows, scope, time); member(u); if (u.one('vault').locked !== false) throw new HostError('AUTH_REVOKED');
      const effect=rows.get('effect')![0],value = effect?.integration_receipt;
      if(!effect)return{result:null,writes:[]};
      if(expected&&(effect.actor_id!==expected.actorId||effect.integration_command_digest!==this.signer.digest(expected)||effect.integration_schema_digest!==expected.schemaDigest||(effect.integration_contract_version??integrationVersionForSchema(String(effect.integration_schema_digest)))!==expected.contractVersion))throw new HostError('RECEIPT_CONFLICT');
      const receipt=typeof value==='string'?decodeIntegrationReceipt(this.encryption.open(this.payloadScope(scope,effectId+':receipt'),value)):effect?.integration_minimal_receipt?decodeIntegrationReceipt(effect.integration_minimal_receipt):null;
      return { result:{effectId,receipt:receipt&&receipt.contractVersion!==INTEGRATION_CONTRACT_VERSION?integrationMinimalReceipt(receipt):receipt}, writes: [] };
    } });
  }
}
