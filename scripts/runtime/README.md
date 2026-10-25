# Windows 运行时修复候选

本目录保存真正运行时源码的修复，原有所有权、安全、审批和浏览器断言保持不变。补丁、编译输入与可分发运行时分别记录，不能用本机 PATH 上的临时修改代替分发验收。

## Node IPC close

固定来源与摘要见 `runtime-sources.json`。EOF 与主动断开共用一次原生关闭请求；只在原生关闭回调中计入父 ChildProcess 的 IPC 槽位，避免遗漏或提前发出 close。EOF 终态必须释放等待 ACK 的已转交原生句柄，未发送队列按顺序返回 ERR_IPC_CHANNEL_CLOSED；尚未转交的 Socket 继续归调用方所有。主动断开与半帧 EOF 共用一次完成器，已发写回调不重复完成。无需调用方修改私有计数器、伪造 close 或退出事件。

重建步骤：

1. 在全新隔离目录下载清单中的官方源代码压缩包，验证 SHA256；解压为 `node-v22.23.4`。
2. 仅在该隔离源目录将 `lib/internal/child_process.js` 换行规范为 LF，再执行 `git apply <本目录绝对路径>/node-v22.23.4-ipc-close.patch`。校验补丁后文件的 LF 字节 SHA256 与清单一致；不要编辑构建过程中输入。
3. 准备独立的 Python 3.13.16、NASM 2.16.03 和 VS2022 BuildTools。进入源目录，在该构建子进程设置清单中的 `DISTTYPE`、`CUSTOMTAG`、`_LINK_`，清空全局 `CL`。使用固定的 `node-v22.23.4-msvc-utf8.props`，经 `ForceImportBeforeCppTargets` 仅对 Node/libnode/cctest 设置 UTF-8；ICU/V8 保留各自参数。按清单限制四个编译并发，再执行完整 vcbuild 命令并检查真实退出码。保留 cctest 编译，使用完整 LTCG 链接。
4. 固定实际 `out/Release/node.exe` 副本并记录 SHA256、版本及 Authenticode 状态。版本必须如实含 `anyvia-ipc2`。执行上游 child-process 套件，以及仓库原始进程所有权测试。补充未 ACK Socket EOF、队列回调恰一次、调用方 Socket 真实双向传输、主动断开后 EOF、JSON/advanced 与 ignore/pipe 组合，沿用原五秒关闭截止时间。
5. 依赖补丁仅把编译目标和特性比较转换为基础数值版本，不修改 process.version 或隐藏运行时来源。当前项目候选固定携带下述已验二进制，源码、CI 与产品各自使用实际运行时，不以宿主 PATH 的通过代替产品验收。

此候选是本机构建，未经供应商签名。用户已选择需要一次用户确认的未签名 Windows 候选安装方式。现有官方 Windows 构建工具的供应商签名及精确版本校验继续保留；产品自带的是具有独立来源和摘要链的项目构建运行时，不冒充官方签名版，也不修改系统 Node。

`windows-x64-node22.23.4-ipc2.zip` 为当前固定 Git 资产，38,279,579 字节，SHA256 `911479f26d7c8d3df4f7641e69d01fb742a835066b99f541dd0d11f213150440`。它包含真实修复版 Node（SHA256 `924eca1bd91574420acda41a00121d480d3da5547e28ab289ac0ed81e51b0d9c`）、固定官方 22.23.4 ZIP 内完整 npm 树及许可证，共 1,966 个文件。官方 ZIP 摘要为 `cbc74b5e0982c9dbb41525fd8fb5dcd32fbee237863f7829072f4639a1ce5f20`；npm 字节保持原样。旧 `windows-x64-node22-ipc2.zip` 与对应策略、补丁保留作历史恢复输入，当前安装器不回退选择它。

