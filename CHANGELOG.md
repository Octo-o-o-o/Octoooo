# Changelog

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
