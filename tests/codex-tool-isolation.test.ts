import { describe, it, expect } from "vitest";
import { codexToolIsolation } from "../apps/gateway/src/gateway/codex-tool-isolation.js";
import { OwnedCodexConnections } from "../apps/gateway/src/gateway/personal-connections-runtime.js";
import type { PersonalConnection } from "../apps/gateway/src/modules/shared/connection-types.js";
const legacy = Object.fromEntries(['apps','plugins','remote_plugin','shell_tool','unified_exec','hooks','multi_agent','multi_agent_v2','goals','memories','tool_suggest','code_mode','code_mode_host','image_generation'].map(k=>[k,false]));
describe('Pinned Codex incomplete tool isolation',()=>{
 it.each(['view_image','skill_search','skill_mcp_dependency_install'])('UPGRADE.T06.181 independent %s defeats all-tools-disabled claim',feature=>{
   expect(codexToolIsolation({...legacy,[feature]:true},{count:0,complete:true})).toBe(false);
 });
 it('UPGRADE.T06.182 missing or false known flags cannot prove complete native allowlist',()=>{
   expect(codexToolIsolation(legacy,{count:0,complete:true})).toBe(false);
   expect(codexToolIsolation({...legacy,view_image:false,skill_search:false,skill_mcp_dependency_install:false},{count:0,complete:true})).toBe(false);
 });
 it('UPGRADE.T06.183 stale trusted diagnostic cannot bind or execute before any runtime access',async()=>{
   const runtime=Object.create(OwnedCodexConnections.prototype) as OwnedCodexConnections;
   const connection={diagnostic:{policy:{toolsDisabled:true}}} as unknown as PersonalConnection;
   expect(()=>runtime.binding(connection)).toThrow('本地读取工具隔离尚未验证');
   await expect(runtime.models(connection,new AbortController().signal)).rejects.toThrow('本地读取工具隔离尚未验证');
   await expect(runtime.execute(connection,{} as never,()=>{throw new Error('must not execute');},new AbortController().signal)).rejects.toThrow('本地读取工具隔离尚未验证');
 });
});
