# P6 Tab5 固件证据

> 截止 2026-08-28，Tab5 尚未到货。本文件严格区分“真实构建通过”和“实机尚未验证”；构建结果
> 不能替代照片、串口日志、触摸或端到端实测。

## 当前结论

- ✅ P4 Stage 1 最小上屏固件已实现并从全新 build directory 编译通过；
- ✅ P4 Stage 2 完整固件已实现并从全新配置编译通过；
- ✅ 与 host 同版本的 ESP32-C6 ESP-Hosted 配套固件已编译通过；
- ✅ 生成配置确认使用 ESP32-P4 + Tab5 官方 BSP/LVGL、Tab5 C6 SDIO profile、C6
  reset active high，并关闭了早于 BSP 供电的 ESP-Hosted 自动初始化；
- ⚠️ P4 刷写、最小 UI 肉眼可见、C6 出厂固件兼容性、Wi-Fi、WebSocket、实机配对、Activity
  收显、触摸已读、触摸回发、照片和串口日志均待设备到货后验证。

因此，P6 的代码与可复现构建部分已有证据，P6 实机验收仍为挂起状态。

## 工具链证据

执行（`<esp-idf-dir>` 仅归一化本机安装路径）：

```text
git -C <esp-idf-dir> describe --tags --exact-match
git -C <esp-idf-dir> rev-parse HEAD
idf.py --version
riscv32-esp-elf-gcc --version
```

真实输出：

```text
v5.5.5
b774170ff46c393eeb5e495ea37936038d3f4f4f
ESP-IDF v5.5.5
riscv32-esp-elf-gcc (crosstool-NG esp-14.2.0_20260121) 14.2.0
```

两份 `dependencies.lock` 固定了本轮实际解析的组件版本；核心版本为 Tab5 BSP `1.2.0~1`、
ESP-Hosted `3.0.6`、ESP Wi-Fi Remote `1.6.4`、WebSocket client `1.8.0`。

## 2026-08-30 当前构建 manifest

下文 2026-08-28 各节中的 SHA-256 是当时产物的点时证据，不是永久固定值。2026-08-30 使用
ESP-IDF v5.5.5 依次全量重建 P4 Stage 1、P4 Stage 2、C6，三条 build 命令均退出 0；随后用
`pnpm firmware:manifest` 在各 gitignored build directory 生成 mode `0600` 的
`octoooo-build-manifest.json`。当前工作树按要求未提交，所以 manifest 如实记录 `dirty: true`，
commit 为 `7ab4349e538870bae1c116e9d782e125fff55b2d`。

当前 sanitized evidence 与独立 `stat -f '%z'`、`shasum -a 256` 对账结果：

| stage | target | binary bytes | binary SHA-256 | dependencies.lock SHA-256 |
| --- | --- | ---: | --- | --- |
| P4 Stage 1 | `esp32p4` | 933680 | `206e0e2424bb7253540a8ce91a3b4377c682e873de64f91e94a21a069fe6123a` | `bd6973be36ac97b0b42666126357565828b5231d6f6acb30f59562cd49618b9c` |
| P4 Stage 2 | `esp32p4` | 1412496 | `eb49d2a156185822034bccf77920e409e375417dd43ef793d82068172503093d` | `bd6973be36ac97b0b42666126357565828b5231d6f6acb30f59562cd49618b9c` |
| C6 | `esp32c6` | 1116688 | `583f0ccabe4121b0dc19738372b7b9b264569a4c62cb09441c79770e4b0859be` | `f62d51e220dd158e84d7ed0211af71fcc69f97e139453708a0a2b5d11c5b8e61` |

三个 manifest 的独立字段、大小、hash、target/stage、ESP-IDF `5.5.5`、commit/dirty 与 mode
均已程序化逐项核对；敏感 key、真实 URL/IP、tailnet 域名和绝对本机路径扫描无命中。重新构建
会改变 binary SHA；任何后续刷写证据都必须引用当次 manifest，不能复制本节或下文的历史值。

## 2026-09-01 列表式 UI 重建（横屏 + dismiss + 第二条预置回复）

Stage 2 固件在本轮改为列表式 UI 后重建（`idf.py -B build-stage2 build`，命令退出 0），
manifest 为 `firmware/tab5/build-stage2/octoooo-build-manifest.json`（stage `p4-stage2`，
ESP-IDF `5.5.5`，commit/dirty 如实记录）。独立 `shasum -a 256` 与 `stat -f '%z'` 对账：

```text
1415008 bytes
SHA-256 6d18644aad3512ed07a09cd65e66d374c66923c07d231b41332807ed98169034
```

本次变更（相对 2026-08-30 的 Stage 2 产物）：屏上信息架构从"单卡片 + 两按钮"改为
"未读列表 + 详情视图"；BSP 原生 720×1280 竖屏坐标在 `octo_ui_start` 显式
`bsp_display_rotate(display, LV_DISPLAY_ROTATION_90)` 后按 1280×720 横屏布局；新增
"关闭"（WS `activity.dismiss`）、第二条可选预置回复（`OCTO_REPLY_TEXT_2`）。回发仍只进
`test-inbox`。Stage 1 未改动代码路径，仅做回归构建确认。

⚠️ 横屏方向与触摸映射（若颠倒需改 `LV_DISPLAY_ROTATION_270`）、列表渲染、触摸浏览、
dismiss 与第二条回发的实机行为，全部仍待硬件到货验证；本节只是构建级证据。

## P4 Stage 1 构建

执行：

