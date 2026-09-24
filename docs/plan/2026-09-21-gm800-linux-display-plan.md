# GM800 Linux 智慧屏 · 最终方案

> 地位：2026-09-21 已定稿。吸收两份外部审阅后的施工规格。  
> **未宣称 Linux 真机通过。** 安卓智慧屏仍是唯一已装上的 GM800 面。  
> 旧草案 [proposal](2026-09-21-gm800-linux-display-proposal.md) 只作讨论记录，以本文为准。

审阅基线：分支 `feat/optional-management-console`，提交 `19dc6be7a1c153c38d9b424ef14dd5b3e7b89d28`。

## 1. 产品决定（不再改）

| 项 | 决定 |
|---|---|
| 形态 | Linux 开机只进 Anyvia，不装普通桌面 |
| 范围 | 待机 / 用量 / 事项 / 设置 + 屏上语音。弱端：不能批准、不能回发 |
| 身份 | Linux 单独配对，新 `display-<UUID>`；Android 不动 |
| 标签 | `Anyvia 智慧屏 Linux` |
| 库存 | 新增 `gm800-smart-display-linux`；Android 保持 `gm800-smart-display` |
| 主线 | 独立 Linux 弱屏客户端，不走主人 Web，不走 Tab5 LVGL 外观 |

「没有桌面」不是「不能出图」。显示栈只服务这一个全屏进程。

## 2. 证据边界

| 已有证据 | 尚未核对 |
|---|---|
| 2026-09-21 已启动到 Ubuntu：见 §9 | 九点触摸正式图 |
| Android 智慧屏四页 + 语音源码与 LAN 日用 | ALSA 真人非静音 PCM |
| 手册不能代替本次实机门 | 四页完整语义（刀 2）、语音闭环（刀 3） |

历史手册不能代替本次 Linux 启动后的能力门。**能力门未整体通过。**

## 3. 架构

```text
现有双系统启动（不改 U-Boot / BCB）
        │
        ▼
systemd 专用服务 + 普通用户
        │
        ▼
anyvia-display（一个进程、一个全屏窗口）
        ├─ QML：待机 / 用量 / 事项 / 设置 / 语音覆盖层
        ├─ Session：配对、认证、暂停、重连、身份世代
        ├─ Sync：1.1.0 握手 + /v2/sync 快照/增量、staging、失效
        ├─ Assistant：轮次、阶段、确认、取消、迟到隔离
        ├─ Audio：ALSA 直采、有界缓冲、媒体互斥
        └─ Platform：LinuxFB、触摸映射、安全画面
                         │
                         ▼
                 既有 Anyvia 网关
```

网关负责授权、对象投影、STT、意图、事项读态。Linux 不实现 Agent 调度，不拼业务查询，不保存 owner 凭据，不跑 Node 网关，不加 QtWebEngine，不跑 Android APK。

### 3.1 显示栈（已收敛）

默认：**Qt Quick 软件渲染 + Qt LinuxFB 直连 framebuffer + 单一触摸链路**。

```text
第一起点：QT_QPA_PLATFORM=linuxfb:nographicsmodeswitch
         QT_QUICK_BACKEND=software
         QT_QPA_FB_HIDECURSOR=1
         QT_QPA_PRESERVE_CONSOLE_STATE=1
         QT_QPA_EGLFS_NO_LIBINPUT=1   # 固定 evdev，避免与 libinput 双读
                │
     同一实机门禁查 DRM/KMS dumb-buffer
        通过 → 可切 QT_QPA_FB_DRM=1，业务客户端不重写
        不通过 → 保持 fbdev，不改内核 / 双启动
```

- 不把 X11-fbdev 当默认起点。只有 VT 已证明可用且 X11 确实更短时才作后备。
- 不把 DRM/KMS、Mali GL、Wayland、Chromium 当前置。
- 不写未经支持的 `linuxfb:rotation=180`，也不把 EGLFS 旋转项当成 LinuxFB 通用开关。
- stride 读 `finfo.line_length`，不硬编码宽×4。
- 画面方向：统一根容器变换。fb 800×1280 竖、桌面 1280×800 横；内核 `fb0/rotate` 仍为 0。无变换偏 90°，`cw90` 目视偏 180°，因此用 **`cw270`**。不改 sysfs / 双启动。四页、语音、错误页、软键盘同一套。LinuxFB 指针跟桌面轴，不跟 fb 扫描，用 `logical_from_pointer` 缩放，不要再转一次。
- 触摸：原始坐标先映射到 framebuffer，再命中测试。不与页面旋转无条件叠一次 180°。设备用稳定识别，不长期硬编码 `eventN`。evdev 与 libinput **只选一条**。
- 系统已有旋转处理先测清是否已作用于 Linux 输出，再决定应用是否补偿。软件不改设备侧休眠/旋转/双启动。

Qt 否决不等于独立客户端否决。可先换同一体系的 Widgets/QPainter，再考虑 LVGL。整案阻塞只在：显示/触摸/麦必须改底层且不在授权内。

工具链：先对 Ubuntu 22.04 根树验证发行版 Qt 或 sysroot 自编译。不直接丢 Qt 6.8 官方 Ubuntu 24.04/glibc 2.39 ARM 预编译包。小版本在能力门后冻结。

界面禁用依赖 ShaderEffect、粒子、持续全屏复杂模糊的组件。4GB 不是做成 MCU 风的理由；要测的是软件合成、缓存、录音并行，不是 1280×800 帧缓冲本身。

### 3.2 音频

独占采集设备，明确 `hw` / `plughw`（或等价已审配置）。不把 ALSA `default`/`dmix`/`dsnoop` 当安全默认——共享插件走 SysV IPC。

