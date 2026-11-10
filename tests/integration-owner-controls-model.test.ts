import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import type {IntegrationCommand,IntegrationEntity,IntegrationPairingInvite} from '@anyvia/contracts/integration';
import type {PersonalIntegrationPairingStatus} from '@anyvia/contracts/personal-execution';
import {buildOwnerControl,initialExecutionControlFields} from '../apps/web/src/owner/personal-execution-controls-model.js';

const golden=JSON.parse(readFileSync(new URL('../protocol/fixtures/integration/golden.json',import.meta.url),'utf8'));
function fixture(){
 const invite=structuredClone(golden.pairing.invite)as IntegrationPairingInvite,{gatewayProof,hostProof:_host,...body}=invite;void _host;
 const start=(golden.requests as IntegrationCommand[]).find(c=>c.operation==='loop.create')as IntegrationCommand<'loop.create'>;
 const resume=(golden.requests as IntegrationCommand[]).find(c=>c.operation==='loop.resume')as IntegrationCommand<'loop.resume'>;
 const target={...body.workspaces[0]!,id:'workspace/原对象',agentId:'agent/原对象',modelId:'model/原对象'};
 body.workspaces=[target];body.receivers=[target.modelId];body.operations=['task.create','loop.create','loop.start','loop.stepOnce','loop.renewLease','loop.resume','plan.resume'];
 const now=golden.pairing.now,connection:PersonalIntegrationPairingStatus={kind:'pairing_status',setupId:'PUBLIC-control-model',operationId:'PUBLIC-original-pair',connectionId:invite.connectionId,hostId:invite.hostId,instanceId:invite.octodeskInstanceId,workspaceId:target.id,checkoutId:'PUBLIC-checkout',profileId:'PUBLIC-profile',revision:3,state:'active',phase:'active',grantExpiresAt:now+3600000,originalGrantState:'active',probeExpiresAt:null,executionAuthorized:false,contractVersion:null,inviteExpiresAt:null,recoveryOf:null,recovery:null,fileName:'PUBLIC.json',file:{proposal:{format:'anyvia.host.integration-pairing-proposal/1',body,gatewayProof}} as PersonalIntegrationPairingStatus['file']};
 const entity:IntegrationEntity={entityType:'loop',id:'loop/原对象',revision:'19',nativeIds:{taskId:null,sessionId:null,planId:null,loopId:'loop/原对象',runId:null,attemptId:null,iterationId:null,approvalId:null,scheduleId:null},updatedAt:now,goal:'PUBLIC goal',conditions:[],state:'paused',lease:{...structuredClone(start.payload.lease),rootId:'loop/原对象',leaseId:'lease/原对象',revision:'6',workspace:target},iterationCount:1,idleIterations:0,iterationRefs:[],checkpoint:structuredClone(resume.payload.checkpoint),usage:{costState:'estimated',tokens:null,estimatedCostMicros:null,observedCostMicros:null,billingFinal:false,evidenceDigest:null},verificationState:'not_checked',manuallyPaused:true,stopUnconfirmed:false};
 return{connection,entity,now,fields:{...initialExecutionControlFields,text:'PUBLIC bounded input',title:'PUBLIC goal',conditionTarget:'PUBLIC output',conditionExpected:'PUBLIC confirmation'}};
}
it('keeps actual opaque target identities and leaves creation root allocation to Original',()=>{
 const f=fixture(),input=buildOwnerControl(f.connection,'loop.create',null,f.fields,f.now,()=> 'PUBLIC-operation');
 expect(input.action).toBe('loop.create');const payload=input.draft.payload as IntegrationCommand<'loop.create'>['payload'];expect(payload.lease).not.toHaveProperty('rootId');expect(payload.lease).not.toHaveProperty('leaseId');expect(payload.lease.workspace).toMatchObject({id:'workspace/原对象',agentId:'agent/原对象',modelId:'model/原对象'});expect(payload.lease.recipients).toEqual(['model/原对象']);expect(payload.lease.memory.deletionEpoch).toBe('0');
 const task=buildOwnerControl(f.connection,'task.create',f.entity,f.fields,f.now,()=> 'PUBLIC-task');expect(task.draft).toMatchObject({objectId:null,expectedRevision:null});
 f.connection.file!.proposal.body.operations=['loop.create','loop.stepOnce'];expect(()=>buildOwnerControl(f.connection,'loop.create',null,f.fields,f.now)).toThrow('AUTH_REVOKED');
});
it('renews the independent actual lease revision and resumes only the exact recorded checkpoint and lease',()=>{
 const f=fixture(),renew=buildOwnerControl(f.connection,'loop.renewLease',f.entity,f.fields,f.now,()=> 'PUBLIC-renew'),lease=(renew.draft.payload as IntegrationCommand<'loop.renewLease'>['payload']).lease;
 expect(renew.draft).toMatchObject({objectId:f.entity.id,expectedRevision:'19'});expect(lease).toEqual({...f.entity.lease,revision:'7',issuedAt:f.now,expiresAt:Math.min(f.now+f.entity.lease.budget.maxDurationMs,f.connection.grantExpiresAt)});
 const resumed=buildOwnerControl(f.connection,'loop.resume',f.entity,{...f.fields,maxTokens:'999999'},f.now,()=> 'PUBLIC-resume');expect(resumed.draft.payload).toEqual({lease:f.entity.lease,checkpoint:f.entity.checkpoint,strongAuthRef:'pending-original-authentication'});
});
it('preserves the explicit hard cost requirement in a new task without treating the amount alone as a hard limit',()=>{
 const f=fixture(),soft=buildOwnerControl(f.connection,'task.create',null,f.fields,f.now,()=> 'PUBLIC-soft-task');
 expect((soft.draft.payload as IntegrationCommand<'task.create'>['payload']).budget).toMatchObject({hardCostCap:false,maxCostMicros:'1000'});
 const hard=buildOwnerControl(f.connection,'task.create',null,{...f.fields,hardCostCap:true},f.now,()=> 'PUBLIC-hard-task');
 expect((hard.draft.payload as IntegrationCommand<'task.create'>['payload']).budget).toEqual({...f.entity.lease.budget,maxIterations:1,maxIdleIterations:1,maxDurationMs:60000,maxTokens:'256',maxCostMicros:'1000',maxToolCalls:0,maxParallel:1,hardCostCap:true});
 expect(()=>buildOwnerControl(f.connection,'task.create',null,{...f.fields,hardCostCap:undefined as unknown as boolean},f.now)).toThrow('INVALID_REQUEST');
});
it('refuses plan resume without a Native lease projection instead of inventing it from object revision',()=>{
 const f=fixture(),plan:IntegrationEntity={entityType:'plan',id:'plan/原对象',revision:'99',nativeIds:{...f.entity.nativeIds,loopId:null,planId:'plan/原对象'},updatedAt:f.now,title:'PUBLIC plan',state:'paused',steps:[],budget:f.entity.lease.budget,lease:null,progress:{phase:'paused',completed:0,total:1,updatedAt:f.now,stale:false,summary:''},checkpoint:f.entity.checkpoint,stopUnconfirmed:false};
 expect(()=>buildOwnerControl(f.connection,'plan.resume',plan,f.fields,f.now)).toThrow('NATIVE_PLAN_LEASE_REQUIRED');
});

it('resumes a Plan with its exact Native wire lease, independently of object revision and edited form budgets',()=>{
 const f=fixture(),plan:IntegrationEntity={entityType:'plan',id:'plan/原对象',revision:'99',nativeIds:{...f.entity.nativeIds,loopId:null,planId:'plan/原对象'},updatedAt:f.now,title:'PUBLIC plan',state:'paused',steps:[],budget:f.entity.lease.budget,lease:{...structuredClone(f.entity.lease),rootId:'plan/原对象',revision:'3',operations:['plan.run']},progress:{phase:'paused',completed:0,total:1,updatedAt:f.now,stale:false,summary:''},checkpoint:f.entity.checkpoint,stopUnconfirmed:false};
 const resumed=buildOwnerControl(f.connection,'plan.resume',plan,{...f.fields,maxTokens:'999999'},f.now,()=> 'PUBLIC-plan-resume');
 expect(resumed.draft).toMatchObject({objectId:plan.id,expectedRevision:'99'});expect(resumed.draft.payload).toEqual({lease:plan.lease,checkpoint:plan.checkpoint,strongAuthRef:'pending-original-authentication'});
 expect((resumed.draft.payload as IntegrationCommand<'plan.resume'>['payload']).lease).not.toBe(plan.lease);
});
