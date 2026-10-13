# Anyvia on ESP-Mosaico（ESP32-S31）

面向乐鑫 **ESP-Mosaico V1.0**（ESP32-S31NRV16）的 Anyvia 固件候选。

- 协议与 Tab5 / AI Passport 完全一致：同一网关契约（`protocol_version 1.1.0`）、
  WebSocket 认证/配对、`/v2/sync/snapshot` 分页快照、`/v1/quota` 用量投影、
  `audio.*`/`assistant.*`/`/v2/agent-input/*` 路径、NVS 凭据持久化。
- 拓扑是单芯片原生 Wi-Fi（S31 自带 Wi-Fi 6），不经过 ESP-Hosted 协处理器，
  更接近 AI Passport；屏幕/音频/UI 复用 Tab5 的模式。

## 硬件面（官方资料，V1.0）

| 部分 | 细节 |
|---|---|
| SoC | ESP32-S31NRV16：RISC-V 双核 ≤320 MHz + LP 核，16 MB in-package PSRAM（octal），16 MB NOR |
| 无线 | Wi-Fi 6 2.4G / BLE 5.4 + Classic / 802.15.4（Thread/Zigbee） |
| 显示 | 480×480 CO5300 AMOLED，QSPI：D0=36 D1=51 D2=35 D3=9 SCLK=44 CS=50 RST=42 TE=43 |
| 触摸 | CST9220（驱动用 CST9217 组件），I2C 0x5A，INT=GPIO6 |
| 音频 | ES8311（I2C 0x19）+ NS4150B PA；I2S MCLK=54 BCK=37 WS=49 DOUT=40 DIN=52；PA_CTRL=45（高有效），CODEC_3V3=56 |
| 传感器 | BMI270 IMU（0x69）、BMM150 ×2（0x11/0x12）、BQ27220 电量计（0x55）——共挂 I2C0 SDA=0 SCL=1 |
| 其他 | 状态 LED=GPIO3（低亮）、振动马达=GPIO8（高驱动）、AI 键=GPIO7（低有效）、BOOT 键=GPIO61、触摸 INT=GPIO6、传感器 INT=GPIO2 |
| 电源 | POWER_SWITCH=GPIO57、VCC_3V3_CTRL=GPIO60（电源管理路径，固件不触碰） |
| 存储 | GD25Q128 16 MB NOR（程序）+ GD5F1GM7 1 Gbit SPI NAND：CLK=20 DI=21 DO=22 CS=23 HOLD=24 WP=25 |
| 扩展 | 左/右 2×10P 磁吸模块座（H1/H2），模块 EEPROM 0x50/0x51（GPIO14/39 选地址） |

## 构建

ESP32-S31 只有 ESP-IDF **master / v6.1+** 才支持，本仓库其他固件的 IDF 5.5.x
**不能**编这个 target：

```bash
# 一次性的工具链（与 tab5/passport 的 v5.5.5 并存）
cd ~/.espressif && git clone https://github.com/espressif/esp-idf.git esp-idf-master
cd esp-idf-master && ./install.sh esp32s31
source esp-idf-master/export.sh   # 进入该工具链的会话
pip install esp-bmgr-assist       # 提供 `idf.py bmgr` 扩展命令

cd firmware/mosaico
idf.py bmgr -b esp_mosaico        # 生成 components/gen_bmgr_codes（esp_boards 板级包）
idf.py menuconfig                 # Anyvia Mosaico: 填 Wi-Fi SSID/密码/网关 URL
idf.py build flash monitor
```

`bmgr` 扩展由 esp_board_manager 组件提供；`esp-bmgr-assist` 会自动把它挂进
idf.py（不设 `IDF_EXTRA_ACTIONS_PATH` 也能用）。`components/gen_bmgr_codes`
自带 `*` .gitignore，不入库，每台机器自行生成。

凭据只写进本机生成的 `sdkconfig`，不进 `sdkconfig.defaults`、不进仓库。

## 分层

```
app_main.c          启动顺序：bmgr 板级 -> UI -> NAND 探测 -> 传感器 -> 网络
mosaico_board.c     esp_board_manager 设备句柄 + LED/马达/按键封装
mosaico_setup_device.c  bmgr 弱工厂：CO5300 QSPI / CST9220 触摸（官方板级包移植）
mosaico_sensors.c   BMI270/BMM150x2/BQ27220 轮询 -> 诊断页 + 电池状态条
mosaico_nand.c      SPI NAND 探测（容量/几何上报诊断页；FAT 挂载待真机）
octo_ui.c           480x480 LVGL9 UI：收件箱/详情/助手/用量/诊断 + 配对屏 + AMOLED 待机屏
octo_assistant_ui.c 助手视图：按住说话/确认/项目会话目标/队列
octo_network.c      协议栈（自 Tab5 移植，OCTO_NATIVE_WIFI）
octo_audio.c        ES8311 采集 16 kHz mono → 480 KB PSRAM 缓冲
octo_speech.c       TTS/助手回包分块播放（ES8311 DAC 路径）
octo_page.c/h       分页协议（与 Tab5 同文件）
shared/             consumption_glance / presentation_* / octo_assistant_client 复用
```