- 用户主动开麦才打开设备；先停本机音乐。
- 16-bit PCM，目标 16 kHz 单声道；设备不支持则采集后真实转换，不只改上传头。
- 缺块、设备消失、缓冲溢出：本轮失败并取消，不把残缺音频当完整录音。
- 开麦瞬态从**真正发送的 PCM** 丢掉，长度按 Linux 实测，不抄 Android `SETTLE_MS`（那只延后音量动画）。
- 不预设 AEC、远场、唤醒词、TTS、全双工。契约里的 `speech` 是可选口语文本，不是下行音频流。
- 不在设备上跑本地大模型或直连云 STT。

### 3.3 身份与授权

| 层级 | Android | Linux |
|---|---|---|
| 运行身份 | 现有 `display-*` | 新生成独立 `display-<UUID>` |
| 标签 | Anyvia 智慧屏 | Anyvia 智慧屏 Linux |
| 库存 | `gm800-smart-display` | `gm800-smart-display-linux` |
| profile 请求 | ambient / mixed / fixed / full / weak | 相同 |
| 日用 scope | `activity:view` `activity:read` `quota:view` | 相同，**不含** `reply:create` |

客户端请求的 profile 不是最终获准 profile。重启、断网、应用升级不得换 device id。不读 Android 凭据，不把 Android 设成父设备。

两份 grant 的代价可接受：隔离重装/撤销。降低运维成本靠「复制所选授权模板」（先展示差异，主人确认），不复制凭据，不自动永久同步。query-grant 是四字段完整替换，漏 key 会让原可见数据消失。

主人批准：

```text
octo pair approve <code> --target web-surface --preset weak-display
```

等价显式 scopes：`activity:view,activity:read,quota:view`。  
**禁止**点主人 Web 通用批准（`web/app.js` 默认带 `reply:create`）。  
**禁止**用 CLI 默认 scopes（同样带 `reply:create`）。  
Linux 认证后若发现 `reply:create` 或其他写权限，提示主人修正，不进入日用。网关仍是真正的禁止点。

### 3.4 协议

```text
WS 握手：1.1.0
同步：/v2/sync/snapshot 与 /v2/sync/delta
语音：现有 assistant / audio 消息
```

不把握手改成 1.2.0。不退回只靠 `quota:view` 的旧 `/v1/quota` 当精确对象授权。

语音只走**助手模式**：`audio.begin` 同时带 `conversation_id` 与 `turn_id`；不带 `submit:true`、`activity_id`、`request_id`。  
`permissions.voice_input`（按 `reply:create` 算）**不是**助手语音总开关。助手查询看 `activity:view` 或 `quota:view`。  
接入文档旧句「语音需要 reply:create」已作废，以契约与 `gateway.ts` 为准。

确认闭集：只处理 `activity.mark_read` / `activity.dismiss`。未知确认动作拒绝。默认停在取消；口头「确认」不执行。详情页「关闭」只关 UI，不是 dismiss。

语音状态机（发送前先建立接收）：

```text
待命 → 采集 → 上传 → audio.accepted → audio.result recognized → 处理中
                                              ├→ 已完成
                                              ├→ 事项读态确认 → action_result
                                              └→ 失败 / 取消 / 超时（45s）
```

本地发完 `audio.end` ≠ 网关已收到。识别后网关会继续 `assistant.reply`，客户端不得再自动补发同一 `assistant.turn`。  
取消：先让本轮失效并停录音/等待，再尽力发 `audio.cancel` / `assistant.cancel`。迟到结果按连接世代 + conversation/turn/audio/confirmation id 丢弃。已提交的读态不能靠退出页面撤销。

当前设备 TLS/中继 WS **不放行** `audio.*` / `assistant.*`，HTTP 白名单也没有 `GET /v1/assistant/status`。第一版在**与 Android 智慧屏相同的局域网设备入口**验语音。不关 TLS 校验，不把 owner 入口公开，不默默放宽中继白名单来「修好麦克风」。

### 3.5 恢复

| 情况 | 凭据 | 行为 |
|---|---|---|
| 断网、超时、临时失败 | 保留 | 停语音；清需在线保证的业务投影；退避重连；保留时钟/设置/连接态 |
| 429 | 保留 | 等待重试；不自动重放事项确认。**不**因限流清凭据重配 |
| 423 暂停 | 保留 | 清业务内容，显示暂停，低频探恢复 |
| `authorization_changed` | 保留仍有效凭据 | 清缓存/游标/详情/语音，重新认证同步 |
| 409 `resync_required` | 保留 | 丢同步进度，重取完整快照 |
| 403 缺 scope/对象 | 不等于凭据失效 | 收缩对应能力，重新核对 |
| 明确认证失败或撤销 | 清除失效凭据 | 重新配对 |

全量快照在 staging 收齐后再提交游标。旧连接/旧请求不能覆盖新状态。

数据口径跟契约/Web，不跟 Android 事项页对原始 `status` 的部分用法：`availability=healthy` 才计入进行中/等待处理；过期显示「无法确认」。未知≠零，百分比不相加，>100% 不改写成 100%，滚动 token 窗不是订阅额度。未授权、来源从未上报、确实没有进行中任务，三句分开。

地址：Linux 重做明确的 scheme / 主机 / 根路径 / 重定向策略。日用只允许 `http` + RFC1918，或 `https`。**不要**照抄 Android `DeviceEndpoint`（它还放行 loopback、link-local、`localhost`，且非 HTTPS 未强制 scheme=http）。

分级恢复：

