# Mac 接续入口：完整升级进行中（2026-10-10）

用户本轮明确改为先收尾推送 GitHub，再去 Mac 继续开发调试。这里的“完整更新”指本轮源码、候选、测试与可续接记录完整保存；不代表 START-HERE 的全量升级完成。未产生签名 RC、统一验收或部署，原 7 天观察/5 人试用不可压缩。

先读本页，再读根目录 `IMPLEMENTATION-STATUS.md`，最后按原唯一入口 `docs/plan/2026-10-09-complete-implementation/START-HERE.md` 和其 baseline/experience 继续。仓库名仍 Octoooo，产品为 Anyvia。

## 安全取得代码

远端为 `git@github.com:Octo-o-o-o/Octoooo.git`，发布本轮的是 `main` 普通快进，不强推远端。先核对本机 checkout 的 `git status`，有本机改动时用新目录独立 clone，不覆盖现有工作。需安装 Git LFS；本轮一份 178 MB 的历史 ACP 证据包改用 LFS，以保留原始字节和证据 hash。LFS 只转换本地尚未推送的提交，旧 SHA 对照见同目录 `evidence/mac-handoff-20261010/lfs-commit-map.csv`。较早台账和候选内的 SHA 是原提交，不应盲判丢失。

```sh
git clone git@github.com:Octo-o-o-o/Octoooo.git Anyvia-mac-continuation
cd Anyvia-mac-continuation
git lfs pull
git switch -c work/anyvia-mac-continuation
```

2026-10-10 再次核查 Windows 本地分支、worktree 和独立 clone，发现配套 SayDo W10 的 16 个提交此前只通过本仓 bundle 交接，尚未直接推到 SayDo 远端。本次已补推 `codex/anyvia-w10-20261010`，远端精确提交为 `8c0e067b3458369ce33a234c3879e309e5fee1fa`；没有合入 SayDo main。需要源端时，在新的独立目录取得：

```sh
git clone --branch codex/anyvia-w10-20261010 git@github.com:Octo-o-o-o/SayDo.git SayDo-anyvia-mac
git -C SayDo-anyvia-mac rev-parse HEAD
```

原 bundle 仍保留。核查详情见同目录 [REMOTE-COMPLETENESS-AUDIT.md](REMOTE-COMPLETENESS-AUDIT.md)，媒体 clone 的未提交源码已逐字节确认包含在候选包中。源码保存完整不等于候选已集成或跨平台验收通过。

使用 Node 22.23.2、pnpm 11.20.0 与现有 lockfile 在 Mac 本机安装依赖。不得复制 Windows/其他 Mac 的 node_modules、原生输出、虚拟环境、数据库或秘密。`scripts/run-upgrade-source-check.py` 是 Windows 专用，Mac 不运行它也不照抄 Windows DLL/hash。在本机安装好 OpenSSL 后先做 `pnpm install --frozen-lockfile`、`pnpm build`、`pnpm typecheck`，再按平台检查测试；不要把 Windows 已通过算作 Mac 通过。首次运行必须使用独立临时数据路径、显式测试凭据和空配置，不读日用 `.env`。

## 正式树与候选边界

正式树包括之前 34 个本地提交及本轮 SayDo Owner 配对/DPAPI/诊断接线、严格合同/UI/生产路由和 WebAuthn 按需加载。当前完整测试仍有历史启动偶发问题，不能称整仓全绿。

| 包 | 保存位置（相对本目录） | 当前状态与下一步 |
|---|---|---|
| OpenClaw | `evidence/mac-handoff-20261010/openclaw-*.zip` | 原冻结+独立修复+root 61 路径合并候选都保留；未应用正式树。root包 EXACT-MANIFEST 是当前字节，旧 merge-report 是历史。必须按原始基线逐文件三方合并，并把测试提升到正式 tests；增长复制上限红/绿已保留。 |
| SayDo事件接收 | `evidence/saydo-event-receiver/HANDOFF.md` 与 ZIP | 33 路径候选，真实管道服务/HTTP分批有绿；后增 Owner 页面/统一历史未验证。包含 SayDo 三段 Git bundle 链。完整持续监听、四效果、B1 尚缺。Windows管道/DPAPI证据不能给 macOS 授权能力背书。 |
| 原生媒体 | `evidence/mac-handoff-20261010/media-native-*.zip` | 58服务、6浏览器与指定原生提交构建通过；最新 native overlay 尚未编译/接完整页面。包内 native/<platform>/overlay 是最新原生差异，优先于初期 overlay。所有 Mac-only 源码已带回；补充包含状态和生成项目差异。 |
| W11/W12 | `evidence/mac-handoff-20261010/attention-w11-w12-handoff.zip` | 24 路径候选，14服务/HTTP/真实轮换+类型通过；浏览器尚未通过。W11本轮只完成需求拆分，代表与维护 AI 未实施。不要把W12规则首片当完整通知产品。 |

