# 13 · Agent 接入 T0 探测结论

> 核查日期：2026-08-31。本文只记录只读准备、离线验证和待授权清单，不是 Host Bridge、原生 App 或真实会话接入的交付证明。
> 裁定状态仍以 [05](05-open-questions-and-next.md) §1 Q7 为唯一来源；产品规划与本文件都不替代 [10](10-no-tab5-readiness-IMPL-PROMPT.md) 的软件/物理验收。

## 结论先行

| 项目 | 当前结论 |
|---|---|
| `preparation_gate` | `PASS`：只读探测入口、离线误报检查和七模式矩阵已具备；定向纠正后 supervisor 独立复核通过，P2-003 的历史不稳定性仍留账 |
| `readiness_gate` | `LOCAL_GREEN`（宿主软件门禁已通过）；物理项与真实会话仍未验证，矩阵保留原 inspect snapshot 的 `A0_BROWSER_MATRIX_GREEN_FINAL_SOFTWARE_GATE_PENDING` |
| `t0_connection_status` | `NOT_VERIFIED` |
| 真实源端 | 未创建、未读取、未写入 Codex / Claude 会话 |
| 产品代码 | 未改 `src/`、`web/`、firmware、DB、hook 或现有配置 |

`inspect` 成功只说明固定版本/帮助命令可以运行；它不证明某个 Desktop、TUI 或日常会话可被本项目观察、恢复或控制。当前七个单元格的 `confirmed_capability` 均为 `null`，状态均为 `unverified`。

## 本轮只读证据

探测脚本是退出即结束的 `scripts/agent-connection-probe.mjs`。它用固定 argv 和 `shell=false` 调用版本/帮助命令，子进程只收到必要的非凭据环境变量；不发送 prompt，不启动 Agent 或远程服务，不调用 `resume` / `fork`，不读配置、token、transcript、会话数据库或 hook。

实际 inspect 结果保存在 T0 私有目录，文件为新建独占 `0600` 文件，公开文档只引用脱敏文件名：

- Codex：检测到 `0.147.0`；`codex --help`、`codex app-server --help`、当前版本的 `generate-json-schema --help` 和只生成 schema 的命令均返回 0，生成 361 个 schema 文件。证据引用：`private-inspect:codex-inspect-final.local.json`、`private-schema:generated`。
- Claude：检测到 `2.1.243`；`claude --version` 与 `claude --help` 返回 0。证据引用：`private-inspect:claude-inspect.local.json`。
- 另保留了首次 Codex 输出 `codex-inspect.local.json`；该记录仍为 `unverified` 且未被覆盖。随后先核对当前子命令 help，再用新文件名完成上述 schema 生成，矩阵引用最终的 `codex-inspect-final.local.json`。

