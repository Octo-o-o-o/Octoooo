# 自检记录与宿主复验入口

对象：本包 `demo/index.html`。这是浏览器可操作原型，不是生产产品或实机验收。

## 已进行的检查

- 单文件 UTF-8 与脚本解析检查；官方 SVG 逐字节保留；没有外部脚本、字体、样式、ASR/Agent 请求、getUserMedia、WebSocket 或 TTS URL。唯一非内联导航为可选的宿主旧版相对入口。
- Chromium 中渲染了 D/E/F × 九设备的全部 27 个基本组合，另遍历所有尺寸和形态。51 个方案/尺寸组合加 9 个小硬件语音入口页，共 60 个布局状态。检查画布宽度、主控制命中、圆形按钮角点安全区和折叠缝；修正后未发现横向溢出、关键控件遮挡或按钮跨折痕。
- 10 组功能路径：说听与成果全流程；PTT 短触/取消/pointercancel/失焦/上滑项目；独立文字与照片隔离；本人披露确认/拒绝/撤回；记忆编辑撤销与实际字号/减少动态；离线/未知/失效恢复；目标覆盖及歧义澄清；跨设备位置与两份草稿；Passport 页面按钮和键盘三键；Linux 公开/个人切换。
- 另外检查 E/F 的对象版本与朗读路径、未知请求原文重复时不增加发送。Blob 下载实际产生了含中文与版本/来源的 Markdown 文件。
- 使用独立的合成 TTS 事件适配器，核对 start/end/cancel、句位置、迟到事件忽略、打断后不自动续播、显式前台“完成后朗读”和中途操作取消待朗读意图。该适配器没有写入交付 HTML。

## 没有冒充完成的验证

此容器的 Chromium 管理策略阻止 `file://` 及本地 HTTP 导航，因此以上浏览器操作通过 Playwright 将交付 HTML 原文注入空白页执行；不是宿主的实际文件导航验收。浏览器没有可用本机声音时，实际检查的是诚实字幕降级；合成 TTS 事件测试不证明用户设备真的发出了声音。

宿主仍应直接以 `file://` 打开同一 HTML，复验系统实际中文 TTS、系统输出/耳机、iOS/Android 触摸、设备真实屏幕及浏览器本地存储。这份包不包含这些实机能力的证明，也不宣称通过了宿主独立验收。

## 稳定选择器

产品根：`#product`。评审壳：`#review`（与产品分开）。根上有 `data-concept`、`data-device`、`data-shape`、`data-state`、`data-audio-state`、`data-audio-mode`、`data-privacy`、`data-focus`、`data-request-id`、`data-font`、`data-motion`。

录入：`[data-action=ptt]`、`handsfree`、`voice-submit`、`voice-cancel`；本段文本为 `#voice-transcript`。滑选项目：`[data-project=room|books]`。普通文本为 `#draft-text`，有 `data-draft-scope`；提交 `send-text`；相机 `photo`，文件输入 `#photo-input`。

收听：`listen`、`play`、`pause`、`stop`、`replay`、`next-caption`、`retry-audio`、`read-object`。所有这些值均用于 `data-action`；不同状态只呈现当前适用控件。音频进度来自段/句及 TTS 事件，字幕模式由本人逐句推进。

成果：`versions` 打开版本面板；`[data-action=version][data-version="1"|"2"]` 切换；文档有 `data-object`、`data-version`；`download` 产生 Blob 下载，`feedback` 绑定当前版本。

请求：回执节点 `[data-request-id]` + `data-state=saved|sent|accepted|completed|unknown`，有 `data-blocker`。操作为 `retry-request`、`check-request`、`verify-session`、`open-result`、`hear-result`。离线恢复不自动发送；未知请求重复原文不新增发送，核对沿原编号。

授权：`authorization`、`authorize`、`deny-authorization`、`revoke-authorization`。确认按钮校验真实 UI 事件，`element.click()` 脚本触发不会批准；Playwright 的标准 locator.click() 走可信浏览器事件。不要把口头“好”当作确认。

接续：`handoff-to-phone`、`handoff-to-desktop`、`use-source-draft`、`use-target-draft`、`continue-handoff`。公开屏：`enter-personal`、`standby`。Passport：`pp-up`、`pp-ok`、`pp-down`，状态见 `.passport-view[data-page]`。

所有标准面板使用 `role=dialog`、标题、关闭按钮和 Tab 焦点约束；Escape 关闭/取消。小硬件使用专用简化页面，复杂内容/授权接到手机，不把宽屏表单裁进圆屏。

评审选择器：`#concept-buttons`、`#device-select`、`#size-select`、`#scene-select`、`#fault-select`。展开“模拟转写与自检辅助”后用 `#voice-sample` / `#sim-text` 设定下一段。只读 `window.AnyviaDemo.getState()` 可检查状态快照，不提供绕过真实 UI 的授权或提交入口。
