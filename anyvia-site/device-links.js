// Anchor both paths to the actual device group and folio, not a second node label.
(()=>{
const host=document.querySelector('.hero-region .shell'), devices=host.querySelector('.access-devices'), folio=host.querySelector('.folio-vector');
const ns='http://www.w3.org/2000/svg';
const svg=document.createElementNS(ns,'svg');svg.classList.add('device-links');svg.setAttribute('aria-hidden','true');
svg.innerHTML='<defs><marker id="device-link-arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M1 1L7 4L1 7" fill="none" stroke="#b76546" stroke-width="1"/></marker></defs><path class="device-out"/><path class="device-back" stroke-dasharray="5 4"/><text class="device-out-label">你的交代</text><text class="device-back-label">需要你，才询问</text>';
host.append(svg);host.classList.add('linked-devices');
function layout(){
 const hr=host.getBoundingClientRect(),scale=hr.width/host.clientWidth;
 const box=e=>{const b=e.getBoundingClientRect();return{x:(b.x-hr.x)/scale,y:(b.y-hr.y)/scale,w:b.width/scale,h:b.height/scale}};
 const d=box(devices),f=box(folio),w=host.clientWidth,H=host.clientHeight;
 svg.setAttribute('viewBox',`0 0 ${w} ${H}`);
 let out,back,l1,l2;
 if(window.innerWidth>680){
  const sx=d.x+d.w+10,sy=d.y+25,tx=f.x+f.w*.105,ty=f.y+f.h*.79,mid=sx+(tx-sx)*.53;
  out=`M${sx} ${sy} C${sx+35} ${sy-40} ${tx-55} ${sy-30} ${tx} ${ty}`;
  back=`M${tx+4} ${ty+19} C${tx-40} ${sy+33} ${sx+70} ${sy+33} ${sx+2} ${sy+33}`;
  l1=[mid,sy-75];l2=[mid,sy+58];
 }else{
  const x=f.x+f.w*.82,top=f.y+f.h*.925,bottom=d.y-12;
  out=`M${x-20} ${bottom} C${x-20} ${bottom-25} ${x-20} ${top+25} ${x-20} ${top}`;
  back=`M${x+12} ${top+3} C${x+12} ${top+25} ${x+12} ${bottom-25} ${x+12} ${bottom}`;
  l1=[w*.38,top+(bottom-top)*.68];l2=[w*.38,top+(bottom-top)*.68+27];
 }
 for(const [selector,path] of [['.device-out',out],['.device-back',back]]){const el=svg.querySelector(selector);el.setAttribute('d',path);el.setAttribute('marker-end','url(#device-link-arrow)');}
 for(const [selector,point] of [['.device-out-label',l1],['.device-back-label',l2]]){const el=svg.querySelector(selector);el.setAttribute('x',point[0]);el.setAttribute('y',point[1]);}
}
new ResizeObserver(layout).observe(host);window.addEventListener('resize',layout);document.fonts.ready.then(layout);host.querySelectorAll('img').forEach(i=>i.addEventListener('load',layout));layout();
})();
