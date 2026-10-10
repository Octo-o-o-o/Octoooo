# 架构与协议独立交叉审查

日期：2026-10-09。审查对象：本目录 00—07 八份完整方案草稿。结论：**需修订后通过；两项阻塞级文档/恢复合同问题，六项重要问题。** 维持完整升级、分工作包实施、统一候选上线；不建议缩成 P0/P1。没有修改主文或产品代码，没有运行付费模型、安装依赖或操控现有会话。

## 阻塞级

### A-B01：App Server 的官方成熟度限制被缩窄为 WebSocket 限制

位置：02 §3、05 W07，关联 00 R13/R22。

官方 [App Server](https://learn.chatgpt.com/docs/app-server) 当前说明涉及 **app-server 命令及 WebSocket 传输**，不是仅 WS。改用 stdio、安装非 alpha 的发行二进制或关闭 experimentalApi，都不能把命令本身变成官方承诺的生产稳定接口。官方同页中的“stable API surface”指未开启实验字段的方法面，与命令整体成熟度是不同维度。

可落地修订：

1. 02 明文保留完整限制，不只提 WS；区分二进制发布渠道、命令成熟度、字段实验门、Anyvia 自身验收四项。
2. R13 保持必交研发和真实 conformance；以锁版、专用实例、显式启用、故障降级和回退支持的实验 profile 交付，不宣传官方 production-supported。
3. 总上线合同写清是否允许 Anyvia 自己维护并标明的实验连接。如果规定所有必交连接必须是上游生产稳定接口，则登记外部上线阻塞；不能用 stdio 绕过文档限制，也不暗中删掉 R13。
4. 当前本机 alpha schema 只能验证该 alpha 的类型，需另取目标非预览发行物生成 schema、做差异与真实握手。不得覆盖桌面应用自带版本。

关闭标准：00/02/05/06/07 的支持措辞一致；能力 manifest 含上述四维状态；产品不把“代码通过”展示成“上游生产支持”。这是设计与支持合同修订，不要求放弃 App Server 路线。

### A-B02：统一“先快照再订阅”存在永久漏事件窗口

位置：02 §2，§6 OpenCode 的重连描述，05 T05/T06。

在读取待决快照后、事件订阅建立前发生的新请求，可能既不在快照里，也不会随订阅重放。节点会显示可用但漏掉本应找人的问题，直接破坏产品核心。

可落地修订：连接器声明 snapshot/subscription/cursor 的准确能力。能先订阅的先建立流并缓冲，再取权威快照，按源事件 ID/revision/cursor 合并缓冲，确认追平后开放自动代表；有服务端快照水位或 replay barrier 的按该合同执行。没有重放和完整快照保证的连接保留 coverage gap，通过周期对账和原入口兜底，不称完整连续性。不要把一种顺序强加给所有协议。

关闭标准：在快照前、快照中、快照后到订阅完成之间分别插入新请求、撤销和本人原端回应；重连后均可恢复正确状态或明确保留缺口，不能漏报又宣称完整。暂停自动代表与是否允许用户只读访问应分别控制。

## 重要问题

### A-I01：仓内协议权威路径写错，且已有 TS7 采用事实表达不清

01 §2 写 `packages/contracts`，实际 `@anyvia/contracts` 在 `protocol/`。应改为沿 `protocol/src`、现有生成器与导出合同扩展，禁止新建平行 schema 正本。

当前 ADR 已采用 TS7.0.2 编译器，并为 Compiler API 工具保留 TS6 兼容 alias；本轮 package.json 确认 `typescript` alias 与 `@typescript/native` 的安排。升级计划应写“巩固并核验已采用 TS7 的工具/产物，按需更新 patch”，避免把整个 TS7 迁移当全新任务，或误删 AST 工具仍依赖的 TS6 API。以实际脚本调用和独立包产物为验收，不单看依赖名。

### A-I02：Node24/SQLite13 的兼容问题需要明确 fallback 组合

现仓 ADR 记录 Node24.21.0＋SQLite12 曾在 cleanup 崩溃，SQLite13.0.3 的定向重试通过但需要 Node-API10，高于原 Node22.13 底线。01 已写回归和 Node22 fallback，方向正确，但仅写“保留 Node22”不足以证明 SQLite13 能在所有旧 Node22 上加载。

修订：W02 冻结 Node patch、驱动版、实际 Node-API/ABI、OS/arch/libc、制品来源的组合；区分应用自带 runtime 和源码/外部宿主支持范围。历史失败组合、拟采用组合和保留兼容组合各自有退出与重复打开/关闭测试。若维持旧 floor，必须找到通过的兼容制品或保留已验证依赖组合；若需提高 floor，形成显式兼容变更与迁移合同。registry `engines>=22` 和某次 Node24 重试不能覆盖整条 Node22 支持线。

本轮未独立复现崩溃；此项事实来自当前仓库 ADR，不应写成本轮新测试结果。

### A-I03：MCP 新旧协议必须分 profile，不能共享 ACP/App Server 握手状态机

02 §10 指向 2026-07-28 规范，但缺少其与旧版本的实质差别。已核对 [传输规范](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports)：新版本按请求携带版本与能力元数据，服务器不主动发送 JSON-RPC request；旧版存在 initialize/session 语义，并有专门兼容检测路径。

修订：W05 明确 2026-07-28 wire profile 与实际客户端需要的旧版 profile；逐请求 `_meta.io.modelcontextprotocol/*`、HTTP 元数据一致性、取消和发现按所选规范实现；旧 SDK initialize 不能冒充新版。SDK 版本尚未成功读取时保留待锁定，先不要猜某 npm latest 能实现新规范。MCP elicitation 也按版本相应扩展实现，不复用 ACP server request。业务 Case/HumanRequest 身份独立于 transport/session。

关闭标准：至少实际接入目标宿主支持的版本；新旧 wire 兼容均有正反例，并将未支持 profile 清楚标出。不是要求让每个宿主先升级协议才能完成产品。

### A-I04：Capability 的“不支持”不能成为必交要求的自动豁免

02 的必交表有些行把恢复/permission 列作必交，随后又允许 unsupported。方向上尊重上游限制是正确的，但实施者可能把任何失败都标 unsupported 然后关闭 R14。

修订：每个 profile 分成“必须实现且真实通过”“上游可选、按声明验收”“明确不支持且 UI 不暴露”三列。记录官方资料/锁定 schema/实际探测/真实结果分别对应的证据。缺账户、环境或实现失败是 blocked/unverified，不是 unsupported。上游能力确实消失时需显式裁决和文档修订，不由 adapter 自行降级完成定义。

当前已核对 Gemini/Cursor 命令与草稿一致；ACP loadSession 必须协商也正确。但 `loadSession` 只说明可加载，不能自动证明另一活 runtime 可并发附着，或原 pending 跨 owner 重启仍有效。

### A-I05：默认严格 vault 需要锁态代次、索引范围与强删除边界

01 的内容信封加密＋内存索引是明确设计选择，不能只靠“用 AEAD”验收。至少补：

- nonce 与对象版本/密钥使用规则；密钥轮换的中断恢复和 key ID；所有正文-bearing 字段进入加密对象，不在旧 source、job、outbox 或 DecisionPresentation 投影里再留明文。
- 锁库提升 `vaultGeneration`，拒绝旧 worker/旧检索/待发包的新披露；索引按 owner/授权分区检索，回正文时重核当前记录、Grant、删除与 vault 代次。
- 内存索引“释放”不承诺操作系统交换文件、崩溃转储或托管运行时所有历史内存立即不可恢复；按实际宿主说明磁盘保护覆盖。
- 解锁冷建索引、分区缺页、10万记录和大附件场景分开测冷/热延迟；缺分区返回明确检索未就绪，不能给空结果当无资料。
- 04“销毁相关密钥”的强删除须处理所有受管备份中的被包装密钥和恢复材料。只轮换 vault key 不使旧备份失去解密能力；不可证明时整份受管归档删除并如实说明离线副本。

这些约束可在现有 W03/W14/W15 中落实，不要求额外建立独立密码服务。

### A-I06：HumanRequest 和 outbox 状态需保持正交及不确定账

01§4 先把本地与远端串成一条箭头，后又说分列。`rejected` 未区分本人拒绝、策略拒绝、原端拒绝。当前请求“唯一终局选择”也不能否认原端抢答裁决。

修订：冻结三个独立字段组：本地 request/decision revision、逐次 attempt、远端 pending/resolved/unknown 与结果；拒绝带真实 actor/origin。通知自动重试与原生决定提交分开类型。lease 过期不把已交出但无 ACK 的副作用重新变 pending；unknown 尝试一直保留，新增查证事件不能覆盖历史。本人修改已受理选择时建立关联新动作，不回写历史为“从未批准”。

关闭标准：本地提交先成功但原端已答、原端接受后本地落盘失败、worker 重领、凭据域变化和过期 ID 重用均不重复批准。

## 建议项

1. Claude defer 应明确是 `PreToolUse` hook 路径，不是把 canUseTool 返回值改成 defer。当前官方用户输入页支持长等待与持久恢复，草稿主体正确；锁版后仍需核其具体请求与继续方式。
2. Codex 现 adapter 对所有 server requests 返回“不支持/原生界面”，且专用 stdio 回合使用 readOnly/never；新增本人批准不能沿用这个 profile 然后认为回调自然出现。保留旧受限设备合同，新增 profile 明确用户选择、原生策略与可支持请求类型。
3. `afterCommit` 仅唤醒 outbox 的文字正确，保留。实际实现的同步 UnitOfWork 拒绝 Promise，模型/网络不能进入事务；暂停/锁态/撤权在最终交出点也要核验。
4. 构建与真实支持矩阵分开：一个 Node 包可安装，不代表该 OS 上每个上游 Agent 可运行。支持任意接口不应向用户强推统一工具安装。

## 实际阅读和核查记录

### 方案

完整逐份读取 00、01、02、03、04、05、06、07 全文，以及 `research/package-registry-snapshot.json`。没有把 06 的“现在开始实施”当成本次授权。

### 当前仓库与本地协议证据

读取：根 `package.json`、`protocol/package.json`、`docs/adr/0001-modular-foundation.md`、`apps/gateway/src/adapters/codex-control.ts`；定向搜索工具链执行记录和 Codex 本机生成 schema。上轮同一基线已读取 UnitOfWork、InputDispatcher、QueryGrant、恢复隔离等实现，本轮仅复用该明确基线事实，不声称做了全仓审计。历史崩溃原始 log 本轮没有重新运行。

### 本轮实际打开的官方资料

- [OpenAI App Server](https://learn.chatgpt.com/docs/app-server) 与其 `.md` 正文：核成熟度、初始化和实验字段分层；采用 OpenAI Docs 技能，先搜索再打开。网页调用部分超时后用只读 HTTPS 获取同一官方正文补齐。
- [Claude 用户输入](https://code.claude.com/docs/en/agent-sdk/user-input)：核 canUseTool、自动允许边界及 PreToolUse defer；没有将 Python 示例细节直接外推 TypeScript 实现。
- [MCP 2026-07-28 transports](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports)：核逐请求元数据、方向与旧协议兼容。
- [ACP session setup](https://agentclientprotocol.com/protocol/v1/session-setup)：核 loadSession 协商要求；未据此宣称通用 live attach。
- [Gemini ACP](https://geminicli.com/docs/cli/acp-mode/)：核 `gemini --acp`。
- [Cursor ACP](https://prod.cursor.com/docs/cli/acp)：核 `agent acp` 与 stdio。
- [Hermes programmatic integration](https://hermes-agent.nousresearch.com/docs/developer-guide/programmatic-integration)：核 ACP/TUI、client.capabilities、open_requests、inflight 和单 owner 边界。
- Node 生命周期页面本輪 HTTPS 读取失败；未凭失败结果推断其最新 patch。本轮仅接受 LTS 路线为设计方向，不认证具体未锁版本。

网页按相关段落核查，不声称全文阅读所有上游文档。registry 快照是主审先前取得、本轮读取的研究记录，不是本轮重新抓取所有 package。OpenCode/OpenClaw 当前 API、Saydo 全量实现、OAuth 权限、加密算法库选型和实际终端均未独立完整核验。

## 通过条件

修订 A-B01/A-B02，重要项落实到合同、工作包和测试；主审提供修订稿后复核。这里的“审查通过”只表示方案可供实施，不能替代 W00—W17 的代码、真实协议、设备、备份和统一上线验收。
