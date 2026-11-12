# Anyvia 品牌源文件

名称：英文 Anyvia，中文名“手边”。2026-10-22 使用 owner 批准的 Brand01 **A** 母版，Q / R / K / X 只作家族参考。产品名、appId、渠道、签名、数据目录及客户定制品牌保持原有契约。

- `anyvia-mark.svg`：正稿（Ink #202320 长笔画 + Copper #B76546 短笔画，透明底）。
- `anyvia-mark-black.svg`：单色墨版。
- `anyvia-mark-white-on-black.svg`：透明底 reverse 版，主体 #F7F5F0，赭色仍为 #B76546；旧文件名不表示添加黑底。
- `anyvia-mark-white.svg`：单色白版，和单色墨版一起用于系统模板等单色场景。

标志色：Ink #202320、Copper #B76546；深底只切换主体为 #F7F5F0，不能整体反相或滤镜改色。Logo 身份色与 UI 角色分开。产品文字使用系统字体栈，统一为 14 / 16 / 24px 三档与 400 / 700 两档字重，详见 [UI 规范](ui-layout.md)。

唯一标准母版为 [source/brand01/core/standard/svg/color/A.svg](source/brand01/core/standard/svg/color/A.svg)，SHA256 `b544df7bc2b37dd1f270178a3739ec028d89e2e2ffe2e7b9147b03d2049a6d75`。形状、角度、粗细、透明间隙、viewBox 和赭色组件均锁定，不能再从位图拟合、拉伸或“优化”几何。交接包原件保存在 `source/brand01/`；其中提示文字与候选配色仅作输入资料，不自动构成实施或发布授权。

16–24 CSS / 逻辑 px 使用 `core/ui/svg/*/A-micro.svg`，32 使用 small，48–64 使用 compact。高 DPI 先按逻辑尺寸选版，再增加导出像素；当前小尺寸变体路径相同，调用者仍保留角色。应用方图使用 app-square / platforms 素材，不透明底，不预烘焙圆角，由系统裁切。

## export/

由批准素材派生的兼容导出：

- `anyvia-ios-light.svg` / `-1024.png`：iOS App 方图，Paper 底，无预烘焙圆角。
- `anyvia-ios-dark.svg` / `-1024.png`：iOS 深色替代图标，Ink 底。
- `anyvia-watch-mono.svg` / `-1024.png`：透明底单色备用；正式 Watch AppIcon 使用交接包的 tinted 方图。
- `anyvia-favicon.svg` 及 16 / 24 / 32 / 48 / 64 PNG：透明图；Web / PWA 应用方图另取 app-square。
- `anyvia-android-bg-fg.svg`：附件 Android 自适应前景源，VectorDrawable 保留相同路径和安全区变换。

同一几何还用于官网 `anyvia-site/assets/`（含 og 图）和网关 Web Surface 的 `web/icons/`。

统一生成器是 `scripts/build-brand-assets.mjs`，Windows 的 PowerShell 入口委托给它，删除旧的手绘路径实现。`asset-manifest.json` 记录派生文件及 SHA256。生成前逐文件验证交接包 manifest，不手改生成物。暗色应用图标可用 `--appearances-only` 只重绘新增输出，并用 `--audit-dir <dir>` 导出浅/深色对照表。

```sh
node scripts/build-brand-assets.mjs
node scripts/wire-brand-entrypoints.mjs
node scripts/build-brand-assets.mjs --check
node scripts/check-brand-assets.mjs
```

需要 Node 22、项目依赖及 Playwright Chromium。`--check` 只校验、不修复；`--windows` 只生成 Windows 资源。源码接线与平台边界见 [盘点](brand01-inventory.md)。

透明底 `anyvia.ico` 仍是标准标志稿，不用于深色任务栏上的 EXE / 快捷方式。EXE、安装器、快捷方式和窗口图标改用带 Paper / Ink 底板的 `anyvia-app.ico` 与 `anyvia-app-dark.ico`（圆角半径对齐批准的 `platforms/windows/A/app.ico`）；运行中的窗口按当前皮肤在两张底板之间切换。托盘仍只用 micro 的 `anyvia-tray-light.ico` / `anyvia-tray-dark.ico`。窗口页头按 48px 逻辑角色使用独立 compact 图。

