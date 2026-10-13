# 桌面端安全与性能审计原稿

日期：2026-10-13。审计者：独立 desktop 子代理。模式：只读源码审计；未实施修复。
基线 HEAD：578de7478fb8336ff016e688c6efff92e18f1372。分析对象是当前工作区，包括未提交的 Windows OwnerPanel/Program/build/installer/README，以及新增 DesktopStyle/GatewaySetupForm/branding；不把 HEAD 当成当前全部内容。

## 结论与证据等级

发现 3 项值得现在处理的问题：D-01 高优先级本地身份边界，D-02 偏好保存的明显进程放大，D-03 Windows 重复构建的制品污染。均为静态路径确认；未做攻击复现、真实 Windows 安装验收、性能计时或 macOS 运行验收。D-01 必须由后续 fresh reviewer 独立证伪/复核，当前不宣称独立核验完成。未读取任何 .env/用户私密数据，未访问真实模型、未部署、未安装或启动产品。

## 实际覆盖

- 读取平台规则 C:/WorkSpace/AGENTS.md、surfaces/README.md、surfaces/desktop/windows/README.md，以及 review skill 正文/运行上下文。桌面 macOS 下没有另一个 README。
- Windows：完整阅读 GatewayHost.cs（进程、Probe、恢复、Tool、JobProcess）、OwnerPanel.cs（消息/导航/下载/凭据注入）、Program.cs（环境清理、mutex、生命周期）、GatewaySetupForm.cs；检查 installer.iss、build-windows.ts/ps1、prepare-windows-tools.ps1、test-windows.ps1。
- macOS：完整阅读 GatewayHost.swift、OwnerPanel.swift、DesktopLocalUnlockBroker.swift、HelperClient.swift；检查 AnyviaApp 的 panel 生命周期、McpCredentialLauncher 和 Keychain helper 的签名/父进程验证路径，build-desktop.ts、notarize-desktop.ts、test-desktop.ts。
- 原生 Windows：重点抽查 private_fs.cc 的句柄/ACL/reparse/hardlink/ancestor 锁定，以及 decoder.cc 的 LPAC、进程 Job、内存/时间限制；没有把抽查称为逐行 C++ 审计。
- 实现追踪：apps/gateway/src/installer.ts、desktop/{desktop-bootstrap,desktop-channel,private-channel,managed-desktop-host}.mjs、native-runtime-combination.ts、upgrade-runtime-manifest.ts、gateway/static.ts、gateway/origin.ts、protocol-adapter 的 CSP；没有停在根 src facade。
- 前端交叉边界：apps/web/src/owner/{main,client,personal-connections}.tsx/ts、shared/{shell,preferences,desktop,device-identity}，确认 owner token 的消费方式与偏好输入路径。
- apps/gateway 其他业务功能由其他审计负责，本稿不宣称遍历其数百个业务文件。未检验当前已打包二进制与源码一致性、签名有效性、干净机器安装升级、macOS Keychain 真机结果、浏览器真实 port-rebind 网络行为。

## D-01 · P1 / 高 · Windows 网关退出后，原 Owner WebView 仍向旧端口发送 owner 凭据

状态：静态确认，真实 Windows WebView2 复现待验，待 fresh reviewer 独立复核。现在值得做：是，发布前应处理。

定位：
- surfaces/desktop/windows/Anyvia/GatewayHost.cs:199：CheckChild 在拥有的进程退出时只 Dispose、置 Ready=false、更新 Status/Changed；不触发 Unavailable，也不撤销 OwnerToken。owned 为 null 的外部实例完全不在此检查中。
- surfaces/desktop/windows/Anyvia/Program.cs:62：虽然已有 Unavailable 关闭 panel 的订阅，定时器实际只调用 CheckChild。
- surfaces/desktop/windows/Anyvia/OwnerPanel.cs:57：Probe 只在 LoadPanel 首次进行；:72-74 后续导航仅判断 URL/持久化，:82-86 子资源仅比 origin；:126 及以下保存了可再次注入的 bootstrap。
- apps/web/src/owner/client.ts:25：后续 owner API 请求无条件发送缓存的 Bearer token；网络失败不会在 fetch 抛出时清空 token（清空在响应验证阶段）。
- apps/web/src/owner/personal-connections.tsx:13：可见页面每 8 秒自动刷新 vault，构成无需用户再输入凭据的具体后续请求路径。

