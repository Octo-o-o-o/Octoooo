import {it,expect} from 'vitest';
import {ControlledTrialCommandGate} from '../apps/gateway/src/gateway/controlled-host/controlled-trial-command-gate.js';
import {connectionTrialPrompt} from '../apps/gateway/src/adapters/sqlite/connection-trial-types.js';
const thread={method:'thread/start',params:{cwd:'/workspace',model:'public-model',sandbox:'read-only',approvalPolicy:'never',ephemeral:true}};
const turn={method:'turn/start',params:{threadId:'native-public-thread',approvalPolicy:'never',sandboxPolicy:{type:'readOnly',networkAccess:false},input:[{type:'text',text:connectionTrialPrompt,text_elements:[]}]}};
it('UPGRADE.T06.412 fixed public trial checks exact model/prompt and permits one bound native turn',()=>{
 const gate=new ControlledTrialCommandGate({modelId:'public-model',prompt:connectionTrialPrompt},()=>{});
 expect(()=>gate.check({...thread,params:{...thread.params,model:'other'}})).toThrow();gate.check(thread);gate.bindThread('native-public-thread');
 expect(()=>gate.check({...turn,params:{...turn.params,input:[{type:'text',text:'Read host secrets',text_elements:[]}]}})).toThrow();
 expect(()=>gate.check({...turn,params:{...turn.params,model:'other'}})).toThrow();
 gate.check(turn);expect(()=>gate.check(turn)).toThrow();expect(()=>gate.check({method:'turn/steer',params:{}})).toThrow();
});
it('UPGRADE.T06.413 original lease revocation and cross-thread substitution fail before native pipe write',()=>{
 let valid=true;const gate=new ControlledTrialCommandGate({modelId:'public-model',prompt:connectionTrialPrompt},()=>{if(!valid)throw Error('revoked');});
 expect(()=>gate.check(turn)).toThrow();gate.check(thread);gate.bindThread('native-public-thread');expect(()=>gate.check({...turn,params:{...turn.params,threadId:'foreign'}})).toThrow();valid=false;expect(()=>gate.check(turn)).toThrow('revoked');
});
