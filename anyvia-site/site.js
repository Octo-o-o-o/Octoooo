(()=>{
const root=document.documentElement, mq=matchMedia('(prefers-color-scheme: dark)');
const themeBtn=document.querySelector('#theme-toggle'), language=document.querySelector('#language');
let themePref=root.dataset.themePreference||'system';

function syncThemeUI(){
  const dark=root.dataset.theme==='dark', en=root.dataset.lang==='en';
  if(themeBtn){
    const label=dark?(en?'Switch to light mode':'切换为浅色模式'):(en?'Switch to dark mode':'切换为深色模式');
    themeBtn.setAttribute('aria-label',label);
    themeBtn.title=label;
    themeBtn.setAttribute('aria-pressed',String(dark));
    const use=themeBtn.querySelector('use');
    if(use)use.setAttribute('href',dark?'#i-sun':'#i-moon');
  }
  const chrome=document.querySelector('meta[name="theme-color"]');
  if(chrome)chrome.content=dark?'#262321':'#FAF9F6';
}

function applyTheme(pref,persist=true){
  themePref=['light','dark','system'].includes(pref)?pref:'system';
  const resolved=themePref==='system'?(mq.matches?'dark':'light'):themePref;
  root.dataset.theme=resolved;
  root.dataset.themePreference=themePref;
  if(persist){try{localStorage.setItem('anyvia-theme',themePref);}catch{/* storage unavailable */}}
  syncThemeUI();
}

if(themeBtn){
  themeBtn.addEventListener('click',()=>applyTheme(root.dataset.theme==='dark'?'light':'dark'));
}
mq.addEventListener('change',()=>{if(themePref==='system')applyTheme('system',false);});

const originals=new WeakMap(),attributes=new WeakMap(),dict=window.ANYVIA_EN||{};
function translate(){
  const en=root.dataset.lang==='en';
  root.lang=en?'en':'zh-CN';
  const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
  let node;
  while((node=walker.nextNode())!==null){
    if(node.parentElement.closest('script,style,noscript,#language'))continue;
    const raw=node.textContent,key=raw.trim();
    if(!key)continue;
    if(/[\u3400-\u9fff]/.test(key)){
      originals.set(node,raw);
      if(en&&dict[key])node.textContent=raw.replace(key,dict[key]);
    }else if(!en&&originals.has(node)){
      node.textContent=originals.get(node);
    }
  }
  document.querySelectorAll('[aria-label],img[alt]').forEach(el=>{
    if(el.id==='theme-toggle'||el.id==='language')return;
    for(const attr of ['aria-label','alt']){
      if(!el.hasAttribute(attr))continue;
      const values=attributes.get(el)||{};
      const value=el.getAttribute(attr);
      if(/[\u3400-\u9fff]/.test(value))values[attr]=value;
      attributes.set(el,values);
      if(en&&dict[values[attr]])el.setAttribute(attr,dict[values[attr]]);
      else if(!en&&values[attr])el.setAttribute(attr,values[attr]);
    }
  });
  if(language){
    language.innerHTML=en?'<span class="inactive">中</span><span>/</span><span>EN</span>':'<span>中</span><span>/</span><span class="inactive">EN</span>';
    language.setAttribute('aria-label',en?'切换到中文':'Switch to English');
  }
  document.title=en?'Anyvia — Your device. Your AI self.':'Anyvia 手边 — 你的设备，你的 AI 分身';
  syncThemeUI();
  window.dispatchEvent(new Event('resize'));
}

const observer=new MutationObserver(()=>{observer.disconnect();translate();observe();});
function observe(){observer.observe(document.body,{childList:true,subtree:true,characterData:true});}

function setLang(next,persist=true){
  root.dataset.lang=next==='en'?'en':'zh';
  if(persist){try{localStorage.setItem('anyvia-lang',root.dataset.lang);}catch{/* storage unavailable */}}
  observer.disconnect();translate();observe();
}
if(language){
  language.addEventListener('click',()=>setLang(root.dataset.lang==='en'?'zh':'en'));
}

applyTheme(themePref,false);
translate();
observe();

window.addEventListener('storage',e=>{
  if(e.key==='anyvia-theme')applyTheme(e.newValue||'system',false);
  if(e.key==='anyvia-lang'&&['zh','en'].includes(e.newValue))setLang(e.newValue,false);
});
window.addEventListener('pageshow',()=>{
  try{
    const t=localStorage.getItem('anyvia-theme');if(['light','dark','system'].includes(t))applyTheme(t,false);
    const l=localStorage.getItem('anyvia-lang');if(['zh','en'].includes(l)&&l!==root.dataset.lang)setLang(l,false);
  }catch{/* storage unavailable */}
});

const menu=document.querySelector('#menu-toggle'),nav=document.querySelector('#site-nav');
if(menu&&nav){
  const syncMenu=open=>{
    nav.dataset.open=String(open);
    menu.setAttribute('aria-expanded',String(open));
    const use=menu.querySelector('use');
    if(use)use.setAttribute('href',open?'#i-close':'#i-menu');
  };
  const closeMenu=(restore=false)=>{
    const wasOpen=nav.dataset.open==='true';
    syncMenu(false);
    if(wasOpen&&restore)menu.focus();
  };
  menu.addEventListener('click',()=>syncMenu(nav.dataset.open!=='true'));
  nav.addEventListener('click',e=>{if(e.target.closest('a'))closeMenu();});
  document.addEventListener('click',e=>{if(nav.dataset.open==='true'&&!nav.contains(e.target)&&!menu.contains(e.target))closeMenu();});
  document.addEventListener('focusin',e=>{if(nav.dataset.open==='true'&&!nav.contains(e.target)&&!e.target.closest('.site-header'))closeMenu();});
  document.addEventListener('keydown',e=>{if(e.key==='Escape')closeMenu(true);});
  window.addEventListener('resize',()=>{if(window.innerWidth>960)closeMenu();});
}

function resolveLegacyHash(){
  const aliases={top:'home',idea:'agents',experience:'story',attention:'memory'};
  if(aliases[location.hash.slice(1)])location.hash=aliases[location.hash.slice(1)];
  if(['#install','#devices'].includes(location.hash))location.replace('guide.html'+location.hash);
}
window.addEventListener('hashchange',resolveLegacyHash);
resolveLegacyHash();
})();
