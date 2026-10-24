# 消费产品发问与回答回流（2026-10-23）

本轮按 [接入研究](../plan/2026-10-23-agent-product-connectivity-research/README.md) 实施。范围是 Owner 连接中心、原有 Personal OAuth/Dispatch、Grok routine 和 dot MCP Events，以及 Muse/Duet 可离线开发的 MCP 问答边界。真实产品账号验收与软件测试分别记录。

## 实现与适用范围

| 产品 | 本次实现 | 外部验收 |
| --- | --- | --- |
| 个人 Grok Bot | 新独立 profile；官方 routine webhook 触发；MCP 一次性领取、回答回流 | NOT_RUN，尚未配置实际 routine、密钥与产品侧 MCP 授权 |
| Grok Team Bot | 保留原 profile；同一触发合同；独立安装、OAuth family 和目标 | NOT_RUN，不用个人 Bot 的软件测试替代团队账号/成员验收 |
| ChatGPT dot | MCP 2.0 Events 发现、订阅/续期、回调验证、签名投递、取消订阅；共用领取/回报工具 | NOT_RUN，尚未在真实 dot 安装并订阅 |
| Meta Muse | 私人 Custom Connector 优先；目录发布另行安排；共用手动领取/回报候选 | NOT_RUN，私人 connector 的实际 OAuth/MCP 兼容仍待核对 |
| Claude Duet | 独立条件性 profile、OAuth scope 检查、手动领取/回报、离线测试 | NOT_RUN / owner_not_enrolled，按用户要求不调真实账号 |

登录继续留在官方产品中。产品作为 OAuth client 访问 Anyvia；Anyvia 只保存其自己颁发的授权，以及 Owner 明确填写的 Grok routine 触发凭据。本轮不读取浏览器 cookie、本机产品登录缓存，也不把 Codex/Claude Code 登录当作消费产品会话。

当前每次输入是一条独立问题，默认有效一小时；不会自动带入资料库、旧对话、附件或 Memory。若需要资料，仍使用既有独立处理/披露许可及 `anyvia_take_authorized_context`。本轮没有新增远端任务查询或取消 API，没有宣称可以续接厂商原生 chat/session。只有 Owner 可发问，弱认证 Surface 的 `test-inbox` 不接真实产品。

## 配置与使用

### 公共前置

1. 使用已启用 Personal MCP/OAuth 的网关。官方云端需要访问配置的 HTTPS issuer/resource；本机 localhost 测试不证明云端可达。本轮没有改运行中网关配置、开端口或部署隧道。
2. 在连接中心为每个产品配置独立安装，使用实际产品接受的回调地址和 OAuth client 配置，完成真实同意流程。安装名/owner 标签不证明官方身份。
3. 新授权需 `data:read product:respond`；dot 还需 `events:subscribe`。旧 `data:read` 授权不能自动获得新 scope。配置目标时服务会检查这些权限。
4. 回到连接中心，读取产品连接，选择确切的授权族登记。然后在“向已连接的产品发问”中选择已授权连接，填写目标名称并保存。

### Grok 个人与 Team Bot

在目标 Bot 创建 routine，选择官方 webhook 触发；把原端生成的 HTTPS URL 和 Bearer 密钥填入 Anyvia 的目标配置。两者加密保存在当前节点，列表和诊断不会返回它们。换凭据时创建新目标，再停用旧目标；不静默修改正在使用的目标。

在 routine 中配置如下行为（这是给用户配置 routine 的说明，不是 Anyvia 自动向厂商发送的指令）：

> 从本次 webhook JSON 读取 spaceId 和 requestId。用 Anyvia 的 anyvia_take_question 领取这一条问题。根据 question 回答，然后用同一 spaceId、requestId 和返回的 resultNonce 调用 anyvia_report_answer，提交 text 与 outcome=answered 或 failed。领取失败时停止，不搜索或重放其他请求。

Anyvia 触发体只有 `spaceId / routeId / requestId`，没有问题正文、nonce、资料或 OAuth token。问题正文只在原授权安装通过 MCP 领取时交付。HTTP 200 记为触发已接受，回答仍需单独回流。

### ChatGPT dot

在目标 dot 安装指向该网关的 MCP 插件，重新扫描工具及事件。在 Anyvia 保存 dot 目标后，页面会给出精确 `spaceId / routeId`。在目标 dot 中明确要求订阅 `anyvia.question.created`，收到事件后领取对应问题并回报答案。

回调 URL 和 `whsec_` secret 由 ChatGPT 的 `events/subscribe` 提供，Owner 不应手造它们。Anyvia 先发送签名 challenge 并核对回显；验证成功才激活订阅。一条目标只允许一个有效回调，多个有效订阅时拒绝发问，要求先在原端取消多余订阅。