触发前提与路径：用户曾打开已通过 HMAC Probe 的 Owner 面板；原网关意外退出，或所连接外部网关退出。具有本机运行代码能力的另一个进程在空出的 127.0.0.1:port 上监听。已打开页面的下次轮询/操作把 owner Bearer 发给替代服务器；或点击面板的 /owner 链接重新加载替代服务器 HTML，document-created 脚本仍注入 owner bridge。攻击者无需读取私有 home 文件、无需知道原 owner token，首次收到请求即可获得。不同本地用户是否可绑定该端口应在受支持 Windows 版本实测；此场景无需攻击者终止原进程，可等待正常退出/崩溃。

影响：泄露 gateway owner 凭据，攻击者可在原实例恢复后调用 owner 允许的 API。不能据此声称绕过个人 vault 独立解锁、WebAuthn、人类确认或所有业务二次授权。

已有防护与反证：首次随机挑战 HMAC 确认正确，禁止重定向、跨域资源、弹窗/子框架、InPrivate、owner token 不落 localStorage 都存在；它们证明首次端点或网页 origin，而不绑定后续 TCP listener 的身份。owner 响应结构校验发生在请求头已经发送之后。macOS 有子进程 terminationHandler 与每 3 秒 probe 的 onUnavailable 关闭动作，Windows 缺了相应生命周期处理；本项不把 macOS 的短竞争窗口泛化为同级已证实问题。

最小修复：统一网关失效处理，在拥有进程退出及外部实例探测失败时立刻撤销/关闭 panel、清除 bootstrap/owner client credential；所有重新导航必须重新认证端点。单靠定时 Probe 仍留 TOCTOU；更完整的边界是在本机受控代理/私有 IPC 上转发认证请求，或给连接本身可验证的实例身份，避免将长效 bearer 暴露给仅以端口识别的服务。

验收：隔离测试 home + 合成 token/假 API；先打开面板再结束自有/外部网关，让另一个合成服务绑定原端口；等待超过 8 秒并触发 reload/操作，记录替代服务未收到 owner/device token、面板被失效关闭且不能注入 bridge；再次开面板必须先成功随机挑战。测试应覆盖 child exit 与外部实例两个分支，不能仅测试跨域跳转。

## D-02 · P2 / 中 · Windows 偏好每次按键启动一个完整 Node installer，队列不合并

状态：静态确认调用次数放大；实际耗时、CPU 与磁盘字节未测。现在值得做：是，低成本且正常操作可触发。

定位：apps/web/src/shared/shell.tsx:21 的设备标签 input 每个 onChange 调 setLabel；shared/preferences.ts:4 写 localStorage。OwnerPanel.cs:98 每条消息接入 PersistAfter 链；:105-123 每条偏好均 SaveState + UpdateBootstrap，不比较新旧、不合并、不限队列。GatewayHost.cs:82 的 SaveState 进入 :47-65 Tool，每次 Process.Start 启动 Node 执行 installer desktop-state。installer.ts:7 顶层加载 Gateway，:101-118 先解运行组合/loadConfig，:119-136 才处理 desktop-state 并写完整状态文件。

触发：正常编辑 30 字符标签会依次排队约 30 次独立进程与完整 JSON 重写（具体输入法 onChange 次数取决于事件）。每次还移除/新增 document-created script。NavigationStarting 在 persistence 未完成时取消导航并等待整条链，用户快速输入后立即切页面会受到队列积压影响。存在 runtime-selection.sqlite 时，native-runtime-combination.ts:25 -> currentNativeCombinationSource:19 的 verifyUpgradeRuntime 还会为每次 installer 扫描/哈希完整 runtime 文件清单（upgrade-runtime-manifest.ts:21-32），进一步放大。

已有防护与反证：消息值每项上限 8192 字节、偏好键白名单、串行写避免同一链乱序，均正确；它们不减少合法按键的进程数量。此处并非由恶意网页才能触发。不能把未计时的调用放大写成“卡顿若干秒”或确定的内存 DoS。

最小修复：偏好按键合并最新快照/按 key 去重，以短 debounce 或 blur 保存，身份/reset 使用单独立即持久化路径；保持关闭/导航前 flush 一次，并使用稳定共享持久化服务或窄工具入口，避免每次偏好更改都启动/加载整套 gateway。不要为了提速移除运行组合认证；应把偏好 I/O 与启动验证职责拆开。

验收：对合成面板连续编辑标签并快速切换主题，观测 ToolDiagnostic 的 desktop-state started 数量；30 次输入在安静窗口后应仅保存最后快照或极少批次。立即 reload、关闭重开仍恢复最后值；身份轮换/reset 不能被 debounce 丢失。测量首启/常规偏好/含 runtime-selection ledger 三种情形，报告进程数、最长 flush 延迟。

