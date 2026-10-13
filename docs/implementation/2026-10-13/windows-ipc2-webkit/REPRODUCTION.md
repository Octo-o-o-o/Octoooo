# Windows IPC 与 WebKit Blob 音频复现入口

本文件记录本轮隔离候选的运行入口，完整状态以最终中文验收报告及每项 JSON 终态为准。准备了命令不代表已执行；本地提交不代表已推送、合并或发布。

固定代码提交：Anyvia `2e7c78146d3314278d1b260f10c1f29f3f89f8e0`，Assistant `454430f083485f8ff274ac7e0bde3a63a9bd86ea`。隔离根目录为 `${TEST_ROOT}`，源码分别位于其 `Anyvia` 和 `Assistant` 子目录。远程 main 及相对交接提交的变化见 `evidence/delivery-v29-integration-checkpoint.json` 及 `evidence/delivery-v34-code-candidate.json`。

## 准备及证据规则

1. 先读取 `${WINDOWS_WORKSPACE}\AGENTS.md`、两仓规则及 Anyvia `docs/windows-two-repositories-test-prompt.md`。核实 dirty 文件、独有提交、运行进程、服务、安装卸载记录及工具。当前修复副本与原目录独立；不要在旧 SayDo 或用户正在编辑的目录中复现。
2. 需要新副本时使用新的唯一目录，从本轮隔离仓库执行 `git clone --no-hardlinks`，并检出上述固定提交；不复用已有非空目录。依赖、数据库、缓存、日志各自独立。检查 Git LFS 文件实字节及 `git lfs fsck`。
3. 保持各仓原 lockfile：Anyvia pnpm 11.20.0，Assistant pnpm 10.33.1；各自执行 `pnpm install --frozen-lockfile`。Python 使用本轮私有 CPython 3.13.16 与 uv。Windows 原生编译使用 VS2022 SDK 及本轮 LLVM 20.1.8，不把普通 cl 当作 ASan/UBSan 验收。
4. 两仓分别运行 `scripts/runtime/install-windows-runtime.ps1`，目标为自己的 `artifacts/windows-project-runtime`；helper 验证完整固定 1,970 文件及私有 ACL。当前 Node 真实版本为 `v22.23.2-anyvia-ipc2`，ABI 127，SHA256 `fbed59a9307c2a37f2c2336d3673c7a36c9fbfa961a2a38d5686d59a28e58bb1`。不使用旧的可被其他用户写入的缓存，不修改系统 Node 或用户全局 PATH。
5. 浏览器必须按各仓 Playwright 版本使用不同 revision：Assistant 1.61.1 的 Chromium 1228 位于 `${WINDOWS_WORKSPACE}\Anyvia-two-repos-test-20261011-01\browsers\Anyvia-Assistant`；Anyvia 1.64.0 本轮缓存为 `tools/browser-cache-ipc2-orientation2`，包含 Chromium 1248、Firefox 1555、真实编译的 Windows WebKit 2370。该 WebKit 的 1,264 个原生文件完整清单见 `evidence/webkit-orientation-native-cache-complete-manifest.json`。重建说明及固定上游提交见两仓 `scripts/runtime/README.md`、`runtime-sources.json` 和补丁。
6. 环境仅作用于测试进程；使用独立 TEMP、Git/GPG 配置、数据库与凭据名称。Windows 冷缓存浏览器的私有短路径为 `${PRIVATE_TEST_HOME}\d2`。当前仅 localhost 的 TLS 夹具位于 `tools/tls-localhost-runtime`，结束后删除本轮拥有的证书/私钥；以后复现必须新建唯一证书目录，不复用已清理或过期的夹具。禁止生产 `.env`、真实 provider、付费账号或部署。

## 原始完整命令

Anyvia 从源码根目录依次执行：

```powershell
python scripts/r6-isolated.py pnpm build
python scripts/r6-isolated.py pnpm gate:full
python scripts/r6-isolated.py pnpm test:browser:all
```

