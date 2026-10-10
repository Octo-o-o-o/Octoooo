# Mac 候选合入与回归（2026-10-10）

工作副本：`/Users/wangyixiao/WorkSpace/Anyvia-mac-continuation-20261010`，分支 `codex/mac-continuation-20261010`，基线 `b14e5b1043fd31a820ef362b4643e7fbab114c07`。原 `Octoooo` 工作区的既有改动未由本轮覆盖。没有新建提交、推送或部署。

## 当前结论

四组冻结候选已经逐批接入本工作副本，定向验证已完成；合并后的完整 `pnpm gate:full` 已在单次命令通过，API 索引复核与最终三引擎整轮均通过。本报告不代表整个升级产品完成或真实账号/设备验收。

## 合入范围

- OpenClaw：61 个候选路径，保留现有连接界面；正式化协议、HTTP、SQLite、Owner 测试，并补异步授权晚到写入的拒绝回归。直接依赖显式登记在 package/lock importer，未改变版本和完整性摘要。
- SayDo：33 个候选路径，保留 OpenClaw 的迁移、擦除、恢复隔离和契约注册；补 API 清单。事件共享类型拆到独立契约文件，历史读取不反向依赖服务，消除正式架构门禁检出的循环依赖。
- 媒体：72 个候选路径，加上包内较新的 16 个原生路径增量；旧 overlay 与 native overlay 按交接优先级及原始基线核验。正式化服务、编码与三引擎测试；修复正式严格类型/lint 约束和 Swift 运算符词法错误。
- W12 提醒：24 个候选路径；合并 API 写入上界、注册和 Owner 导航。保留 SayDo/OpenClaw/媒体共用路径中的全部有效增量。正式化 14 项候选测试及浏览器场景。

各组 `*-merge-evidence.json` 是合入时的前后摘要及三方解决记录，不代替后续修复后的最终源码摘要。原冻结包与旧失败证据未改写。

## 已有定向证据

| 范围 | 本机实际结果 | 边界 |
| --- | --- | --- |
| OpenClaw | 12 文件 46 项 Node 通过；三引擎 7 通过、2 跳过 | Firefox/WebKit 跳过依赖 Chromium 虚拟认证器的 allow-once 场景；软件 WS/SQLite 不能证明 Linux OS 隔离或真实模型账号 |
| SayDo 本地历史 | 3 项通过 | 实际 SQLite/AEAD、摘要与回执损坏、跨空间拒绝、Case 擦除、恢复隔离；历史夹具不铸造真实源认证 |
| SayDo Owner | 三引擎新增场景 3 通过；原 Windows 配对场景 3 跳过 | 验证 Mac 未配置服务拒绝、切换 Case 清除草稿、锁定清除显示。Windows 私有管道/DPAPI 未在 Mac 冒充执行 |
| 媒体 | 30 项 Node 通过；三引擎 6 项通过 | HTTP、SQLite、唯一 Dispatch 与明确标识的软件 OpenCode peer；不代表官方模型账号图像推理 |
| W12 与既有 attention | 36 项 Node 通过；三引擎 3 项通过 | 包括 14 项候选服务测试；此前未重跑的浏览器修改本次得到真实运行证据 |
| Apple 媒体 | iOS Simulator 与 watchOS Simulator 构建通过 | scratch 副本 build-only；没有启动 App、运行全套 Swift 测试或读取固定用户 Keychain |
| Android 媒体 | 加密媒体纯测试 4 项通过；Display/Companion Debug 构建通过 | 离线依赖；未安装或启动设备 App |
| 闭环取消与提醒共存 | 39 项定向测试通过 | 旧测试的全局 get 观测被提醒后台读取提前唤醒；只限定观测到闭环服务实例，保留取消、扫描上限和零见证断言 |

原生 scratch 编译输入与本工作副本的 129 个 Swift/Kotlin 源文件逐一一致，见 `media-native-built-source.json`。Xcode 工程/Info.plist 生成仅发生在 scratch 副本。

## 完整门禁中的已修复问题

