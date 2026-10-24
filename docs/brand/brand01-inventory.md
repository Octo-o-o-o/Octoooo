# Brand01 活动品牌入口盘点

2026-10-22。范围仅 Anyvia 当前仓库；附件 ZIP 只读，其他项目未修改。生成输出及逐文件 SHA256 的权威清单是 [asset-manifest.json](asset-manifest.json)，源文件是 [source/brand01](source/brand01/README.txt)。

| 表面 | 已接线的当前入口 | 验证边界 |
|---|---|---|
| 官网 | `anyvia-site/index.html` / `guide.html` / `404.html`，顶栏/页脚反白变体，浅色纸面插图内 A、favicon、apple-touch、og SVG + PNG | Chromium 页面、反白/滤镜、哈希 URL；无远端上传 |
| Web 登录与工作区 | `shared/shell.tsx` + `BrandMark`，Owner / Device / Execution；旧 Owner 标志兼容文件也更新 | 三产品构建、导航回归；原生提供页头时仍省略重复 Web 页头 |
| Owner 导航 | `product-menu.tsx`、`personal-workspace.tsx`、`main.tsx`，统一 `NavIcon` 与行组件 | 主入口 / more / 底部操作、键盘、窄屏、200% 文字 |
| PWA / favicon | `apps/web/public/`、`apps/web/legacy/`、`web/` 的 SVG、192/512 方图及 maskable 图；两个 manifest 内容哈希 | 文件与浏览器；不等于浏览器已安装 PWA 更新验收 |
| Windows | `Assets/anyvia.ico`、托盘 light/dark、页头 color/reverse/mono compact PNG；csproj 嵌入、DesktopTheme / DesktopStyle 加载；保留内容哈希快捷方式机制 | 本机构建、资源与图标加载、浅深色原生回归和本机安装；实际窗口查看及未测事项见正式应用记录，未实拍实体任务栏 |
| macOS | 批准 ICNS；生成 Swift 图像表；SetupView 随色彩环境选 color/reverse；菜单栏单色模板与既有状态徽标 | 文件 / 源码检查；macOS 编译、签名、安装 NOT_RUN |
| iOS / watchOS | AppIcon、18 张动态 micro/small/compact 图片及 luminosity dark 配置；AnyviaMark 引用资源 | 文件、像素与密度检查；Xcode / 模拟器 / 真机 NOT_RUN |
| Android / Wear | 自适应前景、单色模板、DisplayApp 使用的 color/reverse VectorDrawable；保留系统裁切与背景角色 | XML 路径和引用；Gradle / 系统启动 / 真机 NOT_RUN |
| HarmonyOS | AppScope 前景、启动图、深色 reverse、匹配深色背景和 start_window_background | 文件、像素、配置引用；Hvigor / 原生启动 / 真机 NOT_RUN |
| Linux Qt | marks 兼容文件及生成 SVG 头；AgentMark 按逻辑尺寸、底色渲染，其他 Agent provider 不改 | 源码 / 字节检查；Qt 构建与目标 LinuxFB NOT_RUN |
| Tab5 | `octo_brand.h` 两个 alpha mask 从批准 compact 重新生成；保持 48×38 布局框与宽高比、赭色固定 | 生成与文件校验；ESP-IDF / 烧录 / 屏幕 NOT_RUN |
| 关于与分享 | 继承平台/网页统一字标或应用图标；官网 og 改为可复现源 | 当前资源接线；历史截图与宣传位图不改写 |

没有另造 Anyvia 的 Q/R/K/X，也没有把外部 Agent、用户头像、自定义客户标志替成 A。无独立图形标志的纯文字关于/设备页继续保留文字，不新加装饰。固件 AI Passport、round-175c 和 Huawei GT3 未发现同一旧 A 几何的独立运行时图像入口，本次不增加或改写其品牌界面。

旧的手绘 Windows C# 生成器已移除，PowerShell 包装转交统一 SVG 生成器；macOS 打包直接拷贝批准 ICNS。官网及 Web 的缓存 URL/manifest 与生成结果一起更新；React 产物由 Vite 内容哈希和设备外壳升级机制管理，旧 Web 外壳缓存键同步变化。owner 随后确认配色并授权更新当前 Windows 安装，见[正式应用记录](../implementation/2026-10-22-brand01-applied.md)。全局浏览器缓存、其他应用快捷方式与系统网络设置未修改。

`docs/brand/raster`、旧设计 demo、带日期的报告和截图为历史参考，不能当作当前品牌资产来源；不为了当前视觉改写历史证据。附件包含的家族参考、候选颜色和提示文本保留原件，只按本轮用户明确授权执行。
