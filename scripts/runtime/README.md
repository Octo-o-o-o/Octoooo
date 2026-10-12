# Windows 运行时修复候选

本目录保存真正运行时源码的修复，原有所有权、安全、审批和浏览器断言保持不变。补丁、编译输入与可分发运行时分别记录，不能用本机 PATH 上的临时修改代替分发验收。

## Node IPC close

固定来源与摘要见 `runtime-sources.json`。EOF 与主动断开共用一次原生关闭请求；只在原生关闭回调中计入父 ChildProcess 的 IPC 槽位，避免遗漏或提前发出 close。EOF 终态必须释放等待 ACK 的已转交原生句柄，未发送队列按顺序返回 ERR_IPC_CHANNEL_CLOSED；尚未转交的 Socket 继续归调用方所有。主动断开与半帧 EOF 共用一次完成器，已发写回调不重复完成。无需调用方修改私有计数器、伪造 close 或退出事件。

重建步骤：

1. 在全新隔离目录下载清单中的官方源代码压缩包，验证 SHA256；解压为 `node-v22.23.2`。
2. 仅在该隔离源目录将 `lib/internal/child_process.js` 换行规范为 LF，再执行 `git apply <本目录绝对路径>/node-v22.23.2-ipc-close.patch`。校验补丁后文件的 LF 字节 SHA256 与清单一致；不要编辑构建过程中输入。
3. 准备独立的 Python 3.13.16、NASM 2.16.03 和 VS2022 BuildTools。进入源目录，在该构建子进程设置清单中的四个环境变量，然后执行清单中的完整 vcbuild 命令，检查真实退出码。保留 cctest 编译，使用完整 LTCG 链接。
4. 固定 `Release/node.exe` 副本并记录 SHA256、版本及 Authenticode 状态。版本必须如实含 `anyvia-ipc2`。执行上游 child-process 套件，以及仓库原始进程所有权测试。补充未 ACK Socket EOF、队列回调恰一次、调用方 Socket 真实双向传输、主动断开后 EOF、JSON/advanced 与 ignore/pipe 组合，沿用原五秒关闭截止时间。
5. 仅在测试子进程显式选择这个运行时。依赖补丁仅把编译目标和特性比较转换为基础数值版本，不修改 process.version 或隐藏运行时来源。

此候选是本机构建，未经供应商签名。现有 Windows 安装工具的供应商签名及版本校验继续保留；未验证的分发路径必须单独记录，不能宣称正式发布或用去除校验的方式替换官方工具。

## WebKit Windows Blob 音频

按清单固定 WebKit、Playwright、vcpkg 和 Windows Requirements 注册表提交。应用固定 Playwright 源码下 `browser_patches/webkit/patches/bootstrap.diff` 的完整内容，并复制该版本嵌入器 `browser_patches/webkit/embedder` 至 WebKit `Tools/Playwright`，再应用本目录 Blob 补丁。

Windows 目标用全套 Source、Tools、WebKitLibraries。若使用稀疏检出，Playwright 完整补丁涉及的 XCWorkspace 文件也必须存在，不能过滤补丁来绕过应用失败。固定源码要求 clang-cl，不能以 MSVC cl 替代。使用隔离 LLVM 20.1.8 的 clang-cl、lld-link、llvm-lib，结合 VS2022 SDK、Ruby、Python、Perl、gperf、CMake 和 Ninja，在独立 WebKitBuild 目录配置 `PORT=Win`、`CMAKE_BUILD_TYPE=Release`、`DEVELOPER_MODE=ON`、`ENABLE_EXPERIMENTAL_FEATURES=ON`、`USE_SKIA=ON`，固定 `x64-windows-webkit` triplet 和 `web;jpeg-xl;lcms;skia;woff2` 特性。显式指定 CMAKE_C_COMPILER、CMAKE_CXX_COMPILER、CMAKE_LINKER、CMAKE_AR 为该 LLVM 的绝对路径。Windows 构建生成头文件符号链接需要现有管理员执行设施，不修改系统安全策略。构建 `Playwright` 目标，保留依赖的锁定摘要与 TLS 验证，记录 exe、DLL 和资源的完整哈希清单，再建立专属浏览器缓存。

Blob 数据仅由当前页面媒体资源加载器读取，保留 CSP、origin 和分区检查。内存流有 64 MiB 上限，不缓存，不落明文临时文件。MF 使用真正的内存 ByteStream；每代会话独立，取消后拒绝旧回调，启动截止时间一直保留至成功的真实 MESessionStarted。真实失败状态进入错误和释放流程。

固定 Playwright bootstrap 在 Windows 桌面目标上无条件发送移动端方向事件 IPC，并在新页面初始化时调用该移动功能，而接收端、生成消息和 WebCore API 均由 `ENABLE(ORIENTATION_EVENTS)` 控制。应用 `webkit-win-orientation-ipc-capability.patch`，让发送端和初始化调用遵循同一现有能力开关；仍保留屏幕方向管理器更新，不启用桌面原本禁用的移动事件，也不涉及媒体或安全断言。

Windows 构建使用原生 MSWin32 Perl 5.42.2，并通过 `PERL_EXECUTABLE` 显式选择；MSYS Perl 会保留 CRLF 中的回车，造成 IDL 路径无效。设置 `WK_USE_CCACHE=NO`，清空 C/C++ compiler launcher；本机便携工具附带的 ccache 曾返回成功却未生成 Skia 对象。序列化生成器的完整命令在此绝对路径下超过 Windows 32767 字符限制；保存原始 argv 和全部 307 个输入哈希，由同一 Python 解释器读取参数清单、设置相同工作目录和脚本搜索路径，再运行未修改的生成器。仅缩短隔离构建目录内的生成命令，所有输入、输出位置及失败退出码必须保留。

源码复审不等于编译或实播通过。验收必须包含原始认证 Blob 音频测试、真实时钟与自然 ended，以及撤销、CSP 拒绝、错误格式、超限、取消重载和销毁测试；不能伪造媒体事件、改用公开 HTTP URL 或跳过原始用例。
