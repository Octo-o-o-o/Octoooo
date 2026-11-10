import {writeSync} from 'node:fs';
import {isAbsolute} from 'node:path';
import {pathToFileURL} from 'node:url';
import {HostError} from '@anyvia/contracts/host';
import {recoverIntegrationReceipt} from './integration-receipt-recovery.js';
import {integrationReceiptConflictReason} from './integration-receipt-conflict.js';

const hostCodes=new Set(['AUTH_REVOKED','TENANT_MISMATCH','PROTOCOL_INCOMPATIBLE','CAPABILITY_UNVERIFIED',
  'TARGET_CHANGED','WORKSPACE_CHANGED','FENCE_STALE','NODE_UNAVAILABLE','CAPACITY_EXHAUSTED',
  'QUOTA_EXHAUSTED','BUDGET_UNENFORCEABLE','IDEMPOTENCY_CONFLICT','RECEIPT_CONFLICT','DELIVERY_UNKNOWN',
  'APPROVAL_EXPIRED','APPROVAL_STALE','CURSOR_EXPIRED','REPLAY_WINDOW_EXPIRED','RESTORE_QUARANTINED','INVALID_REQUEST']);
const sqliteCodes=new Set(['SQLITE_BUSY','SQLITE_LOCKED','SQLITE_CONSTRAINT','SQLITE_CONSTRAINT_UNIQUE',
  'SQLITE_CORRUPT','SQLITE_NOTADB','SQLITE_IOERR','SQLITE_FULL','SQLITE_READONLY']);

/** Fixed descriptors are synchronous on pipes too. A short write only advances
 * within this bounded line; neither an I/O failure nor a query is retried. */
function line(fd:1|2,value:unknown):void{
  const bytes=Buffer.from(JSON.stringify(value)+'\n');
  if(bytes.length>8192)throw Error('OUTPUT_WRITE_FAILED');
  let offset=0;
  while(offset<bytes.length){
    const written=writeSync(fd,bytes,offset,bytes.length-offset);
    if(!Number.isSafeInteger(written)||written<=0||written>bytes.length-offset)throw Error('OUTPUT_WRITE_FAILED');
    offset+=written;
  }
}

function failure(error:unknown){
  const conflictReason=integrationReceiptConflictReason(error);
  if(error instanceof HostError){
    const code=Object.getOwnPropertyDescriptor(error,'code');
    return{category:'host',code:code&&'value'in code&&hostCodes.has(code.value)?code.value:'HOST_ERROR_UNCLASSIFIED',conflictReason};
  }
  if(error instanceof Error){
    const code=Object.getOwnPropertyDescriptor(error,'code');
    if(code&&'value'in code&&sqliteCodes.has(code.value))return{category:'sqlite',code:code.value,conflictReason:null};
  }
  return{category:'other',code:'RECOVERY_UNCLASSIFIED_FAILURE',conflictReason:null};
}

/** Maintenance entry only: the private bounded input and original signed
 * command/ticket remain mandatory. No execute/prepare, credential migration,
 * or window creation. This entry does not create or attest Owner approval. */
async function run():Promise<void>{
  let stage='argument_validation';
  try{
    if(process.argv.length!==3||!isAbsolute(process.argv[2]!))throw Error('INVALID_ARGUMENTS');
    stage='recovery';
    const result=await recoverIntegrationReceipt(process.argv[2]!,event=>{line(2,{event:'host.receipt_recovery_diagnostic',...event});});
    stage='output';line(1,result);
  }catch(error){
    process.exitCode=1;
    let detail:{category:string;code:string;conflictReason:string|null}={category:'other',code:'DIAGNOSTIC_CLASSIFICATION_FAILED',conflictReason:null};
    try{detail=failure(error);}catch{/* Arbitrary thrown values never become output. */}
    try{line(2,{event:'host.receipt_recovery_failed',stage,...detail});}
    catch{/* Preserve failure; no fallback exception, stream writer or query. */}
  }
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await run();
