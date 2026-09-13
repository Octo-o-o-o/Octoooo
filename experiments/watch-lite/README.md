# Watch Lite（W0 隔离只读原型）

Aindle `aindle.snapshot.v2` → 最小演示投影 + 原生 watchOS App / WidgetKit complication。
**Demo only。** 无真实凭证、无上游请求、无审批、无手机 App、无常驻连接。

## 投影

- TypeScript：`src/project.ts`（纯函数，不读文件系统、不联网）
- 回归：仓库根 `tests/watch-lite.test.ts`
- 四场景冻结输出：`fixtures/projections/{fresh,stale,offline,unknown}.json`
- 合成 snapshot / 证据：`fixtures/snapshots/`、`fixtures/evidence/`
- 引用与许可：`AINDLE-REFERENCE.md`

额度百分比只在合成证据同时给出方向、实际窗口、源采样时间时显示。
若证据显式指定 `windowKey`，它必须匹配窗口身份，不能把已标为 5h 的唯一窗口改读成 7d。未指定 key 的旧单窗口输入按独立来源证据的实际时长显示（例如合成 minute-window 的 90m），不把上游通用标签当作真实时长；多窗口仍须唯一匹配。
缺少证据时显示未知，**不会把 unknown 变成 0**。`generatedAt` 不能冒充源新鲜度。

## 原生

工程：`native/WatchLite.xcodeproj`，shared scheme `WatchLite`。

- App bundle：`com.octoooo.watchlite.demo`
- Widget：`com.octoooo.watchlite.demo.widget`（嵌入 App `PlugIns`）
- URL：`watchlite-demo://open`
- 启动参数：`--demo-scenario <fresh|stale|offline|unknown> --demo-now <ISO8601>`
- 默认真实时钟；只有显式 `--demo-now` 才用演示时钟。样例采样时间写死在 fixture 里，重开不会把旧值变新。

构建（与合同一致）：

```sh
xcodebuild -project experiments/watch-lite/native/WatchLite.xcodeproj \
  -scheme WatchLite -sdk watchsimulator \
  -destination 'generic/platform=watchOS Simulator' \
  -derivedDataPath docs/plan/octoooo-watch-lite/derived-data \
  CODE_SIGNING_ALLOWED=NO build
```

模拟器 launch 例：

```sh
xcrun simctl launch --terminate-running-process \
  D4F30E3B-76D5-4B3E-B285-E1778FEEF305 \
  com.octoooo.watchlite.demo \
  --demo-scenario stale --demo-now 2026-09-05T12:00:00Z
```

Apple Watch S9 真机：**未测**。模拟器构建 ≠ 真机、蓝牙、蜂窝或耗电证据。

## W1

准备清单：`W1-preparation.md`。W1/W2/W3 未授权。
