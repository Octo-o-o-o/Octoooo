# Changelog

## 0.1.3 — 页头品牌去重（2026-10-21）

- 默认页面标题与品牌同名时省略副标题及分隔线；保留其他页面的有效标题，管理面板页头只显示一个 Anyvia。

## 0.1.2 — Windows shell／托盘角色与快捷方式统一（2026-10-21）

- 保留 Anyvia A 的形状、比例和配色；shell 主体占宽约 80%，托盘及窗口内品牌标志约 92%，透明背景。
- 三套 ICO 扩展为 15 档原生 32-bit 帧；EXE、安装器和快捷方式统一 shell 版。
- 稳定 `Anyvia.Desktop` 身份关联进程、窗口及产品链接；内容哈希命名的独立 ICO 更新缓存路径，仅刷新 Anyvia 自有条目。已有桌面链接保留目标、参数和工作目录，没有时不新建。
- 补充实际 EXE／Windows 图标加载器、快捷方式解析和身份检查；物理任务栏观感单独记录，不以素材或文件摘要代替。

## 0.1.1 — Windows 图标与原生界面更新（2026-10-21）

- Windows 托盘、窗口和安装器采用更大的透明品牌图标，提供十档尺寸以及明暗托盘资源；托盘跟随系统尺寸与主题。
- 移除完整面板的常驻测试消息工具栏，修正重复手工 DPI 缩放，统一中文界面字体、按钮反馈与托盘菜单分组。
- 安装器版本从根 package.json 读取；保留既有安装身份和资料目录。此版本整合当前网关／Web 主线及已实测的 Tab5、圆屏状态修复；Windows 安装包不会自动刷写设备固件。
- 该 Windows 包仍为未签名测试版本；开发机安装及合成回归不能替代干净机器、跨显示器切换和其他平台验收。

## 2026-10-04 — Linux 待机更新与周核对

- 收入八组待机背景选择器、全屏预览和插画/预览素材；修复预览持久化、大字体布局、照片默认及用量窗口/单位。
- 补全 Qt 素材安装、CMake 核心链接、离屏交互回归和 Linux CI；更新资产与双向追踪清单。
- 验证和独立评审状态见 [周核对](docs/review/2026-10-04-week-reconciliation.md)。源码同步不代表真机、签名或公开发行。

## 2026-10-02 — 周更新核对修复

- 修复官方 quota 子进程失败收束、账号与 Windows CLI/环境；补齐 B1 私有配置 ACL 入口。
- 修复多端余额/今日费用的币种与小数、Android 项目语音提交/松手/权限晚回调。
- 修复 Windows 构建前置包、工具链定位、路径与 LF 字节门禁；统一合同权威说明。
- 两个独立源码 reviewer 的发现已关闭；完整覆盖、实际检查与平台边界见 [核对报告](docs/review/2026-10-02-week-reconciliation.md)。

## Unreleased — source-delivery B1 / official quota / Windows desktop (2026-10-01)

These entries are committed on main and unpublished; they are not releases or public support announcements.

- **a2cf8a3**: source-delivery B1 contract candidate (reliable pure-notification contract on an independent version line; default disabled). Official local quota readers replace CodexBar as the default (set `OCTO_QUOTA_OFFICIAL=0` to fall back to `OCTO_QUOTA_COMMAND`). Session activity-time fix: file metadata mtime no longer impersonates execution activity. Mosaico firmware archived to `artifacts/mosaico-firmware/` (device returned; local archive not committed to git).
- **47e1a8e**: Windows desktop runtime merged into main. Unsigned candidate; clean-machine acceptance not yet done.

## Unreleased — modular foundation local candidate (2026-09-30)

This candidate was committed as a700203 and merged into main on 2026-10-01; it remains unpublished and has not replaced the daily-use instance. Its verification and remaining conditions are recorded in [the AF00–AF08 execution record](docs/review/2026-09-29-modular-foundation-execution.md); this entry is not a release or public support announcement.

- Establish five real workspaces, compatible public exports, independent builds and outside-repository package examples. Adopt TypeScript7.0.2 while retaining the evidenced Node22/SQLite12 baseline.
- Centralize canonical contracts, add Device HTTP response validation, and generate checked HTTP/WS and schema-consumer indices. Preserve existing wire versions, sync semantics and old consumer vectors.
- Separate Gateway application authorities, ports, persistence adapters, protocol transport and lifecycle workers. Preserve transactional audit, post-commit effects, authorization revalidation and unknown-outcome recovery.
- Deliver separate React Device and Owner products, constrained native credential bridge, legacy migration/rollback, media/Avatar Studio and keyboard/zoom/error/offline flows.
- Add neutral external Connector hosting and an OpenCode adapter. Real second-provider completion remains blocked; synthetic tests do not close that condition.
- Record Apple, Android, Harmony/GT3, Linux/Qt and firmware builds/conformance separately from physical-device, signing and sustained-use acceptance.
- Prepare asset-rights inventory, Apache-2.0 license candidate, bundled dependency notices, CycloneDX SBOM, source/artifact hashes, contribution paths and CI checks. Unknown rights remain unresolved; root public licensing is not granted.

Upgrade and rollback: [delivery guide](docs/architecture-delivery.md). Keep the existing command ledger and unknown receipts; use isolated restore quarantine, never replay commands by restoring an old database. Stable OS/device commitments, formal signing and publication require separate acceptance and authorization.
