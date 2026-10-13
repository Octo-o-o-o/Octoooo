# Anyvia Siri / 快捷指令接入实施交接（IMPL-PROMPT）

编写日期 2026-09-16。实施会话没有本会话上下文，这份文件加必读文档就是它的全部世界。方案正文：[2026-09-16-siri-shortcuts-plan.md](2026-09-16-siri-shortcuts-plan.md)（owner 已确认 D‑1 至 D‑6，见其 §8）。

## 任务

按方案实现三段：P0 网关文本助手 HTTP 入口与 `speech` 字段；P1 iOS App Intents Extension、共享 Keychain、App Shortcuts、Watch 查询 Intent、设置分区；P2 实机验收（S1–S4、A1–A5、A7）。P0 与 P1 在本仓完成并通过完整门禁后到检查点 CP‑1 停下；P2 只在 owner 确认实体动作后进行。产品显示名保持 `Anyvia`，Siri 主别名“阿尼娅”（变体“安妮娅”“阿妮亚”），次别名“手边”（产品中文名，2026-09-16 晚由“隧道”改定；installd 别名上限 3，未登记）。

## 先固定坐标（开工第一步，漂移即更新并标注）

编写会话 2026-09-16 实测值，不是保证：

| 项 | 值 |
|---|---|
| 仓库 | `/Users/wangyixiao/WorkSpace/Octoooo`，`main` = `1e49fcaf3ad34f89ba6a46a0174aa153b266c792`（“feat: 产品定名 Anyvia…”）；工作树仅 `docs/plan/2026-09-16-siri-shortcuts-plan.md`、本文件与 `docs/README.md` 一行未提交 |
| 运行中网关 | pid 6359，`node --import tsx src/index.ts`，监听 `192.168.31.132:8788`；Tab5/Passport/iPhone 正在使用，**不重启** |
| 运行中中继 | pid 97270，`node --import tsx src/device-relay.ts 18810 http://192.168.31.132:8788`，监听 `127.0.0.1:18810`；Tailscale Funnel `:10000` 指向它，这是 iPhone 现用的 HTTPS 入口，**不重启、不改 serve/funnel** |
| 其他监听 | 8787 被无关进程占用（yousage-relay）；tailnet-only 入口指向 18080；Funnel `:8443` 指向 8787，均与本任务无关，不动 |
| LLM 意图 | `OCTO_ASSISTANT_LLM_*`，超时变量 `OCTO_ASSISTANT_LLM_TIMEOUT_MS` 默认 5000（`src/config.ts:116`） |
| 助手 WS 处理 | `src/gateway.ts` `handleAssistantTurn` / `sendAssistantReply` / `handleAssistantConfirm`（约 2265–2340 行）；`GET /v1/assistant/status` 约 1291 行已按设备鉴权 |
| 白名单 | `src/device-ingress.ts` `deviceHttpAllowed` / `deviceSocketAllowed`；中继与 TLS 入口共用 |
| iOS 工程 | `surfaces/mobile/apple/project.yml`（xcodegen 2.45.4 在 `/opt/homebrew/bin/xcodegen`），目标 `Octoooo`（`org.octoooo.r6.apple`）、`OctooooWatch`、两 UITests；`CODE_SIGNING_ALLOWED: NO`；Swift 包 `OctoCore` 只有 `Endpoint.swift`、`SyncCache.swift` |
| iOS 凭据 | `App/Credentials.swift` `CredentialVault`：service `org.octoooo.r6.device`，`WhenUnlockedThisDeviceOnly`，无访问组 |
| iOS 设置 UI | `App/SurfaceView.swift` 的“连接设置”sheet（约 108–132 行），无独立 SettingsView |
| Apple 模拟器门禁 | `surfaces/scripts/verify-surfaces.sh --platform apple --mode mock`；桩网关 `scripts/native-mock-gateway.ts` |
| 真机签名 | Team 见 `docs/profiles/r6-surfaces.md:42`（不入库）；已装 iPhone 的是 r7 签名 Debug 制品 |
| 本机 shell | 没有全局 `pnpm`；用 `/opt/homebrew/opt/node@22/bin` 的 node 与 `./node_modules/.bin/*` |

用真实命令重核每一行后再动手；不同即以实测为准并写进启动记录。

## 必读（路径已核实存在）