完整门禁中途失败时，保留真实退出码，并独立执行未被触达的 `pnpm test:tooling`、`pnpm test:smoke`、`pnpm test:native`、`pnpm e2e`。本轮固定定义分别见 各实际 `logs/*.json` 中的resolved_command（以 COMMANDS-IPC2-WEBKIT.json 的实际记录为准）。需要管理员令牌的原生源门禁通过已有 CodexAdminBridge 执行已保存脚本，不更改 UAC、安全策略或用户目录权限。普通浏览器、安装及 Python 项目在普通终端执行。

Assistant 从源码根目录执行：

```powershell
pnpm ci:node
pnpm test:tools
pnpm test:release
uv --directory pipeline sync --quiet
uv --directory pipeline run python -m ruff check .
uv --directory pipeline run python -m pytest -q
pnpm exec playwright test
pnpm --filter @saydo/cli verify:distribution
```

默认 Console Playwright 不包含 Source respond 专项；另外从 `packages/daemon` 执行原来的三份 Vitest 文件：`test/personal-context-business.test.ts`、`test/personal-context-respond.test.ts`、`test/personal-context-respond-owner.test.ts`，其中 Owner 用例使用真实浏览器。本轮精确命令定义见 `assistant-full-gates-v34-admin-jobs.json`、`assistant-package-delivery-v34-jobs.json` 及原 Console/Python 执行记录；前者选择 Assistant 自身的 Chromium 缓存。

双仓测试在 Anyvia 子进程设置 `ANYVIA_SAYDO_SOURCE=${TEST_ROOT}\Assistant`，执行原来的 business-cross、v2-suggestion、http、owner-contract、wiring、native 六份测试。先构建双方 workspace 包。不要用 mock 或合成审批字段替代真人生物识别、付费 provider 或最终设备验收。

## IPC 与 Blob 失败的精确复核

真正安装后的 `node.exe` 需再次核验上述摘要、真实版本和文件链接数；依次执行 `evidence/ipc-unacked-socket-eof.mjs`、`ipc-unacked-queue-ownership.mjs`、`ipc-matrix.mjs`、`ipc-matrix-v5.mjs`、`ipc-receiver-boundary-v3.mjs`。原五组共84项。Anyvia安装后及Linux真实Node的原84通过；Assistant原队列的15P1F与观察副本失败均保留，具体旧现场leaf未证实。Assistant最终安装后需运行其余原68项，以及固定独立评审的 `evidence/ipc-unacked-queue-ownership-atomic-marker-v30.mjs` / `ipc-matrix-v2-child-atomic-marker-v30.mjs` 原断言原期限16项，结果称qualified84，不能称原84全部通过。原子夹具只在同目录完整write/fsync/close/rename后发布控制标记；真实350ms等待、原五秒截止、Socket传输、close计数、FIFO与所有权负例保持。补充上游源 `tools/node-v22.23.2/tools/test.py --shell <真实修复 Node> -m release -p tap -j 4 child-process`；原有平台 skip 单列。

Blob 专项使用 `evidence/webkit-blob-native-acceptance-v3.mjs` 与上述真实 WebKit 缓存。它检验真实媒体时钟、自然 ended、取消后换源、上下文隔离、CSP 拒绝、撤销 URL、非法内容及 64 MiB 边界；禁止 HTTP 回退、伪造媒体事件或改用 Chromium 冒充 WebKit。之后运行完整 `test:browser:all`，保留各平台原有 skip。

旧浏览器全量失败的现场保存于 `evidence/webkit-artifact-full-v6-failure`。修复仅把版本绑定状态清理改为 `useLayoutEffect`，在绘制前清理原 nonce、草稿、确认与输入；测试断言、成本确认和禁止自动重发均未改。旧定向 PASS 不能证明根因；新三浏览器定向 PASS 也不能替代修复后全量复测。

## 安装及 POSIX 专项

Anyvia 使用原 `scripts/build-windows.ps1` 构建，再以新的私有证据目录执行 `installed-delivery-v6-preload.ps1`。执行前必须重新确认 HKCU 固定产品卸载键不存在；已有安装时暂停本项，保护已有安装。该包装器先检查真正安装的 Node 并运行原 84 项 IPC，再执行无开发 PATH 的原应用 walkthrough、原五秒单实例/子进程清理、重装及卸载数据哈希保持。未签名包如实记录，程序化 walkthrough 不等于干净机器上的真人点击验收。

