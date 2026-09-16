# Anyvia 品牌源文件

- `anyvia-mark.svg`：正稿图标（Ink Black #111111 + Signal Orange #F97316，透明底）。
- `anyvia-mark-black.svg`：单色黑版。
- `anyvia-mark-white-on-black.svg`：黑底白版，橙色笔画保留。

几何（字高 100 单位）：斜笔水平位移 30、水平宽 26（垂直厚度约 24.9）；A 左腿、A/V 共用笔画（橙）、V 右腿三笔等长等角；横杠 y 57–77、厚 20；外接框宽高比 1.29:1；各边留白 12。
位图资产（App 图标、界面示意、主视觉）由此 SVG 导出或按此重绘，不以生成式位图为源。

## export/

由源 SVG 派生的正方形版本与 PNG（qlmanage 渲染）：

- `anyvia-ios-light.svg` / `-1024.png`：iOS App 图标，Paper White 底，图标占宽 62%，无圆角。
- `anyvia-ios-dark.svg` / `-1024.png`：iOS 深色替代图标，Ink Black 底，白笔画 + 橙共用笔画。
- `anyvia-watch-mono.svg` / `-1024.png`：Apple Watch 单色白图标，黑底。
- `anyvia-favicon.svg` 及 512/192/180/32/16 PNG：favicon 与 PWA 图标，图标占宽 86%。
- `anyvia-android-bg-fg.svg`：Android 自适应图标单层备用；正式前景层直接用 `../anyvia-mark.svg` 放入安全区，背景层为 #FAFAF8 纯色。

## raster/

ChatGPT 生图按本目录 SVG 产出的位图，仅作文档与宣传用途，不作为几何来源：

- `anyvia-brand-sheet.png`：品牌规范单页（1672×941）。
- `anyvia-readme-hero.png`：GitHub README 头图（2172×724）。
- `anyvia-banners-source.png`：README 头图 + 社交头图拼合原图；`anyvia-social-banner.png` 是从其下半截裁出的社交头图（1619×512）。
- `anyvia-hero.png`：官网首屏主视觉（1672×941）。
- `anyvia-ui-boards.png`：五设备界面示意（1672×941）。2026-09-16 入库的是首版，iPhone 底栏含"对话"标签、Mac 通知带系统壁纸；修正版已生成但尚未替换。
