import {pinnedPriceEvidence,assertPinnedPriceEvidence} from "./model-price-evidence.js";
import {createHash} from 'node:crypto';
import {ClientError} from './client-error.js';

/** Deployment compiler input. This is never accepted from an Owner request body. */
export interface OpenCodeTargetConfiguration {
  recipientId:string;
  credentialReferenceDigest:string;
  maxOutputTokens:number;
  maxCostMicros:number;
}
export type {PersonalOpenCodeModelTarget as OpenCodeModelTarget} from '@anyvia/contracts/types';
import type {PersonalOpenCodeModelTarget as OpenCodeModelTarget} from '@anyvia/contracts/types';
// Fixed dated model, not an alias. Prices reviewed against the official model and pricing pages.
// At most 200K input at the conservative 1-hour cache-write rate ($2/MTok), plus output $5/MTok.
// Reject every extra paid server feature, geography/tier selection, and unknown request field.
// This ceiling is pre-tax API usage, not an assurance about the account's complete invoice.
const PRICE_VERSION=pinnedPriceEvidence.version;
const PRICE_EXPIRY=pinnedPriceEvidence.expiresAt;
const hex=/^[a-f0-9]{64}$/;
function denied(message:string):never {throw new ClientError(message,422);}
export function compileOpenCodeModelTarget(config:OpenCodeTargetConfiguration,time:number):OpenCodeModelTarget {
  try{assertPinnedPriceEvidence(pinnedPriceEvidence,time);}catch{denied("OpenCode price evidence unavailable or expired; renew official pricing evidence");}
  if(!config||Object.keys(config).sort().join(',')!=='credentialReferenceDigest,maxCostMicros,maxOutputTokens,recipientId'||!Number.isSafeInteger(time)||time<0||time>=PRICE_EXPIRY)denied('OpenCode price evidence unavailable or expired');
  if(typeof config.recipientId!=='string'||!/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,127}$/.test(config.recipientId)||!hex.test(config.credentialReferenceDigest)||!Number.isSafeInteger(config.maxOutputTokens)||config.maxOutputTokens<1||config.maxOutputTokens>64000||!Number.isSafeInteger(config.maxCostMicros))denied('OpenCode target configuration invalid');
  const bound=400000+5*config.maxOutputTokens;
  if(config.maxCostMicros<bound||config.maxCostMicros>1000000)denied('OpenCode budget does not cover the conservative single-request ceiling');
  return {kind:'anthropic_messages_v1',providerId:'anthropic',modelId:'claude-haiku-4-5-20251001',variant:'default',origin:'https://api.anthropic.com',path:'/v1/messages',recipientId:config.recipientId,credentialReferenceDigest:config.credentialReferenceDigest,accountEvidence:'not_verified',billing:{kind:'api_usd',priceVersion:PRICE_VERSION,expiresAt:PRICE_EXPIRY,maxRequests:1,maxInputTokens:200000,maxOutputTokens:config.maxOutputTokens,maxCostMicros:bound}};
}
export function openCodeTargetDigest(target:OpenCodeModelTarget):string{return createHash('sha256').update(JSON.stringify(target)).digest('hex');}
export function assertOpenCodeModelTarget(target:OpenCodeModelTarget,time:number):void {
  if(!target||!target.billing)denied('OpenCode model target missing');
  const expected=compileOpenCodeModelTarget({recipientId:target.recipientId,credentialReferenceDigest:target.credentialReferenceDigest,maxOutputTokens:target.billing.maxOutputTokens,maxCostMicros:target.billing.maxCostMicros},time);
  if(JSON.stringify(target)!==JSON.stringify(expected))denied('OpenCode model or recipient binding changed');
}
/** Validate the actual native-agent request immediately before the sole Dispatch writer guard.
 * No mutation, fallback, redirect, refresh, or automatic retry is allowed here. */
export function inspectOpenCodeModelRequest(target:OpenCodeModelTarget,body:Buffer,time:number):void {
  assertOpenCodeModelTarget(target,time);
  if(body.length===0||body.length>1048576)denied('OpenCode model request exceeds bound');
  let value:unknown;try{value=JSON.parse(body.toString('utf8'));}catch{denied('OpenCode model request invalid');}
  if(!value||typeof value!=='object'||Array.isArray(value))denied('OpenCode model request invalid');
  const data=value as Record<string,unknown>;
  const allowed=new Set(['model','max_tokens','messages','system','stream','temperature','top_p','top_k','stop_sequences','metadata','tools','tool_choice','thinking','service_tier']);
  if(Object.keys(data).some(k=>!allowed.has(k))||data.model!==target.modelId||!Number.isSafeInteger(data.max_tokens)||Number(data.max_tokens)<1||Number(data.max_tokens)>target.billing.maxOutputTokens||data.stream!==true||data.service_tier!==undefined&&data.service_tier!=='standard_only'||!Array.isArray(data.messages)||data.messages.length===0)denied('OpenCode actual request differs from frozen target');
  // Custom tools are local definitions; all executable permissions remain separately denied by the native/OS scope.
  if(data.tools!==undefined&&(!Array.isArray(data.tools)||data.tools.length>64||data.tools.some(tool=>!tool||typeof tool!=='object'||Array.isArray(tool)||Object.keys(tool).some(k=>!['name','description','input_schema','cache_control'].includes(k)))))denied('OpenCode paid or unknown server tool is not compiled');
  // All nested typed content is limited to text/cache metadata/local tool descriptions. In particular,
  // remote URL documents/images, server-tool use, containers and connectors cannot add paid effects.
  const stack:unknown[]=[data];let nodes=0;
  while(stack.length){const item=stack.pop();if(++nodes>32768)denied('OpenCode request structure exceeds bound');if(!item||typeof item!=='object')continue;
    if(Array.isArray(item)){stack.push(...item);continue;}
    const row=item as Record<string,unknown>;
    if('url' in row||'container' in row||'mcp_servers' in row||'inference_geo' in row)denied('OpenCode remote content or paid extension is unsupported');
    if(row.type!==undefined&&typeof row.type==='string'&&!['text','ephemeral','object','string','number','integer','boolean','array','null','tool_use','tool_result','enabled','disabled','adaptive','auto','any','tool'].includes(row.type))denied('OpenCode content type is unsupported');
    stack.push(...Object.values(row));
  }
}
