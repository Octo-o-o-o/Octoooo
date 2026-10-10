import {validateContractAtVersion} from "../../contracts.js";
import type {EventEnvelope} from "../../types.js";

const record=(value:unknown):value is Record<string,unknown>=>typeof value==="object"&&value!==null&&!Array.isArray(value);

/** Read projection for historical quota pairing events emitted with a 1.0
 * envelope tag. Keep stored evidence unchanged and preserve the recorded scope.
 * This is deliberately not used by event ingestion or permission evaluation. */
export function historicalQuotaPairing(value:unknown):EventEnvelope|null {
 if(!record(value)||value.schema_version!=="1.0.0"||value.type!=="pairing.approved"||!record(value.payload)||value.payload.kind!=="inline"||!record(value.payload.data))return null;
 const data=value.payload.data,scopes=data.scopes;
 if(!Array.isArray(scopes)||!scopes.includes("quota:view"))return null;
 const legacy={...value,payload:{...value.payload,data:{...data,scopes:scopes.filter(scope=>scope!=="quota:view")}}};
 // Both checks matter: quota is the only tolerated historical extension, and
 // malformed/duplicate scopes or other invalid fields still fail closed.
 if(!validateContractAtVersion("event-envelope","1.0.0",legacy).valid)return null;
 const current={...value,schema_version:"1.1.0"};
 return validateContractAtVersion("event-envelope","1.1.0",current).valid?current as unknown as EventEnvelope:null;
}
