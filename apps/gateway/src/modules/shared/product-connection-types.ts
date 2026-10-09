import type {PersonalWriteBoundary} from "@anyvia/contracts/types";
import type {DataPrincipal} from "./data-principal.js";
export type ProductProfileId="chatgpt-dot-plugin"|"grok-team-bot-mcp"|"meta-muse-connector";
export interface ProductFamilyBinding {familyId:string;installationId:string;installationLabel:string;principal:DataPrincipal;scope:string;expiresAt:number;available:boolean;providerEvidence:"owner_registered_unverified"}
export interface ProductConnectionAuthority {usesDatabase(db:unknown):boolean;ownerConnectionBinding(id:string,expected:PersonalWriteBoundary):ProductFamilyBinding;revokeOwnerConnectionAtomic<T>(id:string,expected:PersonalWriteBoundary,change:(time:number)=>T):T}
export interface ProductReceiptObservation {contextId:string;checkedAt:number;reports:Array<{id:string;report:"received"|"used";principalId:string;observedAt:number;evidence:"authenticated_principal_report"}>;disclosure:"not_sent"|"queued"|"unknown"|"handed_to_host";businessCompletion:"not_attested"}
export interface PersonalProductConnection {id:string;spaceId:string;profileId:ProductProfileId;label:string;revision:number;epoch:number;state:"linked"|"paused"|"removed";installationId:string;familyId:string;principal:DataPrincipal;expected:PersonalWriteBoundary;createdAt:number;updatedAt:number;officialIdentity:"unverified";defaultAgent:false;memorySharing:"none";historyImport:"none";receiptObservation:ProductReceiptObservation|null}
export const productProfiles=Object.freeze([
 {id:"chatgpt-dot-plugin",name:"ChatGPT dot",officialUrl:"https://learn.chatgpt.com/docs/dots/computers-and-apps",direction:"supported_plugin",accountStep:"在本人 dot 账户安装并启用允许的插件，再走真实 OAuth；本地安装名不能证明官方产品身份。",verification:"blocked_external"},
 {id:"grok-team-bot-mcp",name:"Grok Bot",officialUrl:"https://docs.x.ai/grok-bot/team-bots",direction:"remote_https_mcp",accountStep:"在真实 Team Bot 中配置独立 Remote HTTPS MCP；OAuth 每人身份与 Bot 共用凭据必须区分，不复用个人 Bot 推断。",verification:"blocked_external"},
 {id:"meta-muse-connector",name:"Meta Muse",officialUrl:"https://muse.ai/platform/docs",direction:"reviewed_connector",accountStep:"完成 Connector 平台审核与逐工具批准，再验证真实账户安装和调用；通用 MCP 测试不是审批证据。",verification:"blocked_external"}
] as const);
