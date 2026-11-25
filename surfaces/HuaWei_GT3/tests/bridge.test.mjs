import test from 'node:test';
import assert from 'node:assert/strict';
import { attachBridge, clearBridge, requestPage, receive } from '../watch/entry/src/main/js/MainAbility/common/bridge.js';
import {
  deriveWatchStandby,
  formatStandbyClock,
  resolveStandbyTap,
  standbyClockFontSize,
} from '../watch/entry/src/main/js/MainAbility/common/standby.js';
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
test('horology standby clock guard, font cap, and AOD orbit',()=>{
  const unsynced = formatStandbyClock(new Date('1970-01-01T00:00:00Z'));
  assert.equal(unsynced.synced, false);
  assert.equal(unsynced.clock, '--:--');
  assert.equal(unsynced.dateLine, '等待校时');

  const synced = formatStandbyClock(new Date(2026, 10, 16, 9, 5, 0));
  assert.equal(synced.synced, true);
  assert.equal(synced.clock, '09:05');
  assert.equal(synced.dateLine, '11月16日 周一');
  assert.ok(Math.abs(synced.orbitX) <= 3 && Math.abs(synced.orbitY) <= 3);

  assert.equal(standbyClockFontSize(0), 82);
  assert.equal(standbyClockFontSize(3), 88);
});
test('horology standby message grades E1/E2/E4/E5 and zero stale residue',()=>{
  const e2 = deriveWatchStandby({
    type: 'home.summary',
    payload: {
      scenario: 'pending_home',
      pending_count: 2,
      connection: { desktop: 'online', source: 'online' },
      freshness: { stale: false, status: 'fresh' },
      quota_hint: { account_label: 'Claude · work', used_pct: 64, status: 'fresh' },
    },
  }, false, false);
  assert.equal(e2.presenceText, '● 2 待确认');
  assert.equal(e2.presenceClass, 'dial-south-copper');
  assert.equal(e2.aodBeacon, true);
  assert.equal(e2.canOpenInbox, true);
  assert.equal(e2.quotaLine, 'Claude 64%');
  assert.equal(e2.quotaClass, 'dial-quota');

  const calmAndWarnQuota = deriveWatchStandby({
    type: 'home.summary',
    payload: {
      scenario: 'tasks_0',
      pending_count: 0,
      connection: { desktop: 'online', source: 'online' },
      freshness: { stale: false, status: 'fresh' },
      quota_hint: { account_label: 'Cursor · personal', used_pct: 95, status: 'fresh' },
    },
  }, false, false);
  assert.equal(calmAndWarnQuota.presenceText, '');
  assert.equal(calmAndWarnQuota.aodBeacon, false);
  assert.equal(calmAndWarnQuota.quotaClass, 'dial-quota-warn');

  const unknownQuota = deriveWatchStandby({
    type: 'home.summary',
    payload: {
      scenario: 'quota_edges',
      pending_count: 0,
      connection: { desktop: 'online', source: 'online' },
      freshness: { stale: false, status: 'fresh' },
      quota_hint: { account_label: 'Gemini · work', used_pct: null, status: 'unavailable' },
    },
  }, false, false);
  assert.equal(unknownQuota.quotaLine, 'Gemini —');
  assert.equal(unknownQuota.quotaClass, 'dial-quota-muted');

  const stale = deriveWatchStandby({
    type: 'home.summary',
    payload: {
      scenario: 'stale',
      pending_count: 0,
      connection: { desktop: 'online', source: 'online' },
      freshness: { stale: true, status: 'stale' },
      quota_hint: { account_label: 'Claude · work', used_pct: 92, status: 'stale' },
    },
  }, false, false);
  assert.equal(stale.presenceText, '旧采样');
  assert.equal(stale.dotClass, 'dial-dot-warn');

  const collision = deriveWatchStandby({
    type: 'home.summary',
    payload: {
      scenario: 'identity_collision',
      pending_count: 3,
      connection: { desktop: 'online', source: 'online' },
      freshness: { stale: false, status: 'fresh' },
      quota_hint: { account_label: 'Claude · work', used_pct: 50, status: 'fresh' },
    },
  }, false, false);
  assert.equal(collision.revokedOrCollision, true);
  assert.equal(collision.pendingNum, 0);
  assert.equal(collision.aodBeacon, false);
  assert.equal(collision.quotaLine, '');
  assert.equal(collision.canOpenInbox, false);

  const revoked = deriveWatchStandby({
    type: 'home.summary',
    payload: { revoked: true, pending_count: 4 },
  }, false, false);
  assert.equal(revoked.revokedOrCollision, true);
  assert.equal(revoked.presenceText, '');
  assert.equal(revoked.aodBeacon, false);
});
test('two-stage AOD wake swallows first tap, active glance routes directly to inbox',()=>{
  const firstWake = resolveStandbyTap({ mode: 'standby', aod: true, canOpenInbox: true }, 'presence');
  assert.equal(firstWake.mode, 'standby');
  assert.equal(firstWake.aod, false);
  assert.equal(firstWake.route, null);
  assert.equal(firstWake.resetAodTimer, true);

  const directInbox = resolveStandbyTap({ mode: 'standby', aod: false, canOpenInbox: true }, 'presence');
  assert.equal(directInbox.route, 'pages/inbox/index');

  const directQuota = resolveStandbyTap({ mode: 'standby', aod: false, canOpenInbox: true }, 'quota');
  assert.equal(directQuota.route, 'pages/quota/index');
});