```text
idf.py -B build-stage1-verified \
  -D SDKCONFIG="$PWD/build-stage1-verified/sdkconfig" \
  -D 'SDKCONFIG_DEFAULTS=sdkconfig.defaults;sdkconfig.stage1' \
  set-target esp32p4 build
```

真实末尾输出：

```text
Successfully created esp32p4 image.
octoooo_tab5.bin binary size 0xe3f30 bytes. Smallest app partition is 0xa00000 bytes. 0x91c0d0 bytes (91%) free.
Project build complete.
```

产物核验：

```text
933680 bytes
SHA-256 08c13c1e0a57bb0697ac0e145c434c2e1f0f809f25cf7274d1426d2d3af01d6c
CONFIG_OCTO_UI_STAGE_MINIMAL=y
# CONFIG_OCTO_UI_STAGE_FULL is not set
CONFIG_OCTO_GATEWAY_WS_URL=""
```

## P4 Stage 2 构建

执行：

```text
idf.py -B build-stage2-verified \
  -D SDKCONFIG="$PWD/build-stage2-verified/sdkconfig" \
  -D 'SDKCONFIG_DEFAULTS=sdkconfig.defaults;sdkconfig.stage2' \
  set-target esp32p4 build
```

真实末尾输出：

```text
Successfully created esp32p4 image.
octoooo_tab5.bin binary size 0x158d90 bytes. Smallest app partition is 0xa00000 bytes. 0x8a7270 bytes (87%) free.
Project build complete.
```

产物核验：

```text
1412496 bytes
SHA-256 9182b91968ca1e6da33e635808a6134fa55a4e1d700089ad1976dfffac7863b7
# CONFIG_OCTO_UI_STAGE_MINIMAL is not set
CONFIG_OCTO_UI_STAGE_FULL=y
CONFIG_OCTO_GATEWAY_WS_URL=""
# CONFIG_ESP_HOSTED_AUTO_CALL_INIT_BEFORE_APP_MAIN is not set
CONFIG_ESP32P4_TAB5_C6_BOARD=y
CONFIG_ESP_HOSTED_SDIO_RESET_ACTIVE_HIGH=y
CONFIG_ESP_HOSTED_HOST_SDIO_PIN_CMD=13
CONFIG_ESP_HOSTED_HOST_SDIO_PIN_CLK=12
CONFIG_ESP_HOSTED_HOST_SDIO_PIN_D0=11
CONFIG_ESP_HOSTED_HOST_SDIO_PIN_D1=10
CONFIG_ESP_HOSTED_HOST_SDIO_PIN_D2=9
CONFIG_ESP_HOSTED_HOST_SDIO_PIN_D3=8
```

CMake 配置阶段有一条 ESP-Hosted 上游 Kconfig 提示：通用 reset GPIO 默认值 `54` 被 Tab5 board
profile 的固定范围 `[15,15]` 收敛到 `15`。命令退出码为 0，生成配置中的实际 reset pin 为 15，
且本工程显式选择 reset active high。

## ESP32-C6 配套固件构建

执行：

```text
cd firmware/tab5/coprocessor
idf.py -B build set-target esp32c6 build
```

真实末尾输出：

```text
Successfully created esp32c6 image.
octoooo_tab5_c6.bin binary size 0x110a10 bytes. Smallest app partition is 0x1c0000 bytes. 0xaffa0 bytes (39%) free.
Project build complete.
```

产物核验：

```text
1116688 bytes
SHA-256 b7507a3be98713a61ba24dae286a3b6890aaf428720f413d6be0d612daf8170b
CONFIG_IDF_TARGET="esp32c6"
CONFIG_ESP_HOSTED_CP_FOR_MCU=y
CONFIG_ESP32P4_TAB5_C6_BOARD=y
CONFIG_EH_TRANSPORT_CP_SDIO=y
CONFIG_EH_TRANSPORT_CP_SDIO_MODE_SW_AGGR=y
CONFIG_EH_TRANSPORT_CP_SDIO_HIGH_SPEED=y
CONFIG_ESP_HOSTED_CP_RPC_V2=y
CONFIG_ESP_HOSTED_CP_FEAT_WIFI=y
# CONFIG_BT_ENABLED is not set
```

M5Stack 官方资料说明板载 C6 出厂已有 Wi-Fi SDIO 固件，并提供专用下载接口；但本轮没有硬件，
无法判定其出厂协议版本是否与 host 端 `esp_hosted 3.0.6` 兼容。实机先保留出厂固件，只有串口
明确出现初始化或协议握手失败时，才按
[官方 C6 恢复/刷写指南](https://docs.m5stack.com/zh_CN/guide/restore_factory/m5tab5_c6_wifi)
使用本仓配套镜像或恢复出厂镜像。

## 实机待补证据

设备到货且 owner 在场时，按 `firmware/tab5/README.md` 顺序补齐：

- ⚠️ Stage 1 刷写命令原始输出、串口启动日志、最小上屏照片；
- ⚠️ Stage 2 刷写命令原始输出和完整 UI 照片；
- ⚠️ C6 出厂固件与 host `3.0.6` 的真实握手结果；若不兼容，补 C6 刷写证据；
- ⚠️ Wi-Fi 获取地址与 WebSocket 连通日志；
- ⚠️ 首次配对码、owner 批准前拒绝与批准后认证成功；
- ⚠️ Activity 真机收显；
- ⚠️ 触摸“标为已读”后另一 Surface 在 2 秒内收敛；
- ⚠️ 固定回复只出现在 `test-inbox`，并以全仓副作用路径检查佐证；
- ⚠️ 断网重连后按网关权威状态同步。

当前没有照片或实机串口记录，因此本文没有创建占位图片，也没有伪造任何设备输出。
