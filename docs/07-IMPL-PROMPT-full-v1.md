# Octoooo · 完整织网 v1 一次性实施 Prompt（Codex 执行版）

> **用法（owner）**：在仓库根目录启动 Codex（模型 gpt-5.6-sol，
> 交互式长会话；权限至少 workspace-write 并允许网络以安装依赖），把本文件整体作为首条消息，
> 或首条消息写"读取 docs/07-IMPL-PROMPT-full-v1.md 并按其执行"。
> 本 prompt 由 owner 亲自投喂即视为授权：`git init` 与本地 commit（**不含任何 push/远程仓库操作**）、
> 安装 npm/ESP-IDF 等开发依赖、在本机运行网关进程与本地端口。其余协作点见 §6。
> 本版 supersede 早先的分段版（spike→M0）：owner 2026-08-28 裁定**一次性连续施工，不分 M0/M1 闸门**。
> 全程用**简体中文**沟通与写 commit 信息；代码标识符与日志键用英文。

## 0. 坐标核验（先做；漂移即停并报告，禁止"应该差不多"继续）

1. 仓库根应有：`README.md`、`.gitignore`、`docs/`（01-07、00-inputs、review、private 子目录）。
2. `wc -l docs/0*.md` 量级参考：01≈95 / 02≈92 / 03≈143 / 04≈85 / 05≈190±15 / 06≈25。
3. 若无 `.git`：`git init` + 首 commit（`chore: 建仓（文档基线）`）。若已有 `.git`：先
   `git log --oneline | head` 报告 owner 再动。
4. `git check-ignore docs/private/` 必须命中；该目录内容**永不 commit**（含具名边界信息）。
5. 向 owner 确认两件现实事项：① M5Stack Tab5 是否已到货（决定 §5-P6 何时可烧录）；
   ② 本机是否已装 Node ≥ 20 与（若做 Tab5）ESP-IDF ≥ 5.3。

## 1. 必读文档（按序读完再动工）

1. `README.md`（项目定位与文档地位表）→ 2. `docs/06-glossary.md`（术语唯一口径：
read≠acknowledged、证据四档）→ 3. `docs/01-background.md`（单人边界；§6 基调：**慢而正优先，
不设 deadline**）→ 4. `docs/03-assessment.md`（§4 架构三分歧；**§6 风险清单：R5 安全不变量、
硬红线**）→ 5. `docs/05-open-questions-and-next.md`（§1 决策状态表含本次预裁定；§5 Backlog）
→ 6. `docs/02-inventory.md`（设备盘点；含私有层标注）→ 7. `docs/04-landscape.md`（生态坐标）。
`docs/private/boundary-runbook.local.md` **实施前必读**（红线细节），其内容不得出现在任何会被
commit 的文件里。`docs/00-inputs/` 与 `docs/review/` 为背景，按需查阅。

## 2. 本次实施的裁定基线（已定，不再讨论；owner 可随时推翻并告知）

- **范围（owner 2026-08-28 指令）**：一次连续施工到"完整织网 v1"（§4 交付清单），
  不设 M0/M1 分段闸门；早先 05 §2 的 spike 计划（S2/S3）被本次施工取代，S0/S1 的实质并入 P6。
- **Q1 连接层 = 自建薄网关**（只借鉴 OpenClaw 概念，不实现其 node 协议、不引入其组件；
  Tab5 用裸 ESP-IDF WebSocket client。缘由：单会话一次跑完场景下自建协议最短路径，
  且 owner 已清理本机 OpenClaw 部署）。esp-openclaw-node 不使用。
- **Q2 首屏 = Web surface 先行，Tab5 为并列 adapter**：全链先用浏览器页 + Mac 通知验收，
  Tab5 到货后烧录加入——硬件不阻塞任何阶段。
- **Q3 技术栈 = TypeScript/Node（网关与 adapter）+ SQLite（持久化）+ ESP-IDF/C（Tab5 固件）**；
  开发与首跑在本机，交付 Mac mini 部署包（部署动作是协作点）。
- Q4（开源）维持推迟；Q5（SayDo）维持缓议——**不改 SayDo 任何东西**，用通用 webhook/CLI
  source adapter 承接一切外部投递（SayDo 将来接这个口即可）。

## 3. 红线（每条可判定；违反即停并报告 owner）

