# Octoooo Tab5 固件

> **字库权属待办（2026-12-19）**：当前 `main/lv_font_octo_*.c` 保留历史由 macOS 系统字体 `STHeitiLight.ttf` 栅格化生成的字库以维持现有可编译性；正式对外分发固件二进制前，须改用 OFL 开源字体（如 Noto Sans SC）重新生成对应 C 字库并同步复核 [docs/asset-rights-inventory.json](../../docs/asset-rights-inventory.json)。

## 当前界面（2026-10-20）

网关服务已恢复，并刷入 `tab5-sync-status-20261020` 验证设备认证、分页快照、提醒及用量。真机发现 P4 硬件 AES 在显示／音频 DMA 内存碎片下导致 TLS 握手失败；默认改用软件 AES，证书校验保留。主动重连和六页读取未再出现 TLS 分配失败。最新制品与双设备验收见[网关恢复与圆屏记录](../../docs/implementation/2026-10-20-gateway-round-status-live.md)。

右上角电量／Wi-Fi 融合标识已刷入并完成真机检查，覆盖待机、布局编辑、业务页；外圈表示电量，中心表示信号强弱，区分低电、充电、断网及未知。每 5 秒后台读取 INA226 与真实 RSSI，15 秒过期；连接状态同时跟随实际网络事件，电量采用 2S 电池电压估算，不改充电控制。已修复 ESP-Hosted 的 RSSI 遗漏，断网与自动恢复通过；Wi-Fi 连通与网关业务状态分开。当前版本、14 张真机截图及验证边界见[真机验收记录](../../docs/implementation/2026-10-20-tab5-device-status-live.md)。全局要求见[电池设备状态标识规范](../../docs/brand/design-translation.md#电池设备状态标识统一规范2026-10-20)。

新增可切换的中文「控制台」风格，简约界面与原待机布局保留。入口为设置 → 显示与阅读 → 界面风格，配色独立。当前安装、截图与验收见 [中文控制台记录](../../docs/implementation/2026-10-20-console-style.md)。

Tab5 与 GM800 统一采用品牌 icon、石墨／象牙／鼠尾草配色、大字和文字导航。公共待机移除太阳、月亮及其开关；轻点后才浮出导航，再选择页面进入，约 10 秒后自动收起。Tab5 再次轻点待机空白、时间或日期可立即收起导航；编辑布局时不触发此切换。待机布局从设置进入。旧页面枚举、顺序、显隐、皮肤和字体配置保留，旧待机布局兼容读取。

安装版本、截图、测试、回退与联网验证边界见 [Tab5 与 GM800 改版记录](../../docs/implementation/2026-10-20-tab5-gm800-redesign.md)。下方历史阶段说明不代表本轮所有业务链路均已实机重跑。

语音页进入后先获取语音权限与授权目录，确认前禁用录音。目录获取失败不会被解释为“没有项目，仅能使用通用助手”；断线、HTTP 401／403 会立即使旧状态失效。页面打开期间每 10 秒复查，超过 30 秒的语音状态不可继续用于开始录音；通用助手另检查查询权限。状态请求合并入队，暂时获取失败时保留正在核对的草稿。

本目录包含两套相互匹配的 ESP-IDF 工程：

- 根工程运行在 Tab5 的 ESP32-P4 上，使用 M5Stack 官方 BSP、LVGL、`esp_wifi_remote`、
  `esp_hosted` 和裸 WebSocket client；
- `coprocessor/` 工程运行在板载 ESP32-C6 上，是与 P4 端锁定到同一 `esp_hosted 3.0.6`
  的备用配套固件。

数据路径为：P4 UI → SDIO → C6 Wi-Fi → Octoooo gateway；WebSocket 用于认证、动作与变更通知，HTTP `/v2/sync/snapshot` 及其分页接口是事项、来源和用量的权威读路径。Tab5 只能显示
Activity、标为已读、关闭（dismiss），或发送编译时固定的低风险回复；回复仍由网关强制写入
`test-inbox`，不会进入任何带工具的 agent 会话。

## 当前 r6 数据与翻页行为（2026-09-13）

每页最多 16 条事项，16 不是网关完整列表上限。认证后读取第一页，使用“下一页”继续读取固定快照；“刷新第一页”重建快照。用量来自分页中的 usage 事实，旧 `quota.sync/updated` 不是当前权威来源；撤销、授权变化、断连和快照失效会清空缓存。详情和动作仍必须经过网关授权。下方早期阶段的构建/硬件说明继续有效，旧 WS 全量列表描述以本节为准。

## 工具链与固定依赖

- ESP-IDF `v5.5.5`；
- `espressif/m5stack_tab5` `1.2.0~1`，本地覆盖 `components/m5stack_tab5`（叠加 ST7121 探测，来源 esp-bsp PR 804）；
- `espressif/esp_hosted` `3.0.6`；
- `espressif/esp_wifi_remote` `1.6.4`；
- `espressif/esp_websocket_client` `1.8.0`。

组件解析结果保存在两个 `dependencies.lock` 中。先按 ESP-IDF 官方安装方式安装 `v5.5.5`，再在
当前 shell 中加载实际安装位置的 `export.sh`：

```sh
source /path/to/esp-idf/export.sh
idf.py --version
```

## 构建追溯 manifest

除原有 SDIO 补丁外，`esp-hosted-ap-info-rssi.patch` 是必需补丁，在 P4 host 的 AP 信息响应中保留 RSSI。`apply-hosted-patches.py` 按基线检查并幂等应用，缺失或基线漂移时停止；不需要为此刷写 C6。

ESP-Hosted 的 RX/TX 分配修复保存在 `patches/`：RX 按实际帧长、TX 按 SDIO 块向上
对齐分配，保留外部 DMA 内存优先策略与原队列大小；被拒绝的超长 zero-copy TX 也释放所有权。
第十七轮核对组件自带校验清单的 3160 个文件，仅该 SDIO 文件不同；逆向移除两个补丁后
匹配原始校验和。CMake 在组件解析后运行 `apply-hosted-patches.py`，幂等应用两个必需补丁，
缺失或基线不匹配时停止。不要删除已有 `managed_components` 来处理补丁失败。
可用 `python3 firmware/tab5/tests/test_hosted_tx_ownership.py` 从仓库根运行实际 TX 分支的
宿主 ASan/UBSan 所有权回归；这不替代 SDIO 真机测试。

USB 串口 `octo status` 只读输出缓存电量、电压、充电电流和 Wi-Fi 信号；电流正值表示充电。`octo wifi test` 是本机临时断网验收，停止 Wi-Fi 后约 20 秒自动重新启动，不改任何持久网络配置。

USB 串口诊断命令：`octo memory`、`octo tasks`、`octo ps`、`octo c6`（只读 RPC 版本查询，
失败时显示 unknown）。第十七轮连接的 C6 返回 1.4.1；启动 TLV 中的 0.0.0 不能替代此结果。
栈高水位在当前 P4/IDF
端口以字节计。`octo wifi reconnect` 仅主动断开本设备 Wi-Fi，由正常事件路径重连。
`octo audio probe` 用真实麦克风采集并暂停 BGM，但始终丢弃结果，不调用上传回调；
可用 `octo audio cancel` 提前取消，达到缓冲上限也不会上传。打开 USB 串口可能复位设备，
长稳测试必须保持同一个连接。`octo ps none|min|max` 是临时诊断设置，正常启动优先低延迟
的 `WIFI_PS_NONE`，会增加无线功耗；不能假定 Tab5 永远接市电。

每次成功构建后，从仓库根目录为**刚才 `idf.py -B` 实际使用的同一个** build directory 生成
manifest：`--build-dir` 必须与构建目录完全一致，否则会给旧产物生成新 manifest。默认文件写入该
gitignored 目录下的 `octoooo-build-manifest.json`，记录 UTC、当前 git commit/dirty、ESP-IDF、
target/stage、binary 大小与 SHA-256、`dependencies.lock` SHA-256 和严格 allowlist 的非敏感配置摘要
（下面的目录名与后文构建命令一一对应）：

```sh
pnpm firmware:manifest --stage p4-stage1 --build-dir firmware/tab5/build-stage1
pnpm firmware:manifest --stage p4-stage2 --build-dir firmware/tab5/build-device
pnpm firmware:manifest --stage c6 --build-dir firmware/tab5/coprocessor/build
```

证据文档里出现的 `build-stage*-verified`、`build-stage*-wfix` 等目录名是各轮验证构建实际使用的
目录，同样遵守「构建目录 = manifest 目录」。要粘贴到可提交的验收记录时追加 `--evidence`；此模式
只向 stdout 输出 sanitized JSON，不写文件：

```sh
pnpm firmware:manifest --stage p4-stage2 \
  --build-dir firmware/tab5/build-device \
  --evidence
```

工具会拒绝把 Wi-Fi、凭据、topic、callback、真实 URL/IP、tailnet 域名、绝对本机路径或完整
`sdkconfig` 写入 evidence。证据文档里的 SHA 只代表其标注时间点的产物；重新构建后必须重新生成
manifest 并用 `stat`、`shasum -a 256` 独立复核，不能沿用历史 SHA。

## Stage 1：最小上屏

先只验证 P4、屏幕和 BSP，不启动 Wi-Fi：

```sh
cd firmware/tab5
idf.py -B build-stage1 \
  -D SDKCONFIG="$PWD/build-stage1/sdkconfig" \
  -D "SDKCONFIG_DEFAULTS=$PWD/sdkconfig.defaults;$PWD/sdkconfig.stage1" \
  set-target esp32p4 build
idf.py -B build-stage1 -p <P4-port> flash monitor
```

预期屏幕只显示：

```text
Octoooo Tab5
最小上屏阶段
ESP-IDF 5.5 · 官方 Tab5 BSP
```

串口预期出现 `Tab5 display ready (stage1-minimal)`。只有肉眼确认显示方向、颜色和文字正常后，
再进入 Stage 2。

## Stage 2：联网与完整 UI

### 1. 准备可达的网关

Tab5 本身不运行 Tailscale。若 Tab5 与 Mac 在同一可信局域网，网关应绑定 Mac 的明确局域网 IP，
而不是只绑定 `127.0.0.1`；不要为测试开公网入口。例如在本地、gitignored 的 `.env` 中设置：

```dotenv
OCTO_HOST=<Mac-LAN-IP>
OCTO_PORT=8787
```

然后从仓库根目录运行 `pnpm dev`。若选择监听 `0.0.0.0`，网关会要求额外显式设置
`OCTO_ALLOW_REMOTE=true`；这会同时暴露到 Mac 的其他网络接口，不是首选。

`ws://` 只用于可信局域网或已受保护的私网路径。跨越不可信网络时应改用 `wss://`；固件会通过
ESP-IDF root certificate bundle 校验证书。

### 2. 生成设备专用配置

设备 Wi-Fi 凭据只写入被忽略的本地 `sdkconfig`，不得写入 `sdkconfig.defaults` 或提交到 Git：

```sh
cd firmware/tab5
idf.py -B build-device \
  -D SDKCONFIG="$PWD/build-device/sdkconfig" \
  -D "SDKCONFIG_DEFAULTS=$PWD/sdkconfig.defaults;$PWD/sdkconfig.stage2" \
  set-target esp32p4 menuconfig
```

在 `Octoooo Tab5 Configuration` 中设置：

- `Wi-Fi SSID` 与 `Wi-Fi password`；
- `Gateway WebSocket URL`：同一局域网通常为
  `ws://<Mac-LAN-IP>:8787/ws`；
- 唯一且稳定的 `Device id`；
- 可辨识的 pairing label；
- 固定回复文字。它只能到达无工具测试端；
- `Local display offset from UTC (minutes)`（`OCTO_TZ_OFFSET_MINUTES`）：行内时刻的本地
  显示偏移，默认 480（UTC+8），范围 −720..840；只改显示，不改变存储与协议中的 UTC。

保存后构建和刷入 P4：

```sh
idf.py -B build-device build
idf.py -B build-device -p <P4-port> flash monitor
```

### 3. 首次配对

首次连接时 Tab5 会显示六位配对码与过期时间。owner 核对屏幕上的设备后，在仓库根目录批准：

```sh
pnpm exec tsx src/cli.ts pair approve <code> \
  --target web-surface \
  --role surface \
  --scopes activity:view,activity:read,reply:create,quota:view
```

设备 token 只保存在 P4 的 `octoooo` NVS namespace，串口日志不会输出 token。设备保存凭据并
认证成功后显示“配对成功”，点击“完成”进入首页。等待期间可取消或关闭配对，设备会停止本次
连接；取消后可重新连接。若取消与电脑批准同时发生，请在电脑上核对授权状态，已保存的凭据
不会因为取消被静默删除。上述交互增量的真机验证仍待执行。

若网关明确拒绝已保存凭据，固件不会静默删除它。确认确实需要重新配对后，只擦除 P4 的 `nvs`
分区，再重启并重新批准：

```sh
parttool.py --port <P4-port> erase_partition --partition-name nvs
```

此命令会清除 P4 NVS 中包括设备 token 在内的本地持久化数据，执行前应确认端口确实指向 P4。

### 3.5 Stage 2 屏上 UI

BSP 原生面板坐标是 720×1280 竖屏；固件在 `octo_ui_start` 里显式旋转 90° 后按 1280×720
横屏布局（实机若上下颠倒，把 `LV_DISPLAY_ROTATION_90` 改为 `LV_DISPLAY_ROTATION_270`）。
横屏信息架构（深色常驻屏视觉基线，对齐知识包 ambient 暗色家族 token：近黑藏青屏面
`#0b101c`、细边界卡片、低饱和亮蓝 accent、环形品牌标识、状态只用小圆点与柔和 badge，
间距走 8pt 栅格）：

- 顶栏：品牌环 + 名称；右侧日期时间贴边（上 HH:MM、下日期星期，SNTP 校时前
  显示 `--:--`，每秒刷新），状态圆点与连接/反馈文案在时钟左侧，过长两行换行后裁切；详情/回复页时左侧换成
  「‹ 返回」、居中显示页面名。时钟优先用网关 `auth.ok` / `sync` 的 `server_time`；
  SNTP 作补充（`OCTO_NTP_SERVER`，默认 `pool.ntp.org`，并回落到 `ntp.aliyun.com` /
  `ntp.tencent.com`）。都不可达时锁屏显示「对时中」，其余功能不受影响。锁屏天气走 Open-Meteo，坐标
  `OCTO_WEATHER_LAT` / `OCTO_WEATHER_LON`，默认上海；拉不到就隐藏，不挡其它功能。
  个人坐标只改本地 sdkconfig，不要提交；
- 底部三点指示一级页面：用量（默认落地页）/ 事项 / 设置；无胶囊外框，当前点稍大并用
  accent，其余淡点仍可点。详情与配对态隐藏。三页也可左右滑切换。官方 Tab5 Keyboard
  插在 Ext.Port1（I2C 0x6D，SDA G0 / SCL G1），不是 USB-A；USB-A 普通 HID 键盘也可。
  左右方向键或 Tab / Shift+Tab 切一级页；事项页上下选择、回车进详情，PageUp/PageDown
  刷新第一页/下一页；详情回车进回复页，Esc 沿现有返回路径回去；回复页可打英数、
  Backspace 删除、回车发送；用量页回车打开语音助手。任意键只唤醒待机，不当次再切页。
  未读数仍在事项页大卡
  与闲置角标，底栏不再写文字；
- 三套皮肤对齐 `web/design-demos/passport`：夜海星轨、晨雾纸感、点阵独白。设置页点
  「皮肤」立即换肤并停在设置页。闲置时间 30/60/90 秒或常亮；唤醒提示音开/关（有
  `notify.wav` 才响，打开时试听）。闲置照片开/关（SD 上没有合法 JPEG 时显示「无照片」）。
  有 `/sdcard/octoooo/music/` 时设置页出现背景音乐条（选文件夹、顺序/随机、播放/暂停、音量），
  否则整条不渲染、不占位。偏好写入 NVS（`ui_skin` / `ui_idle` / `ui_wake` /
  `ui_photos`，不动 `device_token`）。关于是独立子页（返回回到设置），只写 Octoooo Tab5 /
  1280x720 / ESP32-P4 / 网关状态，没有工牌二维码；
- 事项页：有未读时顶部为 accent 填充大卡，左侧 56px 大号未读数、右侧最近一条时刻；
  其下列表逐行显示来源标识圆圈（标题首字符，配色按 id 哈希稳定轮换）、标题与时刻
  （按 `OCTO_TZ_OFFSET_MINUTES` 换算的本地 HH:MM，默认 +480；仅对尾随 `Z` 的 UTC 时间
  换算，其他格式原样显示完整原串、宽度不够时省略号截断），可上下滑动；没有未读时显示
  环形空态；
- 用量页即待机页与默认落地页（开机与配对完成后都落在它上面）：眉行左侧「用量」、
  右侧采样节奏与最近投影时刻（`sampler.interval_ms` + `generated_at`，如
  「每 5 分钟采样 · 投影 15:20」）；其下整页余量给可滚动的用量卡列表。用量数据来自
  网关 `quota.sync` / `quota.updated` 投影（需要 `quota:view` scope）：每个账号一张卡
  （provider · label 眉题 + 账号 id），每个窗口一行——窗口名按 `window_minutes` 派生
  （<1440 →「N 小时」，整周 →「N 天」，其余 →「N 分钟」；`extra:*` 键用网关 title）、
  用量条（默认 accent，>90% 琥珀、≥100% 红；填充按 0..100 截断，百分比标签始终显示
  原始值，`null` 显示「—」）、重置倒计时（每秒刷新）与采样时刻。
  `stale=true` 的窗口整行降饱和并标注「已过期」；`sampler.configured=false` 显示
  「用量数据源未配置」；无账号且有 `last_error` 显示「采样失败」与上次成功时刻；
  无账号且无错误显示「等待首次采样…」；自开机起从未收到任何投影时显示
  「等待网关用量投影」（旧网关保持此诚实态）；收到过投影后断线重连前沿用最后快照；
- 媒体功能按 SD 卡目录自动适配：`octo_sd` 只挂载一次。没有 `octoooo/music/` 就
  不启动播放任务、设置页不出现音乐条；没有 `octoooo/photos/`（或目录在但没有合法
  JPEG）闲置层就没有照片背景，设置页显示「无照片」；没有 `octoooo/sounds/notify.wav`
  就没有新事项提示音。无卡时这些可选能力都不出现。第一版不做热插拔，改目录后需重启。
- 背景音乐只在用量页和设置页播放：microSD（FAT32）挂到 `/sdcard`，曲库目录为
  `/sdcard/octoooo/music/<folder>/*.wav`。只扫一层英文名子文件夹
  （`[A-Za-z0-9._-]`，最多 12 个文件夹、每夹 32 首）；只播 PCM 16-bit / 48 kHz 的
  WAV（单声道或立体声下混）。设置页 `<` `>` 筛选「全部」或某一个子文件夹：全部时
  播完一夹进下一夹，指定夹则只在该夹循环。默认按文件名顺序（`a-01` 先于 `a-02`），
  点「顺序」改为随机，再点回到顺序。音量 0–100、步进 5，默认 36。筛选与播放顺序写入
  NVS（`bgm_vol` / `bgm_folder` / `bgm_shuffle`，全部为 `*`，不动 `device_token`）。
  切到事项/详情/回复/配对/关于时暂停；开始录音前等待播放任务让出 I2S。开播时只读 SD
  扫片头，最多跳过 20 秒外放听不到的过场空白（保留约 250 ms），不改卡上文件。目录在但子文件夹
  为空时音乐条仍在，显示诚实空态。转换示例：
  `ffmpeg -i in.mp3 -acodec pcm_s16le -ac 1 -ar 48000 01-morning.wav`；
- 闲置仪表：一级页面（用量/事项/设置）按设置里的闲置时间进入同一块全屏表面，默认
  60 秒，常亮则不进入。点一下退出，音乐继续；若打开了唤醒提示音且 SD 上有
  `notify.wav`，退出时响一次。
  锁屏日期与时钟同一骨架：140px 等宽数字格的 `09月14` 对上 `HH:MM`，
  「月」和冒号落在同一高度的分隔槽里垂直居中。星期放到第三行，和天气写在一起。
  有用量时同一条水平舞台左右分栏，右侧每条用量是独立圆角卡（名称 · 窗口、百分比、细条）；
  没有用量时整块居中。未校时显示「对时中」。有
  `octoooo/photos/` 且「闲置照片」打开时照片铺满，时间件改落玻璃卡
  （暗底 70% + 细边），用量卡半透明，上覆一层同色 veil。右上角未读角标仍在。
  用量页或设置页有当前曲目时，左上角一行播放条（与未读角标同高、无底色）：EQ、曲名、文件夹/播放状态。点播放条暂停或继续，不退出锁屏；点空白处退出，音乐不停。配对/详情/回复不进入。
- 循环照片只作为闲置层的可选背景：`/sdcard/octoooo/photos/*.jpg`（也认 `.jpeg`），
  只扫一层英文名，最多 24 张，约 20 秒换一张。设置页「闲置照片」默认开，关掉后闲置
  只剩时钟（偏好 `ui_photos`）。用 ESP32-P4 硬件 JPEG 解到 RGB565，
  居中裁切铺满 1280×720；解码在独立任务。建议先压成 1280×720 横图（大于 1920×1088
  或超过约 1.5 MB 的文件会被跳过）。转换示例：
  `ffmpeg -i in.jpg -vf "scale=1280:720:force_original_aspect_ratio=increase,crop=1280:720" -q:v 5 01-desk.jpg`；
- 新事项提示音：仅当存在 `/sdcard/octoooo/sounds/notify.wav` 时启用（同样 PCM
  16-bit / 48 kHz，最长约 3 秒）。开机/重连后的第一次列表只建基线不响；之后出现新
  Activity id 才响一次。录音中跳过；播放前短暂停 BGM，播完恢复。转换示例：
  `ffmpeg -i in.mp3 -acodec pcm_s16le -ac 1 -ar 48000 -t 2 notify.wav`；
- 点列表行进入详情：图标 + 标题、细分隔线、正文（可滚动）、锚定卡片底部的
  「时间 / 编号」元信息行（本地 HH:MM 并标注由 `OCTO_TZ_OFFSET_MINUTES` 生成的
  `UTC±n` 后缀；无法换算的串原样展示不加标注；Activity id）、底部操作区；
- 详情操作：标为已读（实心绿主按钮）、关闭（dismiss）为上行「事项状态」；下行「回发通道」
  含固定回发（固定文案，一键直达、只进无工具测试端；`OCTO_REPLY_TEXT_2` 非空时显示
  第二个）与「回复 »」（进文本/语音合一的回复页）；返回在顶栏左侧；
- 回复页：单行输入框 + 语音按钮 + 发送按钮 + 屏幕键盘（英文/数字布局；中文短回复请用
  固定回发按钮）。自由文本走网关原生 `reply.submit`（≤4000 字，设备侧收紧到 240 字，
  仍强制写入 test-inbox）；发送结果由 `reply.accepted` 反馈。点「语音」就地录音：
  键盘让位给同区域的录音面板（状态眉题 + 180 秒进度条、实时音量条、已录时长和「停止」），
  再点「停止」或 180 秒自动封顶；录音/上传/识别期间输入框与语音/发送按钮全部禁用。
  麦克风链路为 ES7210 双麦 ADC（`esp_codec_dev`，增益 24 dB），PCM 16 kHz / 16 bit /
  单声道，录音落在 PSRAM 的 5.76 MB 缓冲区；上传走网关音频通道——
  `audio.begin`（codec `pcm-s16le`、duration、`submit:false` 草稿模式）→
  `audio.chunk`（18 KB 原始 PCM 逐片 base64）→ `audio.end`。识别由网关侧 STT 配置决定：
  `audio.accepted` 后进入「识别中」，`audio.result` recognized 时识别文本作为草稿填入
  输入框（空则替换、非空则空格追加），用户确认/编辑后点「发送」才进 test-inbox；
  `unconfigured` 显示「识别服务未配置」+ 返回，失败显示错误 + 重试（复用缓冲区，
  换新 `audio_id`）+ 返回；旧网关对 `audio.begin` 回「未知 WS 消息类型」时按
  「网关不支持语音」失败处理。语音入口需要详情上下文，`s_detail_id` 为空时语音按钮禁用；
  草稿结果只接受当前 `audio_id`、只写回发起录音的那条事项，离开回复页即取消录音（不上传）。
  `esp_codec_dev_read()`（1.5.x）成功返回状态码 0 而非字节数，录音按请求字节累计，录满 5.76 MB 自动停止；
- 语音助手（2026-09-14，⚠️ 仅主机渲染与构建验证）：一级页面右下角「语音助手」打开全屏单焦点视图，
  不依赖选中事项，也不改用量/事项/设置宿主页。没有内容时不造「你说 / 回复」空容器；点「开始说话」
  录音、「说完了，发送」结束（180 秒自动封顶），整段录完后按
  2880 字节分块上传到同一 `audio.*` 通道并携带 `conversation_id`/`turn_id`；界面按阶段只显示当前需要的
  邀请、录音进度、原话上下文、可滚动回复或确认区。回复页主按钮为「继续提问」，只换本轮不累积聊天。
  修改事项的请求（如“把第一条标为已读”）进入独立确认区，默认焦点在取消，点「确认…」才发送
  `assistant.confirm`，结果以网关 `assistant.action_result` 为准；确认页点取消仍走 `confirm(false)`，
  不会只在本地关掉。上传/识别/处理只留取消；提交中隐藏取消，返回不撤销已发出的提交。
  「取消」与可取消阶段的「返回」会中止仍在上传或识别的本轮。协议状态由共用适配器
  `firmware/shared/octo_assistant` 维护，迟到或他人的响应被丢弃。认证后发 `assistant.status`
  区分网关识别配置、设备权限与音频兼容；不支持或未配置时隐藏主按钮并显示原因，不摆禁用麦克风。打开期间暂停
  背景音乐前台状态、不进入闲置锁屏。录音开始先丢弃 128ms codec 建立瞬态再计入 PCM（草稿与助手共用；ES7210 是否有爆音未实测）；
  新一轮录音即清空上一轮回复，失败时不会挨着旧答案。“进行中的任务”需要 owner 为 `tab5-desk` 授权来源身份 key
  （接入指南 §6），未授权或来源未上报时回复如实说明。2026-09-14 已授权：本机 Claude Code / Codex / Cursor 来源、原 legacy 可见的 8 条事项、`webhook` 之后的新事项与当前 15 个用量窗口 key。WebSocket 设 `.enable_close_reconnect = true` 并把
  `WEBSOCKET_EVENT_CLOSED` 按断线处理：否则网关正常重启后客户端任务退出、不再重连（Passport 真机已复现同一缺陷）。
  含以上改动的 `build-device/octoooo_tab5.bin` SHA256 `646e96999f2786bcdf5a1b3a29204cc7c122767e0aff03793569ef1bb65b9ded` 曾刷入 Tab5（P4 v1.3 / `<redacted-tab5-serial>`），真机随后暴露两处问题：
  设备 NVS 无 `device_token`，`pair.request` 被 409 后不认证、网关 10 秒超时断开循环（已撤销旧凭据并重新配对，授权重设）；认证后快照含来源/用量条目时
  `octo_actions` 任务 6144 栈在 `snprintf` 处栈保护故障、每约 13 秒复位（网关侧积累半开连接），栈已改 12288。当前刷入
  `build-voice/octoooo_tab5.bin` SHA256 `04e2fc9087fc7a01e550c48374e5b8e262cc4c8010fb55577585625288297923`（刷前应用备份 `backups/tab5-20260914/before-stackfix-app.bin`），
  60 秒观察无 Guru、无复位，认证与助手状态正常。契约见 `docs/contracts/voice-assistant.md`；
- 配对等待期居中显示品牌环、六位配对码、过期时间与提示；
- 操作反馈（如「回发已进入无工具测试端」）以居中柔和 pill 短暂呈现，下次视图切换时收起；
- 停留在用量待机页期间收到新事项不会被打断，仅更新事项页大卡与闲置角标的计数。

列表最多缓存 16 条；服务端 `activity.updated` 把某条标成 read/dismissed 后该行立即消失，
正在查看的详情若被移除会自动退回列表。回发仍只进 `test-inbox`，
`side_effect_allowed=false`，固件不提供任何其他回程目标。

### 4. 实机验收

依次验证，不跳步：

1. 串口与 UI 显示 Wi-Fi 已连接、网关已连接；
2. 首连必须出现配对码，未批准前不得收到 Activity；
3. 批准后发送一条 Activity，Tab5 肉眼可见列表新增一行；
4. 点一行进详情，看到完整正文与时间；
5. 点“标为已读”，该行消失且另一个在线 Surface 在 2 秒内消失；
6. 再发一条，点“关闭”，该行消失且服务端状态为 dismissed；
7. 点固定回复按钮，`pnpm exec tsx src/cli.ts inbox` 只能在 `test-inbox` 查到该回复；
8. 断网再恢复，WebSocket 自动重连并以网关 `sync` 的权威状态收敛；
9. 核对横屏方向：若画面或触摸上下/左右颠倒，按 §3.5 改旋转值后重刷；
10. 用量页（⚠️ 待实机验证）：开机与配对完成后都落在用量页；授予 `quota:view` 后
    账号卡渲染真实采样窗口（用量条颜色分档、原始百分比、重置倒计时逐秒刷新），
    眉行显示采样节奏与投影时刻；`stale` 行降饱和标注「已过期」， `used_percent=null`
    显示「—」而非 0；未授予或旧网关保持「等待网关用量投影」， `sampler.configured=false`
    显示「用量数据源未配置」；
11. 顶栏时钟（⚠️ 待实机验证）：各页面右上角显示 HH:MM 与日期星期，每秒刷新；
    SNTP 未校时时显示 `--:--`；
12. 回复页（⚠️ 待实机验证）：详情页点「回复 »」进回复页；点「语音」说一句话后点
    「停止」（或等 180 秒自动停），面板走完「上传中 → 识别中」后识别文本作为可编辑
    草稿出现在输入框；点「发送」后 `pnpm exec tsx src/cli.ts inbox` 只能在
    `test-inbox` 查到该文本；未点发送前 inbox 查不到；网关未配置 STT 时显示
    「识别服务未配置」并可返回键盘，失败时可点「重试」。
13. 背景音乐（⚠️ 待实机验证）：SD 上有 `octoooo/music/` 时设置页才出现音乐条，能在
    「全部」与各个子文件夹之间筛选并循环播放 WAV；音量加减生效；用量页与设置页可播放，切到事项页暂停、
    回到用量或设置页继续；点「语音」录音时音乐停下，录音结束后若仍在用量/设置页可再播。
    无卡或没有该文件夹时整条功能消失。
14. 闲置仪表（⚠️ 待实机验证）：一级页面闲置到达设置秒数后进入全屏锁屏；有用量时
    是大日期时间 + 用量，无用量时是更大的日期时间，天气拉到了会显示。有当前曲目时
    左上角出现一行播放条，点条可暂停/播放。无照片或关掉
    「闲置照片」时近黑居中/左右排布；有 `octoooo/photos/` 且开关为开时照片作背景。
    点一下退出且音乐不停。
15. 新事项提示音（⚠️ 待实机验证）：SD 上有 `octoooo/sounds/notify.wav` 时，后续新到
    的事项响一声；首次同步与录音中不响。无该文件则完全无此功能。
16. 皮肤与设置（⚠️ 待实机验证）：底栏「设置」或左右滑进入设置；点皮肤在夜海星轨 /
    晨雾纸感 / 点阵独白之间立即切换；闲置时间、唤醒提示音、闲置照片立刻生效并重启后仍在。
17. 语音助手（⚠️ 待实机验证）：网关配置 STT 后，一级页面点「语音助手」→「开始说话」，
    说“请你帮我查看当前正在进行中的任务有哪些。”→「说完了，发送」；串口 `octo_audio`
    的 `Recording finished` 字节数应接近说话时长 × 32 KB/s，界面显示真实转写与回复，回复中的
    进行中/待处理/未读计数与 `GET /v1/assistant/status`、owner 来源观测一致；未授权来源任务时
    如实显示未授权。再说“查看未读事项”“把第一条标为已读”，确认区点「取消」会发
    `assistant.confirm(false)`、服务端不变，重来点「确认标为已读」后该事项在各端消失。
    录音中点「取消」、识别中点「返回」均不出现旧结果；提交中点「返回」只关页面、不撤销。
    断网时显示连接中断；背景音乐在录音时停下，关闭助手回到用量/设置页后恢复。
18. 键盘（⚠️ 待实机验证）：官方 Tab5 Keyboard 插 Ext.Port1 后，待机任意键唤醒；左右/Tab 切
    用量/事项/设置；事项上下选中、回车进详情、再回车进回复页并能打英文回车发送；
    用量页回车打开语音助手，助手打开时方向键不要漏到下面切 tab。USB-A 普通键盘同样可用。

照片与串口原始日志应补入 `docs/review/tab5-evidence.md`。在真实硬件完成以上步骤前，它们都只能
标为 ⚠️，不能用编译成功代替实机结果。

## 板载 C6 配套固件

M5Stack 说明 Tab5 的 ESP32-C6 出厂已带 Wi-Fi SDIO 固件，因此第一次实机验证先保留出厂固件。
但出厂镜像的 ESP-Hosted 协议版本没有在本仓得到确认；若 P4 串口明确报 ESP-Hosted 初始化或版本
握手失败，再使用本目录锁定的配套 C6 工程：

```sh
cd firmware/tab5/coprocessor
idf.py -B build set-target esp32c6 build
```

板载 C6 不是通过 P4 的普通刷写路径更新。Tab5 PCB 有专用 C6 下载接口；应按
[M5Stack 官方恢复指南](https://docs.m5stack.com/zh_CN/guide/restore_factory/m5tab5_c6_wifi)
使用匹配线序的 USB-TTL/官方 ESP32 Downloader 进入下载模式，再对确认无误的 C6 端口执行：

```sh
idf.py -B build -p <C6-download-port> flash monitor
```

不要仅凭端口名称猜测 P4/C6，也不要在没有 ESP-Hosted 错误证据时改写出厂 C6。若要恢复出厂
C6 镜像，仍以同一份 M5Stack 官方指南和 M5Burner 中的对应镜像为准。

## 上游资料

- [M5Stack Tab5 产品与引脚资料](https://docs.m5stack.com/en/core/Tab5)
- [M5Stack Tab5 C6 Wi-Fi 出厂固件恢复](https://docs.m5stack.com/zh_CN/guide/restore_factory/m5tab5_c6_wifi)
- [Espressif ESP-Hosted 3.0.6](https://components.espressif.com/components/espressif/esp_hosted/versions/3.0.6)
- [Espressif M5Stack Tab5 BSP](https://components.espressif.com/components/espressif/m5stack_tab5)

### 真机抓屏

设备把**当前 LVGL 画面**（正在合成、即将/已经刷到 ST7121 的像素）做 RGB565 快照，RLE 压缩后从 USB-C JTAG 吐出。这是真机帧缓冲，不是相机拍屏（没有反光、色准、触摸层），也不是主机 `tab5-render`（那是本机 LVGL + 桩）。

下面是当次 Mac 验证使用的 `/dev/cu.usbmodem1101` 示例；换机器、USB 口或 Windows 后须重新识别 P4 端口，并替换 `--port` 和本机 Python 路径，不能把历史设备名当成固定端口。脚本关闭 DTR/RTS，避免误复位。不需要 Pillow；PNG 用 Python 标准库写出。有 SD 时同时落到 `/sdcard/octoooo/screenshots/<name>.rle565`。

在仓库根、设备已刷入含 `octo_shot` 的固件后：

```sh
# IDF 自带 pyserial；不要用会脉冲 RTS 的 idf.py monitor 抢同一端口
$HOME/.espressif/python_env/idf5.5_py3.12_env/bin/python \
  scripts/tab5-screenshot.py --port /dev/cu.usbmodem1101 \
  --out artifacts/tab5-screenshots

# 助手 13 个合成阶段（ready / ready-ok / processing / reply / confirm / failed / unconfigured
# + targets / target-project / submitting / submit-failed / project-done / delivery-unknown）
# 设备上会短暂换成合成文案，抓完回到一级页入口
$HOME/.espressif/python_env/idf5.5_py3.12_env/bin/python \
  scripts/tab5-screenshot.py --port /dev/cu.usbmodem1101 --assistant \
  --out artifacts/tab5-screenshots
```

串口命令（主机写入一行即可）：`octo shot` / `octo shot <英文名>` / `octo shot assistant`。输出 PNG/PPM 在 `artifacts/tab5-screenshots/`（gitignored）。`python3 scripts/tab5-screenshot.py --self-test` 只验编解码，不碰设备。

### r6 离屏界面验证

`python3 scripts/verify-tab5-render.py` 在仓库根运行；通过 `OCTOOOO_CMAKE` / `OCTOOOO_NINJA` 指向已安装工具。它直接编译本工程 `octo_ui.c`、中文字体和相同版本 LVGL，只有 BSP/音频/SD 使用测试桩，输出 1280×720 PNG 到 `artifacts/r6/tab5-render`。覆盖配对、16 条分页、来源/用量观察卡、132%/未知、有用量/无用量锁屏、详情与撤销，不把此结果当作硬件触摸/声音/耗电证明。r6 修复状态与时钟重叠，窗口名称优先使用核心投影，旧分钟数仍可解析。主机渲染缺 Pillow 时不能出 PNG；真机抓屏用上一节，不依赖 Pillow。

### 2026-09-24 语音助手项目/会话目标与自动提交

- 语音助手页新增目标选择：顶栏「通用助手 ←→」chip 点开列表，或在待命/回复/失败/排队态用左右键直接循环「通用助手 → 已授权项目 → 已绑定会话」。目录来自 `GET /v2/agent-input/catalog`，打开助手页时拉取一次；目录刷新后目标被收回会自动回落到通用助手，不会向已失效目标提交。
- 选中项目或会话后，录音走共享客户端新增的转写轮（`oac_begin_transcribe_turn`，网关 `transcribeOnly`，不产生助手回复）；识别完成自动 `POST /v2/agent-input/requests`，项目目标附带 `workspace_revision`（网关按 request_id 幂等，重试复用同一 ID 不双发）。
- 新增相位：`已识别 · 正在提交`、`问题已保存`（队列轮询 2s 一次，终态停止）、`送达待核对 · 不会自动重发`、失败态「重试提交」。文本提交后返回只关页不再发 cancel。
- pending 落 NVS（`agent_proj/rev/sess/rid/txt` 五个 key）：POST 发出前断电不丢 request_id，重启后开助手页如实提示「上次的项目提问可能未送达」并可原 ID 重试（网关幂等）；收到 202 即清除。排队态提供「撤回提问」按钮，`POST /v2/agent-input/actions`（cancel），消息 revision 随轮询缓存。
- `octo shot assistant` 合成走查扩到 13 张（新增 targets / target-project / submitting / submit-failed / project-done / delivery-unknown）：注入演示目录驱动目标切换；TRANSCRIBED 触发真实提交，演示 project_id 被网关按 403「项目提问需要设备 TLS 入口」拒绝，顺带覆盖真实失败透传与重试态；done/queue_state 直接驱动 UI。快照在持锁状态下渲染（`lv_refr_now`），SUBMITTING 瞬态靠持锁快照挡住失败回调。
- 截图传输：USB-JTAG 无流控，约每轮随机丢一行 base64 chunk；发送端已逐行 `fflush`+让渡并在走查期间全局静音日志，脚本端跨次跳过坏帧只补齐缺的图。13/13 已全量落盘 `artifacts/tab5-screenshots/`（gitignored）。


### 2026年10月19日 全天待机

待机页使用 `octo_ambient.c` 和共享 `ambient_sky.h`：按本地时间连续变化的清晰天空、深色地景及装饰性日月轨迹，无雾层。语音首页「待机」可直接进入，未操作的待命页也按闲置设置进入；录音、识别、草稿、回复及待核对提交不自动遮盖。轻点任意位置返回原页面。

在「更多功能 → 设置 → 待机布局」选择时间、日期、天气组件，添加/隐藏、拖动、加减大小、开关日月。保存写入独立 NVS `ambient/layout`，取消保留原布局；保存失败留在编辑器。天气超过30分钟未刷新后隐藏。数字字体不含标点，因此时钟冒号用原生圆点绘制。

专用主机测试在 `tests/ambient`，需要本工程 managed_components 的 LVGL 和原生 C/C++ 工具链：

```sh
cmake -S firmware/tab5/tests/ambient -B /tmp/anyvia-ambient-tests -G Ninja
cmake --build /tmp/anyvia-ambient-tests
/tmp/anyvia-ambient-tests/ambient-test /tmp/anyvia-ambient.ppm
```

它验证实际 LVGL 组件树及 NVS 测试边界，不替代手指触控或断电耐久验收。

### 2026年10月20日 语音核对交互

品牌区域在根页面、接收方选择与核对页保持固定，返回位于品牌右侧。选择接收方后立即恢复带导航的语音待命页，不自动录音。屏幕键盘默认收起，可用右上角弱入口展开，外接键盘直接编辑，Enter 只换行。核对页“继续录音”保留原文和接收方，补录后再次核对；取消、失败或文字超限保留原草稿。详见 `docs/implementation/2026-10-20-voice-interaction-refinements.md`。
