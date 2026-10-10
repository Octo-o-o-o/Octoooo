# Mac 接续：基线修复与未关闭项（2026-10-10）

状态：in_progress，未完整验收、未发布。独立 clone 位于 `/Users/wangyixiao/WorkSpace/Anyvia-mac-continuation-20261010`，分支 `codex/mac-continuation-20261010`，基于远端 `77b88c7576d35fc88d93b9a100a73154d15434da`。原 `/Users/wangyixiao/WorkSpace/Octoooo` 的未提交工作未修改。未 commit/push。

## 已完成并验证

- 读取 MAC-CONTINUE、IMPLEMENTATION-STATUS、START-HERE 和候选交接说明。完整 baseline/experience 正文尚未在本会话全部重读，进入产品候选集成前仍须按入口完成。
- 通过现有 127.0.0.1:7897 代理取得源码。Git LFS 3.8.0 下载到任务独立工具目录，官方 SHA256 匹配；只执行本 clone 的 `git lfs install --local`。`git lfs pull` 和 `git lfs fsck` 均通过。
- 使用 Node 22.23.2 / pnpm 11.20.0，独立安装本机依赖，未复制旧 node_modules、数据库或日用 .env。复用的是本机包缓存，锁文件及供应链策略校验通过。
- 修复 pnpm 缺失 koffi 构建许可：检查固定版本安装脚本后仅加入 `koffi@3.1.6: true`。该版本安装只检查自带平台预编译模块，无法加载时才本地构建。
- macOS OS 便利解锁未启用/提供方不可用时，返回 503；恢复隔离/未初始化返回 409，替代原未分类异常导致的 500。未授予便利解锁能力，未调用真实 Keychain 存取。
- Mac 测试临时目录先取得规范路径；严格生产路径/符号链接拒绝不变。新增真实目录和文件符号链接拒绝回归。
- ACP HTTP 夹具改用实际 Node 的 realpath 并验证其哈希；不再复制 Homebrew Node 导致动态库定位失效。
- 密钥轮换 HTTP 测试等待原有解锁限流窗口，未修改生产限流。

## 实际验证结果

| 检查 | 结果 |
|---|---|
| frozen-lockfile 安装 | pass |
| build + typecheck | pass |
| 最新 gate 的 build/lint/typecheck/Web client/boundaries/traceability | pass |
| 定向 12 文件 | 64 pass / 2 Windows-only skip |
| 首次完整 Node 回归 | 2163 pass / 32 fail / 57 skip，另有 1 个文件加载失败 |
| 修复后完整 Node 回归 | 2186 pass / 10 fail / 57 skip，另有 1 个文件加载失败；6 个文件仍失败 |
| git diff --check | pass |
| 浏览器、原生、真实账号、真机、独立四路验收 | 本轮 not_run |

首次 gate 自定义 PATH 漏掉 `/usr/local/bin`，头像 Docker decoder 一项因此失败；镜像实际已存在，补正确 PATH 后原测试通过。原失败保留，不能归为产品缺陷。首次网络直连/HTTP代理失败、pnpm 离线仍触发供应链联网失败、LFS 无认证失败均保留在任务工具目录；最终成功不抹去旧红。

原始检查日志与 runner 终态回执归档于 `mac-baseline-evidence.zip`。源码指纹、压缩包哈希与精确统计见 `mac-baseline-result.json`。不以这组定向通过代替整仓通过。

## 剩余基线缺口

1. Claude `personal-claude-runtime.ts` 仅有 Windows x64/Linux x64 二进制 pin，Mac profile 不可用，影响四项 Owner/撤销测试。需正式核验和接入 macOS 受管诊断 profile，不能仅放宽生产平台限制或修改测试伪造已支持。
2. OpenCode 测试和正式 owned process 使用 Windows x64 路径/pin/环境；当前 Mac 缺 `opencode.exe`，6 项测试及 1 个文件加载失败。应独立取得对应平台官方制品、核验版本/schema/默认拒绝策略，完成受管启动/退出与权限边界后改跨平台夹具。软件协议 peer 也引用该原生夹具，不能冒充已验证原生 Mac。
3. 冷启动历史偶发问题未关闭；本轮 private-fs 通过不证明根因消除。

## 候选预检（未应用）

8 个 ZIP 整包哈希与 CRC 通过。OpenClaw EXACT-MANIFEST 133项、W12候选/原基线38项、media manifest237项、SayDo候选/原基线55项字节哈希通过。清单详见 `mac-handoff-preflight.json`。

| 组 | 预检路径 | 相对当前 main 的文本三方冲突 |
|---|---:|---:|
| OpenClaw | 61 | 1（Owner personal-connections.tsx） |
| W12 | 24 | 0 |
| 原生媒体初期 overlay | 72 | 6（组合根、协议适配、Gateway、Owner responses、合同定义/运行时） |
| SayDo接收 | 33 | 0 |

四组共有17个相交路径。以上是每组分别对当前 main 的文本预检，不是合并接受，也不证明叠加后无冲突。媒体72路径包含初期原生副本；后续必须优先使用 `native/<platform>/overlay` 与 supplement，不能用本表替代最终原生集成校验。未执行候选内工具、未覆盖源码。所有四组仍 unintegrated。

## 接续顺序与边界

先关闭 Mac 基线平台缺口，再按 MAC-CONTINUE 校验原始基线、逐组手工三方集成并正式提升测试。保留完整 onboarding、Agent 生命周期、W11/W12、真实源端、原生设备/备份恢复、最终 review/签名/至少7天观察等未完成项。

继续禁止全包 Swift 测试触及固定 Keychain service `org.octoooo.r6.assistant-settings` / account `state`；未检查、修改或猜测恢复该项。被自动审批拒写的 `artifacts/w07-codex-human-stable-development/DESIGN.md` 未再次写入。Git LFS 使用既有 GitHub Git 认证，不等于执行产品用户存储测试。

## 2026-10-10 后续平台修复与新交接核对

隔离候选已快进到 b14e5b1，仅两份文档变化；SayDo 远端分支及包内事件 bundle 同为 8c0e067。112 个 evidence ZIP 的 CRC 与 LFS pull/fsck 通过。原 Mac 工作目录未合入或覆盖。

修复了官方 Claude/OpenCode arm64 固定二进制配置及测试夹具、Mac 临时目录规范化、恢复口令重复锁态轮询重建、未初始化资料库刷新重复跳转和旧浏览器导航断言。生产限流保持不变；两项轮换测试遵守一秒窗口。OpenCode 实际生产诊断/退出测试通过；Claude --bare 无账户诊断通过，不能据此证明真实账号或 OS 隔离。

分阶段结果：Node 2198通过/55跳过、tooling311、smoke1、native9、Chromium154通过/4跳过、E2E通过。最后两项浏览器夹具修订后，单命令 gate:full 尚未重新贯通；前三轮失败日志原样保留。Firefox/WebKit和四组候选集成尚待继续。详见 mac-platform-stage-results.json 与 mac-platform-stage-evidence.zip。


## 后续整合结果

本文件保留平台修复阶段的历史红/绿结果。四组候选接入后的最新单次完整 gate、API 索引与三引擎结果，以 [Mac 候选合入与回归](MAC-CANDIDATE-INTEGRATION.md) 为准；该最终结果不替代真实账号、其他平台和实体设备验收。
