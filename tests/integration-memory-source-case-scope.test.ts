import{randomUUID}from'node:crypto';
import{expect,it}from'vitest';
import{PersonalCases}from'../apps/gateway/src/adapters/sqlite/personal-cases.js';
import{memorySourceFixture}from'./integration-memory-source-fixture.js';

it('cannot silently turn an explicitly compiled whole-case disclosure into a text-only Memory packet',async()=>{
  const f=await memorySourceFixture();try{
    const originalCase=new PersonalCases(f.db,f.vault).create({clientId:randomUUID(),spaceId:'unified',rawStatement:'PUBLIC exact source restrictions',expectations:['PUBLIC preserve exact rules'],hardConstraints:['PUBLIC do not send without the complete original rule set']},'owner',f.boundary());
    const candidate=f.vault.saveRecord({spaceId:'unified',caseId:originalCase.id,kind:'fact',semanticKey:'PUBLIC constrained source',text:'PUBLIC selected source text',purposes:[f.receivers[0]!.purposes[0]!],validUntil:null,source:{namespace:'PUBLIC constrained provenance',eventId:randomUUID(),revision:1,actor:'owner',derivedFrom:[]}}),record=f.vault.confirmRecord('unified',candidate.id,candidate.revision);
    const base={spaceId:'unified',caseId:originalCase.id,processingPurpose:f.receivers[0]!.purposes[0]!,recordRevisions:{[record.id]:record.revision},fields:['text' as const],caseRequirements:{revision:originalCase.revision,fields:['expectations' as const,'hardConstraints' as const]},expiresAt:f.now()+60000,maxUses:20,maxBytes:100000};
    const processor=f.data.create({...base,clientId:randomUUID(),kind:'processor_read',principalId:'anyvia.local.compiler'},f.boundary());
    const contexts=(['host_transfer','model_send']as const).map((integrationUse,index)=>{
      const recipient=f.data.create({...base,clientId:randomUUID(),kind:'recipient_disclosure',principalId:f.registered[index]!.id,integrationUse},f.boundary());
      return f.data.compile({spaceId:base.spaceId,caseId:base.caseId,processingPurpose:base.processingPurpose,recordRevisions:base.recordRevisions,fields:base.fields,caseRequirements:base.caseRequirements,expiresAt:base.expiresAt,clientId:randomUUID(),processorGrantId:processor.id,disclosureGrantId:recipient.id,recipientId:recipient.principalId,integrationUse,maxBytes:10000},f.boundary());
    });
    const budgets=f.db.prepare('SELECT * FROM personal_data_budget ORDER BY grant_id').all();
    await expect(f.sources.prepare(f.actor,{operationId:'PUBLIC-constrained-source-prepare',spaceId:'unified',hostPrincipalId:f.registered[0]!.id,modelPrincipalId:f.registered[1]!.id,entries:[{recordId:record.id,hostContextId:contexts[0]!.id,modelContextId:contexts[1]!.id}]})).rejects.toThrow('CAPABILITY_UNVERIFIED');
    expect(f.db.prepare('SELECT * FROM personal_data_budget ORDER BY grant_id').all()).toEqual(budgets);
    expect(f.db.prepare("SELECT count(*) n FROM personal_objects WHERE id GLOB 'integration-memory-source:*'").get()).toEqual({n:0});
  }finally{f.close();}
});