macOS 保留附件批准的 `Anyvia.icns` 作为 13+ 回退（预烘焙浅色圆角板）。深色与 tinted Dock 外观放在 `Assets/AppIcon.icon`（Icon Composer 源，标志本身不预烘焙圆角）；`scripts/build-desktop.ts` 在 Xcode / actool 26+ 上编译为 `Assets.car` 并写入 `CFBundleIconName`，旧工具链只打包 ICNS。HarmonyOS 深色反白启动图与深色启动背景（`#171C18`）已成对使用。Android 启动器在 `drawable-night` / `mipmap-night-anydpi-v26` 提供 Ink 底 + reverse 前景；现有浅色自适应图标（Paper 底、现行 A 前景与 monochrome）保持不变。官网 `favicon.svg` 已随系统外观切换；`favicon-32-dark.png` 作为 PNG 回退。PWA / apple-touch 方图仍是浅色 Paper 底板，系统没有稳定的深色清单字段。

五个 Windows ICO 都包含 16、20、24、30、32、36、40、48、60、64、72、80、96、128、256px 原生 32-bit 帧；`windows-brand.json` 记录角色与占比。托盘按实际主任务栏 DPI 选择尺寸，并响应主题变化。进程、窗口和产品快捷方式使用稳定 `Anyvia.Desktop` 身份；快捷方式显式引用 `icons/anyvia-shell-<SHA256>.ico,0`，内容改变即换路径，并只通知更新 Anyvia 自有条目。已有桌面与任务栏固定链接保持目标、参数和工作目录；没有桌面链接时不主动创建。

## 规范与策略

- [ui-layout.md](ui-layout.md)：产品 UI 排版、组件、颜色、间距、单行页头、搜索浮层、异常状态、同窗模式切换、滚动容器与全部设置窗口的统一规范及验收清单。实际产品字体以此为准，品牌素材字体不覆盖平台 UI 字体。
- [strategy/2026-09-16-brand-strategy.md](strategy/2026-09-16-brand-strategy.md)：品牌策略完整版，含八张 SVG 图表（竞品坐标、策略—视觉翻译、90 / 180 天路线、SWOT/TOWS、价值阶梯、客群旅程、总览）。
- [design-translation.md](design-translation.md)：按表面的策略—视觉翻译表、UI 文案规范、口号层级。新界面先填表再动手。
- [跨端录音统一规范](design-translation.md#跨端录音统一规范2026-10-19)：项目全局前端要求，默认最长 180 秒、真实音量动效、弱信号可见性及录音全流程验收。
- [chart-style.md](chart-style.md)：数据图表规范，单一强调色、未知不画成零；示例 [chart-kit.html](chart-kit.html)。
- [mark-system.html](mark-system.html)：批准 A 的尺寸角色、单色及浅深色校样。
- [ui-palette.json](ui-palette.json)：2026-10-22 owner 确认后的正式浅深色角色；`scripts/build-ui-palette.mjs` 生成跨平台投影与校验清单。Logo 固定赭色与界面动作、链接、选中及四类状态分别管理。
- [ui-color-proposal.md](ui-color-proposal.md) / [JSON 对照](ui-color-proposal.json)：已确认提案及升级前对照；生产值统一以 `ui-palette.json` 为准。
- [demo 说明](../../design-demos/2026-10-22-brand01/README.md)：浅 / 深色、当前 / 候选、官网 / 工作区 / 组件与表单。
- [2026-10-22 实施结果](../implementation/2026-10-22-brand01-ui.md)：本轮验证与未测事项。

## 位图宣传素材

`raster/`、带日期的设计稿、旧截图与历史实施证据保留当时含义，不作为当前母版或运行时资源。官网当前分享卡由可复现 SVG + PNG 生成；历史宣传位图不冒称新界面验收。文件生成、浏览器校验与各平台签名、安装、真机验收分别记录。
