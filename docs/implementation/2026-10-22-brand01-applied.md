# Brand01 正式配色与 Windows 本机更新

2026-10-22。owner 在本会话确认浅深色 demo，并授权正式应用及更新当前使用的 Windows 安装。本轮已将批准角色接入正式源码，完成下列回归，并覆盖本机 Anyvia 0.1.3；未提交、推送、外网发布或上传商店。

## 正式颜色与覆盖范围

唯一颜色值来源为 [ui-palette.json](../brand/ui-palette.json)，排版、交互和平台约束见 [UI 规范](../brand/ui-layout.md)。`build-ui-palette.mjs` 生成 13 个输出，涵盖 CSS、C#、Swift、Kotlin、ArkTS、C/C++ 和校验清单；生产入口不导入评审 demo 的样式。

- Owner、Device、Execution、离线草稿与官网页面使用同一组浅深色角色；官网浏览器 theme-color 随画布角色更新，旧 Web 样式同步角色投影与缓存版本。
- Windows 简洁/完整面板、页头、菜单、表/树、表单、原生复选框、数字步进器和全部设置对话框接入 `DesktopTheme` / `DesktopStyle`。独立设置验证入口复用同一套正式组件。
- 原生页头在保存外观之前刷新；设置仍沿原队列持久化并在关闭时排空。新增断言检查磁盘写入开始时宿主颜色已经同步，避免暂时出现浅色页头与深色页面。
- 数字步进器只重绘箭头表面，保留原生输入与操作。参数表复选框限定完整单元格绘制范围，避免普通行的上下边被裁切；失焦表格仍恢复普通表面色。
- iOS、macOS、Android、HarmonyOS、Linux Qt、Tab5 的主题入口接入生成角色；Apple 主要动作明确配对 onAction。系统原生材料、照片/OLED、电子墨水、既有可选皮肤、外部 Agent 与客户品牌保留各自用途。

Logo 主体 `#202320`、赭色 `#B76546` 固定。深底使用 reverse，系统单色入口使用 mono；不反相双色图、不用按钮色重染 Logo。批准母版 SHA256 仍为 `b544df7bc2b37dd1f270178a3739ec028d89e2e2ffe2e7b9147b03d2049a6d75`。品牌清单为 136 个派生文件，加清单共 137 个输出。

## 本机安装与整合

实际安装目录为 `%LOCALAPPDATA%\Programs\Anyvia`，资料目录仍为 `%LOCALAPPDATA%\Anyvia`。应用名称、AppUserModelID、安装器 AppId、版本号 0.1.3、渠道、快捷方式启动参数及数据位置均保留。此次本地 UI 修订标记为 `brand01-20261022`。

工作树还有其他在途后端改动。本轮从原安装包的活动 source map 重建对应 Web 基线，再叠加批准的样式、标志和导航；原路由与业务处理保留。缺少的支持源只读引用既有 Anyvia 工作树，没有修改该工作树。原生设置来自当前仓库，同一包内 CLI 确认包含 65 项参数。

604 个非 Web 网关文件与原安装逐文件保持相同 SHA256；Node 二进制保持 `924eca1bd91574420acda41a00121d480d3da5547e28ab289ac0ed81e51b0d9c`。本轮不搭载其他在途网关功能，不升级资料格式。

最终安装器退出码为 0，无需重启 Windows。安装后 1,263 个文件逐一匹配最终候选；安装前后在进程停止期间比较的 1,460 个资料文件内容一致。资料哈希只在校验进程内比较，未将凭据内容或其逐文件摘要写入报告。

| 对象 | SHA256 |
|---|---|
| 更新前日用 Anyvia.dll | `b4654b963298625a76bc2a3bad6d8cde0433ed94cd326a3b6d8267d14c6accd3` |
| 最终 Anyvia.dll | `b87ca315a122fba414b224b4567d9ca307174ad211fdaf26bff6d78ff9151dae` |
| 最终本地安装器 | `c922bdbd407ccb0081448bda841e357c329dacac360319cb6a1927e289dfa3bc` |

原安装程序文件保存在任务证据的 `installed-program-before/`，未复制真实资料库到该程序备份。旧版拒绝 Restart Manager 的正常退出（351），本次仅结束了按路径及版本核对的 Anyvia 进程后安装；未将其写成正常退出通过。外观检查后恢复浅色，未应用节点参数、备份策略或 Tailscale 映射。

原 EXE 和更新后 EXE 的签名状态均为 `NotSigned`；这是本地安装更新，不是新增签名或正式发行认证。

## 验证结果

