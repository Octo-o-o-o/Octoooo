import type {PersonalAttentionRule,PersonalAttentionReason} from "@anyvia/contracts/types";
import {ClientError} from "../../shared/client-error.js";

const integer=(v:unknown,min:number,max:number):v is number=>Number.isSafeInteger(v)&&Number(v)>=min&&Number(v)<=max;
function exact(value:unknown,keys:string[]):asserts value is Record<string,unknown>{
 if(!value||typeof value!=="object"||Array.isArray(value)||Object.getPrototypeOf(value)!==Object.prototype||Object.keys(value).sort().join()!==[...keys].sort().join())throw new ClientError("提醒规则字段无效",400);
}
export function validateAttentionRule(input:unknown):PersonalAttentionRule {
 exact(input,["enabled","timeZone","quiet","urgentDeadline","maxPerHour","mergeMinutes"]);
 if(typeof input.enabled!=="boolean"||typeof input.timeZone!=="string"||input.timeZone.length>100||!input.timeZone||!integer(input.maxPerHour,0,60)||!integer(input.mergeMinutes,0,60))throw new ClientError("提醒规则无效",400);
 // Store an explicit supported timezone, never the server's implicit local zone.
 try {new Intl.DateTimeFormat("en-US",{timeZone:input.timeZone}).format(0);} catch {throw new ClientError("时区不可用",400);}
 if(input.quiet!==null){exact(input.quiet,["days","startMinute","endMinute"]);const q=input.quiet;
  if(!Array.isArray(q.days)||q.days.length<1||q.days.length>7||new Set(q.days).size!==q.days.length||q.days.some(d=>!integer(d,0,6))||!integer(q.startMinute,0,1439)||!integer(q.endMinute,0,1439)||q.startMinute===q.endMinute)throw new ClientError("静默时段无效；开始和结束不能相同",400);
 }
 if(input.urgentDeadline!==null){exact(input.urgentDeadline,["withinMinutes"]);if(!integer(input.urgentDeadline.withinMinutes,1,1440))throw new ClientError("紧急例外期限无效",400);}
 return structuredClone(input) as unknown as PersonalAttentionRule;
}
export const defaultAttentionRule=():PersonalAttentionRule=>({enabled:false,timeZone:"UTC",quiet:null,urgentDeadline:null,maxPerHour:6,mergeMinutes:5});

/** Evaluate UTC instants in the configured zone; never invert ambiguous local
 * clock strings. Both repeated DST hours obey quiet time. Overnight weekday
 * selection refers to the day on which the quiet period starts. */
export function attentionQuiet(time:number,rule:PersonalAttentionRule):boolean {
 if(!rule.quiet)return false;
 const p=new Intl.DateTimeFormat("en-US",{timeZone:rule.timeZone,weekday:"short",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(time);
 const value=(type:string)=>p.find(x=>x.type===type)?.value;
 const day=["Sun","Mon","Tue","Wed","Thu","Fri","Sat"].indexOf(value("weekday")??""),minute=Number(value("hour"))*60+Number(value("minute")),q=rule.quiet;
 if(day<0||!integer(minute,0,1439))throw new ClientError("无法确定提醒时区",422);
 if(q.startMinute<q.endMinute)return q.days.includes(day)&&minute>=q.startMinute&&minute<q.endMinute;
 return minute>=q.startMinute?q.days.includes(day):minute<q.endMinute&&q.days.includes((day+6)%7);
}
export interface AttentionFacts {resolved:boolean;read:boolean;later:boolean;deadline:number|null;canExpire:boolean}
export function decideAttention(rule:PersonalAttentionRule,facts:AttentionFacts,time:number,clockForward:boolean,quarantined:boolean):{reason:PersonalAttentionReason;urgent:boolean} {
 if(facts.resolved)return{reason:"resolved",urgent:false};
 if(facts.canExpire&&facts.deadline!==null&&facts.deadline<=time)return{reason:"expired",urgent:false};
 if(facts.read)return{reason:"already_read",urgent:false};
 if(facts.later)return{reason:"later",urgent:false};
 if(quarantined)return{reason:"quarantined",urgent:false};
 if(!rule.enabled)return{reason:"disabled",urgent:false};
 if(!clockForward)return{reason:"clock_uncertain",urgent:false};
 const urgent=rule.urgentDeadline!==null&&facts.deadline!==null&&facts.deadline>time&&facts.deadline-time<=rule.urgentDeadline.withinMinutes*60000;
 return{reason:attentionQuiet(time,rule)&&!urgent?"quiet":"eligible",urgent};
}