Assistant 对当前构建执行 npm pack，冻结真实 tarball 摘要，再以 `scripts/install-windows-candidate.ps1 -Archive <实际包> -ArchiveSHA256 <实际摘要> -Root <新的用户目录>` 安装。该入口拒绝既有目标、校验实际包及完整运行时，并生成本次私有 launcher；不更改用户 PATH、常驻服务、旧 SayDo 或官方安装网站。

OpenClaw 的原 `0500`、UID、`O_NOFOLLOW` 断言及发布文件事务的原 POSIX `openat` 合同在 Windows 缺少实现条件时保留 raw FAIL，并将相应平台范围记为 BLOCKED。WSL 以 Linux 独立源码、工具、依赖及输出运行同一固定提交的原测试，最终Assistant全量入口 `linux-final-candidate-v34-run.py`（其索引接纳仅适用于本任务已验的固定前态，其他复现机直接检出固定SHA）；Anyvia原Linuxgate沿用v28记录；WSL 通过不代表目标 Linux VM、发行版桌面或 macOS 验收。

`run.py` 的外层退出码不代表子项通过。每项需读取 `logs/<名称>.json` 的 status、exit_code、前后源码 SHA/diff、文件输入哈希、日志字节数与 SHA256。重跑必须使用新名称，runner 拒绝覆盖已有结果；不得修改旧失败日志。`WORKING-STATUS.json` 是工作中的汇总，不作为最终完成证明。


## 最终候选的具体执行定义

Windows源码完整门禁：`assistant-full-gates-v34-admin-jobs.json`。原完整ci中符号链接夹具需要管理员令牌，本任务用已有bridge执行 `admin-assistant-full-gates-v34.ps1`，不修改测试skip/assert/deadline。只需要复现普通HF整文件时从Assistant/packages/daemon运行 `pnpm exec vitest run test/voice-hf-terminal-lifecycle.test.ts test/voice-hf-round-production.test.ts`；原整文件不能替代全量。

Linux必须在本机Linux源码根检出同SHA，使用真实LinuxNode、完整npm和自身pnpm10、Console实际build、实际Chromium及0700短TMP。Windows二进制或模拟进程版本不能算Linux。运行原 `pnpm ci:node`、`pnpm test:tools`、`pnpm test:release`。Linux原生有效UTF8的256字节文件名不可表示；夹具用实体raw254字节名经真实Dirent解码成256UTF8字节，实际builder拒绝且无产物，保留全部原断言。未将不可创建的物理原名写成通过。

最终双仓原六文件：`anyvia-cross-repository-final-v34-jobs.json`。最终原Blob严格专项：`anyvia-webkit-blob-original-strict-v34-jobs.json`，未改原v3 harness。输入未变的三浏览器465P17原S、Python159P等注明沿用实际旧执行SHA，不冒称新重跑。

最终当前源码分发、tarball、隔离安装和安装后IPC：依次执行 `assistant-package-delivery-v34-jobs.json`；实际pack成功后运行 `prepare-assistant-installed-v34.py install` 生成仅此任务新ac34目录的安装定义，执行 `assistant-isolated-real-candidate-install-v34-jobs.json`；实际安装成功后 `prepare-assistant-installed-v34.py ipc` 生成 `assistant-installed-qualified-ipc-v34-jobs.json`，读取每项实际终态和fixture结果。其他机器必须选全新用户目录及全新结果名，不运行这些索引/已有目录专用辅助脚本覆盖文件。

代码SHA是40位Git提交；CLI build-metadata.sourceRevision是64位声明的构建输入摘要。docs/implementation下的证据文件不属于CLI构建输入，证据提交需另列GitSHA并核对产品/构建输入无差异。

最终制品实际字节、SHA256、Authenticode状态在 `evidence/final-artifacts-v34.json`；最终中文状态在 `REPORT-IPC2-WEBKIT.md`、原命令/日志摘要在 `COMMANDS-IPC2-WEBKIT.json`。准备定义不是执行，通过由exit0、实际测试数量、前后源码/文件hash固定共同成立。
