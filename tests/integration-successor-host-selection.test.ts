import {randomUUID} from 'node:crypto';
import {expect,it} from 'vitest';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import {successorFixture} from './integration-bounded-successor-fixture.js';

for(const oldState of ['integration_unknown','integration_pending'])it(`selects the successor before any Gateway readset scan and preserves ${oldState}`,async()=>{
  const f=await successorFixture();try{
    const active=await f.renew(),actor=await f.identities.delegatedActor(active.grantId!,'PUBLIC-scoped-host'),draft=f.newDraft();
    await f.application.commands.submit(actor,draft);
    const b=f.spec.boundedTestAuthorization.bindings,effectId='integration:'+integrationDigest([b.tenantId,b.actorId,b.connectionId,draft.operationId]).slice(7);
    const scope={tenant:actor.scope.tenant,actor:b.hostId,device:null,service:true,observedAt:f.now(),requestId:randomUUID()};
    // The base fixture retains Original unknown, but has no old Execution
    // row. Add the retained effect and its FK-linked task/origin explicitly.
    const payload=f.encryption.seal({tenant:actor.scope.tenant,owner:actor.scope.actor,vault:'private:'+actor.scope.actor,object:f.old.key,revision:'1'},f.oldOffer.command);
    await f.ex.database.transact(actor.scope,{reads:[{name:'new',table:'effects',where:{id:effectId}},{name:'task',table:'tasks',where:{id:effectId}},{name:'origin',table:'personal_dispatches',where:{id:effectId}}],apply:rows=>{
      const latest=rows.get('new')![0]!,task=rows.get('task')![0]!,origin=rows.get('origin')![0]!;return{result:null,writes:[
        {table:'personal_dispatches',expectedRevision:null,value:{...origin,id:f.old.key,revision:'1',task_id:f.old.key,payload,integration_payload_digest:integrationDigest(f.oldOffer.command)}},
        {table:'effects',expectedRevision:null,value:{...latest,id:f.old.key,revision:'1',state:oldState,personal_dispatch_id:f.old.key,integration_operation_id:f.oldOffer.command.operationId,integration_handle:f.oldOffer.command}},
        {table:'tasks',expectedRevision:null,value:{...task,id:f.old.key,client_request_id:f.old.key,revision:'1',state:'reconciling',execution:'unknown',billing:'pending_reconciliation'}},
      ]};
    }});
    const snapshot=()=>({effect:f.ex.raw.prepare('SELECT * FROM collaboration_effects WHERE id=?').get(f.old.key),
      tasks:f.ex.raw.prepare('SELECT * FROM collaboration_tasks WHERE id=?').get(f.old.key),original:f.ciphertextSnapshot(),
      cursor:f.ex.raw.prepare('SELECT * FROM collaboration_integration_query_cursors').all()});
    const before=snapshot();
    f.application.integration.restrictHostPolling({tenantId:b.tenantId,hostId:b.hostId,effectId,operationId:draft.operationId,assertCurrent:()=>f.window.assertCurrent()});
    expect(f.application.integration.hostPollingRestricted).toBe(true);
    expect(await f.application.integration.queries(scope,b.hostId)).toEqual([]);
    expect(await f.application.integration.personalReceipts(scope,b.hostId)).toEqual([]);
    const offers=await f.application.integration.offer(scope,b.hostId);
    expect(offers).toHaveLength(1);expect(offers[0]?.effectId).toBe(effectId);
    const queried=await f.application.integration.queries(scope,b.hostId);expect(queried.map(v=>v.effectId)).toEqual([effectId]);
    expect(await f.application.integration.offer(scope,b.hostId)).toEqual([]);expect(snapshot()).toEqual(before);
    await expect(f.application.integration.confirmPersonalReceipt(scope,b.hostId,f.old.key,'1')).rejects.toThrow('AUTH_REVOKED');
    await expect(f.application.integration.queries({...scope,actor:'PUBLIC-other-host'},'PUBLIC-other-host')).rejects.toThrow('AUTH_REVOKED');
    f.window.close();await expect(f.application.integration.offer(scope,b.hostId)).rejects.toThrow();expect(snapshot()).toEqual(before);
  }finally{await f.cleanup();}
});
