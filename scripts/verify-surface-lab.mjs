/* global document */
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

const output = resolve('artifacts/r6/surface-lab');
mkdirSync(output, { recursive: true });
const url = pathToFileURL(resolve('web/design-demos/approved-demo/surface-lab.html'));
const profiles = [['web',1440,900],['iphone',420,912],['ipad',1194,834],['harmony',880,1320],['android',412,915],['androidpad',1280,800],['watch',198,242],['wear',240,240],['gt3',233,233],['tab5',1280,720],['round',466,466],['boox',632,840],['oasis',536,724],['scribe',930,1240],['q10',360,360]];
const scenes = ['baseline','calm','running','attention','reading','stale','recovered','pair','empty'];
const browser = await chromium.launch({ headless: true });
const results = [];
try {
  for (const [device,width,height] of profiles) {
    const context = await browser.newContext({ viewport: { width,height } });
    const page = await context.newPage();
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    for (const scene of scenes) {
      await page.goto(`${url}?standalone=1&device=${device}&scenario=${scene}`);
      assert.equal(await page.locator('#screen').getAttribute('data-device'), device);
      if (['watch','wear','gt3','round','boox','oasis','scribe','q10'].includes(device)) {
        assert.equal(await page.locator('#screen [data-action="mark-read"]').count(), 0);
        assert.equal((await page.locator('#screen').innerText()).includes('跨设备同步方案需要你确认'), false);
      }
      if (scene === 'stale') assert.match(await page.locator('#screen').innerText(), /过期/);
      if (device === 'oasis') assert.equal(await page.locator('#screen button').count(), 0);
      await page.screenshot({ path: `${output}/${device}-${scene}.png` });
      results.push({ device,scene,width,height,screenshot:`${device}-${scene}.png` });
    }
    for (const text of [1,2]) for (const layout of ['portrait','landscape','split']) {
      let w=width,h=height;
      if(layout==='portrait'&&w>h)[w,h]=[h,w];
      if(layout==='landscape'&&h>w)[w,h]=[h,w];
      if(layout==='split')w=Math.min(w,540);
      await page.setViewportSize({width:w,height:h});
      await page.goto(`${url}?standalone=1&device=${device}&layout=${layout}&text=${text}`);
      assert.equal(await page.locator('#screen').evaluate(e=>e.scrollWidth>e.clientWidth+1),false);
      await page.screenshot({path:`${output}/${device}-${layout}-${text}.png`});
      results.push({device,layout,text,width:w,height:h,screenshot:`${device}-${layout}-${text}.png`});
    }
    assert.deepEqual(errors, []);
    await context.close();
  }
  const context = await browser.newContext({ viewport:{width:1600,height:1000} });
  const page = await context.newPage();
  await page.goto(`${url}?device=iphone`);
  for (const count of [0,1,16,17,100]) {
    await page.selectOption('#count',String(count));
    const ids = new Set();
    while(true) {
      for(const id of await page.locator('#screen [data-action="detail"]').evaluateAll(es=>es.map(e=>e.dataset.id)))ids.add(id);
      const next=page.locator('#screen [data-action="next"]');
      if(await next.isDisabled())break;
      await next.click();
    }
    assert.equal(ids.size,count);
  }
  await page.goto(`${url}?device=iphone`);
  await page.locator('#screen [data-action="detail"]').first().click();
  assert.match(await page.locator('#screen').innerText(),/查看详情不会自动标读/);
  await page.locator('.lab [data-action="fail-next"]').click();
  await page.locator('#screen [data-action="mark-read"]').click();
  await page.waitForFunction(()=>document.querySelector('#screen').textContent.includes('同步失败'));
  await page.locator('#screen [data-action="mark-read"]').click();
  await page.waitForFunction(()=>document.querySelector('#screen').textContent.includes('已读已同步'));
  assert.match(await page.locator('#screen').innerText(),/仍需原工具确认/);
  await page.locator('.lab [data-action="offline"]').click();
  assert.equal(await page.locator('#screen [data-action="dismiss"]').isDisabled(),true);
  await page.locator('.lab [data-action="revoke"]').click();
  assert.match(await page.locator('#screen').innerText(),/访问已撤销/);
  assert.doesNotMatch(await page.locator('#screen').innerText(),/跨设备同步方案/);
  await page.locator('#screen [data-action="approve"]').click();
  await page.selectOption('#device','q10');
  await page.locator('#screen [data-action="tasks"]').click();
  await page.locator('#screen h1').click();
  const before=await page.locator('#screen .pagination span').innerText();
  await page.keyboard.press('n');
  assert.notEqual(await page.locator('#screen .pagination span').innerText(),before);
  await context.close();
  writeFileSync(`${output}/results.json`,JSON.stringify({checkedAt:new Date().toISOString(),mode:'synthetic-browser-only',screenshots:results,interactions:['0/1/16/17/100 pagination','explicit read failure/retry','source status unchanged','offline mutation disabled','revoke clears display','re-pair','Q10 keyboard'],status:'pass'},null,2));
  console.log(JSON.stringify({status:'pass',screenshots:results.length,report:`${output}/results.json`}));
} finally { await browser.close(); }
