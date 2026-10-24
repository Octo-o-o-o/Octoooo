# 简洁 / 完整面板动效（2026-10-22）

已更新本机正式版 0.1.3。普通窗口在两种已保存尺寸之间用 250ms、`cubic-bezier(.55,.55,0,1)` 过渡；标题、选中态即时反馈。依据 [Microsoft Motion in Windows](https://learn.microsoft.com/en-us/windows/apps/design/signature-experiences/motion) 的 point-to-point 建议，具体约束已写入 [UI 规范](../brand/ui-layout.md)。

`WindowBoundsTransition` 只更新原生窗口边界，15ms 定时器按实际经过时间计算进度。`GatewaySetupForm` 固定内容视口，结束后衔接目标面板；解除停靠时保留真实边界并暂停子布局，防止 WinForms 恢复旧的指定尺寸而使网页瞬间变窄。快速反向从当前边界继续，保留两种模式的最终尺寸。隐藏时完成目标尺寸；系统最小化/最大化/还原前完成自定义过渡，再交由 Windows 处理。读取 `SPI_GETCLIENTAREAANIMATION`，关闭动画时立即切换；未改变系统偏好。

进入完整面板及定位本机设置均等待过渡完成后交接焦点。已有页面、未提交文字、滚动位置、WebView 与主窗口实例均保留。

验证：67 项原生外观与动效检查、22 项真实 WebView 和网关流程检查通过。覆盖中间帧、反向、视口稳定、隐藏、系统最小化后恢复、减少动态效果、键盘/焦点和页面连续性。安装后实际点击展开、收起，主窗口 HWND 始终为 `27396774`。1203 个安装文件与候选一致，4 个核心配置/数据库文件在安装前后字节一致。

此次仅改变原生 DLL 与构建来源元数据；Web、网关和运行时与上一份已验证设置/UI 候选相同。主工作区和独立设置源码均已同步动效改动，主工作区的并行托盘工作保留。

证据目录：`artifacts/windows-panel-motion-20261022/`。安装包在 `installer-final/Anyvia-0.1.3-windows-x64-setup.exe`，SHA-256 为 `9ba5f0e77e312f99e5f7df9c1288d81fc34a1796e2290769a9c73c6e10e78102`；DLL SHA-256 为 `bc0dbcb332a0e01dfc334b4644c9c07942e3348c94d6e3d82f681e9a8aa1a7f0`。验证报告为 `final-checks.json`、`appearance-final/appearance-results.json`、`walkthrough-final/windows-walkthrough.json`、`install-result.json`、`installed-ui-observation.json`。上一份安装保存在 `installed-before-final/`。
