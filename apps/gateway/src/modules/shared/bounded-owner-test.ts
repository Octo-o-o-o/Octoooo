/** Local development provenance. This is never a WebAuthn/M140 assertion and
 * is not transported in SDK commands or accepted from an external Surface. */
export interface BoundedOwnerTestReference {
  kind:'bounded_owner_test';authorityId:string;windowId:string;windowSha256:string;authorizationDigest:string;runtimeId:string;
}
export const BOUNDED_OWNER_TEST_OPERATIONS=['connection.probe','connection.health','connection.discovery','connection.modelRoute','operation.get','task.get','task.list','usage.get','task.create','task.cancel']as const;
export const BOUNDED_OWNER_TEST_TEXT='只回答一行：ANYVIA_BOUNDARY_OK 17+25=42。不要使用工具、读取文件、联网或写文件。';
export const BOUNDED_OWNER_TEST_BUDGET={maxIterations:1,maxIdleIterations:1,maxDurationMs:300000,maxTokens:'65792',maxCostMicros:'20000',maxToolCalls:0,maxParallel:1,hardCostCap:true}as const;
