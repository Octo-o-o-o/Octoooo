import {test,expect} from 'vitest';
import {validateHistory} from '../apps/gateway/src/adapters/opencode-history.js';
const session='ses_synthetic';
const event=(seq:number)=>({id:'evt_synthetic_'+seq,type:'session.next.text.ended',durable:{aggregateID:session,seq,version:1},data:{timestamp:1,sessionID:session,assistantMessageID:'msg_synthetic',textID:'text_synthetic',text:'Synthetic source, not live inference'}});
test('UPGRADE.T06.967 bounded native history accepts filtered sequence gaps without inventing completion',()=>{
 const result=validateHistory(session,2,{data:[event(4),event(9)],hasMore:false});expect(result.candidateCursor).toBe(9);expect(result.events).toHaveLength(2);expect(result).not.toHaveProperty('completed');
 expect(validateHistory(session,9,{data:[],hasMore:false}).candidateCursor).toBe(9);
});
test('UPGRADE.T06.968 native history rejects cross-session, duplicate, unsafe and non-progressing pages',()=>{
 for(const events of [[event(2)],[event(4),event(4)],[event(5),event(4)],[{...event(4),durable:undefined}],[{...event(4),durable:{aggregateID:'ses_other',seq:4,version:1}}],[event(Number.MAX_SAFE_INTEGER+1)]])expect(()=>validateHistory(session,2,{data:events,hasMore:false})).toThrow();
 expect(()=>validateHistory(session,0,{data:[],hasMore:true})).toThrow();expect(()=>validateHistory(session,0,{data:Array.from({length:101},(_,i)=>event(i+1)),hasMore:false})).toThrow();
});
