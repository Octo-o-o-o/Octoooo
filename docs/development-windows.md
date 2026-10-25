# Windows 开发与验证

状态：现行操作指南。更新：2026-10-22。适用：Windows 原生 checkout；本机绝对路径、既有失败和运行实例信息留在忽略的 `AGENTS.local.md`，不是 clone 前提。

## 工具链与首次准备

在仓库根目录使用 PowerShell 7。先读取权威配置，再通过本机已有的 Node 版本管理器选中该版本。不要因为某个目录名称相似就假定版本正确，也不要跨 Windows/WSL 共用依赖。

```powershell
$requiredNode = (Get-Content -LiteralPath .node-version -Raw).Trim()
$requiredManager = (Get-Content -LiteralPath package.json -Raw | ConvertFrom-Json).packageManager
Get-Command node -All
node --version
$requiredNode
$requiredManager
Get-Command pnpm -ErrorAction SilentlyContinue
python --version
```

确认实际 Node 版本与 `.node-version` 一致，pnpm 与 `packageManager` 一致。若 PATH 没有 pnpm，但所选 Node 安装了 Corepack，可用 `corepack pnpm --version` 核对并通过 `corepack pnpm` 执行安装。后续脚本会启动 `pnpm` 子进程，因此必须先在用户可写的工具目录准备 pnpm 命令并加入当前进程 PATH；不要只用一个外层别名掩盖子进程不可用的问题。不要为消除提示改系统执行策略。

```powershell
pnpm --version
pnpm install --frozen-lockfile
$env:PLAYWRIGHT_BROWSERS_PATH = Join-Path (Get-Location) '.playwright-browsers'
pnpm exec playwright install chromium
```

完整三引擎验证安装 `chromium firefox webkit`。安装位置与运行时的 `PLAYWRIGHT_BROWSERS_PATH` 必须一致。依赖变化后按贡献指南重建，不把旧 Web 产物用于新候选验收。

## Windows 特有前置条件

- `python scripts/r6-isolated.py ...` 剥离继承的产品配置，自动验证/准备项目固定 Windows 运行时，并在需要时从 Git for Windows 定位 OpenSSL。普通 Node 版本正确仍不等于带 IPC 修补的项目运行时就绪。
- 使用 SQLite、私有文件或解码器的测试需要实际 Windows 原生模块。首次先运行 `scripts/prepare-windows-tools.ps1`，准备 `artifacts/windows-tools` 内的 Node headers 和 `.lib`（可能联网），再运行 `scripts/build-windows-native.ps1`；还需要该脚本要求的 MSVC 工具。工具准备并非仅完整桌面打包需要。不能用 POSIX chmod 模拟 NTFS ACL，也不能通过跳过模块掩盖失败。
- 文件系统防护和固件 manifest 的负例会真实创建 symlink。会话必须具备创建符号链接的权限；若夹具创建时报 `EPERM`，记录为环境前置失败，在已有授权的提升权限会话中复测。不要删去链接攻击断言，也不要自动改变系统安全配置。权限复测与普通会话的原始失败分别保留。
- 完整 native 集和独立架构包的 C 测试需要 Visual Studio C++ 工具与 Clang。默认定位 VS C++ Clang tools（组件 `Microsoft.VisualStudio.Component.VC.Llvm.Clang`）；也可传 `-ClangPath <已核验的 clang.exe 绝对路径>` 使用独立 LLVM 发行包，其相邻 `lib/clang` 必须完整，仍需要 MSVC。`scripts/test-windows-architecture.ps1 -Firmware` 运行完整 native 集；省略 `-Firmware` 验证独立架构包。入口支持 Build Tools 安装，设置 MSVC/Clang 环境，并经 `r6-isolated.py` 使用固定项目运行时。
- 桌面完整打包需要 .NET、MSVC、Fixed WebView2 和安装器工具，执行 `scripts/prepare-windows-tools.ps1` 会准备工具并可能联网。具体构建、验证及安装边界见 [Windows 产品说明](../surfaces/desktop/windows/README.md)。安装、签名和干净机器验收分别记录。
- 不复制 `.env`、数据库或真实 Agent 凭据进测试夹具，不批量结束其他项目的 Node/浏览器进程。

## 日常检查

```powershell
python scripts/r6-isolated.py pnpm gate
python scripts/r6-isolated.py pnpm test:tooling
python scripts/r6-isolated.py pnpm test:smoke
# 以下需要当前候选已构建、Chromium 和 Windows 原生前置就绪。
python scripts/r6-isolated.py pnpm test:browser
git diff --check
```

定向测试使用 `python scripts/r6-isolated.py pnpm test tests/<name>.test.ts`。浏览器测试应使用 `test:browser` 或显式 browser config/project；根 Node 测试集不会自动运行它们。

`test:smoke` 串行验证已构建的兼容入口和启动错误处理，必须先 `build`，不能拿源码测试替代。Linux 完整 gate、Windows gate 脚本和 macOS 工作流均有明确入口。

Windows CI 的品牌 `--windows --check` 在生成/打包前校验提交中的五个 Windows 输出。浏览器测试单独执行，即使日常 gate 失败，只要 Windows 构建成功且任务未取消，仍保留浏览器结果。上述流程可执行不代表本机或远端已通过；失败、跳过和未测必须写进候选记录。
