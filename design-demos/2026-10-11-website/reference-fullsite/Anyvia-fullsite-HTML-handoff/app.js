
const records=[
 {title:'“先结论，再给依据。”',body:'工作方追问提案格式。分身依据你已确认的偏好，作了回应。',actor:'Anyvia 代表',facts:[['用到的记忆','写作偏好 v3 · 本人明确表达'],['依据的授权','本次可代答格式与已知背景'],['留下的记录','原问题、答复与工作方受理回执']],feedback:'在授权内完成，不需要你再答一次。'},
 {title:'选简版 PDF，先把方向说清。',body:'在工作方提供的两种获准交付形式中，按你约定的简洁优先选择。',actor:'Anyvia 代表',facts:[['可选的形式','简版 PDF / 长版文档'],['依据的授权','允许选择本次交付形式'],['留下的记录','代表所作选择，不冒充本人现场批准']],feedback:'仅选择格式，不包含付费、外发或扩大预算。'},
 {title:'缺的那份报价，仍记挂着。',body:'提案还缺场地报价。分身按委托补问，等待工作方回复。',actor:'Anyvia 代表 → 外部 Agent',facts:[['发现的缺项','场地报价与来源尚未补齐'],['依据的授权','允许就缺项补问一次'],['下一责任方','外部 Agent · 未结事项保留']],feedback:'已经发出问题，不等于已经取得答案。'},
 {title:'这次外发，留给你决定。',body:'工作方申请把提案 v1 发给活动协作者 A。外发超出分身授权，尚未发送。',actor:'需要本人',facts:[['请求的范围','仅本次提案 PDF，不附带个人资料库'],['需要注意','报价仍未补齐，预算条件尚未核实'],['你保留的权利','同意本次、拒绝或要求修改']],feedback:'以下按钮仅演示选择，不产生真实授权。',decision:true}
];
function selectRecord(index){const data=records[index];document.querySelectorAll('[data-event]').forEach(b=>b.setAttribute('aria-pressed',String(Number(b.dataset.event)===index)));document.querySelector('#record-ref').textContent='RECORD / 00'+(index+1);document.querySelector('#record-actor').textContent=data.actor+' · 示例';document.querySelector('#record-title').textContent=data.title;document.querySelector('#record-body').textContent=data.body;document.querySelector('#record-facts').innerHTML=data.facts.map(([a,b])=>'<div><dt>'+a+'</dt><dd>'+b+'</dd></div>').join('');const actions=document.querySelector('#record-actions');actions.hidden=!data.decision;actions.innerHTML=data.decision?'<button data-decision="agree">演示：同意本次</button><button data-decision="reject">拒绝</button><button data-decision="modify">要求修改</button>':'';document.querySelector('#record-feedback').textContent=data.feedback;}
document.querySelectorAll('[data-event]').forEach(b=>b.addEventListener('click',()=>selectRecord(Number(b.dataset.event))));document.querySelector('#record-actions').addEventListener('click',e=>{const b=e.target.closest('[data-decision]');if(!b)return;document.querySelector('#record-feedback').textContent={agree:'模拟选择已记录；仍需源端受理与执行回执。本页未发送。',reject:'模拟：拒绝本次外发。本页未向工作方发送回应。',modify:'模拟：先补齐报价，再请我确认外发。本页未发送。'}[b.dataset.decision];});

const review=document.querySelector('#review');
let lastReviewTrigger=null;
document.querySelectorAll('[data-review]').forEach(button=>button.addEventListener('click',()=>{lastReviewTrigger=button;if(typeof review.showModal==='function')review.showModal();else review.setAttribute('open','');}));
function closeReview(){if(typeof review.close==='function')review.close();else review.removeAttribute('open');if(lastReviewTrigger)lastReviewTrigger.focus();}
document.querySelector('#close-review').addEventListener('click',closeReview);
review.addEventListener('click',event=>{if(event.target===review){const b=review.getBoundingClientRect();if(event.clientX<b.left||event.clientX>b.right||event.clientY<b.top||event.clientY>b.bottom)closeReview();}});
document.querySelectorAll('a[href="#connection-details"]').forEach(link=>link.addEventListener('click',()=>{document.querySelector('#connection-details').open=true;}));
document.querySelectorAll('[data-event]').forEach((button,index)=>button.addEventListener('keydown',event=>{let next=index;if(event.key==='ArrowDown'||event.key==='ArrowRight')next=(index+1)%records.length;else if(event.key==='ArrowUp'||event.key==='ArrowLeft')next=(index-1+records.length)%records.length;else if(event.key==='Home')next=0;else if(event.key==='End')next=records.length-1;else return;event.preventDefault();selectRecord(next);document.querySelector('[data-event="'+next+'"]').focus();}));
