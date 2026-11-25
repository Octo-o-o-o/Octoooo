# Anyvia 官网全权重构概念 Demo（2026-11-21）

独立可离线打开的静态交互原型，未改动正式 `anyvia-site/` 目录。

## 预览方式

直接用浏览器打开本目录的 `index.html`，或在仓库根目录运行：

```sh
python3 -m http.server 8799 -d design-demos/2026-11-21-anyvia-website-redesign
```

然后访问 `http://127.0.0.1:8799/`。

## 本轮重构严格遵守的仓库规范

- **品牌标志**：直接沿用 `docs/brand/anyvia-mark.svg` 锁定的 Brand01 A 母版路径与铜色短笔画 `#B76546`，深底仅切换主体为 `#F7F5F0`；落地了策略报告中的 300ms 到达动效。
- **正式配色**：严格对齐 `docs/brand/ui-palette.json` 浅 / 深色角色（Paper `#F7F5F0` / Ink `#202320` / Deep Forest `#171C18` / Copper `#A65336` & `#D99A7C`）。
- **图表规范**：配额投影严格遵守 `docs/brand/chart-style.md`（单强调色、超 80% 标“接近上限”不换色、未知态画斜线轨道标 `null` 不伪造 0%）。
- **文案与诚实边界**：统一口号层级（首屏「你的 AI，就在手边」、主口号「任何设备，触达你的 Agent」、签名「任何来路，通向你」），零禁用营销词；设备图谱严格按「真机链路记录 / 软件或模拟器 / 未来方向」三级诚实标注；所有交互数据均为本地沙盒模拟。