1. 重新生成新增契约对应的 API 索引与 legacy Web 客户端，未放宽 drift 校验。
2. 修复 OpenClaw 可选字段在 `exactOptionalPropertyTypes` 下的赋值；状态查询 UI 对新增协议做明确类型分支和标签。
3. SayDo 契约/历史读取循环依赖改为单向契约依赖；正式架构检查已通过。
4. 合并后第一次 Node 全量为 2,288 通过、2 失败、55 跳过。两项失败均为旧取消测试被新提醒后台读取提前触发，失败原栈保留；限定本次闭环扫描后定向复验通过。

5. 合并后 Node 再跑仅剩 OpenCode 原生问题请求异步到达的时序假设：测试改为有界等待真实请求出现，再执行原回答与归属断言；未用模拟结果替换原生请求。
6. 三引擎全量第一次为 423 通过、6 失败、26 跳过。媒体权限增加复选框后，旧设备文本测试定位不再唯一，改为按文本授权标签精确定位。
7. Firefox/WebKit 导入文件暴露初始共享空间确定后重挂载清空文件的实际 UI 问题：共享空间初次加载完成前不挂载可编辑资料表单；三引擎原文件导入测试及设备文本授权复验通过。
8. 剩余 WebKit 冷启动离线模拟在 1.62.1 稳定复现内部导航错误；同引擎真实停止静态服务器和 Gateway 的冷恢复通过。两项诊断实验（启动后设置离线、等待 DOMContentLoaded）均失败且实验改动已撤回。上游 [#42775](https://github.com/microsoft/playwright/issues/42775) 与 [修复 #42894](https://github.com/microsoft/playwright/pull/42894) 对应此症状；独立 1.64.0 对同一未修改测试的 2 项冷恢复验证通过。候选工作副本因此将开发依赖精确固定为 Playwright 1.64.0，按官方工具安装对应浏览器；仅更新 Playwright/core 及其已移除的 fsevents 2.3.2 依赖，未放宽供应链策略。第 6 轮 gate 主动中止以免继续验证旧测试运行时；其 signal 终态保留，不计为通过。最终结果须以新版依赖下正式完整门禁为准。

9. 第 7 轮 Node 全量 2,290 通过、55 跳过，工具 311、冒烟 1、原生 9 均通过；Chromium 为 160 通过、1 失败、4 跳过。唯一失败是旧 MCP 测试点击入队后立刻调用领取端，早于异步入队完成。测试等待真实入队成功提示后再执行原领取与权限断言，定向复验通过；生产权限检查未改动。

## 保留的验收边界

- Mac 正式 Claude/OpenCode 的版本/摘要、启动、诊断、受管生命周期与 UI 证据见 `MAC-BASELINE.md` 和 `mac-platform-stage-results.json`。空账号原生启动不证明账号推理或操作能力。
- OpenClaw Linux 原生隔离、Windows SayDo 双产品管道/DPAPI，以及实体设备/真实供应商账号仍分别待验。生产端失败关闭不因 Mac 回归而放宽。
- SayDo 持续监听、四效果/B1；W11 代表与维护 AI；W12 完整通知交付与长期观测；完整手机/平板/Watch 产品体验不在冻结切片已完成范围。媒体 Apple 新图片 pane 尚未挂接到 SurfaceView，Android 图片 UI 也尚未接齐；本轮原生构建通过不能替代完整设备旅程。
- Playwright 1.64.0 的本轮完整门禁与三引擎验证仅在 Mac 运行；Windows/Linux 的新版测试运行时仍须在各自平台复验。
- 平台特有跳过与未执行项分开记录，不把它们计为通过。未运行全套 Swift 用户存储测试；此前固定 Keychain 事故边界继续保留。

## 本机复验前提

使用 Node 22 与本工作副本按锁文件安装的依赖；pnpm store 要与安装时一致。OpenCode Mac 测试运行时由 `python3 scripts/prepare-opencode-mac.py` 显式安装到仓库 ignored 的测试目录，固定 npm 包完整性和二进制 SHA；Claude 从锁定 SDK 的当前平台包解析。新机器还需用 `pnpm exec playwright install chromium firefox webkit` 安装锁定 Playwright 1.64.0 的三种浏览器。本轮最终复验把 `PLAYWRIGHT_BROWSERS_PATH` 指向同级工具目录的 `playwright-164-browsers`（通过官方 install 下载，不复用旧版二进制）；新机器可用自己的对应缓存路径。不要复制 node_modules、live DB 或用户凭据。

本机测试命令通过 `scripts/r6-isolated.py` 清除继承的产品环境配置：`pnpm gate:full`，另跑 `pnpm test:browser:all` 和 `pnpm check:api-index`。代理仅用于此前显式依赖/浏览器准备，测试夹具使用隔离的公开合成输入；未调用付费模型。

本工作副本使用以下环境复验（先进入本文开头的工作目录）：

```sh
export PLAYWRIGHT_BROWSERS_PATH=/Users/wangyixiao/WorkSpace/Anyvia-mac-continuation-tools-20261010/playwright-164-browsers
export PATH=/opt/homebrew/opt/node@22/bin:/usr/local/bin:$PATH
python3 scripts/r6-isolated.py pnpm gate:full
python3 scripts/r6-isolated.py pnpm test:browser:all
python3 scripts/r6-isolated.py pnpm check:api-index
```

Firefox 首次下载超时的原日志保留。最终复用了官方安装器留下的 95 MB 部分 ZIP，从同一官方 HTTPS 地址经 SOCKS 续传完成，校验 ZIP CRC 并记录 SHA-256，再通过仅绑定 loopback 的本地文件中继交由未修改的官方安装器安装。该过程仅恢复下载，没有修改浏览器或测试实现。

## 最终验证记录

`combined-full-gate-8`：2026-10-10 13:33:00–13:42:13 UTC，单次 `pnpm gate:full && pnpm check:api-index`，退出码 0，耗时 552.98 秒。

| 最终阶段 | 实际结果 |
| --- | --- |
| 构建、lint、类型、Web 客户端漂移、架构边界、追溯 | 全部通过 |
| Node | 299 文件通过、11 文件跳过；2,290 项通过、55 项跳过 |
| 工具检查 | 3 文件、311 项通过 |
| 冒烟 | 1 项通过 |
| 原生 | 7 文件、9 项通过 |
| Chromium | 40 文件通过、1 文件跳过；161 项通过、4 项跳过 |
| E2E | source → Gateway → 两个 WebSocket surface → test inbox 通过，含离线重连收敛 |
| API 索引 | HTTP/WS runtime registry 与 canonical schema hash 一致 |
| 三引擎整轮 | 114 文件通过、7 文件跳过；429 项通过、26 项跳过 |

`combined-three-browsers-2`：2026-10-10 13:42:22–13:54:26 UTC，`pnpm test:browser:all --reporter=verbose`，退出码 0，耗时 724.238 秒。Chromium 161 通过 / 4 跳过；Firefox 134 通过 / 11 跳过；WebKit 134 通过 / 11 跳过。此前 WebKit 的真实停止服务冷恢复、离线模拟冷恢复以及文件导入三项均在这轮通过，测试未跳过或放宽。

最终 214 个变更源码/配置路径的 SHA-256 与门禁启动时逐一一致；129 个原生源码摘要仍与成功构建输入一致。证据 ZIP 包含 99 份 runner 日志/JSON、各组合并记录和最终源码摘要，CRC 检查通过；旧失败、主动中止和下载超时均保留。

- [最终结果与源码摘要](mac-candidate-integration-results.json)
- [整合证据 ZIP](mac-candidate-integration-evidence.zip)
- [原生构建源码摘要](media-native-built-source.json)
- [Windows 最新交接核验](latest-handoff-verification.json)

所有完整原始 runner 日志与 JSON 也保留在同级 `Anyvia-mac-continuation-tools-20261010` 目录。没有新建提交、推送或部署；原 `Octoooo` 工作区的既有改动继续保留。
