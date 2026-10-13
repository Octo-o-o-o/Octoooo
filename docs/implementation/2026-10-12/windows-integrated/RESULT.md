# 双仓最新 main 与本地更新集成验收

本轮已在 Windows 隔离目录合并远程 main、本地原工作及上一轮修复，并实际运行源码、浏览器、双仓联动、原生与安装验收。当前仍有必需验收失败，整体结论为 FAIL；尚未推送 GitHub，尚未合并远程 main。用户最新授权以“测试验收通过”为推送前提，该条件尚未满足。

## 固定版本与合并范围

| 项目 | 交接 SHA | 本轮复核远程 main | 最终代码候选 SHA |
| --- | --- | --- | --- |
| Anyvia / Octoooo | 578de7478fb8336ff016e688c6efff92e18f1372 | f7196890767e3fe377f2c90d6053d22583e8281c | 2bb8dccb7326f742b62f37a4f26b1be20178c006 |
| Anyvia-Assistant | 65d4320870864501cfb9931934edaf02d046e5c4 | 65d4320870864501cfb9931934edaf02d046e5c4 | 3284d6ccaf95f9d6412adad9e7a4db6320154311 |

隔离 checkout 分别为 `C:\WorkSpace\AV12-integration\Anyvia` 与 `C:\WorkSpace\AV12-integration\Assistant`，分支均为 `codex/windows-integrated-20261012`。没有改动原 checkout 的分支、HEAD 或文件。使用本机已有 Octo-o-o-o GitHub 身份完成 fetch，未输出凭据。实际目录名 Assistant 与任务文件中的 Anyvia-Assistant 名称不同，均明确指向同一私有仓库。

Anyvia 远程相对交接有 6 个提交，拉取并列出变化后才确定候选：e47ba3d（Apple voice 与恢复）、07a6cc5（Harmony 握手夹具）、6b2a0f2（固定 runtime 与 macOS CI）、91d87e0（Mac Claude 附件与夹具）、bbacff6（浏览器与当前设备导航）、f719689（PR #4 合并）。Assistant main 相对交接无新增提交。任务文件中的更早生产基线 bfd1684 / fd16ca8 也另作比较，完整提交、文件统计及集成提交在 [git-comparisons.json](C:/WorkSpace/AV12-integration/evidence/git-comparisons.json)。Anyvia Git LFS 文件实际存在，`git lfs fsck` exit 0。

本地层先保存为独立提交，再三方合并；保留原品牌、Windows 样式、网站资源和旧修复。冲突处理中保留远程诊断、设备导航以及原严格的 1 秒子进程故障轮询，没有替换成宽松判断。修复网站 lint 的真实 globals、未使用变量和空 catch 等问题，未禁用规则、排除新网站或改动 40 条原交互断言；参考 HTML 及 52 项 checksum 同步更新。

原网站在本轮期间仍被其他工作更新。第二次稳定快照截止 `2026-10-12T09:11:06.620899+08:00`，53 路径、12,188,655 字节，最终形成 52 个 Git 增量路径，均在 site/design；后续浏览器与 lint 对该候选实际执行。导入的 Lighthouse/live 档案是用户既有网站证据，不算本轮生产部署或本轮性能验收。

Python 最终增量仅 `pipeline/tests/test_runtime_identity.py` 新增 13 行，为提权创建的正例临时目录显式设置当前登录用户 owner，再执行原生产检查；生产 owner 校验、负例及安全断言均未改。

完整源码测试首先绑定 Anyvia `06c5d0d57fa161f19301851d39aeec6d7ee2c1bb`、Assistant `77e3a71dce8e17861e13754541a31cfe7d273901`。最终相对它们的全部差异及 hash 见 [final-candidates.json](C:/WorkSpace/AV12-integration/evidence/final-candidates.json)。Anyvia 的网关、产品 Web、协议、Windows 宿主、安装输入与 lockfile 未变；Assistant 的生产 Node/Python 代码与 lockfile 未变。沿用证据明确绑定旧代码 SHA，不称为在最终 SHA 重跑。最终 Anyvia 构建和静态门禁、网站浏览器、最终 Python 与 Assistant 完整 Node 门禁另行重跑。

