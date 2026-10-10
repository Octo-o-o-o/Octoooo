# 最终软件验收与制品记录

2026-10-11。本记录覆盖当前隔离候选及已实际执行的测试。日用切换结果单独记录；真实云账号、全部设备传感器/推送、真人强认证和长期使用不由软件夹具代替。

## 固定候选与门禁

source-6 原始清单 SHA-256：`bc7a56d1f8bd20d597af1c4f9eaee8c5f514d6ac53d0e7af9d18b00b9035eebd`，2909 文件。全门禁 19 退出 0，耗时 1027.672 秒；原始日志 SHA-256：`7932eafc96d695861293f0c435a18b809997d522c6d28abfaa805e738c338726`。

- Node：2439 通过、56 跳过；tooling 311 通过；smoke 1 通过；native 专项 9 通过。
- Chromium：170 通过、4 跳过；Firefox/WebKit 合计 286 通过、22 跳过。
- Source → Gateway → 两个 WebSocket 界面真实往返及断线收敛通过。
- 构建、lint、类型、client 生成一致性、边界、追溯和 API index 通过。
- 跳过是既有平台/环境条件，不算通过；此门禁不是全部物理设备或远端 CI。

最终 source-7 原始清单 SHA-256：`66cc8d6e9ef779f631bb15a2b0df6b2897b77c4df733b0a2f0c776165727e84a`。相对 source-6 仅 `DesktopWalkthrough.swift` 验收驱动改变，业务源码未变，完整软件门禁证据沿用。最终原生驱动重新编译、签名、公证并实际运行；未把旧制品冒充新制品。仓内清单副本只将 root 替换为占位符；上述 SHA 指原始清单，文件内容哈希表保持原样。

## 独立审查

各 reviewer fresh、只读，作者不自审；完整原稿和旧失败保留。

- 安全：20 文件、137 测试通过，包括真实 macOS 文件/网络/子进程边界反例与清理。
- 协议及 Source 融合：45 项独立测试通过，含双方真实 SQLite、本地 TLS 模型夹具、Console 浏览器和重启边界。
- 运行交付：11 文件、39 测试通过；当时尚无最终制品与日用切换，原报告的 INCOMPLETE 不改写。后续制品证据见本目录，切换另记。
- 产品原审查发现 ACP 已保存回复在暂停后失去入口的 P2。修复增加当前 Owner/已解锁 Vault 下的本地持久历史，未放宽执行或文件导入权限。fresh 增量实测服务 8/8、三引擎 UI 18/18、真实首屏测量 3/3，通过实际 pause/remove/readd 和 backup/restore。

## 最终 macOS 制品

`artifacts/architecture-delivery-01pHYi` 是最终交付目录，须保留其中安装镜像、`desktop-build.json`、第三方 notices 和 SBOM 旁件。App、DMG 均 Developer ID 签名并获 Apple Accepted、staple/validate 通过。最终 DMG SHA-256：`d20f350fca95cf26b3a1838ae8a74cd6b653542926552cf887c471fff7499028`。

主实际运行同一公证 App 的 WKWebView 与捆绑 Gateway，31 项检查通过，JSON `passed=true`、进程退出 0。覆盖明确 Device 配对、真实本地消息、弱设备脱敏、身份/偏好重开、撤权和 reset 不自动重授权、导航/文件选择/下载边界、关闭窗口/外部实例/退出生命周期。

source-6 初次原生验收停在首次页面，且 JSON false 时进程错误地退出 0。根因是验收驱动假设 Owner 默认 Device 首页，而当前产品默认节点设置；修复通过可见菜单进入设备操作，原有断言全部保留并增加节点入口不隐式配对检查。独立错误端口负例返回 JSON false/exit 1。原始失败见相邻 native-desktop-walkthrough 证据。

本机 Gatekeeper 当前 `assessments disabled`，未修改该设置。Apple 公证与 staple 是真实通过；本机 spctl 结果不能证明开启默认 Gatekeeper 的干净机器安装验收。未配置 Mac 本地解锁/MCP Keychain 产品 provisioning profile，对应能力仍明确不可用。

## 数据演练与 Source 分支

同一最终包的 `service.mjs` 在先前授权取得的原库快照副本启动，health 200、未授权 Owner 401、原 fixture Owner HMAC、包内网页和 SIGTERM 退出 0 通过，SQLite integrity 为 ok。未运行外部连接器、未改日用库。原 54 张表已核对；51 张原记录逐列一致。用量表移除 2 条更旧的同 provider/account/metric 采样，更新现有采样；同步日志追加 6 条，采样器状态更新。source-6 首次断言“全部表数量完全相等”失败已保留，解释来自实际数据差异和既有启动整理逻辑，不是删除失败日志。

Source 代码提交 `132ca132`，证据提交 `fd16ca8d`，已推送 `codex/anyvia-w10-20261011-continuation`。Source main 已有分叉，未合并或改写。Windows 增量含真实 CredMan/DPAPI/命名管道与 HTTP 合同运行，详见相邻 saydo-windows-native 报告；公开 TLS 夹具旧通用临时路径覆盖不确定性按原报告保留，未冒称已恢复未知旧内容。

## 尚未由本证据证明

- iPhone 已准备隔离签名 IPA，但设备锁屏，尚未安装/启动；iPad、Watch、Android 等实际传感器与推送不能由模拟器/夹具代替。
- Google/Microsoft 等真实云租户、未提供的 provider 模型凭据、真人审批和长期稳定性未验。
- 日用切换须以停 writer、验证备份、安装后身份/资源/数据库单 writer 检查的独立记录为准。

最终原生制品 fresh reviewer 独立复跑：31 项通过、exit 0；错误端口负例 false/exit 1。运行前后二进制 SHA 不变，codesign deep/strict 与 App/DMG stapler 再验通过，source-7 全部 2909 文件仍匹配。完整原稿见 native-release-review.md。

本轮代码提交：`9285a35adcabff320234ff3f5dbeee3fd8d9da29`。此提交与 source-7 文件内容一致；本目录随后以独立证据提交绑定该 SHA。尚未执行 GitHub 托管 CI 或合并 main。

日用切换现已实际执行，原监听节点继续运行、身份及安装资源核验通过、单 writer。过程中的预检/校验失败与恢复通过分开记录，详见 [日用节点切换](daily-cutover.md)。
