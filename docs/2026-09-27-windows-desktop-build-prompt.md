# Anyvia Windows 原生安装包实施与验收 Prompt

将配套 `Anyvia-Windows-handoff-20260927.zip` 和 `SHA256SUMS.txt` 一起放到 Windows 设备上。把下面整段交给该设备上的编码助手；允许它检查源码、安装工作区构建依赖、实现、构建并在隔离目标实际验证。不要只把当前 GitHub main 当作本次完整源码。

---

请在这台 Windows 设备上完整实现并打包 Anyvia Windows 桌面版，交付可供 Mac 主会话核验并统一发布的 Windows 安装器、源码改动和验收证据。持续推进到可判定完成，普通可逆实现不要逐步询问；只有缺少必需凭据/设备、无法继续或会破坏既有数据时才提出具体问题。不公开发布，不 push，不修改全局 Agent hook，不停止其他 Agent/网关，不改动现有用户运行数据。

## 先固定输入，保护工作区

1. 找到我提供的 `Anyvia-Windows-handoff-20260927.zip` 和对应 SHA256SUMS.txt，核对 SHA256 后解压到新目录。找不到附件时请只向我要该交接包，不能用旧 main 代替，也不能虚构 Mac 端路径在本机存在。
2. 包内 `handoff.json` 给出仓库、baseCommit、candidateFingerprint、完整源文件清单；`candidate.patch` 包含 tracked 差异，`overlay/` 为本轮未提交的新源码。没有证书私钥、用户配置、node_modules 或 Mac 原生二进制依赖。
3. 在新的工作目录执行 `git -c core.autocrlf=false clone https://github.com/Octo-o-o-o/Octoooo.git Anyvia-Windows`，使用本地仓库配置 `core.autocrlf=false`，核对并 checkout `handoff.json` 的 baseCommit，再建 `codex/windows-desktop-package` 分支。固定 baseCommit 为 `9defe0da9949c5a8b67e0b58d9fffae57a597754`。不要覆盖已有同名工作目录或分支。
4. 先 `git apply --check`，再 `git apply --binary` 应用 candidate.patch，把 overlay/ 的新文件复制到对应路径，目标冲突时先核对，不覆盖用户内容。依清单逐文件核对 SHA256、删除项及文件数量。Git symlink `surfaces/mobile/shared/contracts` 在 Windows 无 symlink 权限时可保留 Git 的 link 文本表示并记录；不能据此放松运行时 reparse-point 安全检查。保留输入快照用于输出完整差异。若远端 base 不可取，停止并报告，不擅自换基线。
5. 读项目 CONTRIBUTING.md、docs/README.md、docs/architecture-delivery.md、本文件及适用 AGENTS.md。这里是当前 Mac 工作区未提交候选，不能把 baseCommit 单独称为完整候选。Mac App/DMG 已有 Developer ID 与 Apple 公证；那不代表 Windows 已实现或验收。

## 产品与实现范围

用户体验保持：一个系统托盘 App，点击打开完整内嵌管理面板；首次引导 → 初始化本机网关 → 明确连接本机面板 → 发送测试消息 → 日常管理。关闭窗口继续运行，退出仅停止自己启动的网关。外部实例先做 challenge/HMAC 身份核验再连接，不接管、不杀死占端口程序。显示真实启动/停止/运行/故障状态；故障可停止和重试；重复启动不能产生第二个自有网关。

复用现有 Node 网关、`src/installer.ts`、Web `/owner`、协议和设备授权逻辑。重点参考 `surfaces/desktop/macos/{GatewayHost,OwnerPanel,AnyviaApp,DesktopWalkthrough}.swift`、`scripts/{build-desktop,test-desktop,build-installer,build-delivery}.ts`。Mac Swift 不能在 Windows 编译；目前 build-installer.ts 明确拒绝 win32，private-fs.ts/local-env.ts 使用 POSIX 权限，故本任务含真正的 Windows 适配，不是改扩展名或用 WSL 代验。

默认选型：C#/.NET 10 LTS 自包含 Windows x64 桌面宿主（WinForms/WPF 选一个，NotifyIcon 托盘）+ WebView2，复用完整 Web 管理面。构建时核对官方支持策略，锁定具体依赖版本。用系统已装 Evergreen WebView2 时必须有可靠缺失补齐方案；为了真正离线开箱，优先内置微软 Fixed Version WebView2 Runtime，记录版本、校验和、许可证与后续更新责任，不要求终端用户自己安装 .NET、Node、npm、Git、C++ 或 WebView2。不要未经必要论证改成另一套 Electron 全重写，也不要重做设备/授权业务。

必须完成：