1. **安全不变量（03 R5，原样执行）**：弱认证 Surface（Tab5/Web 页/推送）的一切输入视为不可信——
   只能触发 allowlist 内低敏查询/显示，或生成待强认证确认的 draft；**回程消息只进"无工具测试端"
   （网关内置的 echo/收件记录端点），永不注入带工具的真实 agent 会话，永不触发 shell/文件/网络副作用**。
2. **硬红线（03 §6 + 私有 runbook）**：不触碰任何排除 trust domain 的系统；所有 adapter
   默认拒绝、显式 allowlist；网关默认只绑 localhost/内网，不暴露公网。
3. **可开源卫生**：凭据/token 只进 `.env`（gitignored，交付 `.env.example`）；不入库本机绝对
   路径与其他项目细节；每次 commit 前 `git status` + `git diff --cached` 自查。
4. **范围墙**：§4 清单之外的功能（语音输入、音箱 TTS、Home Assistant、墨水屏、多用户、
   学习型路由、schema registry 服务、接真实聊天渠道）一律只在 `docs/05` §5 Backlog 记一行，
   不写代码。
5. **契约先行**：三份契约 schema（P1）定稿并有校验测试后，才写依赖它们的实现；
   实现与契约冲突时改实现或先改契约文档，禁止悄悄绕过。
6. **验收口径（03 R1）**：最终验收 = §7 清单的真实设备可见行为 **+** 全部门禁绿；二者缺一不可。
7. **诚实证据**：一切"完成/通过"断言附本会话真实命令输出或 `git log` 实际 hash；
   做不到/没做的用 ⚠️/❌ 如实标注，禁止"应该可以/基本完成"。
8. **文档同步**：发现 canonical 文档错误先改文档再改代码；05 §1 决策状态表是唯一裁定状态源。

## 4. 交付物：完整织网 v1（全部完成才算收口）

| # | 组件 | 内容 |
|---|---|---|
| D1 | 三份核心契约 | `docs/contracts/`：provider-inventory.schema、activity.schema、event-envelope.schema（JSON Schema，带版本号）+ 契约校验测试 |
| D2 | 薄网关 `gateway/` | Node/TS 常驻进程：WS 控制面 + HTTP 投递口；设备配对（首连出配对码、owner 批准入 SQLite，带 role/scope）；事件信封 v1；append-only 事件日志（JSONL，correlation_id 贯穿）；**无工具回程测试端**（收件记录 + 查询命令） |
| D3 | Activity 服务 | 统一事项模型（SQLite）：权威生命周期状态 unread/read/acknowledged/dismissed；多 surface 送达记录与已读收敛广播 |
| D4 | source adapters | ① 通用 webhook/CLI 投递（`curl` 或 `octo send "text"` 即可发一条事件，带鉴权 token）② Claude Code hook 示例配置（会话完成 → 投递一条，交付文档+样例脚本，不改 owner 现有配置） |
| D5 | surface adapters | ① Web surface（浏览器页：实时收显、点已读、文本回发→测试端；任何设备的浏览器都能开=顺带覆盖 iPad/MatePad/安卓）② Mac 通知（terminal-notifier 或 osascript；点击算 acknowledged）③ ntfy 推送（receiver-only：best-effort 下发，回调记 acknowledged 永不记 read） |
| D6 | Tab5 surface adapter | `firmware/tab5/`：ESP-IDF 工程（ESP32-P4 + C6 联网走 esp-wifi-remote/esp_hosted；M5Stack Tab5 BSP + LVGL）：连 Wi-Fi → 连网关 WS → 收显文本 → 触摸标已读/回发。分两步验收：最小上屏（原 S1 实质）→ 完整 UI |
| D7 | 规则路由 + Ledger | `devices.yaml`（从 docs/02 转机读，TBD 项留 TBD）；约束过滤→偏好排序的纯函数路由；context 为**手动切换命令**（在家/离开/勿扰，不建感知系统）；每次路由决策落 Ledger，`octo why <activity-id>` 能答"为什么去了 X" |
| D8 | 部署与运维 | Mac mini launchd plist + 安装说明；SQLite/JSONL 备份脚本；运行手册 `docs/08-runbook.md`（启动/配对/发一条/查日志/恢复） |
| D9 | 工程质量 | lint + typecheck + 单测 + 契约测试 + 端到端脚本（一条命令跑全链）；CI 等价的本地门禁命令写进 runbook；README 更新状态 |

