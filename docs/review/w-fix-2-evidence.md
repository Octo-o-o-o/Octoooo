# W-fix-2 backlog 小合同 · 实施与验收证据（2026-09-02）

> Canonical 合同：[docs/18](../18-w-fix-2-IMPL-PROMPT.md)。本文件只记录本轮 supervisor
> 实际读取的代码、真实命令和原始输出摘录。详细 runner 日志与 cycle state 位于 gitignored
> `docs/private/plan/w-fix-2/`。Tab5 实机、真实 ntfy、Mac mini launchd、Tailscale、真实 Agent
> 会话与远端 `main` 均不在本轮，不能从本文件推导为已验证。

## 0. RECONCILE、合同与候选坐标

开工时 `feat/tab5-firmware`、本地 `main` 与远端两条同名 ref 均为 `f740353a…`，工作树干净。
实施 CLI 运行期间，owner 的外部操作把本地/远端 `main` 与 feature ref 同步推进到：

```text
git log -1 --format='%H %s'
03b2bfbcd83a61c1c47351a6f18e5f2d95460e47 docs: 记录 GitHub 仓库删除重建与旧历史清除核验
```

该提交只更新上一轮 readback；supervisor 没有删除仓库、没有改写或推送远端 `main`。S1 实现以
`03b2bfb…` 为最终基线继续，语义 GREEN 候选坐标为：

```text
python3 ~/.octoworkflow/candidate_fingerprint.py .
{"algorithm": "git-diff-v1", "fingerprint": "43d1bfdb48612ad934574982ad8a13394af4aa4391b369deae045ce9964eb012", "head": "03b2bfbcd83a61c1c47351a6f18e5f2d95460e47"}
```

合同只含一个 `workflow-v2` block，钉住 policy revision `2.4.2`：

```text
python3 ~/.octoworkflow/validate_handoff.py docs/18-w-fix-2-IMPL-PROMPT.md
{"status":"valid","contract_errors":[],"risk_violations":[],...}
exit 0
```

三份 schema 的收尾 SHA-256 与合同基线逐一相同：

```text
d25ed012c7ef32ab6a8e9abc7163f5c3de7fcd1871c2ca082cd5f83e2a5d90fc  docs/contracts/activity.schema.json
9c6771bbb8b18712f2c97857ae9959ab5ada532872be509a330c7a0c9c508a77  docs/contracts/event-envelope.schema.json
07c4c801be4559880295763a8043d580b3dcec106cc232724ca6936369113279  docs/contracts/provider-inventory.schema.json
```

`package.json`、`pnpm-lock.yaml` 与三份 schema JSON 均无 diff；没有引入依赖或升级协议版本。

## 1. B1–B7 实施落点

### B1 · `send` 默认 title

- [src/cli.ts:33](../../src/cli.ts) 固定 40 code points、句末符/CR/LF 边界与空正文回退；
  [src/cli.ts:94](../../src/cli.ts) 只在缺少显式 `--title` 时采用新算法，body 原样发送。
- [tests/cli.test.ts:47](../../tests/cli.test.ts) 覆盖显式 title、首句、40 + `…`、emoji 与正文；
  [tests/cli.test.ts:78](../../tests/cli.test.ts) 和 [tests/cli.test.ts:84](../../tests/cli.test.ts)
  分别覆盖 CRLF、lone CR，并断言 title 不含 `\r`。

### B2 · Mac callback POST-only

- 正式消费者 [src/adapters/mac-notifier.ts:56](../../src/adapters/mac-notifier.ts) 使用
  `curl --request POST`；仓库 grep 未发现其它正式 Mac GET 消费者。
- [src/gateway.ts:436](../../src/gateway.ts) 的 callback handler 只在 `method === "POST"` 时进入；
  [tests/gateway.test.ts:2097](../../tests/gateway.test.ts) 用同一合法签名 URL 断言 GET=404、delivery
  不变，随后 POST=200 且 delivery=`acknowledged`。

### B3 · Mac Surface 默认 device id

- [src/adapters/mac-surface.ts:13](../../src/adapters/mac-surface.ts) 生成
  `mac-<sha256(trim(lowercase(hostname))) 前 12 hex>`；[src/adapters/mac-surface.ts:20](../../src/adapters/mac-surface.ts)
  保持非空环境变量优先。
- [tests/adapters.test.ts:106](../../tests/adapters.test.ts) 覆盖确定性、规范化、不同 hostname、格式与覆盖；
  [docs/08-runbook.md:224](../08-runbook.md) 与 [.env.example:32](../../.env.example) 同步默认值和
  多机不得复制 ID/token 的约束，未记录真实 hostname。

### B4 · WebSocket 稳定认证错误码