- 能出图：应用内状态页（无网、无麦、暂停、授权失效）。
- 应用崩但 fb 仍可写：先覆盖安全画面再拉起，不把最后一帧业务内容留在屏上。
- 显示通道自己坏了：串口/服务日志，不承诺屏上还能诊断。

凭据目录 0700、文件 0600、原子保存。这不是抗 root 的保险箱。日志不写 token、录音、转写、回复正文。事项/转写/回复按纯文本或受限结构渲染，不自动打开链接或命令。

无物理键盘时仍能输入网关地址。没连上网关之前，不伪造六位配对码。

## 4. 四页对照（核心必须齐，附加要标明）

已配对开机进**待机页**（owner 已定；不必抄 Android 当前初始落在用量页）。

| 页 | 核心交付 | Android 附加（须标「本次对齐」或「后续」） |
|---|---|---|
| 待机 | 时间、日期、用量摘要、任务摘要、未读提示、精简/详情、照片、天气、音乐 | 唤醒提示音（偏好已存，蜂鸣未接） |
| 用量 | 多来源/账号/窗口；百分比与 `token_count`；未知、过期、>100% | 全部皮肤 |
| 事项 | 未读/历史与来源任务分开；筛选；父子折叠；16 条分页；详情；显式已读 | — |
| 设置 | 网关地址、请求/恢复/清除配对、刷新、待机偏好 | 媒体设置、全部皮肤 |

打开≠已读。无批准/回发。语音未完成时不得宣称完整交付。

## 5. 实施刀

最终范围不缩水。工程拆刀。**第一刀就证明 Linux 能采到非静音真人 PCM**，不把四页做完再开麦。

| 刀 | 范围 | 出口 |
|---|---|---|
| **0 能力门** | 真启动 Linux：fb 色块与中文、倒装、触摸九点、ALSA 直采 PCM、网关可达、普通用户打开节点 | 不改双启动也能做完整面；否则停并写明缺什么 |
| **1 最小真实闭环** | 全屏进程、待机/设置骨架、独立配对、凭据、至少一种真实授权投影、恢复表 | 不是 mock；与 Android 身份独立 |
| **2 四页完整** | 上表核心交付 | 授权数据可到；语义正确 |
| **3 完整语音** | 协商、采集、上传、识别、回复、读态确认、取消、超时、迟到隔离、媒体互斥 | 真人语音经**实际入口**形成正确回复 |
| **4 设备化** | 开机、崩溃拉起、升级回退、长期运行、隐私清理 | 软件/实机/真人/七天分开记，不互相替代 |

否决：显示/触摸/麦必须改底层；Qt 软件渲染裁剪后仍不可用（可换工具包，保持方案 1）；无法可靠开机、恢复、隔离凭据。

## 6. 仓库落点

```text
surfaces/linux/display/
  CMakeLists.txt
  README.md
  src/identity/ session/ sync/ assistant/ platform/ app/
  qml/
  tests/
  packaging/          # systemd、安装、回退；不是现成桌面包
```

合同只在 `docs/contracts/`。根目录 Vitest **不**算 Linux 验收。`surfaces/scripts/verify-surfaces.sh` 增加 `linux`：本机构建并跑 core 单测。Qt 全屏与真机另记。

## 7. 明确不做

不装普通桌面再藏起来；不把主人 Web 打成弱屏；不移植 Android 运行时；不改 Android APK/绑定；不改双启动/U-Boot/BCB/休眠策略；不引入本地 STT/LLM/唤醒词/TTS 作为必要依赖；不让 Linux 获得批准、回发、来源控制或主人管理；不把 mock、交叉编译、参考客户端或 Android 日用写成 Linux 真机通过。

## 8. 本轮已在仓库落地的第一刀

开发机已落地的部分，加上 §9 的实机探测：

1. 本文与库存 / runbook / 多端面 / 设备清单口径。
2. `voice-assistant-onboarding.md` 去掉「语音必须 reply:create」。
3. CLI `--preset weak-display`（与 `--scopes` 互斥）；默认批准仍带回发，不能拿来批 Linux。
4. `surfaces/linux/display` 无 Qt 依赖核心 + `compile-tests.sh`；`verify-surfaces.sh --platform linux` 跑本机 C++ 单测。
5. 2026-09-21 已在运行中的 Ubuntu 上做完能力门探测，并走通独立配对 + 真实 snapshot（§9）。未宣称整案通过。未 commit。

## 9. 2026-09-21 Ubuntu 实机门（未通过）

串口 `root@gm800-ubuntu`，内核 `4.19.219 #288`，Ubuntu 22.04.5 **arm64**，主机名 `gm800-ubuntu`。未改 U-Boot / BCB / 休眠 / 旋转，未装桌面。

