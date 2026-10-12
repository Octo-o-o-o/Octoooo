#!/usr/bin/env node
/* No browser or third-party packages. This is a focused DOM-stub logic test,
 * not a layout, native dialog, screen-reader, or real-browser certification. */
async function main() {
const fs = (await import('node:fs')).default;
const path = (await import('node:path')).default;
const vm = (await import('node:vm')).default;
const assert = (await import('node:assert/strict')).default;
const root = path.resolve(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'editable.html'), 'utf8');
const original = fs.readFileSync(path.join(root, 'source/original-v6.html'), 'utf8');
let tests = 0;
function check(name, fn) { fn(); tests++; console.log(`PASS ${name}`); }
function recordsLiteral(source) {
  const m = source.match(/const records=([\s\S]*?);\s*function selectRecord/);
  assert(m, 'record data must be found');
  return JSON.parse(vm.runInNewContext(`JSON.stringify(${m[1]})`));
}
const expected = recordsLiteral(original);
check('four source record objects preserved exactly', () => {
  assert.equal(expected.length, 4); assert.deepEqual(recordsLiteral(app), expected);
});
function harness(nativeDialog = true) {
  const all = [], ids = {}, events = [], links = [], triggers = [];
  const doc = {activeElement:null};
  class Element {
    constructor({id, dataset = {}, attrs = {}} = {}) {
      this.id = id; this.dataset = dataset; this.attrs = {...attrs};
      this.listeners = {}; this.hidden = false; this.open = false;
      this.textContent = ''; this._innerHTML = ''; this.children = [];
      all.push(this); if (id) ids[id] = this;
    }
    addEventListener(type, handler) {(this.listeners[type] ||= []).push(handler);}
    dispatch(type, props = {}) {
      const ev = {target:this, defaultPrevented:false,
        preventDefault() {this.defaultPrevented = true;}, ...props};
      (this.listeners[type] || []).forEach(fn => fn(ev)); return ev;
    }
    setAttribute(name,value) {this.attrs[name] = value; if(name==='open') this.open=true;}
    getAttribute(name) {return this.attrs[name] ?? null;}
    removeAttribute(name) {delete this.attrs[name]; if(name==='open') this.open=false;}
    focus() {doc.activeElement=this;}
    closest(selector) {
      if (selector==='[data-decision]' && this.dataset.decision) return this;
      return this.parent?.closest(selector) || null;
    }
    getBoundingClientRect() {return {left:20,right:400,top:30,bottom:500};}
    set innerHTML(markup) {
      this._innerHTML = markup; this.children = [];
      for (const m of markup.matchAll(/<button data-decision="([^"]+)">([^<]+)<\/button>/g)) {
        const child=new Element({dataset:{decision:m[1]}});
        child.textContent=m[2]; child.parent=this; this.children.push(child);
      }
    }
    get innerHTML() {return this._innerHTML;}
  }
  for (const m of html.matchAll(/\bid="([^"]+)"/g)) new Element({id:m[1]});
  for (const m of html.matchAll(/<button[^>]*data-event="(\d+)"[^>]*aria-pressed="(true|false)"[^>]*>/g)) {
    events.push(new Element({dataset:{event:m[1]},attrs:{'aria-pressed':m[2]}}));
  }
  Array.from(html.matchAll(/<[^>]+\bdata-review(?:\s|>)/g)).forEach(() => triggers.push(new Element()));
  Array.from(html.matchAll(/<a[^>]+href="#connection-details"[^>]*>/g)).forEach(() => links.push(new Element()));
  assert.equal(events.length,4); assert.equal(triggers.length,1); assert(links.length);
  ids['record-actions'].hidden = true;
  if (nativeDialog) {
    ids.review.showModal = function() {this.open=true; this.focus();};
    ids.review.close = function() {this.open=false;};
  }
  doc.querySelectorAll = selector => {
    if(selector==='[data-event]') return events;
    if(selector==='[data-review]') return triggers;
    if(selector==='a[href="#connection-details"]') return links;
    throw new Error(`Unexpected selector: ${selector}`);
  };
  doc.querySelector = selector => {
    if(selector.startsWith('#')) return ids[selector.slice(1)] || null;
    const m=selector.match(/^\[data-event="(\d+)"\]$/);
    if(m) return events.find(el=>el.dataset.event===m[1]);
    throw new Error(`Unexpected selector: ${selector}`);
  };
  let networkCalls=0;
  function denyNetwork() {networkCalls++; throw new Error('Unexpected network action');}
  const context=vm.createContext({document:doc, fetch:denyNetwork,
    XMLHttpRequest:denyNetwork,WebSocket:denyNetwork});
  vm.runInContext(app, context, {filename:'app.js'});
  return {doc,ids,events,triggers,links,Element,networkCalls:()=>networkCalls};
}
const h=harness();
check('initial controls preserve only first selected record',()=>{
  assert.deepEqual(h.events.map(e=>e.getAttribute('aria-pressed')),['true','false','false','false']);
  assert.equal(h.ids['record-actions'].hidden,true);
});
for(let i=0;i<4;i++) {
  h.events[i].dispatch('click');
  check(`event ${i+1}: title, body, actor, reference and feedback`,()=>{
    assert.equal(h.ids['record-title'].textContent,expected[i].title);
    assert.equal(h.ids['record-body'].textContent,expected[i].body);
    assert.equal(h.ids['record-actor'].textContent,expected[i].actor+' · 示例');
    assert.equal(h.ids['record-ref'].textContent,'RECORD / 00'+(i+1));
    assert.equal(h.ids['record-feedback'].textContent,expected[i].feedback);
  });
  check(`event ${i+1}: three exact evidence pairs`,()=>{
    assert.equal(h.ids['record-facts'].innerHTML,expected[i].facts.map(([a,b])=>'<div><dt>'+a+'</dt><dd>'+b+'</dd></div>').join(''));
  });
  check(`event ${i+1}: exclusive aria-pressed and decision visibility`,()=>{
    assert.deepEqual(h.events.map(e=>e.getAttribute('aria-pressed')),expected.map((_,n)=>String(n===i)));
    assert.equal(h.ids['record-actions'].hidden,!expected[i].decision);
    assert.equal(h.ids['record-actions'].children.length,i===3?3:0);
  });
}
const decisions={
  agree:'模拟选择已记录；仍需源端受理与执行回执。本页未发送。',
  reject:'模拟：拒绝本次外发。本页未向工作方发送回应。',
  modify:'模拟：先补齐报价，再请我确认外发。本页未发送。'
};
for(const [name,message] of Object.entries(decisions)) {
  check(`demo decision ${name}: exact non-executing feedback`,()=>{
    const button=h.ids['record-actions'].children.find(x=>x.dataset.decision===name);
    h.ids['record-actions'].dispatch('click',{target:button});
    assert.equal(h.ids['record-feedback'].textContent,message);
  });
}
check('nested decision target delegates to its button',()=>{
  const child=new h.Element(); child.parent=h.ids['record-actions'].children[0];
  h.ids['record-actions'].dispatch('click',{target:child});
  assert.equal(h.ids['record-feedback'].textContent,decisions.agree);
});
check('clicking empty action area does nothing',()=>{
  h.ids['record-actions'].dispatch('click');
  assert.equal(h.ids['record-feedback'].textContent,decisions.agree);
});
check('leaving decision event clears controls and stale decision feedback',()=>{
  h.events[0].dispatch('click');
  assert.equal(h.ids['record-actions'].hidden,true);
  assert.equal(h.ids['record-actions'].children.length,0);
  assert.equal(h.ids['record-feedback'].textContent,expected[0].feedback);
});
check('returning to decision event resets demo to pending',()=>{
  h.events[3].dispatch('click');
  assert.equal(h.ids['record-feedback'].textContent,expected[3].feedback);
});
for(const [start,key,end] of [[0,'ArrowDown',1],[3,'ArrowDown',0],[0,'ArrowUp',3],[2,'ArrowLeft',1],[3,'ArrowRight',0],[2,'Home',0],[0,'End',3]]) {
  check(`keyboard ${key} from event ${start+1} selects and focuses ${end+1}`,()=>{
    const ev=h.events[start].dispatch('keydown',{key});
    assert.equal(ev.defaultPrevented,true);
    assert.equal(h.doc.activeElement,h.events[end]);
    assert.equal(h.events[end].getAttribute('aria-pressed'),'true');
  });
}
check('unhandled keyboard key is not intercepted',()=>{
  const focus=h.doc.activeElement;
  const ev=h.events[0].dispatch('keydown',{key:'Tab'});
  assert.equal(ev.defaultPrevented,false); assert.equal(h.doc.activeElement,focus);
});
check('all connection-details links open full FAQ disclosure',()=>{
  h.links.forEach(link=>{h.ids['connection-details'].open=false;link.dispatch('click');assert.equal(h.ids['connection-details'].open,true);});
});
check('review modal opens, closes and restores trigger focus repeatedly',()=>{
  for(let n=0;n<3;n++) {
    h.triggers[0].dispatch('click'); assert.equal(h.ids.review.open,true);
    h.ids['close-review'].dispatch('click'); assert.equal(h.ids.review.open,false);
    assert.equal(h.doc.activeElement,h.triggers[0]);
  }
});
check('inside-dialog click preserves modal; backdrop click closes',()=>{
  h.triggers[0].dispatch('click');
  h.ids.review.dispatch('click',{clientX:100,clientY:100});assert.equal(h.ids.review.open,true);
  h.ids.review.dispatch('click',{clientX:10,clientY:10});assert.equal(h.ids.review.open,false);
  assert.equal(h.doc.activeElement,h.triggers[0]);
});
check('fallback dialog open/close attributes and focus restoration',()=>{
  const f=harness(false);f.triggers[0].dispatch('click');assert.equal(f.ids.review.open,true);
  f.ids['close-review'].dispatch('click');assert.equal(f.ids.review.open,false);
  assert.equal(f.doc.activeElement,f.triggers[0]);
});
check('no network, message transmission, or real authorization invoked',()=>assert.equal(h.networkCalls(),0));
console.log(`\n${tests} focused interaction checks passed. Native browser behavior and rendering remain untested.`);

}
main().catch(error => { console.error(error); process.exitCode = 1; });
