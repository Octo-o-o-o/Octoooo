import {useState} from 'react';
import {GatewayForm} from '../shared/shell.js';
type Entry='new'|'connect'|'restore';
const choices:Array<{id:Entry;title:string;detail:string}>=[
 {id:'new',title:'新建个人节点',detail:'推荐在自己的电脑开始；资料保存在这个节点，默认只有一个统一空间。'},
 {id:'connect',title:'连接自己的已有节点',detail:'在其他设备继续原来的资料和设置，不另建资料库。'},
 {id:'restore',title:'从备份恢复',detail:'先验证恢复包并准备新副本，再由本机应用停止旧节点、核对后切换。'}
];
/** Only a non-sensitive navigation choice survives reload; credentials and phrases never enter storage. */
export function PersonalNodeEntry({base,initialized,onConnect,onRestore,children}:{base:string;initialized:boolean;onConnect(value:string):void;onRestore():void;children:React.ReactNode}){
 const key='anyvia.node-entry.v1:'+base,[entry,setEntry]=useState<Entry>(()=>{try{const v=sessionStorage.getItem(key);return v==='connect'||v==='restore'?v:'new';}catch{return 'new';}});
 function select(value:Entry){setEntry(value);try{sessionStorage.setItem(key,value);}catch{/* The choice is optional; no operation depends on browser storage. */}}
 return <section aria-label="选择个人节点入口"><div className="node-entry-options" role="group" aria-label="开始方式">{choices.map(choice=><button type="button" key={choice.id} aria-pressed={entry===choice.id} onClick={()=>select(choice.id)}><strong>{choice.id==='new'&&initialized?'继续当前个人节点':choice.title}</strong><span>{choice.id==='new'&&initialized?'解锁当前资料库，保留既有资料、连接与首次设置进度。':choice.detail}</span></button>)}</div>
 {entry==='new'?<><p>{initialized?'当前节点已有资料，请使用原恢复口令解锁；不会覆盖或重新初始化。':'在当前节点创建资料库前，请独立保管恢复口令。创建成功不表示已经有备份。'}</p>{children}</>:entry==='connect'?<><p>打开自己已有节点的 HTTPS 地址，并在该节点核对身份与设备信任。这里不会把当前管理凭据或恢复口令带到另一个节点。</p><GatewayForm onConnect={onConnect}/></>:<section aria-label="备份恢复入口"><h2>先验证，再切换</h2><p>选择本产品创建的加密备份，输入独立的备份恢复口令，下载并校验到新的私有目录。成功准备不代表当前节点已切换，旧连接和待发动作会保持隔离。</p><button type="button" onClick={onRestore}>打开备份与恢复</button><p>桌面应用负责确认旧进程停止和恢复切换；手机或浏览器可查看准备进度，但不能覆盖运行中的资料库。</p></section>}
 <details><summary>资料应该放在哪里？</summary><p>本机电脑适合先开始；电脑休眠时 Agent 与后台任务可能暂停。自己的常在线电脑或 NAS 可作为常在线节点，但要配置安全访问和备份。已授权托管节点由你选择的服务保管数据，请先核对其身份和权限。手机后台受系统限制，不能承诺全天在线。</p></details>
 </section>;
}
