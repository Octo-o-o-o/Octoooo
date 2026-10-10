import {test,expect} from 'vitest';
import {operationRequest,operationResponse,opencodeContractIdentity} from '../apps/gateway/src/adapters/opencode-contract.js';
import fixture from './fixtures/opencode-native-response.json' with {type:'json'};
test('UPGRADE.T06.960 recorded actual OpenCode binary responses satisfy its independently fetched runtime contract',()=>{
 expect(opencodeContractIdentity.schemaSHA256).toBe(fixture.schemaSHA256);
 expect(operationResponse('global.health',200,fixture.health).ok).toBe(true);
 for(const [operation,value] of [['v2.agent.list',fixture.agents],['v2.session.create',fixture.created],['v2.session.get',fixture.session],['v2.session.permission.list',fixture.pending],['v2.session.permission.reply',fixture.reply],['v2.session.permission.get',fixture.permissionAfter]] as const)expect(operationResponse(operation,value.status,value.data).ok).toBe(value.status<300);
});
test('UPGRADE.T06.961 source paths and answers reject injection or invented approval semantics',()=>{
 const sessionID=fixture.created.data.data.id,requestID=fixture.pending.data.data[0]!.id;
 const request=operationRequest('v2.session.permission.reply',{sessionID,requestID},{reply:'reject'});
 expect(request.path).toBe('/api/session/'+sessionID+'/permission/'+requestID+'/reply');
 expect(()=>operationRequest('v2.session.permission.reply',{sessionID:sessionID+'/../../auth',requestID},{reply:'reject'})).toThrow();
 expect(()=>operationRequest('v2.session.permission.reply',{sessionID,requestID},{reply:'acceptForSession'})).toThrow();
 expect(()=>operationRequest('v2.session.permission.reply',{sessionID,requestID},{reply:'once',bypass:true})).toThrow();
 expect(()=>operationRequest('v2.session.permission.reply',{sessionID,requestID,otherAccount:'x'},{reply:'once'})).toThrow();
});
test('UPGRADE.T06.962 malformed or empty acknowledgments cannot silently become task completion',()=>{
 expect(()=>operationResponse('v2.session.permission.reply',200,{completed:true})).toThrow();
 expect(()=>operationResponse('v2.session.permission.reply',204,{completed:true})).toThrow();
 expect(()=>operationResponse('v2.session.permission.list',200,{data:[{id:'per_x'}]})).toThrow();
 expect(operationResponse('v2.session.permission.get',404,fixture.permissionAfter.data).ok).toBe(false);
});