`runtime-sources.json` 的 delivery 字段绑定归档、策略和二进制摘要；`install-windows-runtime.ps1` 在执行前验证该链、完整归档、全部文件及版本/ABI。归档原读句柄在解包期间拒绝修改与替换；拒绝重解析路径、ZIP 路径逃逸、重复成员、非普通文件、未知或缺失文件。已有目标只校验，不覆盖；拒绝不由当前用户拥有、未保护 DACL 或允许其他身份访问的缓存。新目标以当前用户和 SYSTEM 的私有 DACL 创建，先完整验明，再同卷 rename。执行版本/ABI/execPath/nlink 探针期间重新校验并保持 exe 读锁；探针不继承 NODE_OPTIONS/NODE_PATH，退出后恢复调用环境。任何来源升级都必须更新真实来源和制品证据，重跑原 IPC 负例，不添加未修复 Node 回退。

Windows 开发入口先准备专属目录（下列命令不修改用户 PATH）：

```powershell
& ./scripts/runtime/install-windows-runtime.ps1 -Destination "$PWD/artifacts/windows-project-runtime"
$env:PATH = "$PWD/artifacts/windows-project-runtime;" + $env:PATH
node --version
```

以上 PATH 只作用于当前终端；应显示真实版本 `v22.23.4-anyvia-ipc2`。托管 CI 配置选择同一固定资产，但本地通过不冒称远端 job 已跑。源码 main 与未签名候选都不代表正式 Release；本轮没有部署安装网站或发布 npm。

2026-10-22：已保留最新安装 App 的业务内容、原 IPC 修复和资料，实际部署 v22.23.4-anyvia-ipc2。最新业务包的 23 项原生走查、实际安装 exe 的原始 IPC 五组共 84 个不同场景及在线身份、TLS、权限、SQLite 和资料复验通过。两处构建缓存与既有界面暂存区也已同步新运行时；启动器中断与补完、原始测试失败及未运行项分别保留，不代表首跑、全仓或正式 Release 验收通过。

## WebKit Windows Blob 音频

按清单固定 WebKit、Playwright、vcpkg 和 Windows Requirements 注册表提交。应用固定 Playwright 源码下 `browser_patches/webkit/patches/bootstrap.diff` 的完整内容，并复制该版本嵌入器 `browser_patches/webkit/embedder` 至 WebKit `Tools/Playwright`，再应用本目录 Blob 补丁。

Windows 目标用全套 Source、Tools、WebKitLibraries。若使用稀疏检出，Playwright 完整补丁涉及的 XCWorkspace 文件也必须存在，不能过滤补丁来绕过应用失败。固定源码要求 clang-cl，不能以 MSVC cl 替代。使用隔离 LLVM 20.1.8 的 clang-cl、lld-link、llvm-lib，结合 VS2022 SDK、Ruby、Python、Perl、gperf、CMake 和 Ninja，在独立 WebKitBuild 目录配置 `PORT=Win`、`CMAKE_BUILD_TYPE=Release`、`DEVELOPER_MODE=ON`、`ENABLE_EXPERIMENTAL_FEATURES=ON`、`ENABLE_ORIENTATION_EVENTS=ON`、`USE_SKIA=ON`，固定 `x64-windows-webkit` triplet 和 `web;jpeg-xl;lcms;skia;woff2` 特性。显式指定 CMAKE_C_COMPILER、CMAKE_CXX_COMPILER、CMAKE_LINKER、CMAKE_AR 为该 LLVM 的绝对路径。Windows 构建生成头文件符号链接需要现有管理员执行设施，不修改系统安全策略。构建 `Playwright` 目标，保留依赖的锁定摘要与 TLS 验证，记录 exe、DLL 和资源的完整哈希清单，再建立专属浏览器缓存。

Blob 数据仅由当前页面媒体资源加载器读取，保留 CSP、origin 和分区检查。内存流有 64 MiB 上限，不缓存，不落明文临时文件。MF 使用真正的内存 ByteStream；每代会话独立，取消后拒绝旧回调，启动截止时间一直保留至成功的真实 MESessionStarted。真实失败状态进入错误和释放流程。