- [src/gateway.ts:67](../../src/gateway.ts) 固定 `auth_failed/4401` 与
  `device_revoked/4403`；[src/gateway.ts:1001](../../src/gateway.ts) 区分初始认证，
  [src/gateway.ts:823](../../src/gateway.ts) 区分已认证 session；
  [src/gateway.ts:1168](../../src/gateway.ts) 先发含 `code` 的 error frame，再关闭连接。
- [web/app.js:252](../../web/app.js) 只按稳定 `code` 清 token；[web/app.js:289](../../web/app.js)
  展示 close reason，空 reason 才使用通用文案。
- [tests/gateway.test.ts:2147](../../tests/gateway.test.ts) 覆盖认证 error/close frame 与普通业务错误；
  [tests/browser.test.ts:678](../../tests/browser.test.ts) 证明变化后的显示文案不影响清 token，并覆盖
  close reason。
- [firmware/tab5/main/octo_network.c:363](../../firmware/tab5/main/octo_network.c) 仍只消费既有
  `error` 字段并容忍新增字段；[docs/contracts/README.md:49](../contracts/README.md) 记录兼容映射，
  协议仍为 `1.0.0`。

### B5 · ntfy priority 配置开关

- [src/config.ts:69](../../src/config.ts) 只接受精确字符串 `1`–`5` 并转整数；
  [src/adapters/ntfy.ts:38](../../src/adapters/ntfy.ts) 未配置时完全省略 `priority`。
- [tests/adapters.test.ts:46](../../tests/adapters.test.ts) 覆盖默认缺字段，
  [tests/adapters.test.ts:84](../../tests/adapters.test.ts) 覆盖整数 `priority: 4`；
  [tests/endpoint.test.ts:890](../../tests/endpoint.test.ts) 覆盖空白、越界、小数和文本 fail closed。
- [.env.example:26](../../.env.example) 明确这是 docs/16 T7 的全局实验开关，不按 Activity/context/
  紧急度动态映射。

### B6 · `renderInbox()` 保留行内草稿

- [web/app.js:345](../../web/app.js) 在替换 DOM 前按 `activity_id` 捕获草稿，
  [web/app.js:357](../../web/app.js) 只恢复仍存在卡片，成功发送仍在 [web/app.js:409](../../web/app.js)
  清空输入；没有 localStorage、IndexedDB 或离线队列。
- [tests/browser.test.ts:756](../../tests/browser.test.ts) 经真实 Gateway/浏览器正式事件路径验证：
  另一 Activity 的 created 与 updated 重绘均保留原草稿、原卡片移除后草稿不复活、成功回发只进
  `test-inbox`，且 `side_effect_allowed=false`。

### B7 · Tab5 read/dismiss 失败恢复

- [firmware/tab5/main/octo_ui.c:123](../../firmware/tab5/main/octo_ui.c) 点击后禁用按钮；
  [firmware/tab5/main/octo_ui.c:479](../../firmware/tab5/main/octo_ui.c) 在 display lock 内分别恢复
  read/dismiss 按钮并显示失败状态。
- [firmware/tab5/main/octo_network.c:596](../../firmware/tab5/main/octo_network.c) 只让 read/dismiss
  进入 UI restore API；未认证、`send_json` 失败、队列失败落点分别为同文件 627、665、689 行；
  network 文件未直接操作 `lv_*`。
- [tests/firmware-action-retry.test.ts:182](../../tests/firmware-action-retry.test.ts) 分别约束两个动作；
  [tests/firmware-action-retry.test.ts:205](../../tests/firmware-action-retry.test.ts) 绑定独立 UI 分支；
  [tests/firmware-action-retry.test.ts:244](../../tests/firmware-action-retry.test.ts) 对 read/dismiss × 三条
  canonical failure path 做交叉断言。

## 2. focused、固件与语义复审

Grok 初次实施 runner exit 0，耗时 1780.983 秒，事件日志 SHA-256
`af34e20d4fec76a9ece786b7737323414b8d7b93f53f8237eeef12540c45e638`，终态
`stopReason=end_turn`、实际 modelUsage=`grok-4.6-build`。

第一次 supervisor focused 调用误用了 login shell，切到 NODE_MODULE_VERSION 147，而已安装的原生模块
为 127；该程序性调用真实失败：

```text
was compiled against a different Node.js version using
NODE_MODULE_VERSION 127. This version of Node.js requires NODE_MODULE_VERSION 147.
Test Files  10 failed | 8 passed (18)
Tests  161 failed | 549 passed (710)
```

确认正常非 login 环境为 Node v22 / ABI 127 后，以 `sh -c` 重跑。本轮定向修复后的最终 focused 收据：

