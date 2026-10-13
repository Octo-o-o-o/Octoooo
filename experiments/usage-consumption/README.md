# Usage consumption P0

隔离账义原型，**尚未接入网关或 Web**。方案见 [借鉴评估与实施方案](../../docs/plan/2026-09-23-yousage-borrowing-assessment.md)。

运行需要仓库已安装依赖和显式确认的本机 CodexBar 0.60.5。不会安装软件、修改 YoUsage、注册定时任务或改变设备授权。CLI 自身可能更新其成本缓存。

```sh
OCTO_CONSUMPTION_ENABLED=true \
OCTO_CONSUMPTION_EXECUTABLE=/absolute/path/to/CodexBarCLI \
OCTO_CONSUMPTION_SHA256=<locally-verified-sha256> \
pnpm exec tsx experiments/usage-consumption/probe.ts
```

从仓库根目录执行。默认 codex,claude，单来源可设置 `OCTO_CONSUMPTION_PROVIDERS=codex`。每次创建 `artifacts/usage-integration/p0-*` 私有新目录，保存独立 SQLite、白名单日统计 JSON 和结果状态。错误只输出状态，不打印 reader stderr 或原始JSON。中断/失败返回非零。

```sh
pnpm exec vitest run tests/consumption-prototype.test.ts
pnpm exec tsc --noEmit
pnpm exec eslint experiments/usage-consumption tests/consumption-prototype.test.ts
```

验收状态（2026-09-23）：定向测试26项通过；`pnpm gate`退出0，含lint、typecheck、76文件1427测试（已包含原型26项）、Chromium2文件58测试、e2e与build，耗时120.397秒。本机真实探针退出0（Codex79日、Claude72日有记录数据）。日志在 `artifacts/usage-integration/p0-gate.log`，探针结果在 `p0-live.log`。

现有浏览器回归不代表新UI验收：原型没有 UI。无独立验收、正式集成或发布。

限制：reader版本固定；不支持YoUsage导出；不证明日志全覆盖；金额仅已计价参考小计；日界/DST、读取器更新竞态、常驻采样生命周期、授权与撤权需要在正式实现中验证。实验snapshot时间戳排序不能未经核验作为产品revision合同。
