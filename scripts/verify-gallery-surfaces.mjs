import { createServer } from 'node:http';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { join, resolve, extname } from 'node:path';
import { chromium } from 'playwright';
import assert from 'node:assert/strict';

const root=resolve('web/design-demos');
const out=resolve('artifacts/r6/consolidation-20260913/gallery');
process.argv.push('--gallery-only');
await mkdir(out,{recursive:true});
const server=createServer(async(req,res)=>{
  try {const pathname=new URL(req.url,'http://localhost').pathname;
    const path=resolve(root,'.'+pathname);if(!path.startsWith(root+'/')){res.writeHead(404).end();return;}
    const body=await readFile(path);res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml'})[extname(path)]||'application/octet-stream');res.end(body);
  }catch{res.writeHead(404).end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin=`http://127.0.0.1:${server.address().port}`;
let browser;
const checks=[];const errors=[];
try{
  browser=await chromium.launch({headless:true});
  const page=await browser.newPage({viewport:{width:1440,height:1150},serviceWorkers:'block'});
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  await page.goto(origin+'/approved-demo/index.html#devices');
  const devices=await page.locator('.device-choice').evaluateAll(nodes=>nodes.map(n=>n.dataset.value));
  assert.equal(devices.length,15);
  const shot=async(id,state)=>{await page.locator('.stage-device-slot').screenshot({path:join(out,`${id}-${state}.png`),style:".toasts{visibility:hidden}"});checks.push({device:id,state,screenshot:`${id}-${state}.png`});};
  for(const id of process.argv.includes('--gallery-only')||process.argv.includes('--layout-only')?[]:devices){
    await page.locator(`.device-choice[data-value="${id}"]`).click();
    const flow=async value=>page.locator(`.flow-controls [data-action="flow"][data-value="${value}"]`).click();
    await flow('pairing');assert.match(await page.locator('.device-screen').innerText(),/246 810/);await shot(id,'pairing');
    await page.locator(id==='oasis'?'.flow-controls [data-action="pair"]':'.device-screen [data-action="pair"]').click();
    await page.locator('#modalRoot [data-action="approve-pair"]').click();
    await flow('overview');
    await page.locator('[data-fixture-count]').selectOption('17');
    await shot(id,'overview-17');
    const before=await page.evaluate("({running:running(),waiting:waiting(),unread:unread()})");
    const task=page.locator('.device-screen [data-action="device-task"]').first();
    if(await task.count()){
      await task.click();await shot(id,'detail');
      const read=page.locator('.device-screen [data-action="read-task"]');
      if(await read.count()) {await read.click();const after=await page.evaluate("({running:running(),waiting:waiting(),unread:unread()})");assert.equal(after.running,before.running);assert.equal(after.waiting,before.waiting);assert.equal(after.unread,before.unread-1);}
      else assert.equal(await page.evaluate("unread()"),before.unread);
    }
    for(const state of ['calm','running','attention','back-usage','stale','recover']){await flow(state);await shot(id,state);if(state==='stale')assert.match(await page.locator('.device-screen').innerText(),/过期|旧值|历史/);}
    for(const used of ['0','42','100','132','unknown']) {await page.locator('[data-fixture-usage]').selectOption(used);const value=used==='unknown'?'—':used+'%';assert.ok((await page.locator('.device-screen').innerText()).includes(value));await shot(id,'usage-'+used);}
    await page.locator('[data-fixture-usage]').selectOption('42');await page.locator('.flow-controls [data-action="usage-window"]').click();assert.match(await page.locator('.device-screen').innerText(),/周|week/);await page.locator('.flow-controls [data-action="usage-window"]').click();
    await flow('reading');await shot(id,'reading');
    if(id!=='oasis'){await page.locator('.device-screen [data-action="reading-next"]').click();assert.match(await page.locator('.device-screen').innerText(),/2 \/ 3/);await page.locator('.device-screen [data-action="reading-back"]').click();await flow('reading');assert.match(await page.locator('.device-screen').innerText(),/2 \/ 3/);}
    await flow('back-usage');await page.locator('[data-action="toggle-offline"]').click();await shot(id,'offline-cache');
    await flow('no-cache');await shot(id,'offline-empty');assert.match(await page.locator('.device-screen').innerText(),/没有已授权缓存/);
    await flow('recover');await flow('large');await flow('orientation');await shot(id,'large-window');
    await page.locator('[data-action="confirm-revoke"]').click();await page.locator('#modalRoot [data-action="revoke"]').click();await shot(id,'revoked');assert.match(await page.locator('.device-screen').innerText(),/访问已撤销/);assert.doesNotMatch(await page.locator('.device-screen').innerText(),/Codex|42%/);
  }
  const gallery=['desktop','iphone','ipad','galaxy','android-pad','matepad','watch-s9','watch8','gt3','tab5','round','boox','oasis','scribe','q10'];
  for(const id of process.argv.includes('--layout-only')?[]:gallery){
    await page.goto(origin+'/octoooo-surfaces/'+id+'.html');
    const existing=await page.evaluate(()=>globalThis.OCTO_SCENES.map(s=>s.id).filter(id=>!id.startsWith('r6-')));
    for(const scene of existing){await page.evaluate(scene=>{globalThis.location.hash='#'+scene;},scene);await page.locator(`.scene[data-scene="${scene}"].active`).waitFor();await page.locator('.scene.active').screenshot({path:join(out,`gallery-${id}-${scene}.png`),style:'.rail,.r6-tools{visibility:hidden}'});checks.push({device:id,state:'gallery-'+scene});}
    await page.locator('.r6-tools [data-r6="unpair"]').click();await page.locator(id==='oasis'?'.r6-tools [data-r6="pair"]':'.scene.active [data-r6="pair"]').click();await page.locator('.scene[data-scene="r6-overview"].active').waitFor();
    for(const count of [0,1,16,17,100]){await page.locator('[data-r6-count]').selectOption(String(count));await page.locator('.scene[data-scene="r6-overview"].active').waitFor();assert.match(await page.locator('.scene.active').innerText(),new RegExp(count+' 项'));if(count===17){await page.locator(id==='oasis'?'.r6-tools [data-r6="page"][data-value="1"]':'.scene.active [data-r6="page"][data-value="1"]').click();assert.match(await page.locator('.scene.active').innerText(),/2 \/ /);}}
    await page.locator('[data-r6-count]').selectOption('17');if(id==='oasis')await page.evaluate(()=>{globalThis.location.hash='#r6-detail';});else await page.locator('.scene.active [data-r6="detail"]').first().click();await page.locator('.scene[data-scene="r6-detail"].active').waitFor();
    const read=page.locator('.scene.active [data-r6="read"]');if(await read.count()){const before=await page.locator('[data-r6-status]').innerText();await read.click();await read.click();const after=await page.locator('[data-r6-status]').innerText();assert.match(before,/3 运行中/);assert.match(after,/3 运行中/);assert.match(after,/1 未读/);}else assert.ok(['watch-s9','watch8','gt3','round','oasis','scribe','q10'].includes(id));
    for(const state of ['calm','running','attention','stale','recover']){await page.locator(`.r6-tools [data-r6="source"][data-value="${state}"]`).click();await page.locator('.scene[data-scene="r6-usage"].active').waitFor();await page.locator('.scene.active').screenshot({path:join(out,`gallery-${id}-r6-${state}.png`),style:'.rail,.r6-tools{visibility:hidden}'});checks.push({device:id,state:'gallery-r6-'+state});}
    for(const used of ['0','42','100','132','unknown']) {await page.locator('[data-r6-usage]').selectOption(used);await page.locator('.scene[data-scene="r6-usage"].active').waitFor();assert.ok((await page.locator('.scene.active').innerText()).includes(used==='unknown'?'—':used+'%'));checks.push({device:id,state:'gallery-usage-'+used});}await page.locator('[data-r6-usage]').selectOption('42');
    await page.locator('.r6-tools [data-r6="large"]').click();await page.locator('.scene.active').screenshot({path:join(out,`gallery-${id}-r6-large.png`),style:'.rail,.r6-tools{visibility:hidden}'});checks.push({device:id,state:'gallery-large'});await page.locator('.r6-tools [data-r6="large"]').click();
    if(id==='oasis')await page.evaluate(()=>{globalThis.location.hash='#r6-reading';});else {await page.locator('.scene.active [data-r6="window"]').click();await page.locator('.scene.active [data-r6="go"][data-value="reading"]').click();}await page.locator('.scene[data-scene="r6-reading"].active').waitFor();
    if(id!=='oasis'){await page.locator('.scene.active [data-r6="reading-next"]').click();await page.locator('.scene.active [data-r6="go"][data-value="usage"]').first().click();await page.locator('.scene[data-scene="r6-usage"].active').waitFor();assert.match(await page.locator('.scene.active').innerText(),/week/);}
    if(id==='q10'){await page.keyboard.press('2');await page.locator('.scene[data-scene="r6-overview"].active').waitFor();await page.keyboard.press('ArrowRight');assert.match(await page.locator('.scene.active').innerText(),/2 \/ /);await page.keyboard.press('1');}
    await page.locator('.r6-tools [data-r6="offline"]').click();await page.locator('.scene[data-scene="r6-offline"].active').waitFor();assert.match(await page.locator('.scene.active').innerText(),/历史快照/);if(id==='oasis')await page.locator('.r6-tools [data-r6="reconnect"]').click();else await page.locator('.scene.active [data-r6="reconnect"]').click();await page.locator('.r6-tools [data-r6="revoke"]').click();await page.locator('.scene[data-scene="r6-revoked"].active').waitFor();
    await page.evaluate(()=>{globalThis.location.hash='#r6-usage';});await page.locator('.scene[data-scene="r6-revoked"].active').waitFor();assert.doesNotMatch(await page.locator('.scene.active').innerText(),/42%|Codex/);
  }
  assert.deepEqual(errors,[]);
  await writeFile(join(out,process.argv.includes('--layout-only')?'layout-report.json':'report.json'),JSON.stringify({synthetic:true,checks,errors,passed:true},null,2));
  console.log(JSON.stringify({passed:true,checks:checks.length,devices:devices.length,output:out}));
} catch(error){await writeFile(join(out,process.argv.includes('--layout-only')?'layout-report.json':'report.json'),JSON.stringify({synthetic:true,checks,errors,passed:false,error:String(error)},null,2));throw error;}
finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