当前实现：订阅最长一小时，尊重更短 `ttlMs`，不授予永久订阅；验证缓存五分钟，换密钥重新验证；旧/新密钥双签名窗口一分钟。订阅记录持久化；单个桥接组件重建不丢失有效订阅。完整网关重启会按既有 Vault 规则推进权限代次，旧连接和订阅不能自动恢复执行资格，需重新明确 OAuth 同意并配置目标/订阅。过期后停止新事件。没有事件重放，cursor 为 null，也没有自动重发已创建的问题。未发送或结果未知的问题必须在 Anyvia 核对。

### Muse 与 Duet

Muse 首先使用私人 Custom Connector 路线，目录审核不是个人配置前置。Duet 只准备条件性连接。两者暂不自动唤醒；创建问题后在原产品明确要求使用页面给出的 `spaceId / requestId` 调用领取工具，再回报。只有在原产品确实支持所需 OAuth、MCP 工具时，这个操作才可进行。软件夹具通过不会把产品状态变为已验证。

## 已实现的本地接口

沿用 Owner 路由 `/v3/owner/personal/product-connections`，所有 POST 带原始 `expected` 边界和 `spaceId`：

| action | 其他输入 | 作用 |
| --- | --- | --- |
| bridge-configure | id、connectionId、target；Grok 另有 url、key | 创建不可变的加密目标，不回显凭据 |
| bridge-list | 无 | 当前空间最近 100 个目标和 20 个请求；旧请求可按编号读取 |
| bridge-ask | id、routeId、question、expiresAt | 原子建立原 Dispatch 意图并尝试一次触发 |
| bridge-read | id | 读取本地投递、领取与回答状态 |
| bridge-stop | id | 禁止本地继续领取/回报，不证明远端任务停止 |
| bridge-disable-route | id | 永久停用此目标后续触发、领取与回报 |

MCP 工具：

- `anyvia_take_question({spaceId, requestId})`：仅该 family 一次性领取；返回 question、resultNonce 等本次数据。丢失响应不能再次领取。
- `anyvia_report_answer({spaceId, requestId, resultNonce, text, outcome})`：需要 `product:respond`，限时、限长、同请求同主体；相同终态重报幂等，冲突拒绝。仅保存文本，不执行返回内容。

dot 的 `events/unsubscribe` 使用原 event name、arguments 和 delivery URL，按身份匹配且幂等；不是传 subscription ID。`events:subscribe` 只授权订阅机制，不授予读取任意记录的权限。

## 权限、持久性与故障语义

- 目标绑定现有连接的 installation/family/epoch、空间和原 Owner boundary。暂停/撤销父连接、锁库、恢复隔离、过期及 boundary 变化都不能被旧目标绕过。
- 问题正文和一次性回报 nonce 在既有加密 Dispatch 中；目标凭据、订阅和回答用 Vault 加密对象保存。新 SQL 表仅保存索引和版本，审计只写对象 ID/版本/时间。
- 问题与触发是同一 Dispatch 权威里的两份独立、各一次的意图；新增有界内部 batch 方法，使两份意图和投影一起提交或回滚。没有第二套执行授权库。
- 触发与领取最终交付前重新验证当前权限。已交付记录保持 unknown 预算，回答自报不核销预算、不自动完成 Case，也不声称官方身份已验证。
- 网关不自动重试、不自动恢复发送旧请求。同 ID 同输入返回既有投影，异输入冲突。进程在持久化后、触发前退出时可能保留 pending，页面明确显示“尚未确认触发”；不得据此换 ID 自动重放。
- 出站只允许 HTTPS/443，DNS 每次连接检查并固定地址，TLS 验证原 hostname，拒绝私网/本地/非公网地址，不跟随重定向；整体十秒超时、响应最多 16 KiB。
- 同时最多 16 个触发；持久对象总数上限 2048，达到上限明确拒绝新对象，不删除幂等证据来腾出执行资格。
- Owner 在发问后会保留请求编号。断线时只读状态，不能把重新发送当作重连。关闭浏览器不证明远端取消。

## 验证记录

本轮证据目录为 `artifacts/product-connectivity-2026-10-23/`，包含软件检查日志、运行器及 43 个相关源文件/合同/生成物的 `source-manifest.json` 摘要；锁文件摘要在每次命令前后记录。这是共享未提交候选的快照，不是独立提交。运行器固定现有 Node 22.23.4-anyvia-ipc2 / pnpm 11.20.0，拒绝隐式安装，任务内关闭 global virtual store 以匹配现有本地依赖布局。

