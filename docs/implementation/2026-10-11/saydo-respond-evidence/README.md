# SayDo 原审批来源建议验证

[ok] 当前 v2 合同修正使用独立 source_suggestion Effect，明确不含人类授权证明。旧 v1 Owner/representative 类型不变。精确当前 v2 digest：sha256:a70250f8658c7d31cca3ba9b3b6a4278d83ffca9c23e92d282c46d1d6b589f9c。

## 已运行

- 真实两产品服务、Owner 严格合同、HTTP、组合接线与旧 digest 拒绝：5 文件、10 测试通过。新增跨产品用例从 Source 的真实 SQLite pending receipt、Focus 和现有许可 inspect/prepare，生成真实交接；Anyvia 登记/提交后原 receipt 仍 pending、没有模型请求；原生状态机强认证终态后才观察 applied。
- Anyvia Owner 实际 Chromium/Firefox/WebKit：12 测试通过，含新 source_suggestion 导入、单独登记/执行与待原端确认展示。浏览器用例的业务 HTTP 是软件夹具，真实跨产品服务证据另列。
- root/web 类型检查、受影响 ESLint、Owner 构建与 diff 检查通过。精确文件 hash 与三引擎 bundle 身份见本目录 JSON。
- Source 另有真实生产 Console/Owner HTTP/SQLite 浏览器、96 项 daemon 回归通过及 15 项平台跳过、4 项 v1 合同通过；Source 证据位于 SayDo 候选仓 e2e/evidence/2026-10-11-source-respond/。

## 边界

测试仅使用本次隔离库、合成审批认证字段和软件管道/身份门；真实 SQLite 与原生审批状态机不等同真人屏幕确认或 Windows OS 证明。Windows 增量复验由原生平台验证线执行，完整 Mac gate 与独立评审由主任务统筹。没有真实账号/模型调用，没有读取用户 DB 或凭据，没有提交/推送。

Source 新增路径复用既有 Registry、Journal 与 business_intents；未准备、改写、撤销、过期、Focus/nonce 变化、弱认证及清理后重放均拒绝。Source 导出只包含来源建议，最终效果仍需原 SayDo 审批界面确认。