| 项 | 实测 | 结论 |
|---|---|---|
| 内核限制 | 无 `CONFIG_VT`、无 `CONFIG_SYSVIPC`；`CONFIG_MODULES=y` 但根树没有 `/lib/modules` | 继续避开 ALSA `default`/`dmix`；不能 `modprobe` |
| fb | `/dev/fb0` 800×1280@32、stride 3200、sysfs `rotate=0`，`root:video` 0660 | 与方案 LinuxFB 起点一致 |
| DRM | `card0-DSI-1` connected+enabled，mode 800×1280；另有 `card1` / render 节点 | **DRM dumb-buffer 可用**，仍先走 fbdev；通过后再试 `QT_QPA_FB_DRM=1` |
| 出图 | LinuxFB 成立。无变换偏 90°，`cw90` 偏 180°。已用 **`cw270`** 跑四页壳（待机/用量/事项/设置） | owner 确认可从左往右读、时钟正立 |
| 触摸 | `gslX6801` → `event2`；Qt 指针跟桌面轴，`logical_from_pointer` 缩放 | owner 确认底栏四点可点；九点正式图未做 |
| 音频 | `anyvia` 用 `hw:0,0` 采到 2s / 16 kHz / S16_LE / **4ch**（不能原生单声道）。ch0/ch1 RMS≈33，ch2/ch3≈1 | 采集路径通；**还不是真人非静音 PCM**；上传前要真实下混 |
| 网络 | `eth0` `192.168.31.13/24`，默认路由 `192.168.31.1`。对 `192.168.31.132:8788` HTTP/1.1 200，约 18KB HTML | **网关可达** |
| Wi-Fi | SDIO `C8A1:0082` / `C8A1:0182`（AIC8800D80）已上电未绑定。固件 bin 在 `/lib/firmware/aic8800`。内核 `CONFIG_AIC8800_WLAN_SUPPORT=m`、`CONFIG_RK960=m`，`CONFIG_AIC_FW_PATH="/vendor/etc/firmware"`。无 `/lib/modules`、全盘无 `.ko`、无内核头。`super` 是动态分区（`gDla`），不是可直接挂载的文件系统 | 当前 Ubuntu **不能用 WiFi**。缺与 `4.19.219 #288` 完全一致的模块，不能在设备上现编 |
| USB | gadget 仅 `acm.usb0`；内核有 `CONFIG_USB_CONFIGFS_RNDIS` | macOS 不走 RNDIS，不当作联网手段 |
| 用户 | 已建 `anyvia`（video/audio/input）；udev `60-anyvia-display.rules` 后 `fb`/`pcm`/`event2` 可读 | 权限门这一项过 |
| apt | 无 `ca-certificates` 时 HTTPS 失败。HTTP `ubuntu-ports` 已装证书、alsa-utils、evtest、iproute2、wqy、g++/cmake、Qt 5.15（含 `libqlinuxfb.so`）。源已改回 HTTPS | 不要装桌面 |

设备上已做、可逆：`anyvia` 用户、udev、`sources.list` → 清华 `ubuntu-ports` HTTPS，以及 `/tmp/fb_probe`。

2026-09-21 晚：独立身份 `display-22e32f64-d466-4e67-a68d-e44af9e529b0` 已对 `192.168.31.132:8788` 走完 `pair.request` → 六位码 → `octo pair approve … --preset weak-display` → 凭据 `/var/lib/anyvia-display/credentials.json` 0600。`/v2/sync/snapshot` 真投影：第一页 50 条均为事项，未读 1，快照 `total` 370。用量窗口不在第一页，四页完整语义仍属刀 2。

2026-09-21 夜：四页已翻完整 snapshot（368 项：事项 226 / 来源 132 / 用量 10）。屏上「语音」走 `hw:0,0` 4ch 下混、丢掉 250ms 开麦瞬态后再上传助手 `audio.*`。systemd 已 enable。owner 已确认真人说话后识别和回复成功。

2026-09-21 夜续：语音过程动画按 Android Night：三圈声波（录音随 `VoiceMeter` 涨、等待 2400ms 旋转弧）、15 秒红进度、阶段标签、红/青胶囊按钮。

2026-09-21 夜再续：四页按 GM800 Android Night 重排。待机是锁屏（大时钟、7 天用量条、任务卡、未读胶囊），点空白进用量；用量/事项/设置用 ANYVIA chrome、页标题 + 麦标、底栏三点导航。事项顶栏改成未读 / 待确认 / 运行中，底栏刷新 · 下一页 · 任务 · 历史 · 未读。设置是连接卡 + 关于 + 皮肤（Night 当前）+ 待机超时。语音顶栏改为「语音 / 阶段 / 取消」。已装 `/usr/local/bin/anyvia-display`（418888 字节，2026-09-21 13:38 UTC）。照片/天气/音乐仍未接到本机目录。未宣称整案通过。

2026-09-21 夜对齐：仓库已补侧滑（待机/用量/事项/设置，语音层与事项详情不滑）、三套皮肤（夜海星轨 / 晨雾纸感 / 点阵独白，色值与 Android 相同并写入 `prefs.json`）、锁屏照片 20s 轮播、Open-Meteo 天气（31.23, 121.47）、`octoooo/music/<专辑>` 背景音乐（设置卡 + 锁屏播放/下一首，录音时暂停）、音量键调背景音乐、电源键只做应用内熄屏（不改内核/logind 休眠）。本机 `compile-tests.sh` 已过（含皮肤/偏好/媒体扫描）。

2026-09-22 11:24 CST：owner 重启后 `eth0` 仍为 `192.168.31.13`，串口恢复。已装 `tzdata`，`timedatectl` 为 **Asia/Shanghai (CST, +0800)**，`date` 为 `Tue Sep 22 11:24:41 CST 2026`（UTC 03:24）。应用缺 zoneinfo 时回落到 UTC+8。已装 `ffmpeg`（mp3）。按键探测：`adc-keys`（event3）有 `KEY_VOLUMEUP/DOWN`，`gpio-keys-polled`（event0）有 `KEY_POWER`；不 grab，不改休眠。已部署 `/usr/local/bin/anyvia-display`（556816 字节，2026-09-22 11:24 CST），systemd `active` pid 1815。种子媒体在 `/var/lib/anyvia-display/octoooo/{photos,music}`。未改双启动/休眠/旋转。未宣称整案通过。

2026-09-22 11:48 CST：owner 确认侧滑、三套皮肤、照片、天气、音乐可用。音量键没有改变播放音量。电源键按下后画面变黑但背光仍亮，再按不能点亮；同时 `192.168.31.13` ping 丢失、串口无回显。判断是 `KEY_POWER` 走进了这块板不完整的系统休眠，不是应用内熄屏。

