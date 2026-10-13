/* Synthetic interaction state for the existing proportion studies. No network or device API. */
(function () {
  var id = location.pathname.split('/').pop().replace('.html', '');
  var writable = ['desktop', 'iphone', 'ipad', 'galaxy', 'android-pad', 'matepad', 'tab5', 'boox'].indexOf(id) >= 0;
  var round = ['watch8', 'gt3', 'round'].indexOf(id) >= 0;
  var watch = ['watch-s9', 'watch8', 'gt3'].indexOf(id) >= 0;
  var ink = ['boox', 'oasis', 'scribe'].indexOf(id) >= 0;
  var storageKey = 'octoooo.surface-fixture.r6';
  var facts = { revision: 1, running: 3, waiting: 2, unread: 2, readIds: [], used: 42, weekly: 73, sampled: '21:07', stale: false, count: 17 };
  var local = { paired: true, revoked: false, offline: false, cache: null, page: 0, readingPage: 0, detailId: 0, window: '5h', large: false };
  var sections = Array.prototype.slice.call(document.querySelectorAll('.scene[data-scene]'));
  var template = sections[0];
  if (!template) return;
  var scenes = [
    ['pair', '配对', '主端明确批准后显示内容'], ['overview', '总览与分页', '显式读态不会改变源任务'],
    ['detail', '受权详情', '查看不自动已读'], ['reading', '阅读共存', '阅读位置与用量窗口分别保留'],
    ['usage', '用量常驻', '已用比例，来源时间，独立窗口'], ['offline', '离线缓存', '历史值不会变成实时'],
    ['empty', '离线无缓存', '无缓存不显示默认零'], ['revoked', '撤销', '旧绑定不能继续显示内容']
  ];
  var known = {};
  scenes.forEach(function (spec) {
    var el = document.createElement('section'); el.className = 'scene'+(id==='oasis'?' r6-static':''); el.dataset.scene = 'r6-' + spec[0];
    template.parentNode.appendChild(el); known[spec[0]] = el;
    window.OCTO_SCENES.push({ id: el.dataset.scene, t: spec[1] + ' · 交互', d: spec[2], group: spec[0] === 'usage' ? 'usage' : 'flow' });
    el.addEventListener('scene:enter', function () { paint(); });
  });
  function load() {try {var value=JSON.parse(localStorage.getItem(storageKey));if(value&&value.revision===1&&Number.isInteger(value.count)&&value.count>=0&&value.count<=100)facts=value;if(!Array.isArray(facts.readIds))facts.readIds=[];}catch{/* browser may disable local storage */}}
  function save() {try {localStorage.setItem(storageKey,JSON.stringify(facts));}catch{/* in-memory demo still works */}}
  load();
  function markRead(){if(!writable||local.offline||local.revoked)return;if(facts.readIds.indexOf(local.detailId)>=0)return;facts.readIds.push(local.detailId);if(local.detailId<2)facts.unread=Math.max(0,facts.unread-1);save();}
  window.OCTO_SURFACE_GATE=function(scene){if(local.revoked&&scene!=='r6-pair')return 'r6-revoked';if(!local.paired&&scene!=='r6-pair')return 'r6-pair';return scene;};
  function shown() {return local.offline&&local.cache?local.cache:facts;}
  function button(text,action,value) {return '<button type="button" data-r6="'+action+'"'+(value===undefined?'':' data-value="'+value+'"')+'>'+text+'</button>';}
  function goto(scene) {location.hash='#r6-'+scene;paint();}
  function controls() {return '<div class="r6-actions">'+button('任务','go','overview')+button('用量','go','usage')+button('阅读','go','reading')+'</div>';}
  function paint() {
    var data=shown();
    Object.keys(known).forEach(function (scene) {
      var el=known[scene];var body;
      if(scene==='pair')body='<h2>连接此设备</h2><strong class="r6-number">246 810</strong><p>合成配对码 · 等待主端批准</p>'+button('模拟主端批准','pair');
      else if(local.revoked||scene==='revoked')body='<h2>访问已撤销</h2><p>重新配对后重新获取授权快照。</p>'+button('重新配对','unpair');
      else if(!local.paired)body='<h2>等待配对批准</h2>'+button('查看配对码','go','pair');
      else if(scene==='empty')body='<h2>暂时离线</h2><p>没有已授权缓存。连接后获取快照，未知不是零。</p>'+button('模拟连接','reconnect');
      else if(scene==='offline')body='<h2>离线 · 历史快照</h2><strong class="r6-number">'+(data.used===null?'—':data.used+'%')+'</strong><p>Codex 个人 A · '+local.window+' 已用<br>来源 '+data.sampled+' · 当前状态未知</p>'+button('重新连接','reconnect');
      else if(scene==='reading')body='<h2>留一点安静</h2><p>'+['阅读时，普通进度安静更新。待查看事项可以稍后处理。','这是一页合成内容。翻页保留阅读位置，不修改任务状态。','返回时仍保留原先的用量窗口；没有重新采样，旧数字不会刷新。'][local.readingPage]+'</p><p>第 '+(local.readingPage+1)+' / 3 页</p><small>'+data.unread+' 项待查看 · 仅提示</small>'+(id==='oasis'?'<p>PNG 外部切换；图片不可点击</p>':button('下一页','reading-next')+button('回用量','go','usage'));
      else if(scene==='detail')body='<h2>'+(writable?'事项详情':'有一项需要查看')+'</h2><p>请在原客户端查看。'+(writable?'这是合成资料整理事项。':'此处仅保留必要状态。')+'</p><p>来源仍等待处理 · '+data.sampled+'</p><small data-r6-read-status>'+(data.readIds.indexOf(local.detailId)>=0?'已读状态已同步':'查看不会自动标记已读')+'</small>'+(writable&&!local.offline?button('标为已读','read'):'')+button('返回总览','go','overview');
      else if(scene==='usage') {var used=local.window==='week'?data.weekly:data.used;body='<small>21:08 · 合成时钟</small><h2>Codex · 个人 A</h2><p>'+local.window+' 窗口 · '+(data.stale?'历史已用／已过期':'已用')+'</p><strong class="r6-number">'+(used===null?'—':used+'%')+'</strong>'+(used===null?'<p>尚未获得有效采样</p>':'<div class="r6-bar"><i style="width:'+Math.min(100,Math.max(0,used))+'%"></i></div>')+'<small>来源 '+data.sampled+' · 重置 23:00</small>'+button(data.unread+' 项待查看 · '+data.running+' 运行中','go','overview')+button(local.window==='week'?'查看 5h 窗口':'查看周窗口','window');}
      else {var size=watch||round?1:3;var total=data.count;var start=Math.min(local.page,Math.max(0,Math.ceil(total/size)-1))*size;body='<h2>工作在继续</h2><p><b data-r6-running>'+data.running+'</b> 运行中 · <b data-r6-unread>'+data.unread+'</b> 待查看</p>';for(var i=start;i<Math.min(start+size,total);i++)body+=button((writable?'合成事项 ':'待查看事项 ')+(i+1),'detail',i);body+='<small>'+(total?Math.floor(start/size)+1:0)+' / '+Math.ceil(total/size)+' 页 · '+total+' 项</small><div class="r6-actions">'+button('上一页','page',-1)+button('下一页','page',1)+'</div>';}
      if(scene==='usage'&&(watch||round)&&local.paired&&!local.revoked){var compactUsed=local.window==='week'?data.weekly:data.used;body='<small>Codex 个人 A · '+local.window+' 已用</small><strong class="r6-number">'+(compactUsed===null?'—':compactUsed+'%')+'</strong><small>'+data.sampled+' · '+(data.stale?'已过期':'来源采样')+'</small>'+button(data.unread+' 待查看 · '+data.running+' 运行','go','overview')+button('切换窗口','window');}
      if(id==='oasis'&&scene!=='pair')body=body.replace(/<button[^>]*>([\s\S]*?)<\/button>/g,'<p>$1</p>');
      el.innerHTML='<div class="r6-page '+(round?'r6-round ':'')+(watch?'r6-watch ':'')+(ink?'r6-ink ':'')+(local.large?'r6-large':'')+'"><div class="r6-content">'+body+'</div>'+(id==='oasis'||scene==='pair'||scene==='revoked'||local.revoked?'':controls())+'</div>';
    });
    document.querySelectorAll('[data-r6-source-running]').forEach(function(el){el.textContent=String(data.running);});
    document.querySelectorAll('[data-r6-source-unread]').forEach(function(el){el.textContent=String(data.unread);});
    var status=document.querySelector('[data-r6-status]');if(status)status.textContent='合成状态：'+data.running+' 运行中 / '+data.waiting+' 源待处理 / '+data.unread+' 未读 · '+local.window;
  }
  // Bind existing counters by their explicit neighbouring labels, not by a numeric value.
  document.querySelectorAll('.stat-tile,.stat,.complic').forEach(function(el){var value=el.querySelector('.n');if(!value)return;var label=el.textContent;if(/进行中|运行中/.test(label))value.dataset.r6SourceRunning='';else if(/等你|待查看/.test(label))value.dataset.r6SourceUnread='';});
  document.addEventListener('click',function(e){
    var target=e.target.closest('[data-r6]');
    if(!target){var read=e.target.closest('button');if(read&&/标(?:记为|为)已读/.test(read.textContent)&&writable&&!local.offline&&!local.revoked){markRead();paint();}return;}
    e.preventDefault();e.stopImmediatePropagation();var action=target.dataset.r6,value=target.dataset.value;
    if(action==='go')goto(value);
    else if(action==='detail'){local.detailId=Number(value);goto('detail');}
    else if(action==='pair'){local.paired=true;local.revoked=false;local.offline=false;goto('overview');}
    else if(action==='unpair'){local.paired=false;local.revoked=false;local.cache=null;goto('pair');}
    else if(action==='read')markRead();
    else if(action==='reading-next')local.readingPage=(local.readingPage+1)%3;
    else if(action==='window')local.window=local.window==='week'?'5h':'week';
    else if(action==='page'){var size=watch||round?1:3;local.page=Math.max(0,Math.min(Math.ceil(shown().count/size)-1,local.page+Number(value)));}
    else if(action==='offline'){local.cache=JSON.parse(JSON.stringify(facts));local.offline=true;goto('offline');}
    else if(action==='reconnect'){local.offline=false;local.cache=null;goto('usage');}
    else if(action==='revoke'){local.revoked=true;local.cache=null;goto('revoked');}
    else if(action==='large')local.large=!local.large;
    else if(action==='source'){facts.running=value==='calm'?0:3;facts.unread=value==='attention'?2:0;facts.readIds=[];facts.stale=value==='stale';if(value==='recover'){facts.sampled='21:09';facts.stale=false;}if(value==='stale')facts.sampled='20:30';save();goto('usage');}
    paint();
  },true);
  window.addEventListener('storage',function(e){if(e.key===storageKey){load();paint();}});
  window.addEventListener('keydown',function(e){if(id!=='q10'||!location.hash.startsWith('#r6-'))return;var target={'1':'usage','2':'overview','3':'detail'}[e.key];if(target){e.preventDefault();e.stopImmediatePropagation();goto(target);}else if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();e.stopImmediatePropagation();local.page=Math.max(0,Math.min(Math.ceil(shown().count/3)-1,local.page+(e.key==='ArrowRight'?1:-1)));paint();}},true);
  var toolbar=document.createElement('aside');toolbar.className='r6-tools';toolbar.setAttribute('aria-label','合成来源场景');toolbar.innerHTML='<span data-r6-status></span><div>'+button('配对','unpair')+(id==='oasis'?button('主端批准','pair')+button('恢复连接','reconnect')+button('上一页','page',-1)+button('下一页','page',1):'')+['calm','running','attention','stale','recover'].map(function(v,i){return button(['平静','运行','需查看','过期','恢复'][i],'source',v);}).join('')+button('离线','offline')+button('撤销','revoke')+button('大字','large')+'<label>事项 <select data-r6-count>'+[0,1,16,17,100].map(function(n){return '<option '+(n===17?'selected':'')+'>'+n+'</option>';}).join('')+'</select></label><label>已用 <select data-r6-usage>'+[0,42,100,132,'unknown'].map(function(n){return '<option '+(n===42?'selected':'')+'>'+n+'</option>';}).join('')+'</select></label></div>';document.body.appendChild(toolbar);
  toolbar.addEventListener('change',function(e){if(e.target.matches('[data-r6-usage]')){facts.used=e.target.value==='unknown'?null:Number(e.target.value);facts.weekly=facts.used;save();goto('usage');}if(e.target.matches('[data-r6-count]')){facts.count=Number(e.target.value);facts.unread=Math.min(2,facts.count);facts.readIds=[];local.page=0;save();goto('overview');}});
  var style=document.createElement('style');style.textContent='.r6-static button{pointer-events:none}.r6-page{display:flex;flex-direction:column;height:100%;min-height:0;padding:7% 7% 5%;color:var(--text,#24364b);background:var(--bg,#f4f7fb);font-size:14px;line-height:1.6}.r6-content{flex:1;min-height:0;overflow:auto}.r6-page h2{font-size:1.35em;margin:10px 0}.r6-page p{margin:8px 0}.r6-page small{display:block;font-size:.78em;opacity:.7}.r6-page button{display:block;width:100%;padding:9px;margin:7px 0;border:1px solid currentColor;border-radius:8px;background:transparent;color:inherit;font:inherit;cursor:pointer}.r6-number{display:block;font-size:2.8em;line-height:1.2;font-variant-numeric:tabular-nums;font-weight:550}.r6-actions{display:flex;gap:5px;flex:none;font-size:.78em}.r6-actions button{padding:6px 2px}.r6-bar{height:5px;background:#8994a333;margin:12px 0}.r6-bar i{display:block;height:100%;background:var(--accent,#6389cd)}.r6-round{padding:16% 15% 12%;text-align:center;font-size:11px}.r6-round h2{font-size:1.1em;margin:4px 0}.r6-round p{margin:4px 0}.r6-round button{padding:4px;margin:3px 0;font-size:10px}.r6-round .r6-actions{font-size:8px}.r6-watch .r6-number{margin:6px 0}.r6-watch{font-size:12px}.r6-watch .r6-number{font-size:2.4em}.r6-ink{color:#111;background:#f7f7f3;filter:grayscale(1)}.r6-large .r6-content{font-size:200%}.r6-tools{position:fixed;right:16px;top:60px;max-width:290px;padding:12px;background:#fffffff2;color:#263a51;box-shadow:0 3px 16px #0001;border-radius:10px;font:11px/1.6 system-ui;z-index:1000}.r6-tools>div{display:flex;flex-wrap:wrap;gap:5px;margin-top:8px}.r6-tools button,.r6-tools select{font:inherit;padding:5px;border:1px solid #d7e1eb;border-radius:5px;background:white;cursor:pointer}.embed .r6-tools{display:none}@media(max-width:900px){.r6-tools{position:relative;top:auto;right:auto;max-width:100%;margin:10px}}@media(prefers-reduced-motion:reduce){.scene *{animation:none!important;transition:none!important}}';document.head.appendChild(style);
  paint();
})();