## 环境与结果

本机 Windows `10.0.29683.0` x64，时区 Asia/Shanghai。测试固定 Node 22.23.2；Anyvia pnpm 11.20.0、Playwright 1.64.0（Chromium 1248 / Firefox 1555 / WebKit 2370）；Assistant pnpm 10.33.1、Playwright 1.61.1（Chromium 1228）。Python 3.14，uv，LLVM 20 / ASan，MSVC x64、固定 WebView2、.NET 与 Inno 工具已核对。两仓及额外测试 clone 均独立 frozen-lockfile 安装，没有共享 node_modules、venv 或原生产物。

下表中的 FAIL 保留原命令实际退出结果。BLOCKED 表示缺能力或条件的验收范围；SKIP 为原源码已有条件分支；NOT_RUN 为没有执行。筛选复测中的未选用例不算通过，也不冒充新增平台 skip。完整每条命令、exit、耗时、数量、绑定 SHA、原始日志字节数和 SHA-256 在 [COMMANDS.json](C:/WorkSpace/AV12-integration/COMMANDS.json) 与 [命令表](C:/WorkSpace/AV12-integration/COMMANDS.md)。

| 范围 | 状态 | 实际结果及限制 |
| --- | --- | --- |
| 两仓 frozen-lockfile 安装、SQLite / koffi 加载 | PASS | 两仓独立安装，原生模块真实加载与 SQLite 查询 |
| 最终 Anyvia build、lint、typecheck、价格/Web/boundary/traceability | PASS | 最终 2bb8 候选逐项 exit 0；lint 无放宽 |
| Anyvia 原完整 `r6-isolated.py pnpm gate:full` | FAIL | 管理员阶段 Node 2483 PASS / 3 FAIL / 23 SKIP；前置门禁全通过，后续链因 Node 失败停止 |
| Anyvia 完整门禁失败补测 | PASS / BLOCKED | 真实 TLS B1 用例补齐专用证书后 PASS；另两项 T11.995/.996 调用只允许 linux/darwin 的 closure，Windows 范围 BLOCKED，原命令仍为 FAIL |
| Anyvia tooling / smoke / native / e2e | PASS | tooling 311；smoke 1；native 9（7 文件）；e2e exit 0，均独立执行补齐停止链 |
| Anyvia Chromium / Firefox / WebKit 完整产品浏览器 | FAIL | 460 PASS / 5 FAIL / 17 SKIP，共 482；后续三份失败文件按原断言复测 17 PASS / 1 原 SKIP，两项 WebKit 音频再次 FAIL |
| 最终网站 Chromium | PASS | 20 个语言/主题/宽度组合，记录/待回应 demo、键盘、弹窗、焦点、主题持久化、移动菜单与 guide；8 张截图；无页面/资源错误 |
| 参考交互 / 静态内容 | PASS | 34 个 focused 交互检查，40 条原 expect 未变；37/37 静态检查；不代替真实浏览器 |
| Assistant 最终 `pnpm ci:node` | FAIL | 3284 候选 typecheck/lint PASS；contracts 162、platform 149、Console 658、CLI 74 PASS / 1 SKIP；daemon 3001 PASS / 1 FAIL / 45 SKIP，无旧 unhandled/cleanup 错误，剩余为真实 IPC close |
| Assistant Windows 失败文件补测 | PASS | 3 文件 517 项，原断言及 timeout 不变；隔离 Git 配置与短 home TEMP；无 unhandled error |
| Assistant `pnpm test:tools` / emoji / privacy | PASS | 实际工具门禁及独立 emoji / privacy 检查；最终收口另核对报告零 emoji |
| Assistant Windows `pnpm test:release` | FAIL / BLOCKED | provenance 正例遇 Windows 无 POSIX openat，保留 fail-closed；不得用路径 fallback 变绿 |
| Assistant release 后续独立子项 | PASS / FAIL | public-text-redaction、pairing-url、第三方 notices PASS；mobile/install-scripts Windows 原命令 FAIL（POSIX Bash 路径与 symlink 条件）；不隐去停止链 |
| Assistant Linux WSL2 release | PASS | 独立 Linux clone、Node/deps，77e3 代码 release 整链 exit 0；生产发布脚本最终未变，明确沿用 |
| 最终 Python Ruff / Pytest | PASS | 3284 候选 Windows Ruff 与管理员 Pytest 159；独立 WSL Ruff 与 Pytest 159；普通权限最终 Pytest NOT_RUN |
| Assistant 默认 Console Playwright | PASS | 66 项真实 Chromium；默认配置未收录 Source respond |
| Assistant Source respond 专项 | PASS | 3 文件 10 项，独立专项真实 Owner UI 与交接截图；原审批仍 pending |
| 双仓真实业务与 Windows B1 | PASS | 6 文件 11 项；双方实际 SQLite、摘要拒绝、建议准备/提交、pending、撤权/过期/重放；命名管道、CredMan/DPAPI、HMAC、localhost TLS 返回 |
| Windows addon 本轮编译 | PASS | 隔离目录实际编译，不拿旧产物冒充；native / ASan 测试 exit 0 |
| Windows 安装包构建 | PASS | 238.582 秒；保留固定许可/EULA 校验；NotSigned 测试包 |
| 隔离真实安装与重装/卸载 | PASS | 8/8 安装生命周期检查与 18/18 宿主程序化 walkthrough；中文空格路径、数据库/密钥/偏好保留、无开发 PATH、单实例、真实父退出与 5 秒子进程回收 |
| 干净机器 / 签名 / 真人点击 / 真设备 | NOT_RUN / BLOCKED | 本轮是程序化本机验收；没有签名证书、独立干净 Windows、macOS/iOS/Android/Harmony/Watch/car 设备与真人生物识别条件 |
| GitHub 托管 CI / 推送 / 合并 main / 发布 | NOT_RUN | 本地验收未全通过，未触发远端写入、部署或 Release |

