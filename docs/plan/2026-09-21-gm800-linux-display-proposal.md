# GM800 Linux 智慧屏方案（草案，已 superseded）

> 地位：2026-09-21 设计讨论纪要。**已由 [最终方案](2026-09-21-gm800-linux-display-plan.md) 取代。**  
> 安卓智慧屏已经在跑；Linux 真机客户端仍未验收。  
> 只保留讨论记录，施工以最终方案为准。

## 1. 要解决的问题

国美云 GM800 是双系统设备。Android 半边已经有独立智慧屏壳。Linux 半边是一套无图形的 Ubuntu，owner 希望：

- 开机进入 Linux 后，**直接全屏进 Anyvia**
- **不装普通桌面**（不要 LXDE / 图标墙 / 底栏）
- 能力对齐当前 Android 智慧屏：**待机、用量、事项、设置四页 + 屏上语音**
- 仍是弱端：不能批准、不能回发
- Linux **单独配对**成另一台弱屏；Android 那台保持不动

## 2. 实机事实（2026-09-21，从仍在跑的 Android 只读核对）

设备当前跑的是 Android 12 GSI（`adb` 序列 `GM260201198`，Phh-Treble vanilla，屏 1280×800）。Linux 根树在 `/data/ubuntu/mnt`：

| 项 | 事实 |
|---|---|
| 发行版 | Ubuntu 22.04.5 LTS（Jammy） |
| `/data/ubuntu/mode` | `boot` |
| 显示管理器 / 合成器 | 无 `lightdm`、`Xorg`、`startx`、`weston`、`cage` |
| 浏览器 | 无 `chromium`、`firefox`、`midori` |
| 窗口管理 | 无 `lxsession`、`pcmanfm`、`openbox`、`matchbox-window-manager` |
| 常驻服务 | `serial-getty@ttyGS0`、`systemd-networkd`、`systemd-resolved` |
| 磁盘 | userdata 108G，整盘约用 1.1G |

手册 `GM800_玩机手册.md` 12.13 写过「Ubuntu 22.04 + LXDE 已落地」。**那不是当前这台机的实况。** 当前 Linux 是无 GUI 的最小根文件系统。设计不得假设已有桌面可「往里加窗口」。

硬件约束（手册与既往探测，供审阅）：RK3566，约 4GB RAM，12V 直流无电池，内核 4.19.219，fbdev，面板倒装，触摸 `gslX6801`。历史上出现过无 SysV IPC、无 `CONFIG_VT`。这些会限制「先装一个完整桌面再全屏」的路线。

## 3. 已有 Android 对应（实现参考，不是 Linux 代码）

| 项 | 现状 |
|---|---|
| 库存 id | `gm800-smart-display`（`devices.yaml`，`kind: ambient`） |
| 包名 | `org.octoooo.r6.display` |
| 身份 | `form_factor=ambient` `mobility=fixed` `auth_class=weak`，device id 前缀 `display-` |
| 界面 | `DisplayApp.kt`：待机 `DisplayLock` + 用量 + 事项 + 设置，共 4 页；语音 `DisplayVoice.kt` |
| 协议 | `SurfaceClient` / `SurfaceIdentity.display()`：局域网 HTTP 仅 RFC1918，无 FCM |
| 授权 | 主人只批 `activity:view` / `activity:read` / `quota:view`；不要 reply 或执行 |
| 布局稿 | L49 `docs/device-surface-kit/html/L49-android-smart-display.html` |
| 边界 | `docs/profiles/r6-surfaces.md`；系统休眠 / 旋转 / 双启动软件不改 |

Web（`web/app.js`）是主人端，能批准配对和回发，**不能**直接当这块弱屏的壳。

## 4. Owner 已定决策

1. **形态 A**：Linux 开机只进 Anyvia，没有普通桌面。  
   「没有桌面」≠「不能出图」。仍要装最小显示栈（能画像素、能触摸），但用户不可见桌面环境。
2. **范围 B + 待机**：四页（待机 / 用量 / 事项 / 设置）和屏上语音都要。弱端红线不变。
3. **身份 B**：Linux 单独 `pair.request`，第一次开机出自己的配对码。Android 的 `display-*` token、grant、APK 都不动。网关里是两台弱屏。

未决（本文推荐见下一节，供外部审阅推翻）：显示栈选 X11-fbdev 还是 DRM/KMS；客户端用什么工具包；语音走 ALSA 还是其它。

## 5. 比较过的三条路

| 方案 | 做法 | 优点 | 代价 |
|---|---|---|---|
| **1. 独立 Linux 智慧屏客户端（推荐）** | 本仓新增 Linux 面；协议对齐 Android `SurfaceIdentity.display()`；本地自存 token；最小显示栈只服务这一个全屏进程 | 身份、弱端限制、语音采集都能按现约做；不会误用主人 Web | 要写 Linux UI；要在 RK3566 上把显示、触摸、音频跑通 |
| 2. Web 智慧屏模式 + 全屏浏览器 | 给 `web/` 加弱屏视图，Linux 只跑 kiosk 浏览器 | 出活快 | 现 Web 是主人端，批准/回发容易漏；Chromium 偏重；4.19 上浏览器麦克风没把握 |
| 3. framebuffer + LVGL（Tab5 路） | 复用固件侧助手客户端与弱屏分页 | 最轻 | 长得像 Tab5，不像当前 Android 待机屏 |

