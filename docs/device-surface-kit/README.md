# 设备清单与布局线框（独立文件组）

本目录是落地前的设备/布局收集，**不是产品代码**。不改 `web/`、`src/`、固件或契约。

| 文件 | 用途 | 可搜后缀 |
|---|---|---|
| [octoooo.devices.md](octoooo.devices.md) | 设备组清单（工程 **P**） | `*.devices.md` |
| [octoooo.layouts.md](octoooo.layouts.md) | 布局族清单 | `*.layouts.md` |
| [octoooo.scenarios.md](octoooo.scenarios.md) | 用户与场景（人读正文） | `*.scenarios.md` |
| [octoooo.fit-priority.md](octoooo.fit-priority.md) | 组级适合度 **S**（数字表） | `*.fit-priority.md` |
| [html/](html/index.html) | 每个布局一张线框 HTML | `L*.html` |

打开 [html/index.html](html/index.html) 浏览全部布局（L01–L49）。每张 HTML 可用顶栏切换 role / input / state。

设计新设备时先读 `octoooo.layouts.md` §2 复用规则：形状 × 距离 × 刷新 × 输入都落在已有族 → 不要新 HTML。
