# Anyvia 品牌源文件

名称：英文 Anyvia，中文名"手边"（2026-09-16 晚定，只用于中文文案，App 显示名仍为 Anyvia）。主标是"开放的 A"：一段长笔画，加一段搭上去的短笔画。短笔画为铜色，长笔画随明暗主题取墨色或纸色。2026-09-16 由 owner 定稿，替换此前的 A/V 组合字。

- `anyvia-mark.svg`：正稿（Ink #202320 长笔画 + Copper #B76546 短笔画，透明底）。
- `anyvia-mark-black.svg`：单色墨版。
- `anyvia-mark-white-on-black.svg`：墨底纸色版，短笔画用深色主题铜 #D99270。

配色：Paper #F7F5F0、Ink #202320、Copper #B76546（深色主题铜 #D99270）。字体：Inter（英文）、Noto Sans SC（中文），均用系统字体栈，不打包字体文件。

几何（字高 100 单位，viewBox `-12 -12 162.9 124`，外接框宽高比 1.39:1）：

- 长笔画：底边水平 x 0–43.3，两侧斜边斜率约 1.62（与水平夹角 58°），顶部沿斜率 1.81 的斜线切出缺口；顶点圆角半径 10.8，底部圆角 3.5 / 5.4，缺口圆角 3.0。
- 短笔画：平行四边形，顶边 y 48.2、x 75.3–108.7，底边 y 100、x 103.8–138.9，斜率约 1.8；圆角 2.6 / 3.5 / 2.6 / 4.8。
- 两笔的几何由 `/2` 设计稿位图拟合而来，与位图逐像素 IoU 0.986。

## export/

由源文件派生的正方形版本与 PNG：

- `anyvia-ios-light.svg` / `-1024.png`：iOS App 图标，Paper 底，图标占宽 62%，无圆角。
- `anyvia-ios-dark.svg` / `-1024.png`：iOS 深色替代图标，Ink 底。
- `anyvia-watch-mono.svg` / `-1024.png`：Apple Watch 单色纸色图标，Ink 底。
- `anyvia-favicon.svg` 及 512 / 192 / 180 / 32 / 16 PNG：favicon 与 PWA 图标，图标占宽 86%。
- `anyvia-android-bg-fg.svg`：Android 自适应图标单层备用；正式前景层直接用 `../anyvia-mark.svg`，背景层为 Paper 纯色。

同一几何还用于官网 `anyvia-site/assets/`（含 og 图）和网关 Web Surface 的 `web/icons/`。

Windows 桌面图标由 `scripts/build-windows-brand.ps1` 直接读取透明的 `anyvia-mark.svg`，保持原始比例与黑铜配色。shell 版 `anyvia.ico` 用于 EXE、窗口、任务栏、安装器与快捷方式，标志占画布宽度约 **80%**；compact 版 `anyvia-tray-light.ico`／`anyvia-tray-dark.ico` 用于托盘及窗口内品牌标志，占宽约 **92%**。A 的长边是宽度，按自身几何边界居中；这些占比是视觉约定，并非微软强制比例。

三个 ICO 都包含 16、20、24、30、32、36、40、48、60、64、72、80、96、128、256px 原生 32-bit 帧；`windows-brand.json` 记录角色与占比。托盘按实际主任务栏 DPI 选择尺寸，并响应主题变化。进程、窗口和产品快捷方式使用稳定 `Anyvia.Desktop` 身份；快捷方式显式引用 `icons/anyvia-shell-<SHA256>.ico,0`，内容改变即换路径，并只通知更新 Anyvia 自有条目。已有桌面与任务栏固定链接保持目标、参数和工作目录；没有桌面链接时不主动创建。

## 规范与策略

- [strategy/2026-09-16-brand-strategy.md](strategy/2026-09-16-brand-strategy.md)：品牌策略完整版，含八张 SVG 图表（竞品坐标、策略—视觉翻译、90 / 180 天路线、SWOT/TOWS、价值阶梯、客群旅程、总览）。
- [design-translation.md](design-translation.md)：按表面的策略—视觉翻译表、UI 文案规范、口号层级。新界面先填表再动手。
- [跨端录音统一规范](design-translation.md#跨端录音统一规范2026-10-19)：项目全局前端要求，默认最长 180 秒、真实音量动效、弱信号可见性及录音全流程验收。
- [chart-style.md](chart-style.md)：数据图表规范，单一强调色、未知不画成零；示例 [chart-kit.html](chart-kit.html)。
- [mark-system.html](mark-system.html)：主标三级响应式、单色规则、300ms 到达动画。

## 位图宣传素材

规范单页、README 头图、社交头图、界面示意、官网主视觉等由生图工具按本目录 SVG 产出，放在 `raster/`。2026-09-16 换标后旧的 A/V 版本已移出仓库，新版已由后续品牌规范单页、头图及官网主视觉提交补齐；这些是宣传示意，不是运行界面验收。
