import {readFile,writeFile} from 'node:fs/promises';
const r=new URL('./',import.meta.url);
let h=await readFile(new URL('dist/v4.html',r),'utf8');
const first=`<div class="wrap"><section class="opening" aria-labelledby="hero-title">
<div class="opening-copy"><h1 id="hero-title">让一台设备，<br>成为你的<em>AI 分身。</em></h1><p class="opening-lead">记得你的习惯，带着你的授权，<br>替你处理日常来回，把事情的前后记下来。</p><a class="opening-cta" href="#story">看看它如何替你接着办 <span>⟶</span></a><p class="opening-note">做事，仍用你正在用的 Agent。</p></div>
<div class="personal-scene" role="group" aria-label="自己的设备承载个人分身，在授权内与原来的 Agent 协作，无法回答或需新授权时再找你。">
<svg class="scene-connections" viewBox="0 0 637 660" aria-hidden="true"><g fill="none" stroke="#b76546" stroke-width="1.3"><path d="M251 165V61Q251 32 278 32H405"/><path d="m396 26 9 6-9 6"/><path d="M502 60V97Q502 123 480 123H450Q430 123 430 148V185"/><path d="m424 176 6 9 6-9"/></g><g fill="none" stroke="#202320" stroke-width="1.5"><rect x="422" y="9" width="18" height="17" rx="2"/><rect x="413" y="33" width="18" height="17" rx="2"/><rect x="437" y="33" width="18" height="17" rx="2"/><path d="M431 26v5m-10 0h26"/></g></svg>
<div class="scene-agent"><strong>你原来的 Agent</strong><small>执行专业工作</small></div><span class="scene-call">调用 / 代答</span><span class="scene-return">结果 / 追问</span>
<div class="folio-art"><img src="assets/handoff/folio-clean.png" alt="" width="637" height="524"><div class="folio-brand"><b>Anyvia</b><span>你的 AI 分身</span></div><ol class="folio-lines"><li>交给 Agent，持续推进</li><li>在授权内，直接回应</li><li>无法回答或需新授权，才找你</li></ol><div class="folio-labels"><span>记录</span><span>记忆</span><span>授权</span></div><span class="folio-update">持续更新</span></div>
<div class="scene-home">运行在你自己的设备上<span>资料、记忆与授权，都有归处。</span></div></div>
<div class="opening-access"><div class="access-devices"><img src="assets/handoff/phone.png" alt="手机" width="36" height="66"><img src="assets/handoff/laptop.png" alt="电脑" width="99" height="65"><span>你的交代 <b>⟶</b><br><small>需要你，再询问</small></span></div><p>本机直接使用，<br>也能从其他设备<em>随处连接。</em></p><a href="#reach" aria-label="了解随处连接">↗</a></div>
</section></div>
<section class="section wrap ecosystem-section" id="agents"><div class="ecosystem-title"><h2>原来的 Agent。<br><em>接着做你的事。</em></h2><p>Anyvia 调用你原来的 Agent，接着完成你交代的事。<small>熟悉的账户、历史与使用习惯，接着积累。</small></p></div>
<div class="agent-stage"><svg class="paper-flow" viewBox="0 0 1300 320" preserveAspectRatio="none" aria-hidden="true"><path d="M-40 14C270 200 400 65 688 112S1120 180 1350 10V180C990 320 720 180 460 231S130 255-40 175Z" fill="#fffdfa" stroke="#e8dfd4" stroke-width=".7"/><path d="M-40 260C280 95 430 300 780 160S1100 55 1350 110" fill="none" stroke="#ebe2d6" stroke-width=".8"/></svg>
<div class="agent-stage-label">四种日常用途，只是几个例子。</div><div class="agent-line">
<article class="agent"><img src="assets/chatgpt.svg" alt=""><div><h3>ChatGPT</h3><small>通用 · 提问、研究与写作</small></div></article>
<article class="agent"><img src="assets/meta-muse.svg" alt=""><div><h3>Meta Muse</h3><small>个人 · 生活安排与事务</small></div></article>
<article class="agent"><img src="assets/claude-code.png" alt=""><div><h3>Claude Code</h3><small>开发 · 编码、修复与测试</small></div></article>
<article class="agent"><img src="assets/workbuddy.svg" alt=""><div><h3>WorkBuddy</h3><small>办公 · 文档、表格与交付</small></div></article>
</div></div>
<div class="ecosystem-names" aria-label="更多目标接入 Agent"><span>Codex</span><span>Gemini</span><span>Cursor</span><span>OpenCode</span><span>OpenClaw</span><span>Hermes</span><span>Grok</span><span>Saydo</span><span>OctoDesk</span><span class="copper">以及更多 ↗</span></div>
<div class="agent-continuity"><div><span>账户与订阅</span><small>沿用原账户与适用额度</small></div><div><span>已有的会话</span><small>支持时，从原来的事继续</small></div><div><span>原工具的记录</span><small>原生往来，回原处可查</small></div></div>
<div class="ecosystem-end"><h3>新的 Agent 接进来，<em>仍按你的方式交代。</em></h3><div class="agent-foot"><p>通过连接器与 ACP / MCP 等方式持续扩展。<br>接入生态按计划展示，具体能力依各工具而定。</p><a class="small-link" href="#connection-details">接入说明 ↗</a></div></div></section>`;
h=h.replace(/<div class="wrap"><section class="hero"[\s\S]*?(?=<section class="theatre")/,first+'\n');
h=h.replace('内容提案 / 04','设计提案 / 06').replace('<span class="header-sign">一个人的设备 × AI</span>','');
h=h.replace('V4 保留已确认的内容，回到现官网的开放画布、纸墨铜与器物线稿。四路研究分别从视觉、文案、图解、交互出发，由主设计统一收敛为六幕。','V6 融合用户提供的两屏交付稿：以叠纸表达个人积累，以往返箭头解释协作。重新实现响应式布局，补齐四款工具的正式图标与用途；后续按事务、档案和连接关系分别设计。');
h=h.replace('首屏用实体设备与四条注释表达个人节点，删除嵌套概念卡。','首屏采用交付包的叠纸插画，所有文案保持 HTML；设备入口说明保留本机与异地连接。').replace('四种熟悉 Agent 改为无框图标行，订阅、历史、留痕各一句。','四类 Agent 以两列陈列、四个图标和用途呈现；更多 Agent 使用五列两行，订阅、历史、留痕各一句。');
h=h.replace('<a href="v3.html">查看 V3 内容版 ↗</a>','<a href="v5.html">V5 ↗</a> · <a href="v4.html">V4 ↗</a> · <a href="v3.html">V3 内容版 ↗</a>');
h=h.replace('Anyvia 标志沿用正式文件；第三方标志与出处见 assets/SOURCES.txt。','Anyvia 标志沿用正式文件；首屏叠纸与设备插画来自用户提供的交付包。第三方标志与出处见 assets/SOURCES.txt。');
h=h.replace('</style>','</style>\n<link rel="stylesheet" href="v6.css">');
await writeFile(new URL('dist/index.html',r),h);await writeFile(new URL('dist/v6.html',r),h);
let check=await readFile(new URL('check-v5.mjs',r),'utf8');check=check.replaceAll('v5-','v6-');await writeFile(new URL('check-v6.mjs',r),check);
