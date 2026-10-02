import { describe, it, expect } from '@ohos/hypium';
import { SyncCache, SnapshotPage, DeltaPage, SyncItem, usageLabel } from '../../../main/ets/model/SyncCache';
import { usageValueText, windowName } from '../../../main/ets/model/DisplayBoard';
import { GT3Protocol } from '../../../main/ets/model/GT3Protocol';
import { SurfaceState } from '../../../main/ets/model/SurfaceClient';
import { snapshotText, deltaText } from './GoldenData';
export default function tests(): void {
  describe('R6SharedContract', (): void => {
    it('moneyKeepsCurrencyAndDecimals',0,():void=>{
      const balance: SyncItem = {kind:'usage',id:'balance',value:{metric:'token_count',window:'money:balance:cny',value:12.34}};
      expect(usageLabel(balance)).assertEqual('¥12.34'); expect(usageValueText(balance)).assertEqual('¥12.34'); expect(windowName(balance)).assertEqual('余额');
      const today: SyncItem = {kind:'usage',id:'today',value:{metric:'token_count',window:'money:today:usd',value:0.12}};
      expect(usageLabel(today)).assertEqual('$0.12'); expect(usageValueText(today)).assertEqual('$0.12'); expect(windowName(today)).assertEqual('今日费用');
    });
    it('gt3RestrictedPaginationAndReceipt',0,():void=>{
      const protocol=new GT3Protocol();const state=new SurfaceState();state.connected=true;
      const pages=JSON.parse(snapshotText) as SnapshotPage[];state.items=pages[0].items.concat(pages[1].items);protocol.update(state);
      const first=protocol.respond({type:'view.request',request_id:'one',page:0})!;
      expect(first.total).assertEqual(53);expect(first.pages).assertEqual(18);
      expect(JSON.stringify(first).includes('原生合成事项')).assertFalse();
      const last=protocol.respond({type:'view.request',request_id:'last',page:17,snapshot:first.snapshot})!;
      expect(last.rows.length).assertEqual(2);
      protocol.respond({type:'receipt',request_id:'receipt',page:0,snapshot:first.snapshot});
      expect(protocol.receipts).assertEqual(1);expect(state.items[0].value.status).assertEqual(pages[0].items[0].value.status);
      state.connected=false;protocol.update(state);expect(protocol.respond({type:'view.request',request_id:'clear',page:0})!.total).assertEqual(0);
      let rejected=false;try{protocol.respond({type:'activity.read',request_id:'bad',page:0});}catch(_){rejected=true;}expect(rejected).assertTrue();
      const notice=protocol.notice();expect(notice[0].length).assertLarger(0);expect(notice[1].includes('暂无事项')||notice[1].includes('项')||notice[1].length>0).assertTrue();
    });
    it('sharedPagesReadAndRevoke', 0, (): void => {
      const pages = JSON.parse(snapshotText) as SnapshotPage[]; const delta = JSON.parse(deltaText) as DeltaPage;
      const now = Date.parse(pages[0].expires_at)-1000;const cache = new SyncCache();const e = cache.invalidate();
      expect(pages.length).assertEqual(2);expect(cache.snapshot(pages[0],e,now)).assertTrue();expect(cache.items().length).assertEqual(0);
      expect(cache.snapshot(pages[1],e,now)).assertTrue();expect(cache.items().length).assertEqual(53);
      const source = JSON.stringify(cache.items().find((item): boolean => item.kind === 'source'));
      expect(cache.delta(delta,e,cache.cursor!)).assertTrue();
      expect(cache.items().find((item): boolean => item.id === '00000000-0000-4000-8000-000000000001')?.value.status).assertEqual('read');
      expect(JSON.stringify(cache.items().find((item): boolean => item.kind === 'source'))).assertEqual(source);
      cache.invalidate();expect(cache.snapshot(pages[0],e,now)).assertFalse();expect(cache.items().length).assertEqual(0);
    });
    it('missingPageAndGapClear',0,():void=>{
      const pages = JSON.parse(snapshotText) as SnapshotPage[];const delta = JSON.parse(deltaText) as DeltaPage;
      const now = Date.parse(pages[0].expires_at)-1000;const cache = new SyncCache();
      expect(cache.snapshot(pages[1],cache.epoch,now)).assertFalse();
      pages.forEach((page:SnapshotPage):void=>{expect(cache.snapshot(page,cache.epoch,now)).assertTrue();});
      delta.from = -1;expect(cache.delta(delta,cache.epoch,cache.cursor!)).assertFalse();expect(cache.items().length).assertEqual(0);
    });
    it('duplicateAndCrossGrantClear',0,():void=>{
      const pages = JSON.parse(snapshotText) as SnapshotPage[];const now=Date.parse(pages[0].expires_at)-1000;const cache=new SyncCache();
      expect(cache.snapshot(pages[0],cache.epoch,now)).assertTrue();pages[1].authorization='changed';
      expect(cache.snapshot(pages[1],cache.epoch,now)).assertFalse();expect(cache.items().length).assertEqual(0);
      const fresh = JSON.parse(snapshotText) as SnapshotPage[];expect(cache.snapshot(fresh[0],cache.epoch,now)).assertTrue();
      fresh[1].items[0]=fresh[0].items[0];expect(cache.snapshot(fresh[1],cache.epoch,now)).assertFalse();
    });
    it('removeAndCallerMutation',0,():void=>{
      const pages=JSON.parse(snapshotText) as SnapshotPage[];const now=Date.parse(pages[0].expires_at)-1000;const cache=new SyncCache();
      pages.forEach((page:SnapshotPage):void=>{expect(cache.snapshot(page,cache.epoch,now)).assertTrue();});
      const first=cache.items()[0];const title=first.value.title;first.value.title='mutated';expect(cache.items()[0].value.title).assertEqual(title);
      const delta:DeltaPage={schema_version:'1.2.0',authorization:cache.authorization!,from:cache.sequence,through:cache.sequence+1,changes:[{sequence:cache.sequence+1,kind:first.kind,id:first.id,operation:'remove'}],cursor:'removed',has_more:false};
      expect(cache.delta(delta,cache.epoch,cache.cursor!)).assertTrue();expect(cache.items().length).assertEqual(52);
    });
  });
}
