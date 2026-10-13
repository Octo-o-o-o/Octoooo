# Desktop fresh cross-review

日期：2026-10-13。独立 reviewer；只读交叉核验，未修复业务代码。候选为 HEAD `578de7478fb8336ff016e688c6efff92e18f1372` 加当前 dirty 工作区；已核 HEAD/status，Windows OwnerPanel、Program、构建和安装文件确有未提交改动。初稿保持原样。

裁决：D-01 **narrowed（核心静态路径成立，攻击与退出条件收窄）**；D-02 **confirmed（调用放大成立，性能幅度未测）**；D-03 **confirmed（构建脚本完整性缺陷成立，实际安装包未验）**。不将这些裁决写成 Windows 真机攻击、性能或发布验收通过。

## 覆盖与方法

独立读取 C:/WorkSpace/AGENTS.md、review skill 及运行约定，然后对照初稿重新读取 GatewayHost/OwnerPanel/Program、前端 token 生命周期/偏好/连接中心装载路径、installer/native-runtime-combination/upgrade-runtime-manifest，以及 package.json → build-windows.ps1 → prepare/native/delivery/brand → dotnet publish → Inno 的完整仓库构建路径。另查 macOS 失效处理作为反证。没有采信初稿作为代码事实，没有执行初稿的建议命令。

只运行源码检索和读取；没有读取 .env、真实 home/凭据或业务数据库，没有网络模型请求、产品启动、构建、安装、攻击复现或性能计时。本轮仅写本报告。未建立跨用户端口抢占、WebView2 实际网络重连或 .NET/Inno 实际产物的动态证据。

## D-01 — narrowed，保留 P1 条件性本地身份边界风险

**成立的最小场景**：已经通过 HMAC 验证且消费 owner token 的面板仍打开；独立本地进程能够在网关退出后占有原 `127.0.0.1:port`；页面再次发 owner API 请求，或者发生同源 `/owner` 文档重载。攻击者不需要先拿到 token 才能实现这个静态请求路径。

独立证据：

- `surfaces/desktop/windows/Anyvia/GatewayHost.cs:83`–96：随机挑战及 HMAC 验证确实存在；`199` 的自有进程退出分支仅清 owned/Ready、更新状态和 Changed，没有 Unavailable；外部进程 owned=null 根本不进入分支。
- `surfaces/desktop/windows/Anyvia/Program.cs:61`–70：Changed 只刷新设置/托盘；Unavailable 才关闭 panel；定时器每秒只 CheckChild。再次通过 OpenPanel 会 Probe，但已打开页面的后续请求不走 OpenPanel。
- `surfaces/desktop/windows/Anyvia/OwnerPanel.cs:57`、`72`–85：初始化 Probe；后续导航核 URL/保存队列，资源仅核 origin，没有每请求实例验证。`129`–143、`158` 注册的文档创建脚本包含 owner 和 device token；只读一次的 bridge 并不撤销下一份文档的脚本。
- `apps/web/src/owner/main.tsx:74`–77 消费 bridge 并 bind；`58`–60 的清 token 依赖卸载或 invalidated。`apps/web/src/owner/client.ts:19`–39 在请求发送前只检查 base/token，25 行发送 Bearer；401/403 或响应契约错误后的撤销已经晚于请求头发送。fetch 网络异常本身没有触发 bind 空串。
- `apps/web/src/owner/personal-connections.tsx:13` 具有可见时每 8 秒轮询；但 `apps/web/src/owner/main.tsx:80` 和 `workspace-connections.tsx:7`–9 表明必须选中 connections 且已有 workspace status/spaceId 才装载。不能声称所有打开的面板都会每 8 秒发这个请求。用户后续操作或同源重新导航仍是独立触发路径。
- `apps/gateway/src/installer.ts:97`–106 只在缺配置时生成 owner token；普通同 home 重启复用 saved；`gateway/protocol-adapter.ts:291` 仍用 config.ownerToken 授权。因此“原配置未换 token 的网关恢复后可重用”有静态支持，不能泛化到恢复隔离/轮换后的新实例。

**对初稿的收窄和反证**：正常点击停止、退出 Anyvia 不符合此场景，`Program.cs:38`、57–58 明确先关闭 panel；恢复流程也有 `GatewayHost.cs:135` 的 Unavailable 与清 token。应称“网关意外退出／外部实例自行退出后仍打开的面板”，不能标题简写为“Windows 退出后泄露”。管理员或具有用户文件读取能力的同账户恶意进程可能已能从 owner 私有文件取凭据，本发现并不证明对这类主体新增了权限；重要的跨账户或受限进程边界要求证明攻击者可绑定 loopback 但不能读私有 home，本轮没有动态证明这一前提。远端网页或普通远程网络攻击者不因本问题获得本地监听能力。

首次 HMAC、CSP self（`gateway/protocol-adapter.ts:350`–351）、redirect:error、资源 origin 白名单、InPrivate 和私有文件 ACL 均不能把同一个 HTTP origin 后续监听者绑定为原实例：替代 listener 仍属允许的 origin；响应契约验证不能阻止第一次头泄露。攻击者并非必须伪造 HMAC 响应，因为已打开页面不会再次调用 Probe。此为源码层结论，WebView2 重连缓存/网络错误行为未实测。

