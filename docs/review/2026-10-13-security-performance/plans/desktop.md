# 桌面端实施方案

实施入口：[对应 prompt](../prompts/desktop.md)。证据：[初审](../raw/desktop-audit.md)、[交叉复核](../raw/desktop-cross-review.md)。最终裁决以[合并清单](../02-findings-and-decisions.md)为准。

## 目标与范围

解决 Windows 网关实例失效后的凭据边界、偏好持久化放大、重复打包污染。主要文件是 `surfaces/desktop/windows/Anyvia/{GatewayHost,OwnerPanel,Program}.cs`、`scripts/build-windows.ts`、`scripts/build-windows.ps1` 和 `installer.iss`。macOS 用于对照和受影响回归，不把 Windows 缺陷自动扩大到 Mac。

## D-01：实例失效后撤销面板信任（P1）

当前仅首次打开面板执行 HMAC Probe；拥有进程意外退出未触发面板失效，外部实例缺持续可用性核验。正常手动 Stop/退出已先关闭面板，不属于缺陷场景。攻击前提是本地进程能接管原网关空出的端口；要证明新增跨权限影响，还须验证它不能原本就读取私有 home。后台自动请求取决于已装载页面，不是每个面板都固定 8 秒轮询。不是任意网站直接窃取凭据，Owner token 失窃也不等于绕过独立 vault/WebAuthn 权限。

分两层完成：

1. 统一失效状态：child exit、外部实例失效、恢复/停止都撤销面板与 bootstrap，停止未决持久化向旧代次回写；新开与重新导航先重新认证。
2. 证明传输边界：仅加周期 Probe 仍有探测与发请求之间的竞争窗口。选择可验证的实例连接或受控本地代理/私有 IPC，并证明后续带凭据请求不能因端口易主发给替代进程。若本次只落地第一层，必须明确残余窗口，不能宣布凭据泄露风险完全关闭。

验收用合成 token、临时 home、假网关：分别覆盖自有与外部网关退出、原端口被接管、旧页面轮询、reload、子资源、WS 和重新打开。替代监听者收到的 owner/device token 数必须为 0；失败时应关闭/锁定面板。保留现有跨域、iframe、popup、下载和证书拒绝测试。源代码审查不能代替 Windows WebView2 实测。

## D-02：合并偏好保存（P2）

把同一键的连续偏好变更合并成最后快照，持久化去重且限制待处理队列；导航、关闭前 flush。身份、reset、撤权相关持久化保持独立可靠语义，不能套用可丢弃的普通偏好 debounce。优先减少 installer 启动次数，再考虑窄持久化入口，不删除运行组合验证来换性能。

使用现有 ToolDiagnostic 统计 30 次连续标签修改对应的 `desktop-state started` 次数、峰值待处理数和最长 flush 延迟。目标是安静窗口内保存最终值的一次或有明确上限的少量批次；立即关闭/重开、reload、reset 均不丢最后状态。记录有无 runtime-selection ledger 两组结果，不预报毫秒收益。

## D-03：从独立 staging 组装候选（P2）

每次构建使用任务专属、空的 staging，将同一候选产物和已校验的 Node/WebView2/.NET 文件装入，输出精确文件清单及版本/hash。不能因为旧 staging 内存在 WebView2 就跳过版本匹配。Inno 只封装本次 staging，不递归收纳上一轮残留。

用隔离的连续两次构建验证：删除旧资源、替换 runtime、预留 canary；第二轮包必须无旧资源/canary，实际 WebView2 exe 与依赖声明一致。构建输出与用户运行 home 严格分离；旧安装目录清理只按已知安装文件清单设计，禁止递归删除用户数据或未知工作目录。

## 分批与回退

先独立交付 D-01，再做偏好与打包，避免一个大变更掩盖信任边界。保留失败诊断及旧候选；回退 UI/进程优化不能恢复不安全凭据注入，也不能回滚个人业务库。所有签名、安装、发布和真机结果分别记录。本轮只是方案，未修复、构建或安装。