2026-09-22 13:18 CST：硬断电后已装。`/usr/local/bin/anyvia-display` 566160 字节。启动时独占 `adc-keys` 与 `gpio-keys-polled`。音量经 ffmpeg 分贝作用到播放，屏上显示「音量 N」。背光 sysfs 不允许 chmod，改由 root 守护进程 `anyvia-panel-daemon` 读 `/run/anyvia-panel` 写 `backlight`/`backlight1`/`backlight2`。实测写入 `0` 后 brightness=0，写入 `1` 后恢复 255。systemd：`anyvia-panel` 与 `anyvia-display` 均为 active。未改双启动/U-Boot。未宣称整案通过。

2026-09-22 13:32 CST：owner 确认电源键可用；音量数字变但声音不变。原因是 `sh -c 'ffmpeg | aplay'` 被杀掉后 `aplay` 还占着声卡。已改为单个 ffmpeg 直写 `plughw:0,0`，音量用 `volume=NdB`。橙色电话键是 `gpio-keys` 的 `KEY_F11`，按下开始录音，再按发送。天气请求能通，但解析先撞上 `current_units` 里的 `weather_code` 字符串；改由 python 读 `current`。页头加上 Anyvia 标志和字距，用量行账号与名称同一行，来源图标用 Android 矢量。二进制 584600 字节，`anyvia-display` active。

2026-09-22 21:59 CST：播放键点了不响，是因为 softvol 用 `ALSA_CONFIG_PATH` 换成一份不完整的配置，ffmpeg 马上退出；`want_play` 仍为真，下一次点击被当成暂停。现改为 `$HOME/.asoundrc` 的 `pcm.anyvia`，进程没在跑时点击一定开播，1.5 秒内退出则改走 `plughw:0,0`。以 `anyvia` 实测 `ffmpeg -t 1 -f alsa anyvia` 与 `plughw:0,0` 退出码都是 0。待机底栏不再画未读。出现未关闭的父级 `needs_attention` 时直接打开该任务，按钮是「语音输入」和「关闭」。二进制 614224 字节，`anyvia-display` active，网关已认证。弱屏仍不能把选择写回 Codex/Claude。未宣称整案通过。

2026-09-22 22:09 CST：新的待处理任务会先响提示音，再打开任务。设置「锁屏 / 待处理音效」可在清铃、水滴、轻敲、关之间切换，点按即试听。音效在程序里合成，不另放文件。背景音乐正在播时先停一下，响完再接上。`compile-tests.sh` 全部通过。二进制 634640 字节，`anyvia-display` active。未宣称整案通过。

2026-09-22 23:08 CST：待机日期改成与时间同色，时分按字宽贴紧并与天气左对齐。任务卡从日期顶排到播放条上方 24px，能放下的行都显示。播放条高度 72px，均衡器改成五根短柱，右下角简/详改成图层图标。二进制 666856 字节，`anyvia-display` active。未宣称整案通过。

2026-09-22 23:16 CST：播放条五根柱子改为跟随当前音频的 90/220/540/1400/3200 Hz 能量，低音回落慢、高音回落快，宽度加到约 64px。同一 ffmpeg 把声卡输出旁路成 8 kHz PCM，分析失败时退回原来的纯播放。重启后 `ffmpeg` 命令含 `pipe:1` 且进程仍在。二进制 676688 字节，`anyvia-display` active。未宣称整案通过。

## 10. 2026-09-22 WiFi 与自动重连修复、Linux 缺口

### 本次实际修复

前述 09-21 WiFi 缺模块结论已被新证据更新：Android `super` 内的 `vendor` 有匹配的 `aic8800_bsp.ko` / `aic8800_fdrv.ko`。按校验后的动态分区元数据只读挂载提取，正常加载通过内核 ABI 检查；结合 SDIO 控制器重新绑定及 WiFi 电源初始化后出现 wlan0。设备已安装驱动启动服务、wpa_supplicant 与 SSH，WiFi 配置只在设备上，以 0600 保护，不进入仓库。

拔网线卡住的直接证据：应用仍持有 `192.168.31.13 → 192.168.31.132:8788` 的旧 TCP 连接，Send-Q 64658 bytes；同期 wlan0 `192.168.31.240` 的公网和网关 HTTP 请求正常。

`GatewaySession` 已补齐：

- 有效本地地址检查（1 秒周期），WebSocket ping/pong（5 秒间隔、10 秒等待），连接和认证超时（10 秒）。
- 单一重连定时器，1/2/4/8/10 秒退避；成功认证重置；配对等待不套用认证超时，清除配对后停止重试。
- 网络失败立即撤销本地已连接/授权可用状态，清空投影并取消旧 HTTP 请求；按连接代次隔离旧响应，HTTP 请求最长 15 秒。
- 断线时中断的语音/确认显示“结果未确认”，不自动重放；重连认证后重新同步。
- 销毁会话前断开 socket 回调并取消请求，避免成员销毁期间回调访问失效状态。

已有连接仍正常时，插入另一张网卡不会主动打断正在进行的对话；连接所在网卡失效后按系统路由重建。没有强制“插网线就切走仍健康的 WiFi”。

### 验证与交付边界