已添加实际 SQLite/OAuth/MCP HTTP、HTTPS/TLS 和 Owner 浏览器用例，覆盖个人/团队隔离、一次性领取、重复回报、超时不重发、撤销、到期、重启、签名/取消订阅、弱调用方拒绝及回答按纯文本呈现。以下结果均为 2026-10-23 本机软件证据：

| 检查 | 本轮结果 |
| --- | --- |
| 产品连接、问答桥接、MCP、Dispatch、onboarding 相关 Node 回归 | PASS，17 个文件 / 120 项 |
| Chromium workspace / onboarding | PASS，2 个文件 / 13 项；包含新增页面发问→MCP 领取→回报→显示→刷新读取同一请求；发送次数仍为 1 |
| 构建、lint、根/examples/Web 类型检查 | PASS，最终 gate:full 的前置阶段 |
| 旧 Web 客户端同步、依赖边界、traceability | PASS，最终 gate:full 的前置阶段；traceability 通过不代表产品验收 |
| architecture-package 消费者 | 构建、确定性重建、打包、安装、Node、三个负例、浏览器通过；C 阶段 FAIL：spawn cc ENOENT，本机 PATH 无 C 编译器 |
| 失败项环境复验 | 修正任务运行器对 Windows `Path` 大小写的处理后，workspace Git 1 项、恢复集成/upgrade runner/secret-policy 38 项、Host capability probe 1 项、Harmony signing guard 2 项、fixture-lock/Tab5 screenshot 2 项通过；此前工具缺失不作为产品失败 |
| 文件系统夹具权限复验 | 普通 shell 的 symlink/FIFO 创建报 EPERM；使用项目已授权管理员桥后，preflight/ops/private-fs 共 275 项通过、2 项跳过，consumption 15 项通过，未修改测试或系统权限设置 |
| tooling / smoke | tooling 普通 shell 为 332 PASS、1 个 symlink 夹具 EPERM；管理员桥复验该文件 11/11 PASS。smoke 为 2 文件 / 7 项 PASS |
| native | 5 个文件通过；3 个固件文件因 `spawnSync cc ENOENT` 未通过；用例统计 6 PASS / 2 FAIL / 2 skipped，失败套件另计。不把缺编译器记为功能通过 |
| gate:full | 初跑在全仓 Node 阶段退出 1：462 文件通过 / 14 文件失败 / 15 文件跳过；2980 项通过 / 101 项失败 / 30 项跳过。14 个失败文件全部完成环境复验，合计 334 PASS / 2 skipped；原因是任务运行器漏保留系统 Path，或符号链接夹具需要管理员权限。没有将这些分次复验合并声称一次 gate:full 全绿 |
| git diff --check | PASS |

Chromium 证据位于 `test-results/personal-workspace-ui/chromium/1792728519716-6b10a74e-daab-428a-bc49-50e8b5f06731/`；架构包证据位于 `artifacts/architecture-package-sMD3Rb/`。整个过程中未更改依赖锁文件（SHA256 `0b4e44b9a95d2fc4b34750de0b10b00f5581bc1b44808af50d62e9beb748020f`）。

`artifacts/product-connectivity-2026-10-23/verification-index.json` 汇总逐次命令、退出码及 14 个失败文件的复验覆盖。释放共享构建/启动迁移窗口前再次核对，43 个快照文件未变化；后续其他授权开发改变工作树时，本记录仍只证明上述候选。

门禁的后续阶段已独立尝试 tooling、smoke、native，结果如上；全量 Chromium 和 e2e 未到达，未以本轮 13 项相关浏览器测试替代。剩余 C 检查需要可用的 C11/ASan/UBSan 工具链。管理员桥仅用于已明确报 EPERM 的临时测试夹具；审计 ID 分别为 `b52ba2c586b34da2847a94dfb04ecc17`（文件系统三组）、`759577e232e849c0ad392edeed28e4f1`（固件 manifest）、`33c5226a549540faaed36647d717abe0`（consumption），均 exit 0 / 未超时。

真实 Grok/dot/Muse：NOT_RUN；Claude Duet：按用户要求 NOT_RUN。软件通过、构建通过、安装和实际账号联通不能互相替代。

## 核对来源

- [Grok routines](https://cursor.com/help/grok-bot/routines)：触发入口；没有据此虚构结果/取消 API。
- [OpenAI MCP Events](https://developers.openai.com/plugins/build/mcp-events)：当前核对日期 2026-10-23；具体事件协议由本实现及 wire 测试落实。
- [Muse 私人连接](https://www.meta.com/help/superintelligence/1687253048996149/)与 [目录平台](https://platform.muse.ai/docs)：两条配置路线分别呈现。
- [Claude Duet 帮助](https://support.claude.com/en/articles/17631495-get-started-with-claude-duet)：资格与 connector 条件仍属外部验收。
