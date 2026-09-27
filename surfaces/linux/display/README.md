# Anyvia Linux 智慧屏

GM800 Ubuntu 侧的独立弱屏客户端。规格见 [`docs/plan/2026-09-21-gm800-linux-display-plan.md`](../../../docs/plan/2026-09-21-gm800-linux-display-plan.md)。

当前仓库交付**无 Qt 依赖的核心库**：地址、身份、弱屏 scope 检查、恢复表、同步 staging、语音轮次、触摸坐标映射。这不是 Qt 全屏或录音验收。

2026-09-21 Ubuntu `eth0` 已上网。`anyvia` 跑过 `src/app/fb_probe.cpp`（Qt 5.15 LinuxFB），fb 像素已核。`hw:0,0` 可采 4ch PCM，空闲近静音。能力门未整体通过。详见方案 §9。

## 本机单测

```sh
./compile-tests.sh
```

有 CMake 时：

```sh
cmake -S . -B build
cmake --build build
./build/anyvia-display-tests
```

## 批准

```sh
octo pair approve <code> --target web-surface --preset weak-display
```

不要用 Web 通用批准，也不要用 CLI 默认 scopes。

## 真机

方向补偿是 **`cw270`**（不要改内核 `fb0/rotate`）。设备上：

```sh
qmake anyvia-display.pro && make
su -s /bin/bash anyvia -c /path/to/anyvia-display
```

身份写在 `/var/lib/anyvia-display/identity.json`，凭据写在同目录 `credentials.json`（0600），皮肤/待机/媒体偏好写在 `prefs.json`（0600）。四页壳会自己 `pair.request` / `auth`，再拉完整 `/v2/sync/snapshot`。已配对后四页可左右侧滑（语音层、事项详情不滑）。皮肤 Night / Mist / Matrix 与 Android 同名同色。锁屏照片和音乐扫 `octoooo/photos`、`octoooo/music/<专辑>/`，默认种子在 `/var/lib/anyvia-display/octoooo/`。天气默认关闭；仅当 `ANYVIA_WEATHER_ENABLED=1` 且显式设置有效的 `ANYVIA_WEATHER_LAT`、`ANYVIA_WEATHER_LON` 时调用 Open-Meteo。右上角「语音」：`hw:0,0` 16 kHz 4ch 下混成单声道后走助手 `audio.begin/chunk/end`，录音时暂停背景音乐。物理音量键调背景音乐；电源键只做应用内熄屏，不改内核休眠。本地候选默认网关 `http://127.0.0.1:8787`，可用 `ANYVIA_ENDPOINT` 覆盖。
