import {readFile,writeFile} from 'node:fs/promises';
const r=new URL('./dist/',import.meta.url);
const reach=`<section class="region reach-region" id="reach" aria-labelledby="reach-title"><div class="shell"><div class="chapter"><span>05 / CONNECT &amp; EXECUTE</span><span>入口随你，执行各就其位。</span></div><div class="section-heading"><h2 id="reach-title">随处连接，<br><em>处处执行。</em></h2><p>从手边的设备交代，<br>在合适的设备与工作环境里完成。<br>同一个分身，接住事情的前后。</p></div><div class="reach-explained"><article><span class="tiny-index">随处 · 连接入口</span><h3>你在哪里，都能交代。</h3><p>在家、在路上，或在另一座城市，用手机、手表、电脑、音箱或汽车等已接入设备，联系同一个分身。</p><p>承载分身的设备本机也能直接使用。换个入口，仍能接着交代、查看进展、回应需要你决定的事。</p></article><article><span class="tiny-index">处处 · 执行环境</span><h3>事情在哪里，就在哪里办。</h3><p>连接本机、自己的其他电脑或远程主机上的 Agent 与工作环境，让任务在拥有所需文件、工具和权限的地方执行。</p><p>专业工作由对应 Agent 完成，分身负责传递交代、在授权内回应，并把进展与结果记回同一份事项。</p></article></div><div class="reach-foot"><b>从手机交代，让工作电脑上的 Agent 接着办。</b><span>按已配置的连接与授权执行；相关设备、节点和工作方需在线，<br>网络可达并完成配对。不同入口与执行能力依具体接入而定。</span></div></div></section>`;
for(const f of ['index.html','final.html','final/index.html']){
 let h=await readFile(new URL(f,r),'utf8');
 h=h.replace(/<section class="region reach-region"[\s\S]*?(?=<section class="region privacy-region")/,reach);
 h=h.replace(/<div class="privacy-layout"><div class="privacy-map"[\s\S]*?(?=<div class="privacy-principles">)/,'<p class="privacy-local-statement">完全本地，远程直连也不经过中转服务器。<small>个人资料库留在你自己的设备；私有直连无需 Anyvia 云端转发。外部 Agent 仅接收你授权的必要资料。</small></p><div class="privacy-layout privacy-text-only">');
 await writeFile(new URL(f,r),h);
}
