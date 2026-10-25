import type {PersonalVault} from "../adapters/sqlite/personal-vault.js";
import type {PersonalWorkspace} from "../adapters/sqlite/personal-workspace.js";
import type {PersonalMcpIdentity} from "../adapters/sqlite/personal-mcp-identity.js";
import {HttpError} from "./validation.js";

/** Counts only: no private request bodies, read receipts, or decision authority. */
export function personalTrayStatus(vault:PersonalVault, workspace:PersonalWorkspace|null|undefined, mcp:PersonalMcpIdentity|null) {
  const status=vault.status();
  const base={schemaVersion:1,nodeId:status.nodeId,pendingCount:0,warningCount:0,mcpPendingCount:0,mcpRequestId:null as string|null,complete:false};
  if(status.state!=="unlocked")return {...base,availability:status.initialized?"locked":"setup"};
  if(status.restoreQuarantined)return {...base,availability:"locked",warningCount:1};
  if(!workspace)throw new HttpError(503,"待处理摘要尚未就绪");
  return vault.withObservedTime(time=>{
    let pendingCount=0,warningCount=0,budget=16,complete=true;
    // Bounded by the same authenticated/decrypted projection as the Owner UI.
    // A truncated count is explicitly a lower bound, never an exact zero.
    outer: for(const space of vault.spaces()) {
      let cursor:string|undefined;
      do {
        if(budget--===0){complete=false;break outer;}
        const page=workspace.pending.list(space.id,20,cursor);
        for(const request of page.requests) {
          if(request.remoteState.state==="unknown"||request.attempts.some(a=>a.state==="unknown"))warningCount++;
          else if(request.expiresAt<=time) {
            // A local safety timeout is not evidence that the native request was cancelled.
            if(request.expiryOrigin==="local_cap")warningCount++;
          } else pendingCount++;
        }
        cursor=page.nextCursor??undefined;
      }while(cursor);
    }
    const consent=mcp?.pendingTraySummary()??{count:0,firstId:null};
    return {...base,availability:"ready",pendingCount:pendingCount+consent.count,warningCount,
      mcpPendingCount:consent.count,mcpRequestId:consent.firstId,complete};
  });
}