| 文件 | 读什么 |
|---|---|
| `docs/plan/2026-09-16-siri-shortcuts-plan.md` | 全文；§4 网关增量、§5 iOS 设计、§8 已确认决定是实施依据 |
| `docs/contracts/voice-assistant.md` | §4 助手轮次、§5 确认、§6 会话/幂等/迟到、§8 变更记录格式；新增 HTTP 入口与 `speech` 要作为增量写进去 |
| `docs/profiles/voice-assistant-onboarding.md` | 现有验收分层与诊断方式，Siri 作为新接入端沿用 |
| `docs/profiles/r6-surfaces.md` | “设备入口与通知”与 r7 设备矩阵：白名单描述需同步改为“文本助手已放开、音频仍排除” |
| `docs/08-runbook.md` §“设备入口中继” | 中继启动方式与公网探针步骤；新增探针项 |
| `docs/review/2026-09-15-r7-execution.md` | D9 的入口裁定与证据格式，P2 记录照此写 |
| `src/gateway.ts`、`src/assistant.ts`、`src/assistant-llm.ts`、`src/device-ingress.ts`、`src/device-relay.ts` | 现有实现 |
| `tests/voice-assistant.test.ts`、`tests/device-relay.test.ts`、`tests/contracts.test.ts` | 测试风格与契约校验方式 |
| `surfaces/mobile/apple/{project.yml,Package.swift,App/Credentials.swift,App/SurfaceView.swift,App/OctooooApp.swift,Watch/OctooooWatch.swift}`、`surfaces/README.md` | iOS 工程现状、构建与门禁说明 |

## 允许改与不允许改

允许：`src/`、`tests/`、`docs/contracts/voice-assistant.md`、`docs/profiles/{voice-assistant-onboarding,r6-surfaces}.md`、`docs/08-runbook.md`、`docs/05-open-questions-and-next.md`（增量一条）、`surfaces/mobile/apple/**`（含 `project.yml` 与重新生成的 `.xcodeproj`）、`scripts/native-mock-gateway.ts`（补助手 HTTP 桩）、新建 `docs/review/2026-09-16-siri-execution.md`。

不允许：`firmware/**`、`surfaces/mobile/{android,harmonyos,shared}/**`、`surfaces/HuaWei_GT3/**`、`web/**`、`.env*`、`data/**`、`docs/private/**`、任何 `$HOME` 配置、Tailscale serve/funnel 配置、其他仓库；不改 bundle id、CLI 名、协议头 `Octoooo-Protocol-Version`、显示名 `Anyvia`；不 commit、不 push、不安装到设备、不重启网关/中继（CP‑1 之前）。

## 红线（可判定，共 12 条）

1. `deviceHttpAllowed` 只新增 `POST /v1/assistant/turns` 与 `POST /v1/assistant/confirmations`；`deviceSocketAllowed` 集合不变；`tests/device-relay.test.ts` 断言 WS `assistant.*`/`audio.*` 经中继仍被拒、owner/source/test-inbox/事件写入/配对批准仍 404。
2. 两条新路由必须设备鉴权：无凭据 401；无 `activity:view` 的设备 403 `forbidden`；owner/source token 不能使用。
3. HTTP 与 WS 共用同一 `AssistantService` 会话表与幂等规则：同 `turn_id` 同文本 `replayed:true`，不同文本 `failed/turn_conflict`；有测试。
4. `speech` 为可选字段，≤ 300 UTF‑8 字节；`text` 的现有断言全部不变；旧测试零改动即通过（只允许新增断言）。
5. 每设备 turns 限流 30 次/分钟，超出 429 且 `error.code = rate_limited`；有测试。
6. LLM 超时默认值改为 2500 ms，超时后走规则意图并在日志记 `llm_reason: timeout`；HTTP 响应总耗时在测试中 < 6 s。
7. `voice.*` 日志不含 `text`、`speech`、凭据；新增 `channel` 字段取值限 `siri|shortcuts|watch-siri|device`，非法值 400。
8. Keychain 项迁移到访问组 `$(AppIdentifierPrefix)org.octoooo.r6.shared`，可访问性 `kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly`；token 不出现在 `UserDefaults`、App Group 文件、日志或 Intent 返回值中（grep 证明）。
9. 副作用 Intent（已读/忽略）默认 `authenticationPolicy = .requiresAuthentication`，只有 App 设置开关为真时才 `.alwaysAllowed`；查询 Intent `.alwaysAllowed`；所有 Intent `openAppWhenRun = false`。
10. Watch 目标只编译查询 Intent，不编译副作用 Intent。
11. `INAlternativeAppNames` 恰为 `["阿尼娅","安妮娅","阿妮亚"]`（原第 4 项“隧道”因 installd 别名上限 3 未登记；产品中文名已改为“手边”）；显示名仍为 `Anyvia`。
12. 契约 `docs/contracts/voice-assistant.md` §8 有本次增量条目，`tests/contracts.test.ts` 与 `python3 scripts/verify-r6.py` 通过。

## 阶段授权终点

