# Anyvia Linux 智慧屏

## 当前界面（2026-10-20）

新增可切换的中文「控制台」风格；在设置 → 显示与阅读选择「简约／控制台」，配色独立。两种风格分别保留待机布局。当前安装、截图与验收见 [中文控制台记录](../../../docs/implementation/2026-10-20-console-style.md)。

GM800 与 Tab5 统一品牌 icon、配色、大字和文字根导航。待机常态隐藏导航，轻点后浮出，再点空白处收起，选择导航项进入页面，约 10 秒后也会自动收起；太阳、月亮及其开关已移除。旧布局与偏好兼容保留，布局编辑从设置进入，草稿退出提供保留／放弃。

本轮安装版本、实屏证据、测试及联网验证边界见 [Tab5 与 GM800 改版记录](../../../docs/implementation/2026-10-20-tab5-gm800-redesign.md)。后文中日月与单击直接进入等历史描述，以此记录为准。

GM800 Ubuntu 侧的独立弱屏客户端。规格见 [`docs/plan/2026-09-21-gm800-linux-display-plan.md`](../../../docs/plan/2026-09-21-gm800-linux-display-plan.md)。

## 光屿公共待机（2026-10-19）

`ANYVIA_FOCUS_EXPERIENCE=1` 的公共待机现使用原生 `AmbientStudio`。依照设备本地显示时间呈现全天渐变；背景按分钟缓存，不运行连续 30fps 动效。日间太阳、夜间月亮沿弧线移动，由前景地平线遮挡升落部分；这是固定 06:00–18:00 的装饰轨迹，不是当地日出日落或真实月相。

轻点待机屏任意位置一次进入 Anyvia，不再先唤出按钮。已配对但尚未完成在线认证时打开本地设置，不展示私人内容；连接状态显示「等待重连」。在设置 →「待机布局」编辑组件：添加、移除、拖动、右下角缩放或宽高按钮调整。右侧可开关日月、预览全天光色、调整与开始/暂停专注；保存原子写入 `/var/lib/anyvia-display/ambient-layout.json`（0600），取消丢弃布局草稿，均返回设置。编辑期间不触发自动待机；预览时间不修改系统时间、不落盘。待机背景使用清晰纯色天空和不透明深色地景，无雾层或大范围光晕；这是程序绘制的场景，不是照片背景。

组件包括时钟、天气、本地专注计时、日期和连接状态。公共页不读取个人事项或对话；天气只用原有显式配置，数据超过 30 分钟或尚未启用时常态留白、编辑时显示占位。专注计时使用单调时钟，可点按开始／暂停，进程重启不恢复进行中的计时。右下「进入 Anyvia」沿用现有认证检查及个人页。

独立测试：`qmake tests/ambient.pro` 后编译，`QT_QPA_PLATFORM=offscreen ./test-ambient <screens-dir>`。测试使用临时配置，不写日用身份。包含布局保存／取消／损坏回退／保存失败、碰撞边界、触摸缩放、计时、全天对比度、日月及渲染。安装与真机验证记录见 [`2026-10-19-gm800-ambient.md`](../../../docs/implementation/2026-10-19-gm800-ambient.md)。

当前仓库包含 Qt 全屏客户端及**无 Qt 依赖的核心库**；核心库覆盖：地址、身份、弱屏 scope 检查、恢复表、同步 staging、语音轮次、触摸坐标映射。这不是 Qt 全屏或录音验收。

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
# 安装应用、背景素材及选择器预览图；需目标设备安装权限
sudo make install
su -s /bin/bash anyvia -c /path/to/anyvia-display
```

身份写在 `/var/lib/anyvia-display/identity.json`，凭据写在同目录 `credentials.json`（0600），皮肤/待机/媒体偏好写在 `prefs.json`（0600）。四页壳会自己 `pair.request` / `auth`，再拉完整 `/v2/sync/snapshot`。已配对后四页可左右侧滑（语音层、事项详情不滑）。皮肤 Night / Mist / Matrix 与 Android 同名同色。待机页背景在设置 →「待机背景」里点按打开选择器：照片轮播 / 夜海潮汐 / 晨雾流动 / 轨道仪 / 暮色风铃 / 夜灯列 / 环线球 / 关闭，互斥切换（动效为纯 QPainter 时间函数渲染，无 GL/模糊；选中动效时代替照片并把待机页刷新提到 33ms），实现在 `src/ui/StandbyMotion.cpp`，视觉参数基于 `artifacts/standby-motion-20261002/` 的 HTML 稿（环线球轨道已整体放大）。选择器为自适应网格：列数随屏宽增减、行高放不下时自动加列压行，在目标 1280×800 的全部字体档位下，8 张预览全部可见；每张预览是按真实待机版式（对应预设的时钟/用量/事项组件位置）渲染的 1280×800 示意图，由 `tools/gen_motion_previews` 离屏生成到 `assets/motion/previews/`（版式改动时须同步该工具并重出图），缺失时退化为纯色卡。点选预设进入全屏预览（直接切到待机页看实际效果），「应用」落盘生效、「返回」丢弃预览并回到选择器；预览不修改已保存配置，音乐变化不会提前保存预览，新待确认事项或断连会取消预览。未连接认证或待机页被隐藏时选择直接生效；旧配置没有该字段时按照片开关推导，升级前后表现一致。暮色风铃 / 夜灯列依赖插画素材（`assets/motion/`，设备上安装到 `/var/lib/anyvia-display/motion/`，选择器预览图在同目录 `previews/`，缺失时退化为程序渐变背景），可用 `ANYVIA_MOTION_DIR` 覆盖路径。锁屏照片和音乐扫 `octoooo/photos`、`octoooo/music/<专辑>/`，默认种子在 `/var/lib/anyvia-display/octoooo/`。天气默认关闭；仅当 `ANYVIA_WEATHER_ENABLED=1` 且显式设置有效的 `ANYVIA_WEATHER_LAT`、`ANYVIA_WEATHER_LON` 时调用 Open-Meteo。右上角「语音」：`hw:0,0` 16 kHz 4ch 下混成单声道后走助手 `audio.begin/chunk/end`，录音时暂停背景音乐。物理音量键调背景音乐；电源键只做应用内熄屏，不改内核休眠。本地候选默认网关 `http://127.0.0.1:8787`，可用 `ANYVIA_ENDPOINT` 覆盖。

