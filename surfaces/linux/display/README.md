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

身份写在 `/var/lib/anyvia-display/identity.json`，凭据写在同目录 `credentials.json`（0600），皮肤/待机/媒体偏好写在 `prefs.json`（0600）。四页壳会自己 `pair.request` / `auth`，再拉完整 `/v2/sync/snapshot`。已配对后四页可左右侧滑（语音层、事项详情不滑）。皮肤 Night / Mist / Matrix 与 Android 同名同色。锁屏照片和音乐扫 `octoooo/photos`、`octoooo/music/<专辑>/`，默认种子在 `/var/lib/anyvia-display/octoooo/`。天气走 Open-Meteo（上海 31.23, 121.47）。右上角「语音」：`hw:0,0` 16 kHz 4ch 下混成单声道后走助手 `audio.begin/chunk/end`，录音时暂停背景音乐。物理音量键调背景音乐；电源键只做应用内熄屏，不改内核休眠。默认网关 `http://192.168.31.132:8788`，可用 `ANYVIA_ENDPOINT` 覆盖。

## 网络恢复

`GatewaySession` 每秒检查当前连接地址是否仍属于有效网卡，每 5 秒发送 WebSocket ping；连接/认证、pong 等待均有 10 秒上限。断线按 1/2/4/8/10 秒退避重连，认证后重新拉完整快照。仍有效的连接在插入另一张网卡时保持；原连接网卡失效后重新按系统路由连接。不会自动重放中断的语音或确认操作。

Qt 集成测试需 Qt 5.15 Core/Network/WebSockets/Test 和一个私网 IPv4 接口（遵守产品端点限制）：

```sh
mkdir -p /tmp/anyvia-reconnect-tests
cd /tmp/anyvia-reconnect-tests
qmake /path/to/Octoooo/surfaces/linux/display/tests/reconnect.pro
make -j4
./test-reconnect
```

2026-09-22 板上 6 个故障用例、实际 WiFi 三轮断开恢复、无网启动恢复及 Ubuntu 启动认证已验证。真实有线插拔仍待接线验收，详见方案 §10。

## 亮度按键

浮层未显示时，短按音量＋/－在松开时调音量；按住约 700ms 后调亮度，每 180ms 调整 5%。浮层显示期间，短按和长按都调当前显示的项目，长按连续调节；每次调节后显示 4 秒（原 1.6 秒的 2.5 倍）。模式在按下时锁定，按住跨过浮层到期不会切换项目；消失后下一次按键恢复短按音量、长按亮度。亮度范围 5%–100%，屏上显示实际背光百分比。root 背光服务接受受限的 `brightness N` 命令，保存到 `/var/lib/anyvia-panel/brightness`；熄屏再点亮恢复设定值。应用端 FIFO 写入为非阻塞，服务不可用时显示失败而非卡住界面。

更新此功能时须同时安装 `packaging/anyvia-panel-daemon` 与新版应用；先重启 anyvia-panel，再重启 anyvia-display。旧服务只认识开关，不支持亮度命令。

### 豆包语音播报

`SpeechOutput` 使用豆包 TTS V3（`seed-tts-2.0`，普通女声 Vivi：`zh_female_vv_uranus_bigtts`）。设备由 systemd 从 `/etc/anyvia-tts.env` 读取 `VOLCENGINE_SPEECH_API_KEY`；文件须 root 所有、0600，禁止提交真实 Key。缺少 Key 时保留文字交互。

语音回复优先播报网关 `speech`，缺省用 `text`；确认问题与操作结果也可播报。新鲜、健康的主任务进入 `needs_attention` 时，在空闲状态播报任务提醒，同次提醒去重。录音、取消、熄屏、断网会停止请求及播报，迟到或不属于当前轮次的回复不会发声。云端合成有20秒超时，错误不自动重放；只在完整成功终态后播放24kHz单声道PCM，正文及音频不持久保存。每次最多300字符。

播报使用独立的 ALSA 配置 `speech-asound.conf` 加载系统定义和 Anyvia softvol，播放期间让出音乐输出，结束后按原播放意愿恢复；音量沿用现有控件。解析测试：`qmake tests/tts.pro`（在单独构建目录运行）；回复/取消关联见 `tests/test_reconnect.cpp`。
