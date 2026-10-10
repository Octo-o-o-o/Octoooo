import {describe,it,expect} from "vitest";
import {attentionQuiet,decideAttention,validateAttentionRule,defaultAttentionRule} from "../../apps/gateway/src/modules/personal/domain/attention-policy.js";
const facts={resolved:false,read:false,later:false,deadline:null,canExpire:true};
describe("Owner attention rules",()=>{
 it("UPGRADE.T09.100 repeated DST hour stays quiet, spring gap has no invented time",()=>{
  const rule=validateAttentionRule({...defaultAttentionRule(),enabled:true,timeZone:"America/New_York",quiet:{days:[0],startMinute:60,endMinute:120}});
  expect(attentionQuiet(Date.parse("2026-11-01T05:30:00Z"),rule)).toBe(true);
  expect(attentionQuiet(Date.parse("2026-11-01T06:30:00Z"),rule)).toBe(true);
  expect(attentionQuiet(Date.parse("2026-11-01T07:00:00Z"),rule)).toBe(false);
  expect(attentionQuiet(Date.parse("2026-03-08T06:59:59Z"),rule)).toBe(true);
  expect(attentionQuiet(Date.parse("2026-03-08T07:00:00Z"),rule)).toBe(false);
 });
 it("UPGRADE.T09.101 overnight quiet belongs to starting weekday",()=>{
  const rule=validateAttentionRule({...defaultAttentionRule(),quiet:{days:[5],startMinute:22*60,endMinute:7*60}});
  expect(attentionQuiet(Date.parse("2026-10-09T23:00:00Z"),rule)).toBe(true);
  expect(attentionQuiet(Date.parse("2026-10-10T06:59:00Z"),rule)).toBe(true);
  expect(attentionQuiet(Date.parse("2026-10-10T07:00:00Z"),rule)).toBe(false);
  expect(attentionQuiet(Date.parse("2026-10-10T23:00:00Z"),rule)).toBe(false);
 });
 it("UPGRADE.T09.102 imminent expiry does not authorize bypassing quiet",()=>{
  const now=Date.parse("2026-10-09T23:00:00Z"),rule=validateAttentionRule({...defaultAttentionRule(),enabled:true,quiet:{days:[5],startMinute:22*60,endMinute:7*60}}),f={...facts,deadline:now+60000};
  expect(decideAttention(rule,f,now,true,false)).toEqual({reason:"quiet",urgent:false});
  expect(decideAttention({...rule,urgentDeadline:{withinMinutes:5}},f,now,true,false)).toEqual({reason:"eligible",urgent:true});
  expect(decideAttention(rule,f,now+60000,true,false)).toEqual({reason:"expired",urgent:false});
 });
 it("UPGRADE.T09.103 exception cannot override disabled, clock uncertainty or restore quarantine",()=>{
  const now=100000,rule={...defaultAttentionRule(),urgentDeadline:{withinMinutes:5}},f={...facts,deadline:now+60000};
  expect(decideAttention(rule,f,now,true,false).reason).toBe("disabled");
  expect(decideAttention({...rule,enabled:true},f,now,false,false).reason).toBe("clock_uncertain");
  expect(decideAttention({...rule,enabled:true},f,now,true,true).reason).toBe("quarantined");
 });
 it("UPGRADE.T09.104 read/later is attention only; an overdue responsibility is not expired",()=>{
  const rule={...defaultAttentionRule(),enabled:true},f={...facts,deadline:1,canExpire:false};
  expect(decideAttention(rule,f,100,true,false).reason).toBe("eligible");
  expect(decideAttention(rule,{...f,read:true},100,true,false).reason).toBe("already_read");
  expect(decideAttention(rule,{...f,later:true},100,true,false).reason).toBe("later");
  expect(f.resolved).toBe(false);
 });
 it("UPGRADE.T09.105 malformed / expansive / implicit timezone policy rejected",()=>{
  for(const patch of [{timeZone:""},{timeZone:"not/a-zone"},{maxPerHour:61},{mergeMinutes:-1},{autoApprove:true},{quiet:{days:[1,1],startMinute:0,endMinute:1}},{quiet:{days:[0],startMinute:0,endMinute:0}},{urgentDeadline:{withinMinutes:1441}}])expect(()=>validateAttentionRule({...defaultAttentionRule(),...patch})).toThrow();
 });
});