Codex schema 生成仅证明当前 CLI 提供了一个离线 schema 工具；根据 [官方 app-server 资料](https://learn.chatgpt.com/docs/app-server)，协议仍需单独核对实验性/生产限制、具名 thread 身份和实际宿主连续性。Claude 的 [Hooks](https://code.claude.com/docs/en/hooks)、[Agent SDK sessions](https://code.claude.com/docs/en/agent-sdk/sessions)、[Remote Control](https://code.claude.com/docs/en/remote-control) 与 [Legal and compliance](https://code.claude.com/docs/en/legal-and-compliance) 只作为上游资料引用，未被本项目当作接入证据。

公开矩阵的 `official_sources` 按产品只接受精确文档 host：Codex 为 `developers.openai.com`、`learn.chatgpt.com`，Claude 为 `code.claude.com`，并拒绝非默认 HTTPS 端口；这只是来源约束，不会把任何模式升级为已确认能力。`https://developers.openai.com/codex/app/` 当前落到通用 ChatGPT Learn 文档，只能作为上游入口，不能作为原会话控制证据。

## 收尾门禁与唯一 final P2 批次

宿主保留的收尾证据中，`env CI=true pnpm gate` 受控 retry 为 exit 0：672 tests、Chromium 5/5、e2e、lint、typecheck 和 build 均通过。首次尝试为 671/672，原因是旧 readiness 测试服务占用 `127.0.0.1:18787`；owner 授权停止该旧进程后一次 retry 通过。这是测试服务端口占用，不是 P2-003 的根因证据。

A0 三个 browser projects 为 15/15、exit 0。supervisor final inspect 保留在 `private-inspect:codex-inspect-supervisor-final.local.json` 与 `private-inspect:claude-inspect-supervisor-final.local.json`：分别为 Codex `0.147.0`（五项命令、361 个 schema）和 Claude `2.1.243`（两项命令），命令均 exit 0，输出文件为 `0600` 且 safety 标记全为 false；全程没有创建或读取真实 Agent 会话。宿主最终 matrix check 为 exit 0。

host-post-P2 首次 focused 证据（`host-post-p2-probe-tests.log`）为 exit 1、291/292；失败点是正向合成 inspect 的 version 为 `null` 而预期 `9.9.9`，该用例耗时 3265ms。该失败记录保留不覆盖，不能用此前本地 292/292 结果代替 host 结论。一次独立合成诊断记录到 version `unverified/timeout`、其余四项 passed，但未证明更深层根因。本次纠正已把安全摘要传入 version、conclusion 和必要 checks 的正向断言；Luna 的纠正后 focused run 为 exit 0、292/292。随后 supervisor 独立复核：同一命令 292/292，typecheck、两文件 ESLint 与 matrix check 均 exit 0（`host-post-p2-correction-*.log`）；两家 inspect 再以新 `private-inspect:codex-inspect-post-p2-correction.local.json` / `private-inspect:claude-inspect-post-p2-correction.local.json` 输出复核，版本、schema 数量、安全标记和 `0600` 权限均与上述记录一致。按唯一 final P2 批次规则只跑受影响门禁，未追加通用语义复审；这些通过不证明历史超时根因已消失。

- `T0-P2-001`：按产品精确限制官方文档 host，并保留 URL 安全约束；本批回归覆盖合法 host、非官方、跨产品、伪后缀、额外子域和非默认端口。
- `T0-P2-002`：按产品精确限制 inspect command 集合且无重复；Codex 为五项、Claude 为两项，并保留完整 unavailable/unverified 记录。
- `T0-P2-003`：仍为 `deferred`，不称 `fixed`。历史曾出现 71/72，之后无代码变化复跑 72/72，host-post-P2 首跑为 291/292，纠正后为 292/292，但根因仍未定；本批仅增加安全合成失败摘要与精确 `reason=timeout` 断言，不延长 timeout、不加重试。

## 能力与证据的分开口径

矩阵把能力候选和证据档位分成两个字段：

- 能力只能写 `observe`、`official-handoff`、`resume-idle`、`live-control`、`unavailable`。`resume-idle` 必须是原进程退出后新进程续同一持久 ID；`live-control` 必须仍有活跃原进程、同一源会话/回合身份、官方接口和具名证据。
- 证据档位只能写 `exists`、`upstream-declared-support`、`project-integration-build-passed`、`end-to-end-passed`。版本/帮助检查不会把行升为后两档。
- 连续性证据另标 `none`、`fixture`、`probe-session`、`user-session`。本轮测试里的 stub 是 `fixture`，不写进任何已确认能力；本矩阵的实际行使用 `none`。

机器可检查的完整记录见 [agent-connection-matrix.json](agent-connection-matrix.json)。`check --matrix` 会拒绝缺模式、未知枚举、字段矛盾、fixture 冒充端到端、没有具名证据的 `live-control`、把 `resume` / `fork` 当活跃原进程控制，以及失败命令被记成成功。

## 七个候选模式

| 产品 × 模式 | 已核查版本 | 候选能力 | 当前状态 / 阻塞 |
|---|---|---|---|
| Codex CLI `exec` | `0.147.0` | `observe`、`unavailable` | `unverified`；新跑一次不等于延续 Desktop/TUI 会话 |
| Codex TUI | `0.147.0`（CLI 版本） | `observe`、`official-handoff`、`unavailable` | `unverified`；尚无活跃 TUI 原会话证据 |
| Codex 独立 app-server | `0.147.0`（CLI/schema 工具） | `observe`、`resume-idle`、`live-control`、`unavailable` | `unverified`；未启动服务、未绑定 thread，亦未验证生产或 Desktop/TUI 连续性 |
| Codex Desktop | 未知 | `official-handoff`、`observe`、`unavailable` | `unverified`；没有安全的本地 Desktop 版本/帮助检查，未启动 Desktop |
| Claude CLI hooks | `2.1.243` | `observe`、`unavailable` | `unverified`；现有示例只覆盖 SessionEnd 标题/退出原因，不是每回合 Stop |
| Claude Agent SDK | 未知 | `resume-idle`、`observe`、`unavailable` | `unverified`；SDK resume/fork 不证明控制当前 TUI，版本/许可边界未核查 |
| Claude 官方 Remote Control | 未知 | `official-handoff`、`observe`、`unavailable` | `unverified`；资格、订阅和官方窗口未核查；不把它写成第三方接管 API |

账号接入方式在七行均为 `not-checked`。原厂登录、SDK/API key、订阅适用范围和模型费用必须分开核对；本轮不读取或中转任何凭据，也不以 API 账单替代原 Agent 订阅。

## 最短的真实会话验证步骤

以下是下一次、经 owner 一次性授权后才可执行的清单。每条都先绑定产品、模式、宿主别名、版本、项目/cwd 和一个具名源会话；记录源端身份与活跃进程状态，但真实会话 ID 不写入公开矩阵。

1. **Codex CLI `exec`**：为一次性 probe 会话记录启动参数和源身份，只验证观察结果与结束后的不可达；不要把新 exec 结果写成 TUI/Desktop 延续，也不要用它验证 `live-control`。
2. **Codex TUI**：在源端保持一个具名 TUI 会话活跃，核对观察到的产品/宿主/项目身份；断开入口后必须显示不可达。不得用新 exec、app-server 或 fork 替代原窗口。
3. **Codex app-server**：只在隔离的一次性源端核对官方 RPC。先记录活跃原进程、thread/turn 身份和官方接口，再验证 snapshot/状态；另做原进程退出后新进程按同一持久 ID resume 的测试。裸 WS 不对公网开放，schema 生成不能代替实际连接。
4. **Codex Desktop**：只走官方界面/官方跳转，绑定一个具名窗口后观察其会话身份；核对跳转前后是否仍是同一会话。不能把 CLI 或 app-server 的版本、thread 直接归给 Desktop。
5. **Claude CLI hooks**：不改日常 hook；若 owner 授权一次性 probe，使用最小脱敏 hook 输入，分别验证 SessionEnd 的触发和 Stop/每回合事件是否存在。只记录事件类型、退出原因和可达性，不抓正文、cwd 或历史 transcript。
6. **Claude Agent SDK**：创建一次性 SDK 会话并记录持久身份；让原 SDK 进程退出，再由新进程 resume 同一身份，明确标注 `resume-idle`。若 fork，必须写成新会话，不能升格为原会话控制；同时记录 SDK/API 与 CLI 订阅边界。
7. **Claude Remote Control**：由官方 CLI 建立一次性官方窗口，核对登录/订阅/部署资格后观察官方跳转；关闭或断开后应显示源端不可达。没有公开第三方接口时只记录 `official-handoff` 候选，不复制私有协议。

每条路径都要保留源端权限与审批，不把终端 Face ID/本地布尔值当成服务端授权。宿主休眠、进程退出或网络断开时应标 stale/不可达，不把最后一帧当作仍在运行。

### 写入类验证的共同附加项

只有 owner 另行授权、且上游路径确实允许输入时，才执行写入清单：

- 错误的会话 ID 与错误的回合 ID 必须拒绝；
- 同一 `request_id` 重复发送必须幂等，不得重复执行；
- 超时结果未知时只标失败/stale，不在后台重放；
- 过期请求、旧审批和目标不一致必须拒绝；
- 原窗口仍并发输入时记录控制权结果，不能用新进程冒充原进程；
- 断线恢复不能自动发送离线草稿，必须再次确认。

本轮没有执行上述写入验证。它们只能在具名、经允许的源端完成，离线 fixture 只能验证拒绝逻辑和字段约束。

## 一次性授权所需坐标

若要继续真实探测，请 owner 对每个选定单元格一次性确认：

| 必填项 | 需要给出的内容 |
|---|---|
| 产品 / 模式 | 例如 `codex-app-server` 或 `claude-remote-control`，不能只说“Agent” |
| 宿主 / 版本 | 机器别名、OS、产品版本；不要共享永久排除 trust domain |
| 拟创建的会话 | 新建一次性 probe 会话，是否允许保持原进程活跃、退出后 resume 或建立官方窗口 |
| 数据范围 | 只允许的项目/提示摘要范围；默认不读历史正文、凭据、配置和会话数据库 |
| 写入范围 | 只读观察，或明确允许的单句测试输入、回合、请求幂等和审批范围 |
| 费用 | 是否允许模型/API/语音等费用；未确认时不执行付费调用 |
| 停止条件 | 资格、许可、连续性或宿主身份不成立即停止并记 `blocked` / `unverified` |

在收到这些坐标前，不创建一次性会话、不读取日常会话、不修改 hook、不启用远程服务、不安装 App，不进入 T1–T3。

## 当前明确未验证

真实 Codex / Claude 会话接入、TUI/Desktop 并发、Remote Control 资格、SDK/API 许可路径、iPhone / Android Pad 真机、签名/推送、STT/TTS 与费用、组网、Mac mini 常驻部署和 docs/10 物理项仍未验证。宿主 `pnpm gate` 的既有软件门禁证据、A0 的既有 WebKit 结果、文档/工具通过和本轮 focused gates 都不能替代具名原会话证据；因此 T0 状态必须保持 `NOT_VERIFIED`。