## 5. 施工阶段（竖切：P3 起每阶段末系统都处于可运行状态；顺序推进，阶段内自治）

- **P1 基建与契约**：git 仓、目录骨架、工具链（pnpm/eslint/tsc/vitest）；D1 三份契约 + 校验测试。
  末尾做一轮**红队自检**（列出攻击面与滥用场景，对照红线 1/2 逐条回答）记入 `docs/review/contracts-selfcheck.md`。
  门禁：`pnpm lint && pnpm typecheck && pnpm test`。
- **P2 网关核心**：D2 全部 + D3 数据模型。门禁同上 + 配对/信封/Activity 单测。
- **P3 第一条竖切**：D4① webhook 投递 → 网关 → D5① Web surface 显示 + 回发到测试端。
  端到端脚本首次跑绿。**此后系统始终可用**。
- **P4 已读收敛**：D5②③ 接入；两个自建 surface（Web + Mac 通知或双 Web 实例）已读互认
  （验收测**权威状态收敛**，在线收敛上限定为 ≤2s 并写进测试；离线重连后收敛也测）；
  ntfy 回调记 acknowledged 且绝不影响 read。
- **P5 路由与 Ledger**：D7。验收：3 个人工注入 fixture（在家+屏前→只上 Web/Mac；离开→改推
  ntfy；勿扰→只落收件箱不推）规则命中 + `octo why` 输出含约束/偏好命中理由。
- **P6 Tab5 固件**（代码可与 P4/P5 并行准备；**烧录与实机验证需 owner 在场**，未到货则本阶段
  挂起并在 readback 中如实标注）：先最小上屏，再触摸回发与已读；实机证据（照片/串口日志）
  存 `docs/review/tab5-evidence.md`。
- **P7 部署与收口**：D8、D4②、README/05 更新、§7 总验收全跑一遍、readback 报告
  `docs/review/<日期>-full-v1-readback.md`（每项 ✅/⚠️/❌ + 证据）。

## 6. 协作点（仅这些情况停下等 owner，其余自治推进）

① Tab5 烧录与实机操作；② 部署到 Mac mini 的执行时机；③ 任何红线触发或与文档矛盾的发现；
④ ntfy 等需要 owner 手机装 app/配 topic 的一次性动作；⑤ P1 契约定稿后**建议**（非阻塞）owner
另开零上下文会话对抗评审一次：`codex exec -s read-only -m gpt-5.6-sol "审查 docs/contracts/ 三份 schema 的一致性、演进性与安全漏洞，对照 docs/03 §6 红线" < /dev/null`。

## 7. 最终总验收清单（readback 逐项给证据）

1. `octo send "hello"`（或 curl）→ Web surface ≤2s 实时显示；
2. 两个自建 surface：一处标已读，另一处 ≤2s 消失（权威状态收敛，含离线重连补收敛）；
3. ntfy 手机收到推送；点击回调后系统记 acknowledged，read 不变；
4. 3 个路由 fixture 全命中；`octo why` 给出可读理由；
5. 回程：surface 上回发文本 → 只出现在无工具测试端记录里（红线 1 验证：全仓 grep 无任何
   把回程接到 shell/agent 的路径）；
6. Tab5 实机收显 + 触摸回发（硬件未到则 ⚠️ 挂起，附固件构建通过证据）;
7. 门禁全绿：lint/typecheck/单测/契约测试/e2e 一条命令可复现；
8. launchd 在 Mac mini（或过渡期本机）常驻，进程 kill 后自动拉起，重启后事件与 Activity 状态不丢；
9. 配对流程演示：新设备首连需 owner 批准，未批准连接被拒。

## 8. 工作方式

- 分支：main 上小步提交（本仓单人全新项目）；每阶段完成一个提交簇，信息简体中文
  "做了什么+为什么"；`git add` 用明确 pathspec，禁止 `git add -A`。
- 遇阻：连续两次同一问题修不动 → 停下写清卡点与已试方案，报告 owner；不静默降级目标。
- 节奏：不赶工时；每阶段末更新一次进度小结（阶段/状态/证据路径/下一步）。
- 收尾：P7 的 readback 报告 + 提醒 owner 可另开零上下文会话对账整个实施。