| 项目 | 结果与证据 |
|---|---|
| 构建 | GM800 Ubuntu Qt 5.15.3 原生 qmake/make 成功 |
| core 检查 | `compile-tests.sh` 成功 |
| Qt 故障测试 | 6 个用例通过（Qt 总计 8 passed 含 init/cleanup）：首次连接拒绝后恢复、连续断线 4 轮、静默黑洞及语音不重放、认证超时、清除配对停止重试、等待配对不误超时 |
| 测试过程失败 | 首轮测试端点用 loopback 被产品策略拒绝；改用私网端点。随后发现销毁会话时断线回调导致堆损坏，补析构清理后全套通过。此前失败未计作通过 |
| 真实 WiFi 链路 | 串口执行 wlan0 down/up 连续 3 轮，每轮恢复网络后约 3–4 秒重新认证；PID 951 不变，HTTP 200，无应用重启 |
| 无网启动应用 | wlan0 down 时启动应用，恢复网络后约 3 秒认证；PID 1200 不变 |
| 整机启动 | 普通 reboot 进入 Android，首个等待脚本超时。经 ADB `reboot recovery` 返回 Ubuntu 后新版自动启动；首次连接失败，1 秒后重试认证成功，网关 HTTP 200；不能把首次 reboot 超时计为通过 |
| 启动身份 | 新 boot ID `0c709f83-1584-4aa8-8f5f-8ce71e5221f6`；NRestarts=0；WiFi 地址 192.168.31.240 |
| UI | framebuffer 实际截图可见用量、任务、背景和控制区；未代替真人语音交互验收 |
| 真实有线插拔 | **未验**。本轮 eth0 carrier 始终为 0，已请求接回网线。WiFi 接口 down/up 与本地代理故障测试不算真实有线插拔 |
| 未覆盖 | 断电冷启动、长时间运行、真实语音中途拔线、AP 重启/DHCP 地址变化、物理电源/音量/USB 热插拔 |

已部署 `/usr/local/bin/anyvia-display`，SHA256 `98ab51636a745615538917295d495ea61ef18d28e916bb499f5b7e8e5d7455d7`。旧程序留在设备 `/root/gm800-reconnect-20260922/anyvia-display.before`，源包、构建和 Qt 报告在同目录；本机证据 `/Users/wangyixiao/Downloads/gm800-reconnect-20260922/`。构建使用当前工作树，保留并包含本轮开始前已有的 main.cpp/MusicPlayer.cpp 改动，本轮未改这两个文件。未 commit。

测试临时 `menu.cfg` 的 TOUCH=0 已删除，恢复本轮开始时无 menu.cfg 的状态。未刷 boot/recovery/Android 镜像。此次普通 reboot 进入 Android 说明双启动仍依赖实际启动选择/BCB 状态，不保证“重启就进 Ubuntu”。

需要回滚应用时通过 SSH/串口执行：

```sh
install -m 755 /root/gm800-reconnect-20260922/anyvia-display.before /usr/local/bin/anyvia-display.rollback
mv /usr/local/bin/anyvia-display.rollback /usr/local/bin/anyvia-display
systemctl restart anyvia-display
```

### Linux 环境后续补齐建议（本轮仅检查，未顺带实施）

| 优先级 | 已观察事实 / 未知 | 建议与完成标准 |
|---|---|---|
| P1 校时 | `NTP=no`、`NTPSynchronized=no`，timesyncd unit 不存在；时区已为 Asia/Shanghai | 配置一个校时服务，验证重启和断网恢复后的同步。时区正确不等于时钟已同步 |
| P1 权限 | root 串口 autologin drop-in 权限 0666；SSH root 仅密钥，但全局 PasswordAuthentication=yes | 先消除 root 服务配置的非 root 写权限，再明确保留哪些实验性入口。保留用户需要的串口救援，避免盲目封锁 |
| P1 挂死恢复 | display 只有 Restart=on-failure；WatchdogUSec=0，RuntimeWatchdogUSec=0；有 /dev/watchdog0 | 为事件循环无响应建立有界检测与恢复；先验证能抓到活进程卡死，再决定是否启用硬件 watchdog，避免重启风暴 |
| P1 双系统开机 | 普通 reboot 本次进入 Android；选择 recovery 后 Ubuntu 正常 | 明确默认系统、一次性启动、断电后行为和恢复入口，单列 boot/电源验收，不把应用重连等同于整机启动可靠 |
| P2 日志与图标 | 前一次启动累计 1943 条 `qt.svg: Invalid path data; path truncated`；新启动仍持续刷；另有 tty permission warning | 修正 SVG 路径并缓存有效图标，核对 linuxfb 的 tty 需求；保留有用的断线原因/恢复耗时，验证日志轮转与容量限制 |
| P2 声音/按键 | 代码使用指定 ALSA hw/plughw 编号；已有用户报告的电源/音量历史问题；本轮没做物理交互 | 验证 P240/板载声卡选择、设备插拔后恢复、录音与播放抢占、来回熄屏与点亮；用设备身份选择音频而非依赖枚举次序 |
| P2 系统可复现与更新 | 驱动模块现仅两份；无匹配 headers/完整模块树；已有手工设备配置，apt 定时器启用不等于 vendor 内核已维护 | 将配置、固件/模块校验和、服务、恢复流程收敛成可重装清单；区分 Ubuntu 用户态更新与 4.19.219 vendor 内核维护，不直接更换内核破坏驱动 ABI |
| P2 网络体验 | 固定私网网关地址；两网卡原始 DHCP 配置同 metric；WiFi SSID 已保存，但无换网管理入口 | 明确有线/WiFi 路由优先级与切换预期、网关发现/地址变动策略、WiFi 选择与错误反馈；补真实拔插、AP 掉电和地址变更回归 |

当前正向事实：显示进程运行在 anyvia 用户；身份目录 0700、凭据 0600；系统无 failed units；约 3.6 GiB 可用内存、105 GiB 可用存储。没有证据要求立即加桌面环境、容器平台或 swap。以上是本轮有限检查，不是完整安全审计或所有 Linux 能力验收。