每个包先校验 `packages.json` 或自身 manifest/SHA，解压到独立候选目录，读取 README/HANDOFF、original/raw-base 和 current main，逐文件三方合并。**禁止直接将 overlay 覆盖整个正式树。** 共享 schema、组合根、routes、Owner main/response 处有多个候选相交；逐批完成 API inventory、生成器、严格合同、真实领域测试和 UI 测试再提交。

## 已知 Mac 现场（历史只读快照，使用前重查）

MBP 用户 wangyixiao 的 `/Users/wangyixiao/WorkSpace/Anyvia-complete-upgrade-20261009/` 下：

- `native-apple-media-13c0621`：detached HEAD `13c0621e4d844a92adda89d28980d16879bbaae7`，仅 xcodegen 的 `OctooooSurfaces.xcodeproj/project.pbxproj` dirty。
- `native-android-media-a93c6af`：detached HEAD `a93c6af72258992962d260acbc73afec6d7b787e`，当时 clean。
- iOS/Watch 仅 build，Android Display/Companion build 和四项纯 JVM 测试通过；Windows 上后来新增源码已随包冻结，未编译。不要覆盖旧目录或把已生成工程 patch 硬盖到新生成版本。

## 收尾核对：还缺什么

1. **工程集成**：上述四组候选逐批合并、API/迁移/恢复/删除/权限/出站边界回归；尚未完成的 Owner UI 和媒体页面接线。
2. **完整产品闭环**：SayDo 四效果/B1/持续同步，W11 有限代表与维护 AI，W12 完整通知/回归/漏报，完整 onboarding/新增 Agent/手机平板 Watch 与系统入口。
3. **真实源端验证**：各 provider 独立 conformance 与真实账号；ChatGPT dot、Grok Bot、Meta Muse 仍须分别核实官方接入与审核/账号，不得用模型 API 或假已连接补位。
4. **真实平台/恢复**：目标 Linux 不等于 WSL；手机/平板/Watch真机、push、权限和后台，以及真实备份后端、换机/密钥/停旧写者/回退验收。
5. **质量与交付**：冷启动偶发超时根因、最新整仓完整回归、最终四角度独立 review 和修复、签名 RC/SBOM/同 hash 安装升级回退。
6. **外部条件**：账号/平台审批、设备/证书/费用、安全凭据引用、5人试用、至少7天代表性观察与最后生产切换窗口。均未完成，不伪造或用候选包结项。

## 本轮验证与限制

- 最新 SayDo 三引擎 UI 3/3，正式 Windows 独立进程诊断2/2，类型检查通过。
- WebAuthn 惰性加载后 private-fs + WebAuthn/共享操作认证180通过、1跳过；权限/会话/目标在原异步操作后仍同事务复核。减少可选依赖的初始加载不等于已证明修复偶发超时。
- 完整 gate 最近一轮2240通过/9失败/3跳过：8项是根agent漏用既有固定运行脚本导致OpenSSL找不到；1项是缺env启动10秒超时。补正确PATH定向177通过/1跳过，原红保留；没有因此声称最新全量通过。
- 精确检查结果在 evidence-index.json；未重跑的部分明确保留。候选截图/软件peer/编译不代表真实产品账户或真机验收。

## 必须继承的异常记录

此前代理在 MBP 广泛 Swift 测试中误触固定 Keychain 服务 `org.octoooo.r6.assistant-settings` 的 `state` 项；调用返回值被丢弃，是否修改原值未知，已停止此类测试。不得声称用户钥匙串未变，不扫描/猜测恢复；以后只用隔离命名空间或不执行存储代码的构建/纯测试。

此前自动审批拒绝写 `artifacts/w07-codex-human-stable-development/DESIGN.md` 后发生错误换工具重试，原记录已保留。该路径不得再尝试写入或通过管理员桥绕过。后续候选都不能用通过测试覆盖这条异常。


## Mac 后续结果（2026-10-10 21:54 +08:00）

本交接的四组冻结候选已在独立工作副本 `/Users/wangyixiao/WorkSpace/Anyvia-mac-continuation-20261010` 逐批接入并完成本轮工程回归。Claude/OpenCode Mac 缺口已修复；单次完整 gate、API 索引及三引擎整轮均通过。Node 2,290 通过 / 55 跳过；三引擎 429 通过 / 26 跳过。新版 Playwright 1.64.0 在 Mac 验证，Windows/Linux 尚未用新版重跑。原有“完整产品闭环、真实平台/账号/设备、最终独立 review/发布”待验项继续保留，本轮没有据此结清完整产品。

详见 [Mac 候选合入与回归](../2026-10-10/MAC-CANDIDATE-INTEGRATION.md)、最终结果 JSON 与证据 ZIP。没有新建提交、推送或部署；原工作区及上述异常记录保留。