| 阶段 | 内容 | 终点 |
|---|---|---|
| P0 网关 | 4.1 HTTP 入口、4.2 `speech`、4.3 白名单、4.4 超时；`sendAssistantReply` 的身份有效性判定解耦为纯函数；测试；契约/runbook/r6-surfaces 文档 | 代码+测试+文档落地，完整门禁绿；不重启运行中网关与中继 |
| P1 iOS | 5.1 文件、5.2 Keychain 与 entitlements、5.3 Intent、5.4 别名与短语、5.5 自动化模板链接；`project.yml` 新增 `OctooooIntents` extension target 并 `xcodegen generate`；`native-mock-gateway.ts` 补两条 HTTP 桩；Extension 单测用 URLProtocol 桩 | 模拟器门禁与 `swift test` 绿；真机签名构建（`-sdk iphoneos`，Team 由 owner 提供）成功但**不安装** |
| CP‑1 | 见下 | 停止实施调用 |
| P2 实机 | owner 确认后：以新代码重启网关与中继、签名安装 iPhone/Watch、S1–S4 与 A1–A5、A7 取证，写 `docs/review/2026-09-16-siri-execution.md` | 证据齐全即停止；不 commit |

P0/P1 之间无依赖，可并行；P1 在 P0 未合入前用桩网关开发。任一阶段被真实阻塞（签名、Team、设备不在场）时保留部分落地与原始输出，不缩范围。

## 检查点（共 1 个）

**CP‑1**：P0+P1 代码完成、完整门禁与 Apple 门禁全绿、真机签名构建成功、未越界证明齐全。到此真实结束实施调用并汇报。通过后允许的范围：owner 一次性确认以下实体动作后进入 P2——用新代码重启 pid 6359 网关与 pid 97270 中继（保持相同监听地址与端口，先备份 `data/`）、把签名 Debug 制品安装到 owner 指定的 iPhone/Watch、在 HomePod 上开启个人请求。P2 结束仍须全任务验收（A1–A7）。

## 门禁（完整可复制）

```sh
cd /Users/wangyixiao/WorkSpace/Octoooo
export PATH="/opt/homebrew/opt/node@22/bin:$PATH"
./node_modules/.bin/eslint . && ./node_modules/.bin/tsc --noEmit
./node_modules/.bin/vitest run
./node_modules/.bin/vitest run --config vitest.browser.config.ts --project chromium
./node_modules/.bin/vitest run --config vitest.browser.config.ts --project firefox --project webkit tests/browser-ui.test.ts
./node_modules/.bin/tsx scripts/e2e.ts
./node_modules/.bin/tsc -p tsconfig.build.json
git diff --check
python3 scripts/verify-r6.py
```

```sh
cd /Users/wangyixiao/WorkSpace/Octoooo/surfaces/mobile/apple
/opt/homebrew/bin/xcodegen generate
swift test
cd /Users/wangyixiao/WorkSpace/Octoooo
surfaces/scripts/verify-surfaces.sh --platform apple --mode mock
```

真机签名构建（不安装，Team 由 owner 当次提供，不写入仓库）：

```sh
cd /Users/wangyixiao/WorkSpace/Octoooo/surfaces/mobile/apple
xcodebuild -project OctooooSurfaces.xcodeproj -scheme Octoooo -sdk iphoneos -destination 'generic/platform=iOS' \
  -derivedDataPath /tmp/anyvia-siri-derived CODE_SIGNING_ALLOWED=YES CODE_SIGN_STYLE=Automatic DEVELOPMENT_TEAM=<Team ID> build
```

`tests/preflight.test.ts` 会 spawn `pnpm`：在 PATH 前置一个 `pnpm` 垫片（内容 `exec /opt/homebrew/opt/node@22/bin/corepack pnpm "$@"`），不要全局 `corepack enable`。focused 运行只覆盖受影响文件，最终仍跑完整链。远端无 required CI；本地链全绿才可报候选完成。

P2 公网探针（CP‑1 之后，经 Funnel 入口，凭据用 owner 当场提供的 iPhone 设备凭据，不落盘）：`POST /v1/assistant/turns` 无凭据 → 401；带凭据文本查询 → 200 且含 `speech`；WS 发送 `assistant.turn` 经中继 → 被拒；`POST /v1/events` → 404。输出脱敏后存入 `docs/review/2026-09-16-siri-execution.md`。

## 汇报格式

每阶段结束与最终结束都按：完成 / 部分 / 未做 / 偏离 四栏；每个“完成”附命令、退出码、证据路径；A1–A7 逐条填“通过 / 未通过 / 未开始 / 待 owner”，不预填通过；未越界证明：`git status --short` 范围、未触碰目录清单（含 `firmware/`、`web/`、`.env*`、`$HOME`）、未执行的实体动作清单（网关/中继未重启、未安装、未改 funnel）。红线 1–12 逐条给出断言证据（测试名或 grep 输出）。

## 结束条件

到 CP‑1 即停止实施线并汇报，不自审、不派 reviewer、不 commit/push。owner 确认后的 P2 是 `continue`，不计 repair；P2 证据齐全或因设备/网络缺席而部分完成时，以真实状态结束当次调用。监督交付与独立评审仅在用户明确选择对应入口时执行；角色与预算读任务生效配置。
