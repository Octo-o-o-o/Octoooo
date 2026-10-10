# ACP 本地历史入口候选证据

冻结于 2026-10-11 03:49 Asia/Taipei；仅候选，无提交或发布。

## 改动

连接中心 ACP 面板新增与当前 preview 无关的已保存请求列表与详情。保留原始输入、会话、状态与回复；暂停、移除、重新添加、恢复隔离后可用当前 Owner/已解锁 Vault 查看本地加密记录，不恢复原有执行授权。原 observe、提交和制品来源守卫不变。

列表为 1–50 条有界分页，HMAC cursor 绑定 node、space、connection、Owner 权限代次及当前 connection revision/epoch。跨连接详情拒绝。HTTP body await 后重新核验 Owner，list/history 核验当前请求边界。未知、无回执和截断内容明确显示。

## 证据

- Node 22.23.2。RED：新服务 list 缺失（red.log）；最终服务回归 7 文件 31 测试通过（regression.log）。覆盖暂停、重新添加、恢复隔离、锁库、跨连接/空间、过期或损坏 cursor、旧权限代次、未知/截断、HTTP await 后 Owner 失效及严格 schema；原制品拒绝条件仍通过。
- Chromium、Firefox、WebKit 各 1 项新浏览器测试通过（browser3.log）。真实 Owner production bundle、Gateway/Vault 初始化；连接和 ACP 回复为明确软件 HTTP fixture，非真实供应商执行验收。覆盖页面重新打开，暂停/移除+恢复隔离、原话/回复以及未知截断；所有 ACP 调用仅 list/history。
- 根和 Web TSC、范围 ESLint、API index、边界、生成 client、diff check 通过。contract package 与 Owner production build 通过。
- 每浏览器目录有实际引擎、版本、bundle SHA-256 和 390px/桌面截图；Chromium 390px 已视觉检查。
- 初始工具调用遇到 pnpm 依赖检查取消，未安装；首次 browser runner 使用了缺失的默认浏览器路径；首次 contract build 因先于 API ledger 生成而失败，修正生成顺序后成功。均不计为通过。

freeze.json 是此增量涉及文件的内容哈希。后续全量 gate 与独立复审由主持继续。
