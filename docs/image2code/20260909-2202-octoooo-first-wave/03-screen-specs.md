# 首批屏幕与交互规范

状态：图片方向待用户对齐。14块流程板×6主场景=84概念视图，不是独立截图或可点击Demo。精确文案和状态以本文件为准。

## Screen Inventory

每块板六场景，以下14节逐一对应images内14张图；完整文件映射见manifest.json。

## 通用状态

加载不显示零任务；无缓存显示尚无可用数据；有缓存离线显示历史快照、绝对观察时间和最新状态未知。来源新鲜且已连接才可显示暂无事项。标读pending显示正在同步，失败保留未读可重试；成功不改变任务状态和任务总数。撤销仅清本端凭据/敏感缓存并重新配对。示例472961无真实授权。

后续需验证0/1/16/17/100项、超长中英混排、200%文字、键盘/辅助功能、加载/错误/禁止操作。移动触控44pt/48dp，圆屏安全边距24逻辑单位起再真机核验；墨水无动画，不依赖颜色。

## 桌面 Web · MacBook Pro 14 / 现代浏览器

图：[10-desktop](images/10-desktop.png)。场景ID为10-desktop-01至-06，未创建真实路由。

- 01 配对: trusted gateway address and six-digit code
- 02 总览: split task inbox with three rows and latest update
- 03 详情: selected task summary and timeline
- 04 已读: explicit mark-read with synced badge, never approval
- 05 外网: connection status and device revocation page
- 06 离线: retained snapshot, absolute timestamp, retry, separate empty state inset

布局、边界与验收：桌面三栏随窄窗变两栏/单页；已读不减少进行中，撤销只针对指定身份。

## iOS 随身端 · iPhone Air

图：[11-iphone](images/11-iphone.png)。场景ID为11-iphone-01至-06，未创建真实路由。

- 01 接入: scan or enter six-digit pairing code
- 02 今日: inbox with 等你 2 / 进行中 3 / 完成 8
- 03 任务: readonly task details with source and last update
- 04 已读: tap 标为已读 then 已同步, no approval
- 05 提醒: minimal lock-screen notification 有一项需要查看, app fetch after unlock
- 06 恢复: offline snapshot 21:08, reconnect and revoked-device inset

布局、边界与验收：Air已补标读按钮、清未读点和离线灰点。逻辑画布暂定，safe area真机核。

## 鸿蒙手持平板 · HUAWEI MatePad Mini

图：[12-harmony](images/12-harmony.png)。场景ID为12-harmony-01至-06，未创建真实路由。

- 01 接入: six-digit code
- 02 总览: comfortable single hand inbox with lower thumb navigation
- 03 详情: two-pane landscape variant maintaining selection
- 04 已读: synchronized read state with iPhone
- 05 手表: GT3 Bridge connection with separate phone online / watch last received states
- 06 离线: stale task data, precise times, retry and revoked inset

布局、边界与验收：Harmony保留竖屏单栏/横屏双栏；Bridge平板在线、表收到、源采集分开；06图中串入的配对过期文案应删。

## Android 随身端 · Samsung Galaxy S25

图：[13-android](images/13-android.png)。场景ID为13-android-01至-06，未创建真实路由。

- 01 接入: QR/code pairing
- 02 今日: tasks and attention inbox
- 03 详情: source, task, observed time, usage labeled unknown when absent
- 04 已读: mark as read then synchronized
- 05 提醒: notification permission and minimal notification preview, denied state explanation
- 06 连接: watch companion settings, offline cached state and revoked inset

布局、边界与验收：Android标读反馈改短toast，当前图偏大；观察时间与收到时间必须分开，图中文字不能当字段真值。

## Android 平板 · 现有 Android 12 平板（型号待确认）

图：[14-android-pad](images/14-android-pad.png)。场景ID为14-android-pad-01至-06，未创建真实路由。

- 01 接入: pair trusted instance
- 02 桌面: glanceable large type readonly summary at distance
- 03 手持: inbox plus detail two-pane layout
- 04 已读: explicit selection and synced read
- 05 窗口: narrow split screen preserves selection and supports large text
- 06 离线: cached snapshot, last observed time, reconnect, empty inset

布局、边界与验收：Android12平板型号未知，比例暂定；≥840dp双栏、<600dp单页；200%文字/窄窗保留选择。

## Apple 腕上端 · Apple Watch Series 9 45mm

图：[15-watchos](images/15-watchos.png)。场景ID为15-watchos-01至-06，未创建真实路由。

- 01 连接: open iPhone to finish binding, no watch keyboard
- 02 一眼: 等你 2 / 进行中 3 / 更新于21:08
- 03 事项: one minimal public-summary card 有一项需要查看 with source alias
- 04 提醒: minimal notification, tap 查看 opens readonly card, no mark read
- 05 表盘入口: simple compact status complication with last update
- 06 断连: last snapshot and phone link unavailable, include 全部平静 empty mini-state

布局、边界与验收：watchOS只读，表盘入口为快照；空状态是独立场景，不得与断连同时作当前状态。45mm为暂定。

## Wear OS 腕上端 · Samsung Galaxy Watch8 44mm Bluetooth

图：[16-wearos](images/16-wearos.png)。场景ID为16-wearos-01至-06，未创建真实路由。

- 01 连接: phone setup needed
- 02 一眼: 2 待查看 and small 3进行中, update time
- 03 事项: one concise readonly summary per page with rotary scroll hint
- 04 提醒: tap 查看 opens card, never marks read
- 05 Tile: minimalist readonly overview with 更新时间, no implied live guarantee
- 06 离线: stale stamp and reconnection, revoked-device small inset

布局、边界与验收：WearOS普通Watch8无物理旋转表冠，用滑动；公开摘要默认仅有一项需要查看；Tile时间必须标注。