本机证据根目录：`artifacts/brand01-applied-20261022/`。`native-final-regression.json` 将原生检查绑定到最终 DLL 摘要，`installed-receipt.json` 记录实际覆盖及资料比较；二者与 `final-stage-receipt.json` 对应。

| 检查 | 结果 | 主要证据 |
|---|---|---|
| 根目录、示例与 Web 类型检查 | PASS | `typecheck-final.log` |
| 本次脚本及浏览器测试的 ESLint | PASS | `lint-final.log` |
| 文档链接、锚点与命令名 | PASS | `docs-check.log` |
| 颜色生成一致性 | 2 主题 × 24 角色，13 输出 PASS | `palette-generated-check.log` |
| 批准 A 生成一致性与资源检查 | 137 输出、18 组检查 PASS | `brand-generated-check.log`、`brand-assets-check.log` |
| Owner/Device/Execution 浏览器回归 | 35 项 PASS | `browser-staged-ui-final.log`、`navigation-final/` |
| 实际页面颜色与图标 | 14 个浅深色页面场景、52 组对比检查 PASS | `surfaces/`、`installed-surfaces/` |
| 对照 demo | 4 组合、59 条记录 PASS | `demo-check.log` |
| 最终原生配色 | 46 项 PASS | `final-palette/palette-results.json` |
| 最终原生布局与交互 | 79 项 PASS | `final-appearance/appearance-results.json` |
| 最终全部设置窗口 | 浅色 27 项、深色 27 项 PASS | `final-settings-{light,dark}/settings-results.json` |
| 最终完整安装候选 | 23 项 PASS | `final-walkthrough/windows-walkthrough.json` |
| 最终安装器 Windows 图标加载 | 20 项 PASS | `installer-icons-final/windows-icons-result.json` |
| 安装后的应用身份及快捷方式 | PASS | `installed-shell.json` |
| 最终候选完整性及安装文件 | 1,263 文件一致 | `stage-manifest-final.log`、`installed-receipt.json` |

浏览器回归覆盖导航主入口/展开/底部操作、配置中心、搜索、窄屏、200% 文字、六种既有皮肤与电子墨水，以及三产品连接/使用流程。颜色检查读取实际计算样式，正文、动作、选中、语义提示按至少 4.5:1，必要控件边界与焦点按至少 3:1 检查；使用键盘焦点测试按钮 focus-visible。

原生设置检查使用新的合成资料目录和实际打包 CLI，覆盖 65 项参数、五种 Agent 配置、自动备份、Tailscale 读取、备份/恢复、配置包选择及解锁，在默认/最小窗口和当前监视器 DPI 下验证。表格截图及像素断言另检查普通行与换行行的完整复选框边框。内部控件截图可能包含被外层裁切的滚动条，不能代替完整窗口的滚动验收。

整包走查使用实际 Job Object、TLS/HMAC、Fixed WebView2 与保留的网关，覆盖同窗切换、页面与未发送输入保留、搜索焦点、外观保存及关闭排空、重载、导航隔离、配对/撤销、端口冲突与进程故障恢复。此处的合成消息与程序化 DOM 操作不等于真实 Agent 或真实设备联调。

实际日用窗口已通过 Sky 查看浅深色页头、品牌变体、单栏导航、搜索、简洁/完整切换、隐藏滚动条和深色参数对话框。抓屏偶有遮挡窗口旧帧，激活目标窗口后重新核对，不将错误帧作为通过证据；未操作无关认证界面。PNG 证据来自明确标记的浏览器/原生合成运行，例如 `final-palette/`、`final-appearance/`、`final-walkthrough/`，不是实体任务栏照片。

## 尚未验收的范围

- macOS/iOS/watchOS、Android/Wear、HarmonyOS、目标 Linux Qt 和 ESP-IDF 的编译、签名、安装及物理设备验收本轮 NOT_RUN；源码与生成资产接线不代替这些结果。
- 实体任务栏照片、浏览器已安装 PWA 的升级、全辅助技术认证、真实 Agent/外部服务联调 NOT_RUN。
- 未对包含其他在途改动的整个单仓运行完整 `pnpm gate`，不宣称整个工作树已全绿；本轮源码类型、相关浏览器及实际安装候选检查分别如上。

对照入口仍可用：本机 [demo](http://127.0.0.1:49674/demo/demo.html)，或按 [demo 说明](../../design-demos/2026-10-22-brand01/README.md)重新构建。“当前”是批准前的冻结对照，“候选”是本次批准并采用的角色；本地服务结束后 URL 不保证继续可用。