## 针对 ESP32-S31 的取舍

- **性能**：LVGL 任务跑 core 1、网络动作任务 core 0，QSPI 屏用 TE 同步 +
  PSRAM 帧缓冲（`SPI_WITH_PSRAM_TE` 配置），320 MHz 主频默认开启。
- **内存**：录音仍上限 15 s/480 KB 放 PSRAM（上游协议上限）；18 KB 分片 base64
  WS 帧沿用 Tab5 尺寸。
- **存储**：大资产走 NAND 而不是 NOR 分区（首版只做探测，挂载在真机验证后启用）。
- **传感器**：BQ27220 电量进状态条；BMI270/BMM150×2 进诊断页（检测模块座/朝向
  的有意义玩法要接真机数据再定）；AI 键短按=刷新首页。
- **待机屏**：无触摸 `OCTO_SAVER_IDLE_SEC`（默认 60s）后进入 AMOLED 黑底时钟
  屏保——黑像素熄灭即省电且防烧屏；点按唤醒。配对/助手/录音中不进入，
  屏保期间新事项不打扰唤醒。`OCTO_SAVER_DISPLAY_OFF_SEC`（默认 0）可再
  给整屏发 display-off 断电，待真机确认触摸唤醒与 TE 重同步后再启用。
- **低功耗**：LP 核与 Wi-Fi 省电首版不启用——先验证主链路；`POWER_SWITCH`/
  `VCC_3V3_CTRL` 是电源管理路径，固件不动它。
- **Tab5 的 SD 卡玩法未移植**：照片屏保轮播（`octo_photos`，1280×720 JPEG
  硬解——S31 无 JPEG 硬解，且源文件在 SD 卡）与 WAV 音乐播放（`octo_bgm`）
  都以 `/sdcard` 为介质。Mosaico 的对位存储是 SPI NAND，等 FAT 挂载真机
  验证后再按 480×480 重做；届时音乐可直接复用 `octo_speech.c` 的
  ES8311 分块播放路径，照片用 `esp_new_jpeg` 软解。
- **CO5300 已知间隙**：驱动默认初始化表是 466×466 @ x=6 的几何，不是本板
  480×480。若真机图像偏移/裁边，需要供应商初始化表或 `esp_lcd_panel_set_gap`
  调整（bmgr setup_device.c 注释里标了这是 KNOWN GAP，不是猜的）。

## 验证状态（诚实声明）

- **编译已过**：ESP-IDF master v6.2.0 + `esp32s31`，`idf.py build` 全绿，
  `anyvia_mosaico.bin` 约 1.72 MB（8 MB 分区余量 79%）。
- **真机未验**：未刷机、未跑过显示/触摸/音频/传感器/NAND 任何硬件路径。
- 依赖版本以 `dependencies.lock` 为准；`esp_codec_dev` 实际解析到
  `2.0.0-beta5`（正式 2.0.x 的 manifest 未声明 esp32s31，会被解析器过滤）。
- LVGL 解析到 9.6：`lv_list_add_button`、`lv_obj_add/remove_flag` 等旧 API
  标记 deprecated 但仍可用（编译警告，非错误）。
- `CONFIG_OCTO_MIC_STEREO_SLOTS` 默认 **y**：板级定义把输入标成
  TDM SLOT0|SLOT1，录音读立体声帧后取 slot0 下混成 mono；若真机听感
  异常再对照关断验证。
- NAND FAT/磨损均衡挂载、802.15.4/Thread、LP 核省电、模块 EEPROM 探测、
  USB OTG —— 均不在首版范围。

## 真机调试清单（明天）

1. `idf.py bmgr -b esp_mosaico` 生成板级代码 → `set-target esp32s31` → build。
2. USB-C 枚举 / ROM download mode / `flash monitor`。
3. 屏显方向、色彩、466↔480 边界（KNOWN GAP）；触摸坐标是否镜像/旋转。
4. Wi-Fi 连接 → 配对码 → 批准后 token 落 NVS → 快照分页拉取。
5. 事项列表/详情/已读/关闭/回发（固定文本与自由文本到 test-inbox）。
6. 语音：按住录音 → audio.begin/chunk/end → 识别文本回填；助手轮次。
7. 音频播放：TTS/回包 PCM → ES8311 → NS4150B 扬声器（听 PA_CTRL 使能）。
8. 诊断页核对：BMI270 加速度、双 BMM150、BQ27220 电量/电压/电流。
9. LED/马达/AI 键/BOOT 键；POWER_SWITCH(GPIO57) 长按关机行为。
10. NAND 探测日志（sector 数×大小）→ 决定是否启用 FAT 挂载。
11. 待机屏：静置 60s 进黑底时钟、点按唤醒回收件箱、来新事项不打扰；
    若验证顺利再开 `OCTO_SAVER_DISPLAY_OFF_SEC` 试整屏断电+触摸唤醒。
12. 长时间挂网观察堆/任务水位/重连循环。