## 华为 Lite 腕上端 · HUAWEI WATCH GT 3 46mm

图：[17-gt3](images/17-gt3.png)。场景ID为17-gt3-01至-06，未创建真实路由。

- 01 桥接: 在MatePad完成连接
- 02 总览: 等你2 / 进行中3 / 21:08更新
- 03 列表: only two very short rows and page dots
- 04 详情: readonly 有一项需要查看 plus 返回, no options or approve
- 05 收包: 上次收到21:08 separated from 数据采集21:07
- 06 离线: Bridge断开, old timestamp, empty state inset

布局、边界与验收：GT3 46mm为暂定；06绿色已连接暂无事项应拆成独立空状态，不能嵌在Bridge断开页；详情文案统一有一项需要查看。

## 嵌入式桌面屏 · M5Stack Tab5

图：[18-tab5](images/18-tab5.png)。场景ID为18-tab5-01至-06，未创建真实路由。

- 01 配对: six digit code and Wi-Fi name
- 02 桌面: large 等你2, 进行中3 and compact task list
- 03 详情: source, short summary and timestamp
- 04 已读: explicit 标为已读 and 稍后 with synced feedback, no reply
- 05 列表: 第1页 with 16条已加载 / 还有更多, not false total
- 06 离线: preserved cache, timestamp, retry, revoked inset

布局、边界与验收：Tab5图中Home_5G改成实际验证SSID，名字不承诺5GHz；撤销文案为本设备访问已撤销；16项已加载不作总数。

## 嵌入式圆屏 · Waveshare ESP32-S3-Touch-AMOLED-1.75C

图：[19-round](images/19-round.png)。场景ID为19-round-01至-06，未创建真实路由。

- 01 来源: 只读来源已连接
- 02 扫视: 等你2 and 3进行中 with clear timestamp
- 03 任务: swipe paging one brief task card per screen
- 04 额度: account alias, window, 已用42%, unknown stays 未知
- 05 无事项: 当前没有待查看事项 with source freshness
- 06 断线: 数据已过期 and last update, no action or microphone button

布局、边界与验收：圆屏等你2与进行中3分行；额度必须带账户、窗口和采集时间，否则未知。无表冠、不改既有PTT边界。

## 开放 Android 墨水屏 · BOOX Go 7 monochrome

图：[20-boox](images/20-boox.png)。场景ID为20-boox-01至-06，未创建真实路由。

- 01 配对: code setup simple form
- 02 概览: typography-led tasks and attention, no animation
- 03 列表: discrete pagination using physical side keys, source and last observed time
- 04 详情: short text with explicit mark-read and synced feedback
- 05 阅读共存: return to reading / stop monitor, no lock-screen takeover
- 06 过期: bold timestamp with slow-refresh state, manual refresh, revoked inset

布局、边界与验收：BOOX原生黑白，侧键真测；停止刷新后返回阅读，不承诺自动唤起任意阅读器；离线和撤销分两状态。

## Kindle 锁屏兼容端 · Kindle Oasis 1 jailbroken

图：[21-oasis](images/21-oasis.png)。场景ID为21-oasis-01至-06，未创建真实路由。

- 01 启用: local setup screen 启用锁屏概览 using KUAL-style simple list
- 02 锁屏: elegant large time 21:08 and two minimal counts, generated time and 有效至21:18
- 03 切页: side-key page two with redacted source summary
- 04 静默: no pending items, timestamp, no buttons
- 05 过期: historical snapshot with permanent 有效至21:18 cue, never claim live
- 06 停用: local stop screen and normal reading page restored, label 恢复阅读 outside image

布局、边界与验收：Oasis静态PNG打印生成时间/有效至，休眠后不会自动改字。锁屏侧键切页为拟议交互须实测，不支持时解锁切页；不能保证锁屏交互。

## Kindle 大屏兼容端 · Kindle Scribe 2 unmodified

图：[22-scribe](images/22-scribe.png)。场景ID为22-scribe-01至-06，未创建真实路由。

- 01 打开: simple protected browser page read-only session
- 02 概览: large restrained typography, two-column current-work digest, timestamps
- 03 列表: page navigation and concise sources
- 04 详情: readonly task and time, no approval, no pen-input promise
- 05 旧数据: 网络不可用 and preserved snapshot with manual refresh
- 06 退出: return to book through device controls, app pause explained, small empty-page inset

布局、边界与验收：Scribe只前台浏览器；图中历史缓存仅拟议会话缓存，持久性待验；暂停后用设备菜单回图书，小图非网页可控系统功能。

## iPad 原生平板 · iPad Pro 11-inch M1 (2021)

图：[23-ipad](images/23-ipad.png)。场景ID为23-ipad-01至-06，未创建真实路由。

- 01 接入: QR or code
- 02 收件箱: sidebar + list + selected details
- 03 阅读: fullscreen readable summary with explicit mark-read
- 04 已同步: same selected task remains 等待处理, only unread clears
- 05 桌面: large glance mode with task and unread counts, short timestamp
- 06 窗口: Split View narrow variant and separate offline state inset, no new chat or approval

布局、边界与验收：iPad M1/2021；标读前全部3未读2已读1，之后全部3未读1已读2，任务仍等处理。06细字/设备详情混排需下一阶段细化。


## 用量常驻 U1–U3

用户2026-09-09确认原视觉方向，新增[AI用量常驻规范](usage-ambient.md)。15端形态（原14＋Q10兼容）共用配额/消耗/金额分离语义；用量页是一级入口和可选默认驻留页，待查看事项用条幅共存。原来的空状态不是唯一平静态。U1六类手持/桌面，U2三表/两嵌入式与任务到来，U3三墨水/Q10与过期/未知，图片见usage-gallery.md。