修复建议评价：失效关闭、撤销 bridge 和导航重新 Probe 都必要，但只加秒级 Probe 无法消除 listener 更换与请求发送间竞争。若要求强本地身份边界，应认证请求通道/实例而非仅定时验证端口。验收需分别覆盖 owned exit、external exit、手动 Stop（反例）、已装载轮询及同源重载；同时证明攻击者权限前提。不能据 owner token 泄漏声称 vault 解锁或 WebAuthn 独立授权被绕过。

macOS `GatewayHost.swift:233`–237、267–279 与 `AnyviaApp.swift:20` 有不同失效关闭机制，不能将 Windows 缺失直接推广；macOS 的竞争窗口是否可利用仍未验。

## D-02 — confirmed，P2；仅确认进程与写入次数放大

独立路径：`apps/web/src/shared/shell.tsx:18`、21 每次 onChange → `preferences.ts:4`、7 每次 setItem → `OwnerPanel.cs:149`–154 每次 postMessage → 98 追加 PersistAfter → 108 等上一任务 → 115–122 每条合法 preference 均 SaveState + UpdateBootstrap。无 debounce/同值去重/按 key 合并。`GatewayHost.cs:82` → 48–65 每次 Process.Start 一个 Node installer，且 20 秒超时是单次任务期限，不是整条队列上限。

完整构建路径也不提供一个被遗漏的轻量 Windows desktop-state 服务：`scripts/build-delivery.ts:18`–24 将 installer.ts 作为 bundle 入口；`GatewayHost.cs:28`、52 指向该 installer.mjs。`apps/gateway/src/installer.ts:10` 顶层 import Gateway，95–118 先选组合和 loadConfig，119–133 才处理状态并原子替换完整 JSON。确认“加载 gateway 相关代码”，不能误写成“每次启动一个实际网关服务”：desktop-state 分支会 return。

有 runtime-selection.sqlite 时，`native-runtime-combination.ts:13`–19 调用 verifyUpgradeRuntime；`upgrade-runtime-manifest.ts:21`–32 遍历哈希及清单检查是额外条件性工作。没有 ledger 就早返，不能把完整哈希成本算作所有用户每次输入的固有成本。

原稿方向成立，30 个独立输入事件在保存成功、面板持续存活时会产生约 30 次工具调用；粘贴、IME、失败/关闭路径会改变次数。`OwnerPanel.cs:74`、104 等队列只约束真正文档导航；React 页面视图切换不必触发 WebView NavigationStarting，因此“立即切页面会等待”应限定为文档重载/导航，不泛指所有 UI 切页。未测 CPU、内存、磁盘字节或 UI 卡顿，不能给出时长或 DoS 定性。

接受合并快照/按 key 去重与窄持久化入口建议；需保留 identity/reset 顺序及真实文档导航/关闭 flush 语义。不应以提速为由删除运行组合验证。

## D-03 — confirmed，P2；固定 stage 与全量打包存在陈旧文件分支

独立完整路径：`package.json:42` → `scripts/build-windows.ps1:3`–12 准备工具/构建包/native、build-windows.ts、brand、dotnet publish → 15 条件复制 WebView2 → 25 写新 dependencies → 29 Inno。prepare/native/brand 脚本均没有清 windows-stage；`Anyvia.csproj:17`–19 的唯一自定义 target 仅移除 WPF 引用，不是 stage 清理。

`build-delivery.ts:15` 确实生成唯一新 delivery 目录，属于重要反证；但 `build-windows.ts:7`–10 随后递归覆盖复制到固定 stage，未把 stage 变为该目录的精确镜像。`build-delivery.ts:108`–121 的 manifest 针对 delivery root，不是后来合并的 Windows stage；Windows 构建不校验 stage 相对该 manifest 的额外路径。`build-windows.ps1:15` 明确因 WebView2 目录存在而跳过复制，后续 25 行仍更新版本清单。`installer.iss:28` 对 stage 递归打包（仅排除 pdb），没有独立文件白名单。

因此认可上次 stage 陈旧非 pdb 文件会被接受的静态条件分支，也认可更新 runtime 的流程可能保留旧 WebView2。`prepare-windows-tools.ps1:11` 与 21–22 校验下载物/源工具签名，未认证 stage/WebView2 是当前版本。只有修改 dependencies.json 也不自动更改脚本内固定版本路径；升级时本来就应同步脚本，但即便同步源路径，存在目录跳过仍成立。

不宣称已在当前机器发现真实旧资产、旧 WebView2 或已生成污染安装包；没有执行 dotnet publish 或 Inno，不把框架任务的实际输出保留行为伪装成实测。按仓库代码没有可见的镜像清理/排除网关旧文件机制；若最终产物检查证明另有外部清理，需按实际入口重新裁决。

`gateway/static.ts:10`–14 允许符合 assets 命名的实际存在文件，支持“部分旧静态资源仍可请求”；不等于旧 JS 会被新 index 自动执行，更不证明旧版本存在漏洞。建议干净唯一 stage + 最终制品文件版本清单核验；安装升级目标目录的旧文件留存是另一验收层，干净 stage 本身不能证明安装升级已清理旧文件。

## 残余未验

Windows WebView2 真实端口替换/重载行为、不同用户或受限进程监听权限、运行中 gateway 重启后的 token 重用实测、键入性能和 flush 延迟、重复打包/安装升级、实际 WebView2 文件版本及签名均未运行。macOS/Linux 未进行运行验收。以上缺口不会消除明确源码路径，也不应由静态确认冒充完成。
