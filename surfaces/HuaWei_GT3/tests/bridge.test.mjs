import test from 'node:test';
import assert from 'node:assert/strict';
import { attachBridge, clearBridge, requestPage, receive } from '../watch/entry/src/main/js/MainAbility/common/bridge.js';
test('correlated page, expiry, receipt only, generation clear',()=>{
  const sent=[];let stopped=false;let receiver;
  attachBridge({start(cb){receiver=cb},send(text){sent.push(JSON.parse(text))},stop(){stopped=true}});
  let page;requestPage(0,p=>page=p,()=>{});
  const response={schema:'octoooo.gt3.v1',type:'view.page',request_id:sent[0].request_id,snapshot:'s',page:0,pages:18,total:53,rows:[{title:'有事项待查看'},{title:'有事项待查看'},{title:'订阅用量'}],connected:true,expires_at:Date.now()+30000};
  assert.equal(receive(JSON.stringify({...response,request_id:'wrong'})),false);
  assert.equal(receive(JSON.stringify({...response,expires_at:1})),false);
  assert.equal(receive(JSON.stringify(response)),true);assert.equal(page.total,53);
  assert.equal(sent[1].type,'receipt');assert.equal(sent.some(x=>x.type==='activity.read'),false);
  requestPage(1,()=>assert.fail('late page accepted'),()=>{});clearBridge();
  receiver(JSON.stringify({...response,page:1,request_id:sent[2].request_id}));assert.equal(stopped,true);
});
test('unavailable SDK is explicit, no synthetic fallback',()=>{
  clearBridge();let reason='';requestPage(0,()=>assert.fail('invented page'),r=>reason=r);
  assert.match(reason,/SDK/);
});
