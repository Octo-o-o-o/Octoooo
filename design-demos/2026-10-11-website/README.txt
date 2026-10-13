Anyvia 官网内容与视觉提案 V4 — 2026-10-11

当前入口 dist/index.html，与 dist/v4.html 内容一致；V1/V2/V3 均保留。
V4 由四路只读设计研究汇总：视觉语言、编辑文案、内容图解、交互与无障碍。
统一为六幕：设备中的分身 / 熟悉的 Agent / 离开后的一件事 / 个人积累 / 远程连接 / 开始。
采用原官网纸墨铜、开放细线设备图、大字与留白；移除重复卡片和说明段落。
旅程和日志合并，四条事件默认可见，点选查看处理依据；没有自动播放或循环动效。
远程图明确本机直接使用，以及其他手机、平板、电脑从各地连接同一节点。
接入、订阅、历史、授权与资料边界集中保留在 FAQ。

V4 验证：node design-demos/2026-10-11-website/check-v4.mjs（先运行 serve.mjs）
结果 review/v4-checks.json：30/30；涵盖 320/390/768/1024/1440、200% 放大、
四种事件、三种决定反馈、无JS正文、离线图标、锚点、弹窗、桌面/手机拓扑图唯一显示。
截图 review/v4-*.png；只检查此 demo，未检查生产实施或运行项目门禁。

以下保留前版设计演进说明：

V3 新增：首屏后的四类熟悉 Agent（ChatGPT / Meta Muse / Claude Code / WorkBuddy），
图标、名称、用途、请求示例；账户与适用订阅、原生历史接续、原工具记录与个人节点档案；
新 Agent 接入后沿用个人记忆和统一交互。具体能力边界在同节折叠说明中。
WorkBuddy 为用户本轮新增的目标示例，不视作旧计划已有或已实施的连接器。
V2 已保留在 dist/v2.html；本地图标与来源记录在 dist/assets/SOURCES.txt。

V2 将“自己的设备承载个人分身”作为核心：记忆、授权、事项、档案在节点中统一归属；
优先展示授权内代答、代选、补问与跟进；新增可筛选、可展开依据的“你离开后”档案。
V1 已保留在 dist/v1.html，页面改版说明提供对照入口。
V2 补读：baseline/01（运行拓扑、对象权威与 memory）、baseline/09 §D/E（有限代选与记忆）。

打开 dist/index.html 可离线查看。全部素材在 dist 内，无外部字体、网络请求或分析服务。
本地 HTTP 预览：node design-demos/2026-10-11-website/serve.mjs
地址：http://127.0.0.1:4318

范围：依据近期规划重构官网内容，未审计实施、运行生产测试、修改现有官网或部署。
本版专注中文内容确认；既有官网中英文与主题切换不在本次独立原型中复刻。
页面顶部“查看改版思路”提供旧内容到新内容的映射与确认重点。
交互：五步旅程、三种决定的模拟反馈、四类设备场景、FAQ、改版说明弹窗。

主要阅读依据：
docs/plan/2026-10-09-complete-implementation/START-HERE.md
docs/plan/2026-10-09-complete-implementation/baseline/00-总方案与完成定义.md
docs/plan/2026-10-09-complete-implementation/baseline/03-产品交互记忆代表与注意力.md
docs/plan/2026-10-09-complete-implementation/baseline/04-迁移设备备份运维与上线.md（节点、平台和恢复章节）
docs/plan/2026-10-09-complete-implementation/experience/10-AI原生入口与首页修订.md
docs/plan/2026-10-09-complete-implementation/experience/11-外部问答个人空间与成果定稿.md
docs/plan/2026-10-09-complete-implementation/experience/12-手机平板与AppleWatch方案.md（移动与设备方向）
docs/plan/2026-10-09-complete-implementation/experience/13-手机原生思路重设计.md（定位与场景）
docs/plan/2026-10-09-complete-implementation/experience/14-移动端三场景与设备分层定稿.md
docs/plan/2026-10-09-complete-implementation/experience/15-触控输入与Duo分区设计.md
docs/brand/design-translation.md（保留品牌视觉，旧产品限制由新体验方案覆盖）
anyvia-site/index.html（现有官网定位与内容结构对照）

正式标志从 docs/brand/anyvia-mark.svg 原样复制。
页面中的“规划接入”不表示已验证兼容；示例数据不表示生产状态。

V5：首屏采用内置 image_gen 生成的设备静物主视觉，资产 dist/assets/personal-node-v5.png，提示词 review/v5-image-prompt.txt。第二屏将四个工具明确作为用途示例，增加更多 Agent 与开放连接器生态。V4 保留。check-v5.mjs：31/31 通过，含 320–1440 宽度、200% 缩放、离线图片与交互。

V6：融合用户 Anyvia-two-screen-HTML-handoff.zip 参考稿，重绘叠纸 SVG、补齐四品牌图标与用途，并统一后续区域的字号和纸面阅读节奏。入口 dist/index.html；版本 dist/v6.html；独立样式 dist/v6.css；设计取舍 review/v6-design-notes.txt。检查 31/31 通过。

最终版：dist/final.html（默认 dist/index.html 同步）。便携版 dist/final/index.html，打包 Anyvia-final-demo.zip。以完整七区交付稿为基础整合，保留五类设备与双向连接、四 Agent 图标及用途、完整记录与隐私边界。浏览器 39/39 检查通过。说明 review/final-integration-notes.txt；预览 node serve-final.mjs。
