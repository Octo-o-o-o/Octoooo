# 18 · W-fix-2 backlog 小合同 · 实施交接 prompt（2026-09-02）

> 地位：[docs/05 §5](05-open-questions-and-next.md) 中七个已裁定、无 owner 决策依赖的小项的
> 实施交接文档。实施主体为零上下文 Grok CLI；supervisor 只编排、核验与跑门禁。
> 本合同不授权真实设备、真实 ntfy、网络、launchd、远端 `main` 或 schema 演进。

```workflow-v2
{"policy_version":2,"policy_revision":"2.4.2","reviewers_per_candidate":1,"max_repair_rounds":3,"max_rereview_rounds":3,"max_semantic_children_per_parent":1,"second_red_action":"progress_gated_continue","full_gate_policy":"once_on_final_candidate_then_only_after_relevant_change","recursive_review_allowed":false,"p2_default_action":"record_and_defer_to_final_sweep","p2_immediate_fix_requires_owner":true,"max_final_p2_sweeps":1,"max_same_root_cause_repairs":2,"max_strategy_resets":1,"task_mode":"supervised_delivery","first_red_action":"auto_repair_once","rereview_context":"fresh_zero_context","full_gate_timing":"after_semantic_review_green","post_green_continue":"preaccepted_next_stage_only","reviewer_write_scope":"review_artifacts_only","review_manifest_validator_required":true}
```

## 1. 必读与角色边界

实施前按序读完，不读不动工：

1. 本文件全文；
2. [README](../README.md)；
3. [docs/05](05-open-questions-and-next.md) §0、§3.1、§5；
4. [上一轮 readback](review/2026-09-02-docs-vs-implementation-readback.fable.md) §7–§8；
5. [docs/17](17-w-fix-IMPL-PROMPT.md) 与 [W-fix 证据样板](review/w-fix-evidence.md)；
6. [docs/03](03-assessment.md) §6、[docs/08](08-runbook.md) §5 / §11–§13、
   [docs/16](16-watch-surface-plan.md) §5；
7. 下列任务列明的实现文件与测试文件。

实施者只改本合同授权的产品、测试与同步文档；不 commit、不 push、不改本合同、不写最终评审结论，
也不运行完整门禁。若发现必须改 schema、引入依赖或触碰范围外系统才能完成，停止并报告 supervisor。

## 2. 开工坐标、红线与基线

- 分支：`feat/tab5-firmware`；开工 HEAD 由 supervisor 的 preflight/runtime receipt 注入并核验；
- 先执行 `git status --short --branch` 与
  `python3 ~/.octoworkflow/candidate_fingerprint.py .`，确认与派发坐标一致；
- 记录 `shasum -a 256 docs/contracts/*.json`，收尾再次执行并逐文件比对，三份 schema JSON 必须
  全部 hash 不变；
- 回发只进内置 `test-inbox`，`side_effect_allowed=false`；不得新增 shell、文件、网络工具或真实
  Agent 会话入口；
- 不引入依赖，不做离线队列，不改变 Activity / event-envelope / provider-inventory 三份 schema JSON；
- 协议版本保持 `1.0.0`；B4 仅兼容式新增可选字段与既定 close code，不改变既有字段语义；
- 不触碰 `.env*` 的真实值，只编辑 `.env.example` 的注释键；不调用真实 ntfy，不改 Tailscale、
  launchd 或任何真实设备；
- 最小 diff；无关重构、格式化、依赖升级一律不做。

## 3. B1–B7 任务与逐项验收

### B1 · `send` 默认 title 不再取正文前 80 字

修改 [src/cli.ts](../src/cli.ts) 与 [tests/cli.test.ts](../tests/cli.test.ts)。显式
`--title` 行为完全不变；未给 `--title` 时按以下固定算法生成标题：

1. 对正文 `trim()`；
2. 取到第一个句末符（`.` / `?` / `!` / `。` / `？` / `！`，含该符）或第一个换行之前，
   两者取先出现者；若没有则取全部；
3. 用 `Array.from()` 按 Unicode code point 计数；不超过 40 个则原样使用，超过则取前 40 个并追加
   单字符省略号 `…`。

测试至少断言：显式 title 不变；多句正文只取首句；超过 40 个 code points 时为 40 + `…`；
emoji 不被 UTF-16 截半。正文仍原样作为 `body` 发送。

### B2 · Mac callback 收窄为 POST-only