## D-03 · P2 / 中 · Windows 固定 staging 目录叠加复制，可把上次构建文件和旧 WebView2 带进新安装包

状态：静态确认；未向 staging 放测试文件，也未运行构建。现在值得做：是，公开发布/运行时版本更新之前。

定位：scripts/build-windows.ts:7-10 使用固定 artifacts/windows-stage，mkdir recursive + cpSync recursive，没有清理或精确清单；scripts/build-windows.ps1:15 仅当 stage/WebView2 不存在才复制当前锁定 runtime；surfaces/desktop/windows/installer.iss:28 将 Stage 下 * 递归全部打包。

触发：第一次构建后，下一次候选删除/重命名某 gateway/Web asset，旧路径仍留在 staging；或者升级 dependencies/runtime 版本但旧 stage/WebView2 存在，复制被跳过。installer 会收纳旧文件，windows-dependencies.json 却每次被覆盖为新锁定版本。产物不是当前候选的精确文件集合。

影响：已删除的静态 JS 资源可继续出现在包中（static.ts:12 仍允许符合 assets 文件名规则的文件）；固定版 WebView2 在版本更新时可能实际仍为旧 runtime，与维护者认为更新到的版本不一致。这里不声称当前 pinned 版本存在已知漏洞，也不声称攻击者可在无本地权限情况下写 staging；这是可重现的构建完整性/安全修补生效风险。

已有防护与反证：prepare-windows-tools 对下载压缩包校验 hash，对部分已解压 exe 校验 Authenticode；这些保护不验证 stage/WebView2 是本次选定版本，也不删除旧 gateway/web 文件。Mac buildDesktop 使用本次独立 directory/staging，不存在此固定 staging 叠加分支。Inno ignoreversion 的覆盖同名文件不能删除源码中已经消失的路径。

最小修复：每次使用唯一干净 staging，完全从本次构建和校验后的 runtime 组装，封装后生成精确文件/hash/version 清单并验证不含额外文件。升级安装对已废弃程序文件的清理要只针对明确应用目录/清单，不能删除用户 home；不要为了修复构建目录而清理未审阅的用户工作。

验收：在隔离 staging 连续构建两个合成候选，第二次删除一旧 asset 并换指定 WebView runtime；解包检查旧 asset 不存在、实际 WebView exe ProductVersion/哈希匹配当前 lock。并在脏 staging 放 canary 确认不会进入最终包。真实安装升级仍需独立干净机器证据。

## 未上升为问题的候选与已确认防护

- Windows WEBVIEW2_* 注入：Program.Main 开头清除全部此类环境变量，不能只看 GatewayHost.CleanEnvironment 就误报宿主漏清理。
- Windows 子进程所有权：CREATE_SUSPENDED -> AssignProcessToJobObject -> ResumeThread，kill-on-close job；恢复用原句柄等待退出，不以 PID lookup 证明退出。没有报任意进程终止。
- Windows private_fs：已有 owner/DACL/reparse/hardlink/ancestor handle 锁定；不能用 POSIX chmod 建议替代。decoder 有 LPAC、无网络 capability、单进程 Job、256 MiB 和 7 秒期限；未运行，不能宣称沙箱已验收。
- macOS 主面板只允许可信主 frame 的消息，body 严格字段集合/偏好白名单；privateData 拒绝非 regular、非 owner、硬链、非 0600；helper 验 hash + 签名要求并验证 live code，native helper 验父进程；private channel 有 frame/bytes/request timeout 限制。
- macOS GatewayHost.tool 顺序 drain stdout/stderr 可在大 stderr 下等待定时终止，但当前允许工具命令未找到能够合法稳定产生超过 pipe 容量输出的具体路径，不作为已确认问题；maintenanceTool 已并发 drain。
- macOS 原子 write 后 chmod、lstat/open race 等候选需要证明私有 home/祖先约束失效且有不同权限主体可利用；本稿无此证据，不报一般 TOCTOU 漏洞。
- macOS WebView 缺显式逐资源拦截并不等于已证实跨域凭据泄漏，gateway owner HTML CSP 及 client same-origin/redirect:error 已纳入反证；未找到独立可利用内容注入路径。
- 签名、公证、Windows clean-machine 条件 README 明确列为发布前待验；本轮无发布动作，不把“候选尚未签名”单独报成实现漏洞。

本稿只写入指定报告文件。以上三项需由独立交叉审计结合当前原代码重新判定，保留分歧；未运行项目测试不等于测试失败，也不等于验收通过。

