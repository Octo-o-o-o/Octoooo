import type {OwnerClient} from "./client.js";
import {PersonalConnections} from "./personal-connections.js";
import {usePersonalWorkspace,workspaceLifetime} from "./personal-workspace.js";

/** The shared selection is only a UI scope; PersonalConnections retains its own authenticated boundary checks. */
export function WorkspaceConnections({client,onOpenData,onOpenMcp}:{client:OwnerClient;onOpenData():void;onOpenMcp(provider:string):void}){
 const workspace=usePersonalWorkspace(),status=workspace?.status;
 if(!status||!workspace?.spaceId)return <section><h1>连接中心</h1><p>请先读取当前节点与空间。连接不会自动获得资料或行动许可。</p><button onClick={onOpenData}>打开我的资料</button></section>;
 return <PersonalConnections key={workspaceLifetime(status)+workspace.spaceId} client={client} spaceId={workspace.spaceId} onOpenData={onOpenData} onOpenMcp={onOpenMcp}/>;
}