**推荐方案 1。** Owner 要的是 Android 四页加语音、独立配对、开机即进、不要桌面。方案 2 在弱端隔离和语音上打折，方案 3 在「Android 对应」上打折。

方案 1 并不等于「把 Compose APK 搬进 Ubuntu」。Linux 是另一套进程，只复用合同、身份语义和交互，不复用 Android 运行时。

## 6. 推荐方案要长成什么样

### 6.1 身份

- 新设备：`form_factor=ambient`、`mobility=fixed`、`auth_class=weak`
- id 前缀仍建议 `display-`（与智慧屏合同一致），label 与 Android 的「Anyvia 智慧屏」区分，例如「Anyvia 智慧屏 Linux」
- 局域网 HTTP 仅 RFC1918；不接 FCM / 桌面推送
- 主人批准范围与 Android 智慧屏相同；语音另按 `docs/contracts/voice-assistant.md` 协商，不把 reply/执行扩成默认 grant
- token 只存在 Linux 本机（权限收紧的本地文件），不从 Android 导出，不进仓库

### 6.2 启动

1. 用户从双系统菜单进 Ubuntu（现有设备侧机制，本仓软件不改 U-Boot / BCB）。
2. systemd 拉起最小显示栈 + 唯一的 Anyvia 全屏进程。
3. 未配对：全屏显示 6 位配对码，等主人在电脑上批准。
4. 已配对：进待机页；空闲回待机；左右滑到用量 / 事项 / 设置；语音从现有 Android 入口语义过来。
5. 失败（无显示、无触摸、无网）：串口仍可用；屏幕给可诊断的静态原因，不掉进 shell 桌面。

### 6.3 界面与语音

对齐 Android，而不是对齐主人 Web：

- 待机：`DisplayLock.kt` / `DisplayAmbient` 的扫视信息，不是一张壁纸
- 用量 / 事项 / 设置：分页、打开≠已读、无批准/回发
- 语音：设备采集，网关 STT + 助手；阶段、确认、取消按 `docs/profiles/voice-assistant-onboarding.md`

### 6.4 仓库落点（若实施，尚未开始）

预期在 `surfaces/` 下新增 Linux 智慧屏目录，复用 `docs/contracts/1.2.0` 与设备入口，不新写一套同步语义。Android `display` flavor、companion、Web 主人面都不作为这次的改动目标。库存上 Linux 面是第二台 ambient 设备，不要并回 `android-tbd`。

### 6.5 明确不做

- 不装 LXDE / GNOME / 普通桌面「以后再全屏」
- 不把 Android APK 当 Linux 方案（Waydroid 等）
- 不改双启动、休眠、旋转的设备侧已有处理
- 不把 Linux 做成主人管理面或批准终端
- 不把手册 12.13 的 LXDE 写成当前实况
- 不在本方案里承诺七天日用已经通过

## 7. 主要风险（希望审阅重点打）

1. **显示栈**：无 GUI 的 22.04 根树上，X11+fbdev 与 DRM/KMS 哪条在 4.19 / 倒装面板 / 无 VT 上更短。
2. **触摸**：`gslX6801` 在 X 或 libinput 下的坐标与 Android 是否一致。
3. **网络**：Linux 侧 Wi-Fi / 有线是否已能稳定访问现网关；无网则配对和四页都空。
4. **语音**：ALSA/麦克风、回声、与待机页媒体是否互斥；浏览器方案在这点上更弱。
5. **资源**：4GB、A55×4，独立客户端 vs 浏览器的 RAM/启动时间。
6. **两台弱屏**：Android 与 Linux 各一 grant；主人要维护两份对象授权。这是已选身份模型的成本，不是实现 bug。
7. **范围**：四页+语音+最小显示栈，是一块屏的完整面，不是「先贴一张网页」。

## 8. 建议审阅时先读的文件

- 本文
- `docs/profiles/r6-surfaces.md`
- `docs/profiles/voice-assistant-onboarding.md`
- `docs/contracts/voice-assistant.md`
- `docs/contracts/1.2.0/README.md`
- `surfaces/mobile/android/core/src/main/java/org/octoooo/r6/SurfaceIdentity.kt`
- `surfaces/mobile/android/app/src/main/java/org/octoooo/r6/DisplayApp.kt`
- `surfaces/mobile/android/app/src/main/java/org/octoooo/r6/DisplayLock.kt`
- `surfaces/mobile/android/app/src/main/java/org/octoooo/r6/DisplayVoice.kt`
- `docs/02-inventory.md` 中 `gm800-smart-display`
- `docs/08-runbook.md` 智慧屏条目

## 9. 请外部审阅回答的问题

1. 方案 1 是否仍是最合理的第一刀？若否，应改去 2、3 还是另一条未列出的路？
2. 「最小显示栈 + 单一全屏进程」在这台 RK3566 / 内核 4.19 上，具体应该选哪条图形路径？
3. Linux 客户端的技术选型（例如 GTK、SDL、Flutter、Qt）哪个更贴本仓现有合同和这块屏？
4. 四页+语音是否应拆成「先出图配对 + 四页，语音第二刀」，还是必须一次齐？
5. 身份继续用 `display-` 前缀，还是应改成 `linux-` / `gm800-` 以免和 Android 智慧屏在运维上搅在一起？
6. 还有哪些本方案漏掉的红线、验收或恢复问题？
