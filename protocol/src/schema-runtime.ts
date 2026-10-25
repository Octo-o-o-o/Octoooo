import { Ajv2020, type ValidateFunction } from "ajv/dist/2020.js";
import formatsModule, { type FormatsPlugin } from "ajv-formats";
import { readFileSync } from "node:fs";

const ajv = new Ajv2020({ strict: true, allErrors: true });
(formatsModule as unknown as FormatsPlugin)(ajv);
const schemas = ["host/ticket", "host/receipt", "host/task-submit", "host/task", "host/tasks", "host/snapshot", "http/personal-device-artifacts", "http/personal-device-input", "http/activities", "http/activity-result", "http/quota", "http/sources", "http/usage", "http/preferences-receipt", "http/cancel-receipt", "http/playback-receipt", "http/energy-envelope", "agent-input/catalog", "agent-input/queue", "agent-input/message", "presentation/bootstrap", "presentation/preferences", "presentation/job", "presentation/start", "presentation/renew", "presentation/references", "presentation/jobs", "presentation/speech", "presentation/avatar-manifest", "audio/result", "assistant/reply", "assistant/action-result", "consumption/response", "activity", "event-envelope", "provider-inventory", "quota",
  "history/activity.1.0.0", "history/event-envelope.1.0.0", "history/provider-inventory.1.0.0",
  "1.2.0/source-observation", "1.2.0/source-observation-input", "1.2.0/usage-view", "1.2.0/sync-item", "1.2.0/snapshot-page", "1.2.0/delta-page"];
for (const path of [...schemas, ...['command', 'receipt', 'event', 'snapshot', 'capabilities', 'host2', 'ticket2', 'ipc', 'ipc-response', 'pairing-invite', 'pairing-approval','pairing-disposition','memory-source-registration','memory-source-proof','memory-source-status-request','memory-source-status',
  'memory-receiver','memory-compiler-registration','memory-authority-registration','memory-native-namespace-subject','memory-compilation','memory-source-preflight','memory-source-use-proof','memory-authorization-status-request','memory-authorization-status','memory-source-preparation','memory-prepared-source-view','memory-source-submission-authorization','memory-submission-permit',
  'memory-source-request','memory-source-response','memory-source-ack','memory-source-poll','memory-source-page','memory-cloud-processor',
  'memory-private-preflight','memory-authority-projection','memory-closed-snapshot','memory-compiler-projection','memory-private-preparation','memory-authority-receipt','memory-authority-state','memory-private-request','memory-private-response','memory-private-ack','memory-private-poll','memory-private-page','memory-compiler-state','model-route','owner-mapping','strong-proof','strong-request','strong-response','strong-poll','strong-page','strong-ack',
  'source-writer-controller','result-export-intent','result-export-prepared','result-export-body-receipt','result-export-final-observation','artifact-production-intent','artifact-production-commitment','message-persistence-intent','message-persistence-commitment','source-writer-admission'].map(name => `integration/${name}`)]) ajv.addSchema(JSON.parse(readFileSync(new URL(`../docs/contracts/${path}.schema.json`, import.meta.url), "utf8")) as object);
for(const name of ['host-bootstrap','host-enrollment','host-integration-pairing-proposal','host-integration-pairing-file'])ajv.addSchema(JSON.parse(readFileSync(new URL(`../docs/contracts/${name}.schema.json`,import.meta.url),'utf8')) as object);
export function schemaValidatorFor(id: string): ValidateFunction {
  const validator = ajv.getSchema(id);
  if (validator === undefined) throw new Error(`未加载契约 ${id}`);
  return validator;
}