```text
pnpm --config.verify-deps-before-run=false lint
pnpm --config.verify-deps-before-run=false typecheck
pnpm --config.verify-deps-before-run=false test
pnpm --config.verify-deps-before-run=false test:browser

$ eslint .
$ tsc --noEmit
Test Files  18 passed (18)
Tests  712 passed (712)
Test Files  2 passed (2)
Tests  17 passed (17)
runner exit 0
log SHA-256 7b25f86d9ba23e8c3edccc329e59a1ae85887e6ffeb071fdbba2a7c5e1577ffe
```

Stage 2 固件门禁（ESP-IDF v5.5.5，构建目录与 manifest 目录均为
`firmware/tab5/build-stage2-wfix2`）：

```text
idf.py -B build-stage2-wfix2 build
octoooo_tab5.bin binary size 0x1599e0 bytes
Project build complete.

pnpm --config.verify-deps-before-run=false firmware:manifest --stage p4-stage2 \
  --build-dir firmware/tab5/build-stage2-wfix2
{"schema_version":"1.0.0","stage":"p4-stage2","target":"esp32p4",...}
runner exit 0
log SHA-256 344e5ee3e6db98e1246f16f95da9df05188cd25ba1a26895cdd0c4a7d192f1a4
```

独立回读：`CONFIG_OCTO_UI_STAGE_FULL=y`；binary `1415648` bytes；SHA-256
`c60f65dd1b14191df3f515a46d897c2c7edc5335cfa06d0560dd51096b2e5afd`；manifest 记录
ESP-IDF `5.5.5`、target `esp32p4`、stage `p4-stage2`、profile `full`。

首轮有效语义 review 为 RED，指出 `B1-CRLF`、`B6-ACTIVITY-UPDATED-TEST`、
`B7-DISMISS-TEST` 三个 P1。第 1 次产品修复 runner exit 0、`stopReason=end_turn`、实际
modelUsage=`grok-4.6-build`，日志 SHA-256
`13b39531ae5836407652321340bf92fdf519b9d649a1782384e5b2391c1c5930`。全新零上下文第 2 轮 Codex
`gpt-5.6-sol/max` 复审当前完整候选，结论 GREEN、blockers=[]、P2 delta=[]；事件流有
`turn.completed`，日志 SHA-256 `e79abb96c0cd51e9cb4c773099a65ec607edd7a4c5d75d699fe76ba9c3f7cfc8`。
其 manifest 经机械 validator 验证：

```text
python3 ~/.octoworkflow/validate_review_manifest.py ... --expected-ordinal 2 ...
{"next_action":"full_gate","policy_mode":"policy","policy_revision":"2.4.2","rule_ids":[],"status":"valid"}
```

一次较早的 review 报告因 supervisor 先后顺序错误而未通过 manifest 消费（cycle state 尚未推进）；
它只按 V2.3 记为程序性 incident，未当作 GREEN/RED、未占用产品复审预算。随后使用全新零上下文 reviewer
生成并消费了上述有效报告。

## 3. 语义 GREEN 后的完整门禁

候选 full gate 各执行一次：

```text
CI=true pnpm --config.verify-deps-before-run=false gate
$ pnpm lint && pnpm typecheck && pnpm test && pnpm test:browser && pnpm e2e && pnpm build
Test Files  18 passed (18)
Tests  712 passed (712)
Test Files  2 passed (2)
Tests  17 passed (17)
{"status":"passed","chain":"source -> gateway -> two websocket surfaces -> test-inbox",...,"reply_side_effect_allowed":false}
$ tsc -p tsconfig.build.json
exit 0
log SHA-256 4c19f81a86f444374408d0a62b5011aaa269c34847cd58674616fdc13324e724

CI=true pnpm --config.verify-deps-before-run=false test:browser:all
Test Files  6 passed (6)
Tests  51 passed (51)
exit 0
log SHA-256 c641d8a26eed7e686352bb6e899b7a7e9d1207770675ef67748b3136df247bb1
```

`cycle_control.py --check-coverage-matrix` 返回 `coverage_matrix_ok`；`--finalize` 返回
`status=finalized`，绑定 review ordinal 2、候选 fingerprint `43d1bfdb…` 与五项 exit-0 门禁收据。

## 4. 未做与物理验证边界

- ⚠️ Tab5 实机触摸、上屏、read/dismiss 真机重试未执行；这里只完成源码回归与 ESP-IDF 构建。
- ⚠️ 手表 S9、真实 ntfy 推送、Mac mini launchd 未执行。
- 未探测真实 Agent 会话，未接入 E1，未修改 Tailscale，未新增离线队列，未修改 schema JSON。
- 未删除或重建 GitHub 仓库，未推送远端 `main`；S1 只授权推送 feature 分支。
