import {expect,it} from 'vitest';
import Database from 'better-sqlite3';
import {createCipheriv,createHash,randomBytes} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {canonicalHost,HostError} from '@anyvia/contracts/host';
import {decodeIntegrationCommand,INTEGRATION_CONTRACT_VERSION,type Host2ExecutionTicket} from '@anyvia/contracts/integration';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import {integrationHistoryReceiptDigest,type IntegrationHistoryCommand,type IntegrationHistoryReceipt} from '@anyvia/contracts/integration-history';
import {IntegrationHostJournal} from '../apps/agent-host/src/integration-journal.js';
import {integrationReceiptConflictReason} from '../apps/agent-host/src/integration-receipt-conflict.js';

// Actual Source11 Native journal + extracted product receipt method output,
// generated without Task/Run tables or a provider. This is not wire admission.
const bytes=readFileSync(new URL('./fixtures/integration-native-receipt-transitions-source11.json',import.meta.url));
interface Case {id:string;projectionVersion:number;command:IntegrationHistoryCommand;effectId:string;
  transitions:Array<{step:string;receipt:IntegrationHistoryReceipt;receiptDigest:string;source10ReceiptForSameInput:IntegrationHistoryReceipt|null}>}
const fixture=JSON.parse(bytes.toString('utf8'))as {cases:Case[]};

function journalFixture(c:Case){
  const db=new Database(':memory:'),key=randomBytes(32),journal=new IntegrationHostJournal(db,key),command=c.command;
  const ticket:Host2ExecutionTicket={format:'anyvia.host.ticket/2',effectId:c.effectId,origin:{kind:'personal_dispatch',id:'PUBLIC-import'},
    tenantId:command.tenantId,actorId:command.actorId,deviceId:command.deviceId,hostId:command.hostId,connectionId:command.connectionId,
    connectionEpoch:command.connectionEpoch,octodeskInstanceId:command.octodeskInstanceId,workspaceId:command.workspaceId,operationId:command.operationId,
    grantRef:command.grantRef,authorityEpoch:command.authorityEpoch,commandDigest:integrationDigest(command),bindingDigest:integrationDigest('PUBLIC fixture ticket; never verified or executed'),issuedAt:1,expiresAt:2};
  const entry={effectId:c.effectId,command,ticket,signedTicket:'PUBLIC fixture never executed',bootId:'PUBLIC-boot'};
  if(command.contractVersion===INTEGRATION_CONTRACT_VERSION)journal.receive({...entry,command:decodeIntegrationCommand(command)});
  else{
    // Synthetic already-retained historical inbox, never a fresh N-1 command.
    const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);cipher.setAAD(Buffer.from(c.effectId));
    const data=Buffer.concat([cipher.update(canonicalHost(entry)),cipher.final()]);
    db.prepare("INSERT INTO integration_inbox VALUES(?,?,?,'received',?,?,NULL)").run(c.effectId,canonicalHost([command.tenantId,command.actorId,command.connectionId,command.operationId]),command.payloadDigest,entry.bootId,Buffer.concat([iv,cipher.getAuthTag(),data]).toString('base64'));
  }
  return{db,journal,close:()=>{db.close();key.fill(0);}};
}

it('pins the published Native generator fixture bytes',()=>{
  expect(createHash('sha256').update(bytes).digest('hex')).toBe('a6e554434be7189dd2e6a92f31e1e67bde964f938fb8734ea4df3667c434dbed');
});

it.each(fixture.cases)('consumes actual $id transitions without weakening Host monotonicity',c=>{
  const f=journalFixture(c);
  try{
    let accepted=0,rejected=0;
    for(const t of c.transitions){
      expect(integrationHistoryReceiptDigest(t.receipt)).toBe(t.receiptDigest);
      if(c.projectionVersion===0&&t.receipt.deliveryState==='unknown'){
        const before=f.db.serialize();let error:unknown;
        try{f.journal.record(c.effectId,t.receipt);}catch(value){error=value;}
        expect(error).toBeInstanceOf(HostError);expect(integrationReceiptConflictReason(error)).toBe('delivery_state_regression');
        expect(f.db.serialize()).toEqual(before);rejected++;
      }else{
        f.journal.record(c.effectId,t.receipt);accepted++;
        expect(integrationHistoryReceiptDigest(f.journal.get(c.effectId)!.receipt!)).toBe(t.receiptDigest);
        expect(t.receipt.operationUsage).toMatchObject({costState:'pending_reconciliation',billingFinal:false});
      }
      if(c.projectionVersion===0&&t.source10ReceiptForSameInput)expect(t.receipt).toEqual(t.source10ReceiptForSameInput);
    }
    expect({accepted,rejected}).toEqual(c.projectionVersion===1?{accepted:7,rejected:0}:{accepted:4,rejected:3});
    expect(f.journal.pending(c.effectId)).toHaveLength(c.projectionVersion===1?6:4);
    expect(f.journal.get(c.effectId)!.command).toEqual(c.command);
    expect(f.journal.get(c.effectId)!.receipt!.nativeIds).toMatchObject({taskId:'PUBLIC_TASK',runId:'PUBLIC_RUN'});
    if(c.projectionVersion===1)expect(f.journal.get(c.effectId)!.receipt).toMatchObject({deliveryState:'accepted',executionState:'reconciling',revision:'6'});
  }finally{f.close();}
});

it.each(['current','historical'])('does not rewrite a retained legacy unknown receipt at the same revision (%s)',version=>{
  const legacy=fixture.cases.find(c=>c.id==='projection0-'+version)!,fixed=fixture.cases.find(c=>c.id==='projection1-'+version)!;
  const old=legacy.transitions.find(t=>t.step==='unknown_execution_after_admission')!,next=fixed.transitions.find(t=>t.step===old.step)!;
  const f=journalFixture(legacy);
  try{
    f.journal.record(legacy.effectId,old.receipt);const before=f.db.serialize();let error:unknown;
    try{f.journal.record(legacy.effectId,next.receipt);}catch(value){error=value;}
    expect(error).toBeInstanceOf(HostError);expect(integrationReceiptConflictReason(error)).toBe('same_revision_changed');
    expect(f.db.serialize()).toEqual(before);expect(f.journal.pending(legacy.effectId)).toHaveLength(1);
    expect(f.journal.get(legacy.effectId)!.receipt).toMatchObject({deliveryState:'unknown',revision:'5',operationUsage:{billingFinal:false}});
  }finally{f.close();}
});
