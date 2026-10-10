# macOS 原生旅程：入口修复与真实终态

修复后的原生 App / WKWebView / 捆绑 Gateway 旅程通过 **31 项检查**，`walkthrough.json` 为 `passed: true`，进程退出码为 `0`。错误端口负例真实产生 `passed: false` 与退出码 `1`。这轮使用 source6 App 的外置副本，仅重新编译当前原生入口并作 ad-hoc 签名；**不代表最终公证制品已复验**。

## 原因与改动

旧 source6 的 `source6-known-failure.json` 仍为失败：启动及实例核对前五项通过，之后 `Timed out: native onboarding`。实际页面是已经通过 Native bridge 解锁的 Owner 首次节点设置，路径 `/owner#o-onboarding`；显示“新建个人节点 / 连接自己的已有节点 / 从备份恢复”。当前 React 会在个人资料库尚未初始化时进入此页，DeviceSurface 未激活，因此旧旅程直接等待的 `#desktop-onboarding` / `#desktop-connect` 不在当前 DOM。

仅修改 `surfaces/desktop/macos/DesktopWalkthrough.swift`：

- 先确认真实节点入口，并确认它不会隐式批准 Device；保存 WKWebView 文字与截图。
- 经现有 Owner 菜单展开折叠分组，再进入“设备操作”。重开及撤权/重置后的新文档也走同一路径。
- 保留原有明确配对、凭据不落 Web Storage、设备设置、原生文件/下载选择器取消、弱设备脱敏、Owner 历史、重开身份、撤权、导航边界、进程归属及崩溃恢复检查。
- report 原子写入后，失败返回非零退出码；写报告失败或无有效临时 home 也返回非零，避免 `NSApp.terminate` 的正常零退出被误作验收通过。

没有修改 OwnerPanel、React 产品入口或授权逻辑，也没有通过直接设置已批准身份、跳过节点页或放宽断言制造通过。

最终源码 SHA-256：`d1837024aab7097dec6e26e3df20f9448891bff2e24bca5b88d09e116dd984d9`。

## 真实证据

- `desktop-node-onboarding-ui.json` / `.png`：默认 Owner 节点入口与 bridge 存在。
- `desktop-device-consent-ui.json` / `.png`：由菜单进入真实设备页，仍明确要求配对。
- `desktop-reset-consent-ui.json` / `.png`：重置后新身份仍需同意。
- `desktop-panel.png`：真实 Owner 历史中的本地公开测试消息。
- `walkthrough.json`、`terminal.json`：完整正例结论及进程终态。
- `negative-walkthrough.json`、`negative-terminal.json`：错误端口负例与非零退出码。
- `evidence.json`：范围、源码摘要、隔离及后续验收边界。

公开 fixture 在独立临时 home 运行，未使用日用资料目录或固定 Keychain 组；未运行整套 Swift 测试，未操作 iPhone。仓库内证据不包含真实 home 路径、Owner/Device token。截图中的短时配对码仅属于已停止的测试实例。

## 后续

主协调仍需从最终冻结源码重新签名、公证，并对**同一份最终制品**运行完整原生旅程，同时检查 JSON 的 `passed` 与真实退出码。当前修复不改生产软件逻辑，已有 source6 的生产门禁证据与失败报告分别保留，不互相覆盖。
