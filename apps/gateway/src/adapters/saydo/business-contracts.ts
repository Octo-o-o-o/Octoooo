import {Ajv2020} from 'ajv/dist/2020.js';
import formatsModule,{type FormatsPlugin} from 'ajv-formats';
import type {PERSONAL_CONTEXT_PROTOCOL,PersonalContextPeerIdentity} from './transport-contracts.js';
export interface SaydoOperationQuery {protocol:typeof PERSONAL_CONTEXT_PROTOCOL;method:'operation/status';operationId:string;boundary:{installationId:string;nodeId:string;connectionId:string;connectionEpoch:number;authorityEpoch:number;vaultGeneration:number;restrictionSequence:number};originalMethod:'compile/request'|'candidate/propose'|'event/ingest'|'request/respond';payloadDigest:string}
export interface SaydoOperationStatus {operationId:string;payloadDigest:string;state:'not_found'|'pending'|'applied'|'rejected'|'unknown'|'expired';sourceReceiptDigest:string|null}
export interface SaydoStatusRequest {protocol:typeof PERSONAL_CONTEXT_PROTOCOL;version:1;type:'request';requestId:string;identity:PersonalContextPeerIdentity;query:SaydoOperationQuery}
export interface SaydoStatusResponse {protocol:typeof PERSONAL_CONTEXT_PROTOCOL;version:1;type:'response';requestId:string;identity:PersonalContextPeerIdentity;method:'operation/status';queryDigest:string;result:SaydoOperationStatus}
const frozen={
  "sourceSHA256": "ced83c420eeaab1a6085ded6a0ca6ea376c2aa8273f7294186527ec76607494f",
  "schemas": {
    "personalContextStatusQuerySchema": {
      "$schema": "https://json-schema.org/draft/2020-12/schema",
      "type": "object",
      "properties": {
        "protocol": {
          "type": "string",
          "const": "anyvia-saydo-personal-context/1"
        },
        "method": {
          "type": "string",
          "const": "operation/status"
        },
        "operationId": {
          "type": "string",
          "format": "uuid",
          "pattern": "^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$"
        },
        "boundary": {
          "type": "object",
          "properties": {
            "installationId": {
              "type": "string",
              "format": "uuid",
              "pattern": "^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$"
            },
            "nodeId": {
              "type": "string",
              "format": "uuid",
              "pattern": "^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$"
            },
            "connectionId": {
              "type": "string",
              "format": "uuid",
              "pattern": "^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$"
            },
            "connectionEpoch": {
              "type": "integer",
              "exclusiveMinimum": 0,
              "maximum": 9007199254740991
            },
            "authorityEpoch": {
              "type": "integer",
              "exclusiveMinimum": 0,
              "maximum": 9007199254740991
            },
            "vaultGeneration": {
              "type": "integer",
              "exclusiveMinimum": 0,
              "maximum": 9007199254740991
            },
            "restrictionSequence": {
              "type": "integer",
              "minimum": -9007199254740991,
              "maximum": 9007199254740991
            }
          },
          "required": [
            "installationId",
            "nodeId",
            "connectionId",
            "connectionEpoch",
            "authorityEpoch",
            "vaultGeneration",
            "restrictionSequence"
          ],
          "additionalProperties": false
        },
        "originalMethod": {
          "type": "string",
          "enum": [
            "compile/request",
            "candidate/propose",
            "event/ingest",
            "request/respond"
          ]
        },
        "payloadDigest": {
          "type": "string",
          "pattern": "^sha256:[0-9a-f]{64}$"
        }
      },
      "required": [
        "protocol",
        "method",
        "operationId",
        "boundary",
        "originalMethod",
        "payloadDigest"
      ],
      "additionalProperties": false
    },
    "personalContextStatusSchema": {
      "$schema": "https://json-schema.org/draft/2020-12/schema",
      "type": "object",
      "properties": {
        "operationId": {
          "type": "string",
          "format": "uuid",
          "pattern": "^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$"
        },
        "payloadDigest": {
          "type": "string",
          "pattern": "^sha256:[0-9a-f]{64}$"
        },
        "state": {
          "type": "string",
          "enum": [
            "not_found",
            "pending",
            "applied",
            "rejected",
            "unknown",
            "expired"
          ]
        },
        "sourceReceiptDigest": {
          "anyOf": [
            {
              "type": "string",
              "pattern": "^sha256:[0-9a-f]{64}$"
            },
            {
              "type": "null"
            }
          ]
        }
      },
      "required": [
        "operationId",
        "payloadDigest",
        "state",
        "sourceReceiptDigest"
      ],
      "additionalProperties": false
    },
    "personalContextBusinessStatusRequestSchema": {
      "$schema": "https://json-schema.org/draft/2020-12/schema",
      "type": "object",
      "properties": {
        "protocol": {
          "type": "string",
          "const": "anyvia-saydo-personal-context/1"
        },
        "version": {
          "type": "number",
          "const": 1
        },
        "type": {
          "type": "string",
          "const": "request"
        },
        "requestId": {
          "type": "string",
          "format": "uuid",
          "pattern": "^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$"
        },
        "identity": {
          "type": "object",
          "properties": {
            "installationId": {
              "type": "string",
              "format": "uuid",
              "pattern": "^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$"
            },
            "nodeId": {
              "type": "string",
              "format": "uuid",
              "pattern": "^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$"
            },
            "connectionId": {
              "type": "string",
              "format": "uuid",
              "pattern": "^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$"
            },
            "connectionEpoch": {
              "type": "integer",
              "exclusiveMinimum": 0,
              "maximum": 9007199254740991
            },
            "peerInstallationId": {
              "type": "string",
              "format": "uuid",
              "pattern": "^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$"
            },
            "registrationId": {
              "type": "string",
              "format": "uuid",
              "pattern": "^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$"
            },
            "registrationRevision": {
              "type": "integer",
              "exclusiveMinimum": 0,
              "maximum": 9007199254740991
            }
          },
          "required": [
            "installationId",
            "nodeId",
            "connectionId",
            "connectionEpoch",
            "peerInstallationId",
            "registrationId",
            "registrationRevision"
          ],
          "additionalProperties": false
        },
        "query": {
          "type": "object",
          "properties": {
            "protocol": {
              "type": "string",
              "const": "anyvia-saydo-personal-context/1"
            },
            "method": {
              "type": "string",
              "const": "operation/status"
            },
            "operationId": {
              "type": "string",
              "format": "uuid",
              "pattern": "^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$"
            },
            "boundary": {
              "type": "object",
              "properties": {
                "installationId": {
                  "type": "string",
                  "format": "uuid",
                  "pattern": "^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$"
                },
                "nodeId": {
                  "type": "string",
                  "format": "uuid",
                  "pattern": "^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$"
                },
                "connectionId": {
                  "type": "string",
                  "format": "uuid",
                  "pattern": "^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$"
                },
                "connectionEpoch": {
                  "type": "integer",
                  "exclusiveMinimum": 0,
                  "maximum": 9007199254740991
                },
                "authorityEpoch": {
                  "type": "integer",
                  "exclusiveMinimum": 0,
                  "maximum": 9007199254740991
                },
                "vaultGeneration": {
                  "type": "integer",
                  "exclusiveMinimum": 0,
                  "maximum": 9007199254740991
                },
                "restrictionSequence": {
                  "type": "integer",
                  "minimum": -9007199254740991,
                  "maximum": 9007199254740991
                }
              },
              "required": [
                "installationId",
                "nodeId",
                "connectionId",
                "connectionEpoch",
                "authorityEpoch",
                "vaultGeneration",
                "restrictionSequence"
              ],
              "additionalProperties": false
            },
            "originalMethod": {
              "type": "string",
              "enum": [
                "compile/request",
                "candidate/propose",
                "event/ingest",
                "request/respond"
              ]
            },
            "payloadDigest": {
              "type": "string",
              "pattern": "^sha256:[0-9a-f]{64}$"
            }
          },
          "required": [
            "protocol",
            "method",
            "operationId",
            "boundary",
            "originalMethod",
            "payloadDigest"
          ],
          "additionalProperties": false
        }
      },
      "required": [
        "protocol",
        "version",
        "type",
        "requestId",
        "identity",
        "query"
      ],
      "additionalProperties": false
    },
    "personalContextBusinessStatusResponseSchema": {
      "$schema": "https://json-schema.org/draft/2020-12/schema",
      "type": "object",
      "properties": {
        "protocol": {
          "type": "string",
          "const": "anyvia-saydo-personal-context/1"
        },
        "version": {
          "type": "number",
          "const": 1
        },
        "type": {
          "type": "string",
          "const": "response"
        },
        "requestId": {
          "type": "string",
          "format": "uuid",
          "pattern": "^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$"
        },
        "identity": {
          "type": "object",
          "properties": {
            "installationId": {
              "type": "string",
              "format": "uuid",
              "pattern": "^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$"
            },
            "nodeId": {
              "type": "string",
              "format": "uuid",
              "pattern": "^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$"
            },
            "connectionId": {
              "type": "string",
              "format": "uuid",
              "pattern": "^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$"
            },
            "connectionEpoch": {
              "type": "integer",
              "exclusiveMinimum": 0,
              "maximum": 9007199254740991
            },
            "peerInstallationId": {
              "type": "string",
              "format": "uuid",
              "pattern": "^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$"
            },
            "registrationId": {
              "type": "string",
              "format": "uuid",
              "pattern": "^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$"
            },
            "registrationRevision": {
              "type": "integer",
              "exclusiveMinimum": 0,
              "maximum": 9007199254740991
            }
          },
          "required": [
            "installationId",
            "nodeId",
            "connectionId",
            "connectionEpoch",
            "peerInstallationId",
            "registrationId",
            "registrationRevision"
          ],
          "additionalProperties": false
        },
        "method": {
          "type": "string",
          "const": "operation/status"
        },
        "queryDigest": {
          "type": "string",
          "pattern": "^sha256:[0-9a-f]{64}$"
        },
        "result": {
          "type": "object",
          "properties": {
            "operationId": {
              "type": "string",
              "format": "uuid",
              "pattern": "^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$"
            },
            "payloadDigest": {
              "type": "string",
              "pattern": "^sha256:[0-9a-f]{64}$"
            },
            "state": {
              "type": "string",
              "enum": [
                "not_found",
                "pending",
                "applied",
                "rejected",
                "unknown",
                "expired"
              ]
            },
            "sourceReceiptDigest": {
              "anyOf": [
                {
                  "type": "string",
                  "pattern": "^sha256:[0-9a-f]{64}$"
                },
                {
                  "type": "null"
                }
              ]
            }
          },
          "required": [
            "operationId",
            "payloadDigest",
            "state",
            "sourceReceiptDigest"
          ],
          "additionalProperties": false
        }
      },
      "required": [
        "protocol",
        "version",
        "type",
        "requestId",
        "identity",
        "method",
        "queryDigest",
        "result"
      ],
      "additionalProperties": false
    }
  },
  "additionalSemanticChecks": [
    "result state applied requires non-null sourceReceiptDigest; Zod superRefine is not representable by this exporter"
  ]
};
const ajv=new Ajv2020({strict:false,allErrors:false,validateFormats:true,ownProperties:true});
(formatsModule as unknown as FormatsPlugin)(ajv);
function decoder<T>(schema:object,semantic?:(value:T)=>void){const validate=ajv.compile(schema);return {parse(value:unknown):T{const copy=structuredClone(value);if(!validate(copy))throw Error('saydo_business_schema_invalid');semantic?.(copy as T);return copy as T;}};}
// Zod superRefine不能从JSON Schema导出推断，逐条明确保留原语义。
const receipt=(r:SaydoOperationStatus)=>{if(r.state==='applied'&&r.sourceReceiptDigest===null)throw Error('saydo_business_applied_receipt_missing');};
export const saydoOperationQuerySchema=decoder<SaydoOperationQuery>(frozen.schemas.personalContextStatusQuerySchema);
export const saydoOperationStatusSchema=decoder<SaydoOperationStatus>(frozen.schemas.personalContextStatusSchema,receipt);
export const saydoStatusRequestSchema=decoder<SaydoStatusRequest>(frozen.schemas.personalContextBusinessStatusRequestSchema);
export const saydoStatusResponseSchema=decoder<SaydoStatusResponse>(frozen.schemas.personalContextBusinessStatusResponseSchema,value=>receipt(value.result));