- 用户级 EXE 安装器（优先 per-user、无需管理员）及卸载入口、开始菜单/桌面可选快捷方式。打包路径含中文和空格可用。推荐成熟 Inno Setup 或现有项目相容工具，固定下载来源、版本/哈希，不执行来源不明安装脚本。安装器内置所有运行依赖；安装路径与可写数据分离。
- 默认数据目录 `%LOCALAPPDATA%\\Anyvia`，兼容 `ANYVIA_HOME` 或等价明确测试覆盖参数。独立 source/owner 密钥、SQLite、事件和设置不得进安装目录/包内。重装/升级/卸载保留数据与身份；不默默删除数据，不默认启用外网监听、会话扫描、语音/付费模型或 hook。
- 私有文件真正适配 NTFS ACL：保护目录与密钥文件当前用户的权限，禁用不安全继承，核对 owner/SID/DACL；拒绝普通其他用户可读写、junction/reparse point、意外 hardlink/替换对象等。不得简单让 win32 跳过 chmod/uid/O_NOFOLLOW 或所有 private-fs 检查。必要时用固定接口的签名原生/.NET helper 实现按 handle 核验，禁止任意 shell 拼接。保留 POSIX 分支与原有回归。无法实现等价语义必须明确阻断发布。
- 下载并校验官方 Windows Node 22.23.2 x64 与同 ABI 的 better-sqlite3 Windows 二进制；原生依赖在构建机解决，最终用户不能现场编译。捆绑运行时不依赖 PATH。不得复制 Mac `.node` 文件。
- 使用受控 Process/Job Object 和实例互斥实现生命周期，父进程异常退出后清理自有子进程；不按名字 taskkill node.exe，也不停止已有外部网关。登录启动显式开关、按用户注册、真实状态与可撤销。系统注销/重启测试不得中断我的其他工作，必要时请我配合单次测试。
- 完整面板限定经过身份核验的本机准确 origin + `/owner` 主 frame。不向未验证端口发送 bearer；禁止重定向泄漏、任意远端导航、新窗口/iframe 获取 token。WebView bridge 仅固定身份、重置和 6 项外观偏好白名单；不能暴露任意文件/命令。token 私有持久化与外观恢复必须更新 bootstrap，撤权/重置/reload 不能复活旧 token。文件选择、blob 导出需原生用户对话框，下载不能任意写路径。
- 首次本机连接显式同意，仅现有事项查看/已读/测试回发 scope，不授予 Agent 控制/审批。语音状态首次配对后刷新；隐私偏好默认关闭。真实模型、远端设备与 LAN/TLS 不得凭本机测试宣称已通。
- 添加独立 Windows 构建/安装走查命令和 Windows CI，避免破坏已有 macOS/npm/Linux 流程。源码、包和实际运行对象分别记录。

## 必须实际运行的验证

在新临时目标和随机 loopback 端口，用合成数据，隔离继承 OCTO_/DOTENV_/NODE_OPTIONS 等环境；不得读真实用户 Agent 会话来完成测试。

1. 运行 `pnpm install --frozen-lockfile`（按 packageManager 固定 pnpm），核对锁文件，不无理由升级；按 CONTRIBUTING 跑 lint/typecheck/generated client、单元/Chromium/E2E/build、architecture-package、delivery、边界与 git diff --check。对平台相关检查实现等价 Windows 验证，不删除不通过的测试。Python 的 execvpe/pnpm 命令在 Windows 必要时用结构化 subprocess/cmd 包装适配，不把未执行写成通过。
2. 在实际 Windows 安装器中完成安装、首次引导、身份核验、连接、真实合成消息、可视化管理。验证托盘显示/点击、关闭继续运行、退出停止、重复启动、端口冲突、异常子进程退出和父进程被结束。验证重新安装保留数据库/密钥/偏好；卸载保留数据。
3. 验证设备撤销/重置/reload 不恢复旧令牌，外观/布局重开保留；文件导入选择与真实合成文件导出；远端导航、popup、iframe、重定向不能获取管理 token；未验证的占用端口不会收到 bearer。
4. 在无开发工具 PATH、无用户 Node、无预装 .NET/WebView2 的 Windows Sandbox/VM 或可验证干净用户环境，离线安装并走查。若没有这种环境，只能标记本机构建/局部通过，不得说干净机器验收完成。测试 Windows 11 x64；其他版本/ARM64 未运行就标未验证。
5. 检查 Authenticode：若本机有授权的 Windows 代码签名证书，签名宿主/helper/安装器，加可信时间戳，并用 Get-AuthenticodeSignature/signtool 验证。保留微软/Node 官方自带签名。Apple Developer ID 证书不能用来签 Windows。缺 Windows 签名凭据时先完成未签名候选与全部其他验证，最后一次性说明签名缺口；不生成假证书、不关闭 SmartScreen/Defender、不把自签名说成公共可信。

## 返回给 Mac 主会话的完整交付包

输出 `Anyvia-Windows-return.zip`，包含：

- `Anyvia-0.1.0-windows-x64-setup.exe`（实际版本保持与本次候选一致），及必要的便携包；每个文件 SHA256、大小、架构和版本。
- `windows-build.json`：输入 baseCommit 与 candidateFingerprint、实际源码差异/构建指纹、Windows/.NET/Node/WebView2/SQLite ABI、签名状态/发布者/时间戳、所有测试实际退出码、环境与未验事项；secret 不进入报告。
- `windows-validation.md` 和必要截图/安装运行日志，区分源码测试、安装器/干净环境、真实点击和模拟。保留失败记录，不能用最后一句“完成”代替证据。
- **完整可应用源码增量**：相对本交接候选的 tracked patch、全部新增文件、删除清单、SHA256 清单；包括 Windows private-fs/shared code 的修改、测试、锁文件/CI/文档。只发 EXE 不足以统一发布。不要提交证书私钥、用户日志、用户凭据、node_modules 或无关工作。
- 说明是否修改共享网关/Web/权限层。若改动，Mac 主会话必须整合后重跑受影响门禁并重新签名、公证 Mac 制品，再统一官网/GitHub Release；不要声称旧 Mac 制品自动包含 Windows 端的共享修复。

此次任务终点是把完整返回包交给我。不创建 GitHub Release、不改官网、不 push；Mac 主会话会在我回传后完成整合与正式发布。缺必要验收条件时保留候选与明确待办，不把未运行写成通过。

参考官方文档（实现前核对当前版本）：
- https://learn.microsoft.com/microsoft-edge/webview2/concepts/distribution
- https://dotnet.microsoft.com/en-us/platform/support/policy