固定 Playwright bootstrap 在 Windows 桌面目标上无条件发送移动端方向事件 IPC，并在新页面初始化时调用该移动功能，而接收端、生成消息和 WebCore API 均由 `ENABLE(ORIENTATION_EVENTS)` 控制。应用 `webkit-win-orientation-ipc-capability.patch`，让发送端和初始化调用遵循同一现有能力开关；仍保留屏幕方向管理器更新。Playwright 原始移动页面需要方向事件仿真，测试构建必须显式设置 `ENABLE_ORIENTATION_EVENTS=ON`；仅加宏保护只能修复默认 OFF 编译，不能让原移动用例通过。该开关不修改媒体、CSP 或所有权安全断言。

Windows 构建使用原生 MSWin32 Perl 5.42.2，并通过 `PERL_EXECUTABLE` 显式选择；MSYS Perl 会保留 CRLF 中的回车，造成 IDL 路径无效。设置 `WK_USE_CCACHE=NO`，清空 C/C++ compiler launcher；本机便携工具附带的 ccache 曾返回成功却未生成 Skia 对象。序列化生成器的完整命令在此绝对路径下超过 Windows 32767 字符限制；保存原始 argv 和全部 307 个输入哈希，由同一 Python 解释器读取参数清单、设置相同工作目录和脚本搜索路径，再运行未修改的生成器。仅缩短隔离构建目录内的生成命令，所有输入、输出位置及失败退出码必须保留。

源码复审不等于编译或实播通过。验收必须包含原始认证 Blob 音频测试、真实时钟与自然 ended，以及撤销、CSP 拒绝、错误格式、超限、取消重载和销毁测试；不能伪造媒体事件、改用公开 HTTP URL 或跳过原始用例。


## Anyvia 产品接线

`r6-isolated.py` 在 Windows 子环境选择已验证项目运行时；`build-windows.ps1` 仍用通过供应商签名验证的官方 Node 作为构建宿主，并先准备独立产品运行时。`build-windows.ts` 校验其精确二进制与真实版本后，把它复制为安装根的 `node.exe`，再校验暂存字节并保存项目运行时策略。GatewayHost 使用该安装根的实际 exe。安装后的原 IPC、父子清理及无开发 PATH 验收均必须针对该制品；仅安装成功不能认定 IPC 修复带入。

Windows 持久 WebKit profile 的 CacheStorage 记录名包含多层摘要与 UUID。测试根较长时会超过未扩展 Windows 文件 API 的 259 字符路径边界，出现真实 `Failed writing data to the file system`。使用本次拥有的短私有 profile 目录，并在执行前核对 DACL；设置原测试已支持的 `ANYVIA_DRAFT_PROFILE_ROOT`，保留相同冷启动、离线、密文与无 API 请求断言。此环境修复不修改 LongPathsEnabled、浏览器模拟或测试期限。

macOS 桌面使用 `desktop-node22.json` 固定 Node 22.23.4 的 arm64／x64 官方归档摘要，来源为该版本的 SHASUMS256.txt。构建每次校验实际归档；已有正确归档时可断网构建，缺失时只下载固定版本，摘要不符保留原件并拒绝继续。升级版本须同时核验官方摘要并更新该清单，不读取日用 Node 或跳过校验。

2026-10-22 第一轮先将日用 Mac 三项后台服务切到固定的官方 22.23.4。用户随后追加安装包授权，Mac 原业务 App 已完成内置 Node 更新、原 Developer ID 签名、Apple 公证及 32 项实际 DMG 走查，并部署到 Applications；网关随后恢复使用新内置 Node。Windows 保留原 IPC 补丁、完整 npm 树及私有 DACL 校验，已实际部署 `v22.23.4-anyvia-ipc2`；最新业务 App 的 23 项原生走查、实际安装 exe 的原始 IPC 84 个不同场景及在线身份/TLS/权限/数据复验通过。两处构建缓存与后续构建来源、界面工作使用的既有暂存区均已同步新运行时。原测试失败、启动器中断后补完、平台 skip 与本机 PowerShell 环境阻塞分别保留，不把它们汇总成首跑或全仓全绿。执行结果见 [运行时更新记录](../../docs/review/2026-10-22-node-security-runtime-update.md)。
