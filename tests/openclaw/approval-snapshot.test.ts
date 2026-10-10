import {test,expect} from 'vitest';
import {openClawApprovalSnapshot} from '../../apps/gateway/src/adapters/openclaw-approval-snapshot.js';
import {nativeHumanSourceIdentity,assertNativeHumanCanonical,nativeHumanSession,humanBindingSession} from '../../apps/gateway/src/modules/shared/native-human-identity.js';
const source={bootId:'boot',connectionId:'socket',deviceId:'device',sessionKey:'agent:main:owned',sessionId:'native-session',agentId:'main',runId:'native-run'};
const event=()=>({id:'native-request',createdAtMs:10,expiresAtMs:100,request:{command:'synthetic command, never executed',cwd:'/isolated',envKeys:['PUBLIC_TEST'],sessionKey:source.sessionKey,sessionId:null,agentId:'main',runId:'native-run',toolCallId:null,allowedDecisions:['deny','allow-once','allow-always']}});
test('UPGRADE.T08.702 authenticated full approval preserves nullable native identity and complete context without standing authority',()=>{
 const p=openClawApprovalSnapshot(source,event(),20);expect(p.nativeSessionId).toBeNull();expect(p.toolCallId).toBeNull();expect(p.request).toEqual(event().request);expect(p.choices).toEqual(['deny','allow-once']);expect(p.unsupportedChoices).toEqual(['allow-always']);
 const changed=event();changed.request.envKeys=['CHANGED'];expect(openClawApprovalSnapshot(source,changed,20).digest).not.toBe(p.digest);
 expect(()=>openClawApprovalSnapshot(source,{id:'native-request',commandText:'synthetic',expiresAtMs:100},20)).toThrow();
});
test('UPGRADE.T08.703 another run, forged session, expired or incomplete context cannot become a Human source',()=>{
 for(const request of [{...event().request,runId:'other'},{...event().request,sessionId:'other'},{...event().request,toolCallId:undefined},{...event().request,allowedDecisions:['allow-always']}])expect(()=>openClawApprovalSnapshot(source,{...event(),request},20)).toThrow();
 expect(()=>openClawApprovalSnapshot(source,event(),100)).toThrow('expired');
});
test('UPGRADE.T08.704 OpenClaw nullable identity suppression is lossless and legacy Codex canonical bytes remain unchanged',()=>{
 const ref={protocol:'openclaw-gateway',instanceEpoch:'instance',bootId:'boot',socketConnectionId:'socket',deviceId:'device',sessionKey:'agent:main:owned',nativeSessionId:null,runId:'run',requestId:'request',revision:1};
 const canonical=JSON.stringify(nativeHumanSourceIdentity('registered',ref));expect(()=>assertNativeHumanCanonical('registered',canonical)).not.toThrow();
 expect(nativeHumanSession(ref)).toBe(ref.sessionKey);expect(humanBindingSession({protocol:'openclaw-gateway',nativeSessionKey:ref.sessionKey})).toBe(ref.sessionKey);
 expect(()=>nativeHumanSourceIdentity('registered',{...ref,sessionId:'fabricated'})).toThrow();
 expect(JSON.stringify(nativeHumanSourceIdentity('registered',{instanceEpoch:'epoch',requestId:2,threadId:'thread',turnId:'turn',itemId:'item',revision:1}))).toBe('["human-native-v1","registered","epoch","number",2,"thread","turn","item"]');
 expect(canonical).not.toBe(JSON.stringify(nativeHumanSourceIdentity('registered',{...ref,nativeSessionId:'real-session'})));
});
