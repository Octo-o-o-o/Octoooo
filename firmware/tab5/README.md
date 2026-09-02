# Octoooo Tab5 固件

本目录包含两套相互匹配的 ESP-IDF 工程：

- 根工程运行在 Tab5 的 ESP32-P4 上，使用 M5Stack 官方 BSP、LVGL、`esp_wifi_remote`、
  `esp_hosted` 和裸 WebSocket client；
- `coprocessor/` 工程运行在板载 ESP32-C6 上，是与 P4 端锁定到同一 `esp_hosted 3.0.6`
  的备用配套固件。

数据路径为：P4 UI → SDIO → C6 Wi-Fi → Octoooo gateway WebSocket。Tab5 只能显示
Activity、标为已读、关闭（dismiss），或发送编译时固定的低风险回复；回复仍由网关强制写入
`test-inbox`，不会进入任何带工具的 agent 会话。

## 工具链与固定依赖

- ESP-IDF `v5.5.5`；
- `espressif/m5stack_tab5` `1.2.0~1`；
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
  --scopes activity:view,activity:read,reply:create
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
横屏信息架构：

- 顶栏：品牌、未读计数、连接/反馈状态；
- 列表：未读 Activity 按时间倒序逐行显示标题与时刻（按 `OCTO_TZ_OFFSET_MINUTES` 换算的
  本地 HH:MM，默认 +480；仅对尾随 `Z` 的 UTC 时间换算，其他格式原样显示完整原串、宽度不够时
  省略号截断），可上下滑动；
- 点一行进入详情：正文（可滚动）、完整时间（ISO 原文，标注 UTC）与 Activity id、底部操作区；
- 详情操作：← 返回、标为已读、关闭（dismiss）、回发到无工具测试端（固定文案；
  `OCTO_REPLY_TEXT_2` 非空时显示第二个预置回发按钮）；
- 配对等待期全屏显示配对码与过期时间；收件箱为空时显示空态文案。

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
9. 核对横屏方向：若画面或触摸上下/左右颠倒，按 §3.5 改旋转值后重刷。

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
