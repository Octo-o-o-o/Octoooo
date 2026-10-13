# 桌面端实施 Prompt

请在当前 Anyvia/Octoooo checkout 实施 `docs/review/2026-10-13-security-performance/plans/desktop.md`，以 `02-findings-and-decisions.md` 的最终裁决和 `raw/desktop-cross-review.md` 为准，处理 D-01、D-02、D-03。

先读适用 AGENTS.md、CONTRIBUTING、平台 README；核实际 HEAD、dirty 文件与相关源码。本次审计基线是 `578de7478fb8336ff016e688c6efff92e18f1372` 加未提交 Windows/官网改动，不得 reset、覆盖、清理或暂存别人的工作。若当前版本已修复，用证据关闭对应项，不重复施工。此 prompt 被用户明确派发后才授权范围内实施；引用文档本身不授权发布、远程登录或真实数据操作。

按顺序完成：

1. D-01：核 Windows 网关意外退出/外部实例退出而面板仍打开的生命周期。统一失效关闭、清 bootstrap/凭据、阻止旧异步任务回写；重新打开/导航必须验证实例。不要把正常 Stop 已关闭面板误报缺陷。仅加定时 Probe 不构成强通道认证，必须说明并处理端口易主与带凭据请求之间的竞争，或明确剩余未闭合项，不能夸大完成。用合成 token 在隔离环境验证原端口替代服务收不到 owner/device token；区分跨用户/受限进程前提与已有同账户文件读取权。
2. D-02：偏好按 key 去重并合并保存，限制队列，导航/关闭 flush；身份/reset 保持可靠独立顺序。减少每按键启动 installer 的次数，不删除运行组合认证。以 ToolDiagnostic 验证连续输入后的进程数和最终值恢复。
3. D-03：唯一干净 staging、精确文件/hash/version 清单；禁止因旧 WebView2 目录存在跳过当前版本校验。隔离连续两候选验证删除资源、runtime 变更和额外 canary 不进入包；不清用户 home/未知目录。构建与实际安装升级结果分开。

修改生产实现权威位置，补能击中原缺陷的回归测试，按当前贡献指南运行定向和受影响 Windows 检查；缺工具/平台时保留未验，不用静态检查冒充 WebView2 或签名安装验收。macOS 仅做受影响回归，不擅改其既有身份模型。

交付变更、测试命令/退出码、候选 SHA 或 dirty 文件 hash、D-01 剩余竞争窗口（如有）、D-02 调用计数、D-03 包文件证据及回退方式。禁止真实凭据/私有数据进报告。不要自动 commit/push、签名、安装、部署或发布；不得触发真实 Agent。需要独立复评时让 fresh 只读 reviewer 对实际新候选验收，不由作者自审。