修改 [src/gateway.ts](../src/gateway.ts) 与 [tests/gateway.test.ts](../tests/gateway.test.ts)。先用
`rg` 证明仓库内正式消费者只有 [mac-notifier.ts](../src/adapters/mac-notifier.ts) 的
`curl --request POST`，把 callback handler 的 `GET && mac` 例外删除。测试使用同一条合法签名 URL
断言：`GET` 返回 404 且 delivery 状态不变；`POST` 仍成功并把对应 delivery 记为
`acknowledged`。ntfy callback 的现有 POST 行为不变。

### B3 · Mac Surface 的默认 device id 唯一化

修改 [src/adapters/mac-surface.ts](../src/adapters/mac-surface.ts)、
[tests/adapters.test.ts](../tests/adapters.test.ts)、[docs/08 §5](08-runbook.md) 与
[.env.example](../.env.example)。`OCTO_MAC_DEVICE_ID` 非空时仍优先使用；未配置时固定采用：

```text
mac-<sha256(trim(lowercase(hostname))) 的前 12 个十六进制字符>
```

不得在日志或文档输出原 hostname。把纯函数导出供测试，测试固定 hostname 的确定性、大小写/首尾空白
规范化、不同 hostname 不同，以及格式 `^mac-[a-f0-9]{12}$`。docs/08 与 `.env.example` 明确：
该键是可选覆盖；默认值按本机 hostname 哈希派生；多台 Mac 不应复制同一 token。

### B4 · WS 认证错误使用稳定 code 与 close code

修改 [src/gateway.ts](../src/gateway.ts)、[web/app.js](../web/app.js)、
[tests/gateway.test.ts](../tests/gateway.test.ts)、[tests/browser.test.ts](../tests/browser.test.ts) 与
[docs/contracts/README.md](contracts/README.md)。三份 schema JSON 不动。固定映射如下：

| 场景 | `error.code` | WebSocket close code | close reason / 既有 `error` 文案 |
|---|---|---:|---|
| device 不存在、token 不匹配、轮换后旧 token | `auth_failed` | `4401` | `设备认证失败` |
| device 已撤销、在线 session 被撤销 | `device_revoked` | `4403` | `设备认证已失效` |

要求：

- 网关先发送 `{type:"error", error:<既有文案>, code:<稳定字符串>}`，再用表中 close code/reason
  关闭；其它 WS 业务错误不强行新增 code，也不因此关闭连接；
- `web/app.js` 只按 `message.code` 判断是否清 token，禁止继续精确匹配中文文案；清 token 后由关闭/
  重连路径重新发起配对；`close` handler 必须使用事件的 `reason`（为空时才用通用文案）更新连接状态
  与最近错误；
- 浏览器测试证明即使显示文案将来变化，稳定 `code` 仍触发 token 清理与重配对，并覆盖 close reason
  的可见展示；网关测试同时断言 error frame 和 close frame；
- [octo_network.c](../firmware/tab5/main/octo_network.c) 继续读取既有 `error` 字段并忽略额外 `code`，
  不要求固件按新 code 分支；构建门禁证明兼容式新增没有破坏解析。

### B5 · ntfy `priority` 配置级开关

修改 [src/adapters/ntfy.ts](../src/adapters/ntfy.ts)、[src/config.ts](../src/config.ts)、
[tests/adapters.test.ts](../tests/adapters.test.ts)，必要时补 [tests/endpoint.test.ts](../tests/endpoint.test.ts)，
并同步 [.env.example](../.env.example)。固定语义：

- `OCTO_NTFY_PRIORITY` 未设置时，publish JSON 完全不含 `priority`；
- 设置时只接受十进制字符串 `1`、`2`、`3`、`4`、`5`，配置对象与 JSON body 使用整数；空串、空白、
  `0`、`6`、小数或其他文本都 fail closed；
- 这是 docs/16 T7 对比实验的全局配置开关，不按 Activity / context / 紧急度动态映射；
- `.env.example` 只增加注释键 `# OCTO_NTFY_PRIORITY=4` 及 1=min、3=default、5=max 的说明。

测试至少覆盖默认缺字段、配置 `4` 发出整数 `priority: 4`、非法值被配置层拒绝。现有 action callback
继续 POST，`tags` / `click` 不在本轮。

### B6 · `renderInbox()` 重绘保留列表行内回发草稿

修改 [web/app.js](../web/app.js) 与 [tests/browser.test.ts](../tests/browser.test.ts)。在每次
`renderInbox()` 替换卡片前，按 `activity_id` 捕获当前列表卡片的行内 reply 输入值；重建仍存在的
同一 Activity 卡片时恢复该值。只保留当前页面内存中的草稿，不使用 localStorage/IndexedDB，不做队列；
Activity 已 read/dismissed 并从列表删除时不得复活草稿；真正发送成功后仍清空输入。

