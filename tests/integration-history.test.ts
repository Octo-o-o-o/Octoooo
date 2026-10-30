import {expect,test} from 'vitest';
import {readFileSync} from 'node:fs';
import {decodeIntegrationCommand,decodeIntegrationReceipt,INTEGRATION_CONTRACT_VERSION} from '../protocol/src/integration.js';
import {decodeIntegrationHistoryCommand,decodeIntegrationHistoryReceipt,integrationHistoryReceiptDigest,integrationHistoryMinimalReceipt} from '../protocol/src/integration-history.js';
import {integrationHistoryArchives} from '../protocol/src/integration-history-runtime.js';
const load=(version:string)=>JSON.parse(readFileSync(new URL(`../protocol/compatibility/integration/${version}/golden.json`,import.meta.url),'utf8'));

test.each(Object.keys(integrationHistoryArchives))('archive %s retains original commands and schema-2 receipt identity without admission fallback',(version)=>{
    const original=load(version);
    for(const command of original.requests){
      expect(decodeIntegrationHistoryCommand(command)).toBe(command);
      expect(command.contractVersion).toBe(version);
      expect(()=>decodeIntegrationCommand(command)).toThrow();
      expect(()=>decodeIntegrationHistoryCommand({...command,unexpected:true})).toThrow('INVALID_REQUEST');
      expect(()=>decodeIntegrationHistoryCommand({...command,schemaDigest:'sha256:'+'0'.repeat(64)})).toThrow('PROTOCOL_INCOMPATIBLE');
    }
    const receipt=original.receiptIdentity.full;
    expect(decodeIntegrationHistoryReceipt(receipt)).toBe(receipt);
    expect(integrationHistoryReceiptDigest(receipt)).toBe(original.receiptIdentity.digest);
    const minimal=integrationHistoryMinimalReceipt(receipt);
    expect(minimal.contractVersion).toBe(version);expect(minimal.result).toBeNull();
    expect(integrationHistoryReceiptDigest(minimal)).toBe(original.receiptIdentity.digest);
    expect(()=>decodeIntegrationReceipt(receipt)).toThrow();
    expect(()=>integrationHistoryReceiptDigest({...receipt,result:{...receipt.result,cursor:'changed'}})).toThrow('RECEIPT_CONFLICT');
    const {operationUsage:_usage,...missing}=receipt;void _usage;
    expect(()=>decodeIntegrationHistoryReceipt(missing)).toThrow('INVALID_REQUEST');
});

test('history refuses unknown versions, forged schema pins and mismatched namespace labels',()=>{
  const original=load('1.12.1'),command=original.requests.find((v:{operation:string})=>v.operation==='memory.query');
  for(const version of ['2.0.0','1.99.0','1.12.0']){
    expect(()=>decodeIntegrationHistoryCommand({...command,contractVersion:version})).toThrow('PROTOCOL_INCOMPATIBLE');
    expect(()=>decodeIntegrationHistoryReceipt({...original.receipt,contractVersion:version})).toThrow('PROTOCOL_INCOMPATIBLE');
  }
  expect(()=>decodeIntegrationHistoryCommand({...command,payload:{...command.payload,namespace:{...command.payload.namespace,scopeLabel:'org',ownerKind:'local_user'}}})).toThrow('INVALID_REQUEST');
  expect(()=>decodeIntegrationHistoryReceipt({...original.receipt,schemaDigest:'sha256:'+'0'.repeat(64)})).toThrow('PROTOCOL_INCOMPATIBLE');
});

test('the history entrypoint delegates current records to the unchanged strict current decoder',()=>{
  const current=JSON.parse(readFileSync(new URL('../protocol/fixtures/integration/golden.json',import.meta.url),'utf8'));
  expect(decodeIntegrationHistoryCommand(current.requests[0])).toBe(current.requests[0]);
  expect(decodeIntegrationHistoryReceipt(current.receipt)).toBe(current.receipt);
  expect(()=>decodeIntegrationHistoryReceipt({...current.receipt,unexpected:true})).toThrow();
});
test.each(Object.keys(integrationHistoryArchives))('current-version history cannot select archive %s using its schema digest',(version)=>{
    const original=load(version);
    for(const command of original.requests)expect(()=>decodeIntegrationHistoryCommand({...command,contractVersion:INTEGRATION_CONTRACT_VERSION})).toThrow('PROTOCOL_INCOMPATIBLE');
    for(const receipt of [original.receiptIdentity.full,integrationHistoryMinimalReceipt(original.receiptIdentity.full)])expect(()=>decodeIntegrationHistoryReceipt({...receipt,contractVersion:INTEGRATION_CONTRACT_VERSION})).toThrow('PROTOCOL_INCOMPATIBLE');
});
test('current-version history refuses unknown schema digests and accepts strict current records',()=>{
  const current=JSON.parse(readFileSync(new URL('../protocol/fixtures/integration/golden.json',import.meta.url),'utf8'));
  for(const schemaDigest of ['sha256:'+'0'.repeat(64),'sha256:'+'f'.repeat(64)]){
    expect(()=>decodeIntegrationHistoryCommand({...current.requests[0],schemaDigest})).toThrow('PROTOCOL_INCOMPATIBLE');
    expect(()=>decodeIntegrationHistoryReceipt({...current.receipt,schemaDigest})).toThrow('PROTOCOL_INCOMPATIBLE');
  }
  expect(decodeIntegrationHistoryCommand(current.requests[0])).toBe(current.requests[0]);expect(decodeIntegrationHistoryReceipt(current.receipt)).toBe(current.receipt);
});