## 11. 2026-09-22 长按音量键调背光

已实施并部署：短按松开调音量；700ms 长按门槛，长按音量＋调亮、音量－调暗，继续按住每 180ms 调整 5%；限制 5%–100%，长按不改变音量。界面显示实际 sysfs 背光百分比。背光 daemon 增加受限百分比命令和持久保存；熄屏后点亮恢复保存值，daemon 启动读取保存值。FIFO 写入改为非阻塞。按键线程不再 detach，退出前 join，避免延迟按键回调生命周期越界。

验证：core 全套通过，新增 9 项长短按边界/重复按下/重复释放/输入丢失检查。板上原生编译成功。通过向实际 adc-keys 的 `/dev/input/event3` 注入按下/释放事件验证完整应用链：长按减后三个背光节点 255→217，音量保持45；长按加恢复255，音量仍45；短按减仅把音量45→40，背光保持255，再短按加恢复音量45。最低13/255（约5%）、最高255/255；40%时熄屏0后点亮恢复102；无效命令忽略；daemon 重启恢复60%（153/255）。实际 framebuffer 截图出现“亮度55%”。这些是实际设备事件注入和背光读回，未冒充用户亲手按键的主观亮度体验。

当前留在60%亮度。本轮未做整机断电重启；持久文件及背光服务重启恢复已验。备份在设备 `/root/gm800-brightness-20260922/`：`anyvia-display.before` 和 `panel.before`，恢复需同时回滚两者再重启两个服务。当前二进制 SHA256 `88b6d37d80d72a5b0de93b92b59594bdcaa331321c909c76ba634de0aa8e2515`。未 commit。

2026-09-22 音量/亮度视觉更新：用两个独立视觉浮层替代文字 toast。媒体音量为青绿色扬声器＋20段刻度，亮度为暖金太阳＋连续光条，顶部居中（距上沿48px）、112px高、末180ms淡出；数值作为辅助信息保留。Qt原生编译成功，已部署；通过短按/长按事件注入分别触发并检查真实 framebuffer 截图，无裁剪。按键与亮度逻辑未改。部署基于设备当前源树只补 HUD，未将工作区其他并行界面改动带入；当前工作区同样保留 HUD 修改，未 commit。截图在本机 `/Users/wangyixiao/Downloads/gm800-controls-20260922/`；旧程序在设备 `/root/gm800-hud-20260922/anyvia-display.before`。

按用户要求将两个浮层移到顶部靠近实体按键。重新 qmake 和原生编译后部署，分别注入短按/长按并检查真机 framebuffer，顶部位置无裁剪；截图为 `volume-top.png`、`brightness-top.png`。当前二进制 SHA256 `7df4cf7726c60ca5a0e3b2b502655287b002cc72e6b9924abfb92e54f43d8853`；底部版备份 `/root/gm800-hud-20260922/anyvia-display.bottom`。未 commit。

2026-09-22 控制浮层模式锁定：按键按下时捕获可见浮层模式；浮层期间短按/长按都调该项，长按可连续调节，跨过超时的同次手势不会切换。隐藏后新按键恢复短按音量、长按亮度。每次调节将超时刷新至 4000ms（原1600ms的2.5倍），亮度浮层立即建立状态，80ms后仅重绘实际背光值。

验证：core全套通过（新增8项模式/到期/双键隔离检查）；设备Qt原生编译与部署成功。真实event3事件注入6个场景全部通过：短按开音量、音量浮层期间长按重复、到期长按开亮度、亮度期间短按、亮度期间长按重复、到期短按回音量。读取prefs音量与sysfs背光验证另一项不变；约3秒截图仍显示，4秒后截图已消失。测试后音量10、背光77/255均恢复原值。证据 `/Users/wangyixiao/Downloads/gm800-hud-lock-20260922/`；旧二进制 `/root/gm800-hud-20260922/anyvia-display.before-mode-lock`。保留其他在途修改，未commit。

## 12. 2026-09-22 豆包 TTS 接入