浏览器测试至少断言：输入草稿后，由另一 Activity 的 `activity.created` / `activity.updated` 触发重绘，
原卡片草稿仍在；该卡片被移除后不再出现；成功回发仍只进入 `test-inbox` 且
`side_effect_allowed=false`。

### B7 · Tab5 read/dismiss 失败后按钮可重试

修改 [firmware/tab5/main/octo_ui.c](../firmware/tab5/main/octo_ui.c)、
[firmware/tab5/main/octo_ui.h](../firmware/tab5/main/octo_ui.h)、
[firmware/tab5/main/octo_network.c](../firmware/tab5/main/octo_network.c)，以及一个最小的
Vitest focused 测试（优先新增 `tests/firmware-action-retry.test.ts`）。保持成功路径与 reply 按钮行为不变。

要求：read/dismiss 点击后仍可进入 pending/disabled；若随后发现尚未认证、动作队列入队失败或
`send_json()` 失败，UI 必须在持有 LVGL/display lock 的 UI API 内恢复对应按钮为可点，并显示失败状态；
不得从 network task 直接无锁操作 LVGL 对象。focused 测试对上述三个 canonical failure path 与
read/dismiss 两个动作做源级结构断言；它是有限实现路径的回归断言，不声称替代实机触摸。

固件构建必须使用 ESP-IDF v5.5.5，先创建全新的 Stage 2 build 目录并明确使用
`sdkconfig.defaults;sdkconfig.stage2`，随后真实执行用户钉死的 build 命令：

```sh
source ~/.espressif/esp-idf-v5.5.5/export.sh
cd firmware/tab5
idf.py -B build-stage2-wfix2 \
  -D SDKCONFIG="$PWD/build-stage2-wfix2/sdkconfig" \
  -D "SDKCONFIG_DEFAULTS=$PWD/sdkconfig.defaults;$PWD/sdkconfig.stage2" \
  set-target esp32p4
idf.py -B build-stage2-wfix2 build
cd ../..
pnpm --config.verify-deps-before-run=false firmware:manifest --stage p4-stage2 \
  --build-dir firmware/tab5/build-stage2-wfix2
```

确认生成的 `sdkconfig` 含 `CONFIG_OCTO_UI_STAGE_FULL=y`；manifest 的 build 目录必须正是
`firmware/tab5/build-stage2-wfix2`。Tab5 触摸与上屏一律 ⚠️，不得报成实机通过。

## 4. focused 门禁与实施交付

Grok 完成 B1–B7 后运行一次合同 focused 门禁（非 TTY 每条都带 pnpm 配置）：

```sh
pnpm --config.verify-deps-before-run=false lint && \
pnpm --config.verify-deps-before-run=false typecheck && \
pnpm --config.verify-deps-before-run=false test && \
pnpm --config.verify-deps-before-run=false test:browser
```

再运行 §3 B7 的 Stage 2 构建与同目录 manifest。实施者最终只汇报：

- `git status --short` 与 candidate fingerprint；
- B1–B7 每项的 file:line 落点、对应测试名与真实输出摘要；
- schema JSON 收尾 hash 与开工基线逐文件一致；
- focused、固件 build、manifest 的真实 exit code；
- 明确列出没做：实机、真实 ntfy、网络/launchd、Agent 会话、schema 演进、commit/push。

不得自行运行 `CI=true pnpm gate` 或 `CI=true pnpm test:browser:all`；它们只在独立零上下文 Codex
语义评审 GREEN 后由 supervisor 唯一一次运行。

## 5. 评审、完整门禁与完成定义

1. Grok 实施 + focused/固件门禁全绿；
2. supervisor 对真实 HEAD / fingerprint 预检后，派一名全新零上下文 Codex
   `gpt-5.6-sol/max` 只读审查本合同全部 B1–B7、测试真实性、红线和 canonical reachability；
3. review manifest 经 `validate_review_manifest.py` 与 cycle-state 校验为 GREEN；若有效 RED，严格按
   workflow-v2 预算与 validator `next_action` 流转；
4. GREEN 后由 supervisor 唯一一次运行：

```sh
CI=true pnpm --config.verify-deps-before-run=false gate
CI=true pnpm --config.verify-deps-before-run=false test:browser:all
```

5. 证据落 [docs/review/w-fix-2-evidence.md](review/w-fix-2-evidence.md)，逐项含真实命令输出摘录与
   file:line；实机项标 ⚠️；之后由 supervisor 用明确 pathspec、简体中文提交信息提交到
   `feat/tab5-firmware`，本地 `main` fast-forward，并只推送 `feat/tab5-firmware`。

上述五步全部完成才可称 S1 完成。远端 `main`、仓库删除重建、真实设备与真实外部通道均不在本合同。
