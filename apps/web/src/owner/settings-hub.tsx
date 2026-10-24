import {desktopBridge} from '../shared/desktop.js';
const destinations=[
 ['backup','备份与恢复','加密备份、恢复准备、历史与保留数量'],
 ['personal','资料与权限','恢复口令、解锁、记录导入导出、附件与资料授权'],
 ['connections','Agent 与 API 连接','连接能力、登录状态、批准与撤销；终端授权归属具体连接'],
 ['mcp','MCP','客户端连接、授权范围与撤销'],
 ['devices','设备与配对','新增设备、连接状态和设备设置'],
 ['management','管理与调度','设备路由、调度与运行管理'],
 ['attention','提醒与安静时间','提醒策略、安静时间与打扰规则'],
 ['human-settings','本人回应身份','本人回应渠道与身份'],
 ['speech','语音','语音输入与播放'],
 ['studio','外观素材','角色、图像与屏幕素材'],
 ['feishu','飞书','已有飞书接入与绑定'],
 ['onboarding','首次设置','本地就绪、恢复入口及可选 Agent 引导'],
];
export function SettingsHub({onOpen}:{onOpen:(page:string)=>void}){
 const bridge=desktopBridge();return <section className="settings-hub" aria-label="配置中心"><h2>配置中心</h2><p>每类配置由原页面统一管理。此处汇总入口，避免同一项出现两套设置。</p>
 {bridge?.openSettings?<button onClick={()=>bridge.openSettings!()}>打开本机配置、备份与连接设置</button>:<p>本机参数由节点所在机器管理：桌面 App 的“简洁面板”，或 Linux 的 settings-read / settings-preview / settings-apply 命令。远程浏览器不会修改浏览器所在电脑。</p>}
 <ul>{destinations.map(([id,title,description])=><li key={id}><button aria-label={title} aria-describedby={`settings-description-${id}`} onClick={()=>onOpen(id!)}><span>{title}</span><small id={`settings-description-${id}`}>{description}</small></button></li>)}</ul>
 <p>完整资料快照恢复使用 replace；记录合并请使用“资料与权限”的导入预览。节点设置包可按参数选择 merge 或 replace。已有 Agent 登录、设备配对和终端执行授权需要在目标机器重新建立。</p></section>;
}