用户授权使用开发环境既有 Key 接入豆包通用女声。从既有开发配置读取语音 Key，真实 API 验证有 TTS 权限；选用官方示例默认女声 Vivi（`zh_female_vv_uranus_bigtts`），模型资源 `seed-tts-2.0`。凭据放设备 `/etc/anyvia-tts.env`（root/0600），systemd drop-in `tts.conf` 加载，不进入源码或日志。官方接口参考：[字节官方样例](https://github.com/bytedance/agentkit-samples/blob/main/skills/byted-text-to-speech/scripts/text_to_speech.py)。

`SpeechOutput.h` 负责异步合成、轮次去重、20秒超时、取消及HITL提醒；`DoubaoResponse.h` 解析分块JSON，仅在完整成功终态输出24kHz WAV。`GatewaySession` 发出普通回复、确认问题、操作结果的播报信号，优先使用 `speech`；`MusicPlayer` 负责播放、录音打断、softvol音量与原音乐恢复。网络故障保留文字，不重放不确定音频。HITL播报健康且30分钟内的主任务状态转入待处理，忙于语音时不打断。确认业务语义不变。

实测：普通短句合成完整返回约0.56秒（单次测试，不是延迟承诺）。6项解析测试通过；回复、确认、取消及跨轮次关联专项测试通过；原6项重连测试通过；当前工作区core全套通过。首次集成发现普通回复触发点遗漏及ALSA缺基础定义，修正后真实板上播放器退出0。测试程序中立即取消的请求与重复回复不播放，真实女声完成播放。

真实整链：在已部署应用上注入实际通话键事件，扬声器播放测试问题，由板载麦克风采集，真实网关识别出“现在有哪些任务需要我处理？”，返回“没有等你处理的任务”（43个授权任务范围），随后实际显示程序日志出现合成音频95398字节、播放开始、播放退出0。截图 `tts-reply.png`。这是实际声学回环，不是用户真人发音/听感评测。HITL真实业务当时无待处理项，单独用原生组件任务fixture检查提醒及重复快照；不伪造业务任务。

部署前发现其他会话更新了设备按键模式锁定和4000ms控制条，重新以该版本为底合入TTS。当前二进制 SHA256 `6b729605d14f683038e2614fb3e916700f35eca18bf372da8eca8e02484fbf4d`。源码构建树 `/root/gm800-tts-20260922/source`；之前版本备份 `/root/gm800-tts-20260922/anyvia-display.before`。回滚二进制并移除本轮drop-in后重载/重启服务即可；凭据可保留为0600。未commit。

## 13. 2026-09-22 Astra 与角色制作最新用法调研

结论：上一轮“GPT主要辅助原画，绑定需要另做”的表述过于保守。当前可让Astra通过代码、MCP、编辑器API和界面操作参与拆层、绑定、动画及渲染复核。但“生成分层PSD”“可播放的自有模型”“标准Cubism moc3”是三种不同产物。下列为本次核对的官方资料、作者源码和作者实践；未在本机复现这些角色工具，不能称完成率或全行业最优。

| 环节 | 本次找到的较先进用法 | 本地/云端及实际边界 |
|---|---|---|
| 原画与差分 | Astra调度图像工具、保留参考图，多轮修眼睛/嘴型/遮挡补全；官方示例已支持 Astra + GPT Image 2.5 Sunburst，后者侧重精确编辑 | 模型调用在云端；PSD组装、图层检查和对照渲染可在本机。Astra本身输出文本，通过图像工具出图。[官方模型](https://developers.openai.com/api/docs/models/gpt-6-astra)、[图像工具](https://developers.openai.com/api/docs/guides/image-generation) |
| 自动拆层 | See-through（SIGGRAPH 2026）从单张动漫人物图生成带遮挡补全的语义图层与PSD，最多23层；Astra可组织运行与修补 | 作者提供HF/魔搭在线Demo；本地默认1280分辨率约12–16GB显存，NF4方案约8GB。官方配置为CUDA/ROCm，不能把Mac统一内存容量等同于已支持；GM800不承担这一步。[作者仓库](https://github.com/shitagaki-lab/see-through) |
| AI直接绑定 | StandRig 0.2.0：分层PSD → MCP编辑网格、变形器、关键形变与动作 → 参数驱动播放 | 本地Node和浏览器；模型输出为自有JSON/.srig，不支持生成/转换/播放cmo3或moc3。Connect是另一个Windows程序，不是GM800运行时。浏览器Canvas为默认，WebGL2混合渲染仍实验性。[源码](https://github.com/sayaka-aiart/StandRig)、[渲染边界](https://github.com/sayaka-aiart/StandRig/blob/main/docs/GPU_PLAYBACK.md) |
| 标准Live2D工程 | Cubism API Bridge让Astra通过HTTP/Python读取和编辑部分Cubism参数、部件、变形器、关键形变，GUI操作补足其余步骤 | 目标Editor 5.4 alpha2 / External API 1.1.0；非官方实验桥。不能编辑ArtMesh顶点/拓扑、Warp控制点，也不能直接启动导出或通用文件保存。StandRig连接器的能力又小于Bridge本体；不能声称已一键全自动导出。[作者能力清单](https://github.com/sayaka-aiart/cubism-api-bridge) |
| 程序化2D/3D角色 | 作者9月20日记录了Astra生成分层PSD/SVG、表情差分、Blender低模与Web交互角色；可用同一参数源生成素材和动画 | 作者案例不是本机复现。当前Mac已安装Blender（M5 Pro/48GB），适合先做制作与渲染迭代；GM800只加载成品。[作者实践与提示词](https://note.com/grmchn4ai/n/n9bf0c53207c4) |

补充候选：更一般的RGBA拆层有 [Qwen-Image-Layered](https://github.com/QwenLM/Qwen-Image-Layered)；See-through的PSD还可进入 [StretchyStudio](https://github.com/MangoLion/stretchystudio) 做浏览器自动绑定/形变（自有项目/Spine导出，不是标准moc3）。它们是可组合工具，不是证明Astra独立完成所有工序的证据。

针对GM800的建议：在Mac/云端制作，板上播放。先用一张确定的角色参考图，Astra+图像工具生成素材，See-through作动漫拆层候选；再用StandRig API制作“待机、倾听、思考、说话、提醒、失败”六种状态，逐姿态渲染检查。若必须标准Live2D格式，则选择Cubism工程路线，不通过StandRig假装转换。先验收一个嘴型和眨眼，再扩展表情和头部转动。当前Qt LinuxFB仍需验证原生OpenGL或嵌入浏览器路径；在此之前可把已验动作离线渲染成透明帧/图层在现有Qt播放，但那不是实时Live2D。

给Astra的有效工作方式：先读实际图层与参数ID，确定共同画布坐标和遮挡顺序；按一个动作一个增量修改；自动采样中立、极限、组合姿态，实际渲染后看图修正；产物保存后重新载入并播放；嘴型按实际音频播放进度驱动，确认问题采用中性表情。模型推理无需参与每一动画帧，也不需要为了虚拟形象在GM800上部署大模型。“本地路线”指工具和素材处理在本机，并非Astra权重离线部署。
