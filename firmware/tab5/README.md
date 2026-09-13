# Octoooo Tab5 固件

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

设备 token 只保存在 P4 的 `octoooo` NVS namespace，串口日志不会输出 token。批准后 UI 应显示
“已安全连接”，随后进入未读列表。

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

- 顶栏：品牌环 + 名称；右侧是状态栏区——时钟（上 HH:MM、下日期星期，SNTP 校时前
  显示 `--:--`，每秒刷新）+ 状态圆点 + 连接/反馈状态；详情/回复页时左侧换成
  「‹ 返回」、居中显示页面名。NTP 服务器由 `OCTO_NTP_SERVER` 配置，默认
  `pool.ntp.org`，不可达时只影响时钟显示；
- 底部胶囊导航在一级页面间切换：左「用量」（默认落地页）右「事项」（有未读时带计数）；
  详情与配对态隐藏；
- 事项页：有未读时顶部为 accent 填充大卡，左侧 56px 大号未读数、右侧最近一条时刻；
  其下列表逐行显示来源标识圆圈（标题首字符，配色按 id 哈希稳定轮换）、标题与时刻
  （按 `OCTO_TZ_OFFSET_MINUTES` 换算的本地 HH:MM，默认 +480；仅对尾随 `Z` 的 UTC 时间
  换算，其他格式原样显示完整原串、宽度不够时省略号截断），可上下滑动；没有未读时显示
  环形空态；
- 用量页即待机页与默认落地页（开机与配对完成后都落在它上面）：眉行左侧「用量」、
  右侧采样节奏与最近投影时刻（`sampler.interval_ms` + `generated_at`，如
  「每 5 分钟采样 · 投影 15:20」）；若 SD 卡上存在 `/sdcard/octoooo/music/`，眉行下
  出现背景音乐条（选文件夹、播放/暂停、音量），否则整条不渲染、不占位。
  再下面整页余量给可滚动的用量卡列表。用量数据来自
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
  不启动播放任务、用量页不出现音乐条；没有 `octoooo/photos/`（或目录在但没有合法
  JPEG）闲置层就没有照片背景；没有 `octoooo/sounds/notify.wav` 就没有新事项提示音。
  无卡时这些可选能力都不出现。第一版不做热插拔，改目录后需重启。
- 背景音乐只在用量待机页播放：microSD（FAT32）挂到 `/sdcard`，曲库目录为
  `/sdcard/octoooo/music/<folder>/*.wav`。只扫一层英文名子文件夹
  （`[A-Za-z0-9._-]`，最多 12 个文件夹、每夹 32 首）；只播 PCM 16-bit / 48 kHz 的
  WAV（单声道或立体声下混）。当前文件夹顺序循环。音量 0–100、步进 5，默认 36，
  与最后一次选择的文件夹名写入 NVS（`bgm_vol` / `bgm_folder`，不动 `device_token`）。
  切到事项/详情/回复/配对时暂停；开始录音前等待播放任务让出 I2S。目录在但子文件夹
  为空时音乐条仍在，显示诚实空态。转换示例：
  `ffmpeg -i in.mp3 -acodec pcm_s16le -ac 1 -ar 48000 01-morning.wav`；
- 闲置仪表：用量待机页约 60 秒无触摸后进入同一块全屏表面，点一下退出，音乐继续。
  时钟是常驻组件（配对同款 `lv_font_octo_pair_56` 四位数字 + accent 双点冒号 + 日期
  星期；未校时显示「对时中」）。没有照片时居中摆在近黑屏面上，上方保留品牌环；有
  `octoooo/photos/` 时照片铺满，时钟改落左下角玻璃卡（暗底 70% + 细边），上覆一层
  很浅的同色 veil 保证数字可读。右上角未读角标仍在。配对/详情/回复不进入。
- 循环照片只作为闲置层的可选背景：`/sdcard/octoooo/photos/*.jpg`（也认 `.jpeg`），
  只扫一层英文名，最多 24 张，约 20 秒换一张。用 ESP32-P4 硬件 JPEG 解到 RGB565，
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
  键盘让位给同区域的录音面板（状态眉题 + 15 秒进度条与已录时长 + 「停止」），
  再点「停止」或 15 秒自动封顶；录音/上传/识别期间输入框与语音/发送按钮全部禁用。
  麦克风链路为 ES7210 双麦 ADC（`esp_codec_dev`，增益 24 dB），PCM 16 kHz / 16 bit /
  单声道，录音落在 PSRAM 的 480 KB 静态缓冲区；上传走网关音频通道——
  `audio.begin`（codec `pcm-s16le`、duration、`submit:false` 草稿模式）→
  `audio.chunk`（18 KB 原始 PCM 逐片 base64）→ `audio.end`。识别由网关侧 STT 配置决定：
  `audio.accepted` 后进入「识别中」，`audio.result` recognized 时识别文本作为草稿填入
  输入框（空则替换、非空则空格追加），用户确认/编辑后点「发送」才进 test-inbox；
  `unconfigured` 显示「识别服务未配置」+ 返回，失败显示错误 + 重试（复用缓冲区，
  换新 `audio_id`）+ 返回；旧网关对 `audio.begin` 回「未知 WS 消息类型」时按
  「网关不支持语音」失败处理。语音入口需要详情上下文，`s_detail_id` 为空时语音按钮禁用；
- 配对等待期居中显示品牌环、六位配对码、过期时间与提示；
- 操作反馈（如「回发已进入无工具测试端」）以居中柔和 pill 短暂呈现，下次视图切换时收起；
- 停留在用量待机页期间收到新事项不会被打断，仅更新导航胶囊的计数。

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
    「停止」（或等 15 秒自动停），面板走完「上传中 → 识别中」后识别文本作为可编辑
    草稿出现在输入框；点「发送」后 `pnpm exec tsx src/cli.ts inbox` 只能在
    `test-inbox` 查到该文本；未点发送前 inbox 查不到；网关未配置 STT 时显示
    「识别服务未配置」并可返回键盘，失败时可点「重试」。
13. 背景音乐（⚠️ 待实机验证）：SD 上有 `octoooo/music/` 时用量页才出现音乐条，能选
    子文件夹并循环播放 WAV；音量加减生效；切到事项页暂停、回到用量页继续；点「语音」
    录音时音乐停下，录音结束后若仍在用量页可再播。无卡或没有该文件夹时整条功能消失。
14. 闲置仪表（⚠️ 待实机验证）：用量页闲置约 60 秒后进入全屏时钟；无照片时居中大钟，
    有 `octoooo/photos/` 时照片作背景、时钟在左下角。点一下退出且音乐不停。
15. 新事项提示音（⚠️ 待实机验证）：SD 上有 `octoooo/sounds/notify.wav` 时，后续新到
    的事项响一声；首次同步与录音中不响。无该文件则完全无此功能。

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

### r6 离屏界面验证

`python3 scripts/verify-tab5-render.py` 在仓库根运行；通过 `OCTOOOO_CMAKE` / `OCTOOOO_NINJA` 指向已安装工具。它直接编译本工程 `octo_ui.c`、中文字体和相同版本 LVGL，只有 BSP/音频/SD 使用测试桩，输出 1280×720 PNG 到 `artifacts/r6/tab5-render`。覆盖配对、16 条分页、来源/用量观察卡、132%/未知、详情与撤销，不把此结果当作硬件触摸/声音/耗电证明。r6 修复状态与时钟重叠，窗口名称优先使用核心投影，旧分钟数仍可解析。