原已有 SKIP 原样保留，不计 PASS。Anyvia Node 23 项包括 Mac OpenClaw/Claude/OpenCode 范围、ACP 托管/诊断、packaged-service 与资源限制等；浏览器 17 项为原平台条件（包括 Windows WebKit T02.610 的离线网络模拟、非 Chromium 的真实进程 kill 等）。各入口条件在原测试源码；完整计数在原日志。首次错误浏览器缓存路径造成的 197 hook 未运行与后续音频筛选的 37 未选测试，单列为环境失败/筛选，不能混入平台 PASS 或伪称平台 SKIP。

## 仍阻止完整验收的两类问题

1. **Windows Node IPC close：FAIL。** `packages/daemon/test/daemon-process-ownership.test.ts` 的“IPC 断开时拒绝加载入口，真实 close 后才结束”在原 5 秒内未观察到真实 `ChildProcess.close`。最小复现使用 Node 22.23.2、24.21.0、26.10.0，每个版本 3 个 case 为 2 PASS / 1 FAIL，三版本合计 9 个 case、6 PASS / 3 FAIL；进程真实退出 1、stdout/stderr 已结束、入口未执行，但 close 缺失。没有手动 emit、内部计数写入或外部 kill 来伪造通过。实测与 [Node 官方 issue #65646](https://github.com/nodejs/node/issues/65646) 的关闭计数问题相符；属于当前证据支持的推断，不称已有正式版本修复。细节在 [IPC 独立评审](C:/WorkSpace/AV12-integration/evidence/review-ipc.md)。

2. **Windows Playwright WebKit Blob 音频：FAIL / 平台能力 BLOCKED。** 原 live voice 与 preview 两项完整测试及定向复测都真实失败：媒体 error code 4 / NotSupportedError，没有真实 playing / ended 或时钟推进。公开 PCM WAV 对照（24,044 字节，SHA-256 `1dff18598b89148d31e9a86236778dfe9e8ac2d3c0a340da760a5701278ac5a2`）经 HTTP 真播放、ended 与时钟 0.5 秒通过；Blob URL、Blob srcObject、Blob source 三路失败，AudioContext / MediaSource 不存在。公开探针 1 PASS / 3 FAIL，见 [媒体诊断](C:/WorkSpace/AV12-integration/evidence/media-probe/result.json)。[WebKit 官方 Windows Media Foundation 源码](https://github.com/WebKit/WebKit/blob/main/Source/WebCore/platform/graphics/win/MediaPlayerPrivateMediaFoundation.cpp) 的 URL 加载路径支持该平台原因判断；没有放宽 CSP、Authorization、bounded fetch 或 Blob 断言，也没有暴露未认证音频 URL / query bearer / cookie 换绿。需要能够实际支持此音频路径的 Windows 浏览器构建，或经安全合同评审的产品方案；真实 Mac Safari/iOS 仍需单独验证。

其他已收敛：Firefox 密钥轮换与 WebKit 资料空间原 15 秒/8 秒用例在独立复测通过；未加 timeout。WebKit 冷启动通过短的独立 `ANYVIA_DRAFT_PROFILE_ROOT=C:\WorkSpace\av12-pd` 修复 profile 路径条件，保留原 12 秒断言。Assistant 签名负例使用真实 Git 与仅该进程的合成 GPG 拒绝程序，不调用用户真实密钥；未改 GitHub 身份或全局配置。

## 安装制品与进程归属

制品 [Anyvia-0.1.0-windows-x64-setup.exe](C:/WorkSpace/AV12-integration/Packaging/Anyvia/artifacts/windows-installer/Anyvia-0.1.0-windows-x64-setup.exe)：368,544,711 字节，SHA-256 `64223b9e601b8407f0b6ec39a361305f716ca7c9f2cfe232ec89036305a1d506`，签名状态 **NotSigned**。它实际构建于独立 Packaging clone 的 06c5 代码 SHA；最终 2bb8 仅网站/设计路径差异，安装输入未变，未声称在最终 SHA 重建或正式发布。

安装前固定 HKCU GUID 卸载键不存在，使用本轮唯一目录，安装后完成重装和卸载；最终同键再次不存在。现有安装、旧 SayDo 与真实用户数据没有覆盖。安装生成的私有数据库、临时 token、private config 与 TLS key 不提交 Git。

原安装测试脚本有按观察 PID 清理的归属风险，本轮使用仓外审查后的 [原始句柄测试包装器](C:/WorkSpace/AV12-integration/installed-test-owned.ps1)，没有修改产品脚本：7483 字节，SHA-256 `71b2a1d2b62074d9363264e6c22259ad2d02d6fd2232e1f7c44d27795bc8ef84`。启动即保存真实 Process/Handle；杀父前验证活子进程的 PPID、完整已安装路径与出生时间，并固定原始句柄；保留 150/90/5 秒限时，失败先记 FAIL 再仅清理已证明归属的句柄，不使用裸 PID 猜测。原/包装差异 [diff](C:/WorkSpace/AV12-integration/evidence/package-test-harness.diff) 7245 字节，SHA-256 `4c32793d90553fa317359b0c7f4b11ff442e98fe17327580858cd6594a78bc9d`。包装器异常注入分支 NOT_RUN，静态独立评审与本轮正常路径真实执行分别报告。

[安装生命周期结果](C:/WorkSpace/AV12-integration/evidence/installed-cdfc318356d44ddb81c7b66c2b80b01a/installation-results.json)、[Windows walkthrough](C:/WorkSpace/AV12-integration/evidence/installed-cdfc318356d44ddb81c7b66c2b80b01a/windows-walkthrough.json)、截图与原安装/重装/卸载日志均保留。其他 addon、截图、包装器哈希见 [artifacts.json](C:/WorkSpace/AV12-integration/evidence/artifacts.json)。源码 main 不等于正式发布。

## 复现与日志

完整日志位于 `C:\WorkSpace\AV12-integration\logs`；WSL 日志位于 `evidence\wsl`。每条 JSON 保留 cwd、启动/结束时间、命令、exit、源码前后状态、原始日志长度及 SHA-256。所有失败尝试仍保留：GNU tar 的 C: 路径错误、初始网站 lint、无 symlink 权限、普通 TEMP 不在 home、管理员正例 owner、错误浏览器 cache、缺 TLS fixture、测试超时/旧 GPG cwd 锁等。初始环境失败没有事后改写为 PASS。

可复核原命令如下（必须使用上表固定 Node/pnpm、各仓 cwd、各自的 browser revision 与隔离配置）：

```powershell
# Anyvia cwd: C:\WorkSpace\AV12-integration\Anyvia
python scripts/r6-isolated.py pnpm gate:full
python scripts/r6-isolated.py pnpm test:browser:all
pnpm exec vitest run --config vitest.browser.config.ts --project webkit tests/browser-ui.test.ts -t 'queues a live voice reply during baseline|preview Blob audio reaches the real browser media player'

# Assistant cwd: C:\WorkSpace\AV12-integration\Assistant
pnpm ci:node
pnpm test:tools
pnpm test:release
uv --directory pipeline run python -m ruff check .
uv --directory pipeline run python -m pytest -q
pnpm exec playwright test

# IPC 单文件 cwd: ...\Assistant\packages\daemon
pnpm exec vitest run test/daemon-process-ownership.test.ts
```

精确运行环境及可重复脚本为仓外 `run.py`、各 `*-jobs.json`、`admin-retry-v2.ps1`、`final-admin.ps1`、`site-browser.mjs`、`media-probe.mjs`。runner 为每项检查冻结前后 SHA/diff，并拒绝覆盖既有日志；重跑先复制 job 文件并改唯一 name，勿直接重用已完成 job 文件。管理员请求经用户已授权 bridge，普通任务不提权；管理员审计 Id 分别 `364e075fd6364d20a1ce6e12a1a0a08d`、`2dc3a1980f1a4a07b2546b1a76c492e7`、`e5762e40e82843cba2449952b17b2add`。中途一次 bridge mutex 拒绝为 BLOCKED，没有冒充执行测试。桥 JSON 的 ExitCode 0 仅表示编排完成，不能覆盖各 job 的 FAIL。

子进程临时配置：`TEMP/TMP=%USERPROFILE%\a12`（仅本轮目录、owner 保护）；测试 Git 使用 `GIT_CONFIG_GLOBAL=C:\WorkSpace\AV12-integration\tools\test-git-config`、`GIT_CONFIG_NOSYSTEM=1`、`GIT_TERMINAL_PROMPT=0`，合成签名程序不提示真实账号。冷启动另使用上述短 profile 路径。B1 使用新建唯一 localhost TLS 夹具，结束只按记录 SHA 校验后删除本轮 cert.pem/key.pem；复现时生成新的唯一夹具并设置 `ANYVIA_PUBLIC_TLS_FIXTURE_DIR`，不要使用已删除 key 或覆盖通用证书。

旧修复/主题三个目录经逐字节、tracked diff 和状态复核未变。原 Octoooo 本轮继续网站编辑，验证器最初“原所有字节不变”假设失败后，如实保存新旧快照及变化，没有回滚用户工作；旧快照本身全部 hash 验证通过，原 Windows 非网站文件未变，第二快照与当前网站比较另有记录。见 [original-work-preserved.json](C:/WorkSpace/AV12-integration/evidence/original-work-preserved.json)。未对失去原始句柄的旧残留进程按 PID 终止，也未为消除旧失败日志而删除保留根目录。

独立评审报告保存在 `evidence/review-*.md`，覆盖主题三方合并、Anyvia 修复、Assistant 修复、IPC 最小复现、Python fixture、网站后续增量和安装包装器。它们的静态 PASS 不代替运行时测试。最终收口清单记录报告/日志 hash 与本轮进程、服务、卸载键和 TLS 清理状态。

## 剩余验收

继续解决并原样复测 Windows IPC close 和 WebKit Blob 实际音频；处理有缺失平台条件的 POSIX/Mac 验收，不改成新增 skip。随后重跑受影响完整门禁与三引擎测试，refetch 两仓 main 并复核候选未漂移，全部必需项满足后才能推送整合分支、通过远端检查及合并 main。当前没有推送或远程合并。

需额外条件的范围包括：真实 Mac Safari/macOS 原生及打包、iOS/Android/Harmony/Watch/car 真设备、目标 Linux 发行版安装/服务/卸载、独立干净 Windows 与签名安装包、真人交互/生物识别、真实账号的非付费授权流程和 GitHub 托管 CI。Mac 历史 PASS 不代表本轮 Windows PASS；合成审批字段不代表真人生物识别；WSL release PASS 不代表目标 Linux 或 Windows release PASS。