重出选择器预览图（Qt 环境里）：

```sh
mkdir -p /tmp/gen && cd /tmp/gen
qmake /path/to/display/tools/gen_motion_previews.pro && make -j4
QT_QPA_PLATFORM=offscreen ./gen_motion_previews \
  /path/to/display/assets/motion /path/to/display/assets/motion/previews
```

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

默认 `ANYVIA_SPEECH_SOURCE` 为空时使用共享 `/v2/presentation` 网关，朗读和形象分别默认关闭。服务配置、密钥和外发预算由 owner 管理，不需要在显示设备复制云端 key。当前回复按 turn 引用创建作业；HITL 只消费已分配的 `presentation.speech`，连接时先建立历史作业基线。播放许可到期或续租失败停播；断线、录音、用户取消会丢弃待播 HITL。已授权形象在 Qt 上显示静态 poster。

仅显式设置 `ANYVIA_SPEECH_SOURCE=direct` 并提供 `VOLCENGINE_SPEECH_API_KEY` 才启用旧直连模式。可使用 root 所有、0600 的 `/etc/anyvia-tts.env`，禁止提交 key。网关默认豆包 V3 SSE、`seed-tts-2.0`、普通女声 Vivi `zh_female_vv_uranus_bigtts`；直连模式不替代网关的用户授权及预算功能。正文请求有界，音频上限 4 MiB；错误不自动重放。

完整目标用 `qmake anyvia-display.pro && make` 构建。`tests/presentation.pro` 覆盖实际 Qt 网络、许可过期、历史 HITL、取消及静态形象；测试的音频子进程为替身，不能证明 ALSA 扬声器可用。Linux 容器 Qt 5.15.8 完整构建已通过，GM800 Ubuntu 22.04 / Qt 5.15.3 仍需板上兼容构建。

播报使用独立的 ALSA 配置 `speech-asound.conf` 加载系统定义和 Anyvia softvol，播放期间让出音乐输出，结束后按原播放意愿恢复；音量沿用现有控件。解析测试：`qmake tests/tts.pro`（在单独构建目录运行）；回复/取消关联见 `tests/test_reconnect.cpp`。

## 待机动效回归

2026-10-20 的语音交互调整：品牌区域固定，返回位于右侧；选择接收方后立即恢复根导航；屏幕键盘默认收起，外接键盘可直接编辑；核对页“继续录音”保留草稿和捕获的接收方，补录后仍需确认发送。`tests/design.pro` 使用合成数据检查追加、取消、失败、超限及默认收键盘，不启动日用设备服务。实现和构建证据见 `docs/implementation/2026-10-20-voice-interaction-refinements.md`。

`tests/motion.pro` 离屏执行实际 ShellWindow 的预览/返回/应用、音乐状态保存、五档字体布局、八组素材解码、三皮肤连续切换像素和普通断连保留配对的预览取消检查。该测试会写 `/var/lib/anyvia-display`，只能在独立容器/测试设备运行，不能对日用实例执行。完整 Qt、核心 CMake、reconnect/presentation/consumption/tts/motion/ambient、design 原生页面与录音触摸回归及预览工具纳入 Linux CI；离屏通过仍不能证明 GM800 的帧率、温度、ALSA 或触控实机效果。新增插画及预览已进入资产权利清单，公开再分发仍未获批准。
