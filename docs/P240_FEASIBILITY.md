# Plantronics Calisto P240 — 可行性结论与踩坑记录

> **2026-09-12 Codex 复核补充见 §10。** 当前功能评级仍是 C；但“待机未读到按键”不能外推为“控制协议没有抢救空间”。本轮已修正探针并实测 HID 接收正对照，未恢复物理按键。

> **后续会话先读这份，再读 inventory / button map。**  
> 2026-09-12 本机实测。目标：能否把已连接的 P240 做成 AI Desk Phone（绿接听 / 红挂机 / 数字选 Agent / USB 麦 + 听筒 TTS）。  
> 这是硬件能力调查，不是产品实现。`tools/p240_phone_state/` 是空目录；`p240-monitor` 与假 AI Call **未做**（按键链未通）。

本机：`macOS 27.0`（Build `26A428`，Darwin 27.0.0，Apple Silicon）。  
设备：`Plantronics Calisto P240`，VID `0x047F`，PID `0xAE04`，`bcdDevice=0x0028`，序列号 `AE040520220101000000000000001758`。

细则证据：

- USB / Audio / HID 库存：[`docs/p240_usb_inventory.md`](p240_usb_inventory.md)
- 按键表：[`docs/p240_button_map.md`](p240_button_map.md)
- 原始转储与录音：`artifacts/p240/`、`artifacts/p240_mic_test.wav`、`artifacts/p240_duplex_test.wav`
- 探测工具：`tools/p240_hid_probe/`

---

## 0. 给后续 AI 的硬约束（不要再踩）

已经授权、且仍然有效：

- 不拆机、不刷固件、不改 EEPROM
- **不安装** Plantronics Hub / Spokes / Poly Lens / HP Poly Studio
- 不做不可逆操作
- 不改系统默认音频设备（除非测试需要并恢复）。本轮**从未改过**；默认输出一直是 DELL Slim Soundbar，默认输入一直是 MacBook Pro Microphone
- **不要发送 vendor HID / 未知 USB control**。只允许过标准 HID LED Report 6（Off-Hook）和 Report 7（Ring），且都已写回 0
- 一次只让 owner 做一个明确动作；不要假设按键行为

不要重复这些已经有结论的动作：

1. 再扫 idle 下的 0–9 / `*` / `#` / 软键 / 绿 / 红「看会不会出 HID」——已经 sweep，全部 0 report
2. 再争论「是不是 macOS 吞了事件」——`IOHIDInterface.DebugState.ReportAvailableCalls` 在按键时保持 0，设备根本没往中断端点发包
3. 再试 `kIOHIDOptionsTypeSeizeDevice` 来「抢」绿/红键——seize `open=OK`，按键仍 0 report
4. 再发 Off-Hook=1 指望绿键变成可捕获按键——只能把 Hook Switch 置 1，绿键仍只亮背光
5. 再发 Ring=1 指望 LCD/铃声——`SetValue` OK，物理上完全没变化
6. 装旧 Hub / 新 Poly Studio 来补按键——**未授权安装**。Hub 3.25 的 `PlantronicsDevices.xml` **有** AE04（Latte），公开 SDK CSV 没有；macOS 27 仍不在官方支持列表，Studio 设备表无 P240。表项存在 ≠ 已验证能跑
7. 用 `say -a` 直接对 P240 说话——`say -a '?'` **列不出** P240
8. 实现 `p240-monitor` / 假 AI Call / 状态机——按键链未通，做了也是空转
9. 按官方手册找「侧面 Speaker 键 8」——**这台没有独立免提键**
10. 把 LCD 音量数字当成系统音量——Mac 音量不变
11. 把 `system_profiler SPUSBDataType` 当唯一 USB 源——本轮后半段它返回空；用 `ioreg` + libusb

---

## 1. 十六问（必须回答）

| # | 问题 | 结论 | 证据 |
|---|---|---|---|
| 1 | macOS 能否识别 P240？ | **能**。USB composite + 两个独立 CoreAudio 设备 + HID | `ioreg`、`artifacts/p240/usb-descriptors.json`、`coreaudio.json` |
| 2 | Mic 是否可用？ | **能**。待机即可定向录音，不必按绿键 | `artifacts/p240_mic_test.wav`；近讲会削波 |
| 3 | Output 是否可用？ | **能**。待机即可定向播放到听筒，不必改默认输出 | owner 确认 1 kHz + 英文 TTS 在听筒里 |
| 4 | Full duplex 是否可用？ | **能**。收发可同时打开；播放期间麦几乎不回灌 TTS | `artifacts/p240_duplex_test.wav`；无硬件 sidetone |
| 5 | Green 能否捕获？ | **不能**（不装厂商软件、含 Off-Hook=1 后） | seize + 共享 probe；绿键只亮背光；无 RAW |
| 6 | Red 能否捕获？ | **不能**（idle） | 同上；描述符甚至没有 Drop `0x26` |
| 7 | 0–9 能否捕获？ | **不能**（idle；1 已按，其余同型未再耗） | 数字 1 不出现在 LCD，无 HID |
| 8 | `*` / `#` 能否捕获？ | **不能**（idle） | 只亮背光 |
| 9 | Mute 能否捕获？ | **不能**当 USB 按键。LCD 静音图标会变；CoreAudio mute 不变 | 未做「图标亮着再录音」对比 |
| 10 | Volume +/- 能否捕获？ | **不能**当系统/HID 音量。LCD 音量数字会变；Mac 音量不变 | Volume + 已测；Volume − 未单独按，预期相同 |
| 11 | Speakerphone 能否捕获？ | **本机无此键** | owner 手感/观察；描述符无 Speaker Phone 输入 |
| 12 | Speaker 是否可由 host/设备切换？ | **未验证**。USB terminal 是 Handset `0x0401`，只有一对 16 kHz mono 流；无第二条 USB 音频设备 | 未发 Speaker LED（Report 8） |
| 13 | LCD 是否存在潜在 host-control？ | **A 为主 + C 未验证**。待机自绘 `plantronics` / `Calisto P240`；曾闪 `fw 0028`。标准 HID 无 LCD usage；有 63 B vendor Report 29/30 | **未写 vendor** |
| 14 | 是否需要旧 Plantronics driver？ | **音频不需要。** 按键/LCD/拨号盘按手册 + Hub 二进制需要 Spokes/Hub **会话**（IncomingCall + HID pipe）。Hub 3.25 表里有 AE04；macOS 27 无官方支持，**未装未测** | 见 §5、§11 |
| 15 | 是否值得继续开发 AI Phone？ | **值得做 USB 听筒语音，不值得做「绿/红/数字当 USB 按键」的第一版** | 评级 **C** |
| 16 | 推荐下一步架构？ | USB Audio 会话 + host/外设触发接听挂断；不要把 HID 按键当前提 | 见 §6 |

---

## 2. 评级

**C — 可以做：只能当 USB audio，需要外部 Hook/Button（或以后再啃 vendor HID）。**

不是 D：16 kHz mono 全双工对 AI voice 足够，host 已能定向收发，不改默认设备。  
不是 B：目前没有已验证的按键 workaround。Off-Hook LED 只能置摘机态，不能让绿键上报。

对应交互：第一版用 Mac UI / 另一块按键 / 未来底座 Hook Sensor 开始和结束会话；P240 只当听筒。

---

## 3. 全部已做尝试（按类别）

### 3.1 只读枚举（不要重做，除非换了设备/线/口）

| 尝试 | 方法 | 结果 |
|---|---|---|
| USB 身份 | `ioreg`、libusb/`usb_enumerate.py`（`/tmp/p240-venv` + pyusb） | VID/PID/序列号/400 mA bus-powered/USB 2.0 FS composite |
| 拓扑 | config descriptor 195 B | IF0 Audio Control；IF1 OUT isoc 0x06 32B/1ms；IF2 IN isoc 0x86 32B/1ms；IF3 HID EP 0x83 IN 64B/4ms。无 CDC，无独立 vendor USB IF |
| CoreAudio | `coreaudio_probe.swift`、`SPAudioDataType` | 两个设备 UID `...:1` out / `...:2` in；仅 16000 Hz；16-bit PCM；无 CoreAudio volume/mute 控件 |
| HID 描述符 | 730 B → `decode_hid_descriptor.py` | Consumer + Telephony Headset + vendor `FFA0/FFB0/FF99`。标准输入 Report 1/2 **描述符有、idle 从不出现** |
| 默认音频快照 | `audio_volume_snapshot.swift`、`audio-defaults-before.json` | 默认 out=DELL Soundbar（音量约 6 / scalar 0.0625）；默认 in=MacBook Pro Microphone |
| HID 节点 | `hidutil list`、`ioreg` IOHIDDevice/Interface | `AppleUserUSBHostHIDDevice` + `AppleUserHIDEventService`；`DeviceOpenedByEventSystem=Yes` |
| `SPUSBDataType` | `system_profiler` | 后半段曾返回空；**不要当失败或设备消失** |

### 3.2 按键监听（idle，全部失败）

工具：`p240-hid-probe`（IOHIDManager 回调 + 20 ms poll）。日志：`artifacts/p240/hid-live.log`。

| 尝试 | 结果 | 不要再假设 |
|---|---|---|
| 共享 open | `open=OK`，按任何已测键 0 RAW | 「没 seize 所以读不到」是错的 |
| `--seize` | `open=OK`，同样 0 RAW | seize 不是缺失环节 |
| 内核 `ReportAvailableCalls` | 按键期间保持 **0** | 不是系统吞了，是设备没发 |
| `P240CGEventTap.swift` | **编译失败**（`CGEventType` 无 `systemDefined`；`NSEvent` 不在 scope） | `cgevent-live.log` 为空；未作为证据 |
| Volume + | 背光 + LCD 音量数字；无 Mac HUD；系统音量仍 6 | 本地 firmware 音量 |
| Green | 只亮背光 | 不是 Hook Switch 输入 |
| Red | 只亮背光 | 描述符无 Drop |
| 1 / `*` / `#` | 只亮背光；LCD 不进入拨号 | 待机不是本地拨号态 |
| 左侧面 Mute | 背光 + **静音图标变化**；无 HID；CoreAudio mute 不变 | device-side mute UI |
| LCD 左/右软键 | 只亮背光；待机无 Menu/Mute 标签 | 两边都按过 |
| 未测 | 0、2–9、Volume −、长按 | idle 下不要再逐个消耗；预期与 1/`*`/`#` 相同 |

probe 常会 `DEVICE` 两次（watching 43 然后 86），因为匹配到两个 HID 节点。这不是两个物理设备。

`P240HIDProbe.swift` 把 `--seize` 从 logfile 参数里滤掉了。更早版本曾把 `--seize` 当成路径，在仓库根留下空文件 `./--seize`（已删）。**不要**写 `p240-hid-probe --seize` 却把下一个 token 当日志，除非确认参数解析。

### 3.3 标准 HID LED（仅 6 和 7，已复原）

工具：`p240-hid-led <reportId> <0|1>`，内部 `IOHIDDeviceSetValue`。  
**不要**对同一 buffer 再调 `IOHIDDeviceSetReport`（Swift exclusivity 会 abort，见踩坑）。

| Report | Usage | 发出 | 物理 | HID 侧 | 复原 |
|---|---|---|---|---|---|
| 6 | Off-Hook | `SetValue 1` OK | LCD 无明显通话画面 | probe 启动 poll 见 **Hook Switch=1**；`ReportAvailableCalls` 0→**1**（更像 LED 触发的一次摘机上报，**不是绿键**） | `SetValue 0` OK；之后 snapshot Hook Switch=0 |
| 7 | Ring | `SetValue 1` OK | **完全没变化**（无铃、无 LCD） | `hid-ring.log` 无新 input | `SetValue 0` OK |
| 5 / 8 / 9 | Mute / Speaker / Hold | **未发** | — | — | — |

Off-Hook=1 之后 owner 再按绿键：仍只亮背光，无新 USB 包。

### 3.4 音频实测

| 尝试 | 做法 | 结果 |
|---|---|---|
| 列 avfoundation | `ffmpeg -f avfoundation -list_devices` | 音频 `[0] Plantronics Calisto P240`（**索引会变**，用前必须再 list） |
| 第一次麦录 | 10 s `:0` | 文件有、波形是底噪。owner 当时没对着说话。**假阴性，不要当麦被闸** |
| 第二次麦录 | 20:34，同一命令 | 有效语音约 4 s；6.75–7 s 削波 181 sample；`p240_mic_test.wav` |
| 播放 | `p240-play` → UID `...:1` | 听筒有细 1 kHz + 英文 TTS；音响无漏音 |
| 全双工 | 录 12 s + t=1–4.5 s 放 TTS | 播放中麦 RMS≈6–37；播放前后有语音；owner：听到 TTS，**听不到自己的声音** |
| `say -a` | `say -a '?'` | 只有 Soundbar 与 Mac 扬声器 |

TTS 路径：`say -o tts-test.aiff` → ffmpeg 16 kHz → `p240-play`。文件内 1 kHz 用了 `volume=0.08`。

### 3.5 公开资料（辅助，次于 USB 数据）

| 来源 | 用处 |
|---|---|
| P240 User Guide（2011，© 84427-01） | 明文：不装软件音频能用，但完整能力（拨号盘/接听挂断/LCD 菜单/免提流媒体）依赖 Plantronics 软件。无软件时 Speaker 会走 Lync off-hook |
| 旧 Plantronics Hub 设备表 | 曾列 Calisto 240；Hub 已 EOL（约 2022 停售，后续官方指向 Lens） |
| [HP Poly Studio Desktop 支持设备](https://info.lens.poly.com/docs/lensapps/Studio%20Desktop/desktop-supported-dev) | **没有** Calisto / P240 |
| [Studio 系统要求](https://info.lens.poly.com/docs/lensapps/Studio%20Desktop/desktop) | 官方 macOS：14 / 15 / **26 Tahoe**。**没有 27** |

这与实测一致：idle 按键是 firmware 本地 UI；host 要软电话协议才能看到键。那个协议的官方宿主已经不覆盖这台设备 + 这台 macOS。

### 3.6 明确没做（不要当成做过）

- 未装任何厂商软件
- 未发 vendor Report 3 / 29 / 30 / Feature 17–25
- 未发 LED Mute / Speaker / Hold
- 未测静音图标亮着时 USB 麦是否硬件 mute
- 未测 Volume −、数字 0/2–9、长按
- 未做 `p240-monitor`、状态机、假 AI Call
- 未做 Windows / USBPcap
- 未做 3D 底座 / 外部 Hook Sensor
- 未把 P240 设为系统默认输入或输出

---

## 4. 踩坑清单（后续最容易错的）

1. **描述符有 Telephony ≠ 按键会上报。** Report 2 写满了 Hook Switch / Phone Key 0–9，idle 时 USB 上是 0 包。
2. **`DeviceOpenedByEventSystem=Yes` ≠ 系统抢占了按键。** 判定抢占要看按键瞬间 `ReportAvailableCalls` 是否增加。按键时它是 0。
3. **seize 成功只说明能独占打开，不保证有事件。**
4. **Off-Hook 后 poll 到 Hook Switch=1，不要写成「绿键捕获成功」。** 那是 host 写 LED 造成的摘机态；绿键本身仍无 press/release。
5. **`ReportAvailableCalls` 从 0 变 1 发生在发 Off-Hook 之后、绿键之前。** 归因给 LED，不给绿键。
6. **Ring `SetValue` OK ≠ 设备会响。** 必须看/听实物。
7. **手册布局 ≠ 这台实机。** 手册侧面键 8 = Speakerphone；这台左侧 Mute、右侧 Volume +/−，没有第三键。
8. **待机 LCD 不会显示你按的数字。** 不要用「LCD 没出 1」反证键坏了，也不要当成已经进入拨号。
9. **Mute 图标变化 ≠ CoreAudio mute，也 ≠ 已抓到 Phone Mute HID。**
10. **Volume LCD ≠ macOS 音量。** P240 没有 CoreAudio volume 属性。
11. **第一次录音是空的，因为人没说话。** 再下「麦被闸 / 必须摘机才有麦」的结论之前，先确认 owner 说过话。第二次证明待机麦是开的。
12. **`ffmpeg -list_devices` 以 I/O error 退出是正常的。** 看 stderr 列表，不要当命令失败。
13. **avfoundation 设备号会变。** 20:17 时 `[0]=P240 [2]=Mac 麦`；20:34 时 `[0]=P240 [1]=Mac 麦`。写死 `:0` 前必须再 list，避免录到内置麦。
14. **`say` 不能指定 P240。** 必须落文件 + `p240-play`（AudioQueue `kAudioQueueProperty_CurrentDevice` + UID `...:1`）。
15. **不要改默认输出再 `afplay`。** 会从 Soundbar 放出来。定向播放已经验证。
16. **`IOHIDDeviceSetReport` + `withUnsafeMutableBytes` 在这套 Swift 里会 exclusivity abort。** 用 `IOHIDDeviceSetValue` 即可。SetValue 已经 OK 后不要再叠一次 SetReport。
17. **probe `--seize` 参数。** 必须从 logfile 参数里剔除，否则会创建名为 `--seize` 的文件并截断真正的日志。
18. **发 LED 前要停掉 seize probe，** 否则另一个进程可能写不进去；测完必须写回 0。
19. **全双工没有 sidetone。** 产品若要侧音，host 自己回灌；不要在固件里找。
20. **播放中麦很静，不要当成 mute 坏了。** 更像听筒声隔离 / 无回路；owner 在 TTS 之后说话被录到了。
21. **近讲会削波。** 设备无 host 侧输入增益。STT 前要软件增益/限幅。
22. **Windows 方案现在不是下一优先级。** 当前是类型 A（设备 idle 不发键），不是类型 B（Mac 抢了键）。同一固件在 Windows 上 idle 也很可能同样不发。未测 Windows，不要写「换 Windows 就能读绿键」。
23. **空目录 `tools/p240_phone_state/` 不是实现。**
24. **WeChat / Chrome 对 USB 有 user client ≠ 它们独占 HID。**

---

## 5. 厂商软件在 macOS 27 上的位置

| 软件 | P240 | 本机 macOS 27 |
|---|---|---|
| 无软件（系统 USB Audio/HID） | 音频可用；按键/LCD 本地 | **已实测，够用做听筒** |
| Plantronics Control Panel / Spokes / Hub | 手册与旧 Hub 列表依赖它做软电话/拨号盘 | EOL；公开要求停在旧 macOS；**不要装** |
| Poly Lens → **HP Poly Studio Desktop**（2026 现名） | 现行支持设备表无 Calisto/P240 | 官方支持到 macOS 26 Tahoe，无 27 |

结论：不是「还缺一个系统 USB 驱动」。音频已经通。按键/LCD 的官方宿主是 Hub 会话，不是 idle HID。Hub 3.25 **认识 AE04**，但本机 **未安装、未在 macOS 27 上跑过**；Studio 仍然不认这台。

---

## 6. 推荐架构（C 级，先不要实现 Agent）

```
P240
├── USB Audio In   16 kHz mono   → STT / realtime
├── USB Audio Out  16 kHz mono   → TTS（定向 UID ...:1，不改默认设备）
└── HID
    ├── 标准 LED Off-Hook：可置/清摘机态（可选，不是按键）
    ├── 标准按键输入：idle 不可用
    └── vendor FFA0/FFB0：未授权，未发送

第一版触发（绿/红的替代）：
  Mac UI / 另一 HID 按键 / 未来底座 Hook Sensor
        │
        ▼
p240-phone-daemon
  ├── Audio Session（已证明可行）
  ├── Phone State Machine（IDLE/READY/LISTENING/…）
  ├── Button Mapping（暂无 P240 键可映射）
  └── Agent Gateway Adapter   ← 下一阶段再接
```

Hook Sensor：绿/红不可靠，**第一版若要「拿起/放下」才需要外加底座**。现在不要做底座。  
Red 将来也只能结束 Voice Session，不能默认 cancel 远端 Agent 任务。

`p240-agent-phone` 可以立项，但第一刀只做：定向音频会话 + 非 P240 按键的开始/结束。不要阻塞在 vendor LCD。

---

## 7. 实机布局（以 owner 为准，不以手册为准）

- 正面：LCD、绿、红、`1–9 * 0 #`
- LCD 与绿/红之间：左右软键各 1（待机无标签）
- 左侧：Mute × 1
- 右侧：Volume + / Volume −
- **没有**独立 Speakerphone 键
- 待机 LCD：

```
plantronics
Calisto P240
```

---

## 8. 工具怎么用（复用，不要重写一套）

```sh
# 默认音频（确认没被改）
swift tools/p240_hid_probe/audio_volume_snapshot.swift

# 只读 HID 当前值
swift tools/p240_hid_probe/P240HIDSnapshot.swift

# 监听（共享）
tools/p240_hid_probe/p240-hid-probe artifacts/p240/hid-live.log

# 标准 LED（仅在已授权时；测完写 0）
tools/p240_hid_probe/p240-hid-led 6 1   # Off-Hook
tools/p240_hid_probe/p240-hid-led 6 0
tools/p240_hid_probe/p240-hid-led 7 1   # Ring，物理无效
tools/p240_hid_probe/p240-hid-led 7 0

# 定向播放（不改默认输出）
tools/p240_hid_probe/p240-play artifacts/p240/tone-1khz.wav

# 定向录音前先 list，确认 P240 索引
ffmpeg -hide_banner -f avfoundation -list_devices true -i ""
```

`build.sh` 目前只编 `p240-hid-probe`。LED / play / snapshot 要各自 `swiftc`。

---

## 9. 产物索引

| 路径 | 内容 |
|---|---|
| `docs/p240_usb_inventory.md` | USB/Audio/HID 库存 |
| `docs/p240_button_map.md` | 按键表 |
| `artifacts/p240/usb-descriptors.json` | libusb 枚举 |
| `artifacts/p240/usb-config-descriptor.bin` | 195 B config |
| `artifacts/p240/hid-report-descriptor.bin` | 730 B HID 描述符 |
| `artifacts/p240/hid-report-descriptor.decoded.json` | 解码 |
| `artifacts/p240/coreaudio.json` | 格式 / latency |
| `artifacts/p240/ioreg-subtree.txt` | IOService 子树 |
| `artifacts/p240/audio-defaults-before.json` | 测试前音频设备 |
| `artifacts/p240/hid-live.log` | idle 按键监听（无按键 RAW） |
| `artifacts/p240/hid-offhook.log` | Off-Hook=1 后；Hook Switch poll 1 |
| `artifacts/p240/hid-ring.log` | Ring=1 后无新 input |
| `artifacts/p240/cgevent-live.log` | 空（tap 未编过） |
| `artifacts/p240_mic_test.wav` | 第二次有效麦录 |
| `artifacts/p240_duplex_test.wav` | 全双工 |
| `artifacts/p240/tone-1khz.wav` / `tts-test.wav` | 定向播放素材 |

## 10. Codex 再调查：有协议适配空间，尚未救活按键

2026-09-12 21:37–21:40，本机 macOS 27.0 / 26A428，实际连接的 `047F:AE04`。
本节是对上述结论的补充；保留前轮记录，不把前轮用户听感当成本轮重新验收。

### 10.1 本轮真实测试

1. `p240-hid-snapshot` 成功打开当前设备，Hook Switch 初始为 0。当前无其他 P240 probe 进程。
2. 修正 `P240HIDProbe.swift`：按 IORegistry ID 避免重复 attach；不再丢弃连续相同 RAW；使用 callback 的 report ID；新增 `--seconds` 有限时监听。前轮 `watching 43 → 86` 不能作为两个 HID 节点的证据，源码在初始枚举及匹配回调中都会 attach 同一设备。本轮实测只有 **一个 registry ID，43 个 input elements**。
3. 编译成功后做 8 秒正对照：标准 LED Report 6 依次写 1、0，finally 再写 0；每次命令退出码 0。RAW 得到 `02 04 00 00`、`02 00 00 00`、`02 00 00 00`，probe 退出码 0，`raw_reports=3`。证明设备能够回报、macOS 与探针能接收；**来源为 host LED 写入，绝不是物理按键**。
4. 新增 `P240HIDFeatures.swift`，只调用标准 `IOHIDDeviceGetReport` 读取描述符声明的 Feature，不做 Feature SET。使用含 report ID 的精确长度，返回：

   | ID（十进制） | 长度 | 返回字节 | 判读 |
   |---|---|---|---|
   | 17 | 5 | `11 5E 04 02 00` | 读取成功；字段含义未由 P240 协议确认 |
   | 18 | 5 | `12 04 12 3C 05` | 同上 |
   | 23 | 5 | `17 06 00 00 00` | FFA0 Feature；不能把未知位猜成启用开关 |
   | 24 | 2 | `18 00` | FFA0 Feature |
   | 25 | 3 | `19 00 00` | FFA0 Feature |
   | 29 | 3 | `00 00 00` | API 成功，但首字节不匹配请求 ID；不认定语义有效 |

   初次用 64 B buffer，设备/API 返回了超出描述符长度的数据；已改为精确长度。超长尾部不作为协议证据，不据此推测设备内存或状态。
5. 默认音频仍为 DELL Slim Soundbar SB522A / MacBook Pro Microphone；本轮未改变默认音频。核验旧录音文件实际存在，分别为 10 秒、12 秒、16 kHz mono；未重新进行说话/听音验收。

证据目录：`artifacts/p240/recheck-20260912/`。主要文件为 `positive-control.log`、`features-exact.log`、`audio-defaults.txt`。本轮未安装厂商软件、未刷固件、未发送 vendor Output 或 Feature SET。尚未得到用户配合的新物理按键样本。

### 10.2 新找到的直接来源

- [Plantronics 官方开发者 Samples / SpokesWrapper3.0.cs](https://github.com/pltdev/Samples/blob/master/wrappers/SpokesWrapper3.0.cs)：变更记录明确增加 P240 拨号处理；代码从 `IDeviceListener.BaseButtonPressed` 取得 `DialedKey`，并提供 `SetDefaultSoftphone` 把 `CallRequested` 路由给指定应用。来电接口也描述向 P240 显示联系人名。这是 **SDK 层能力证据**，不是裸 HID 初始化实现，也不证明本机固件兼容。
- [Citrix 官方 HDX 2.3.100 修复记录](https://support.citrix.com/external/article/CTX228455/limited-release-hdx-realtime-optimizati.html)：记录 RHEL/CentOS 环境中 P240 与 CX300 通话时拨分机出现额外数字的问题。这说明存在 Linux 集成路径；不等于 macOS 可直接套用，也不等于无需厂商组件。
- [HP 托管的 P240 原厂手册](https://kaas.hpcloud.hp.com/pdf-public/pdf_9651786_en-US-1.pdf)：音频无需配套软件，完整功能受限；拨号、呼叫控制、显示与软电话兼容性有关。与“缺少软件会话/初始化”假说相符。
- [Linux 官方 hid-plantronics.c](https://github.com/torvalds/linux/blob/master/drivers/hid/hid-plantronics.c)：主要处理 usage 映射与事件差异；未找到 P240 专用拨号盘初始化序列。安装 Linux 本身不能视作修复方案。
- [CX300/P540-M 原作者实验](https://gist.github.com/probonopd/a93f65560de35ebba095f7c97a68db54)：存在同类老 USB 电话的初始化研究，但目标不是 P240，报告布局也不同。**没有向本机照搬其 Feature 命令。**

### 10.3 原结论需要收窄的地方

- “所有按键 sweep”应改成“列出的已测按键在已测状态下未读到事件”；原文自己也记载数字 0/2–9、Volume − 等未测。
- `ReportAvailableCalls=0` 是主机驱动计数观察，支持“驱动未见报告”；不是物理 USB 总线分析仪证据，不宜绝对表述“设备根本没发包”。本轮正对照确认接收链可工作，仍不能覆盖设备全部状态。
- “无 Drop usage”不证明红键没有实现：挂机可能编码为 Hook Switch 清零，或使用 vendor 通道。
- `IOHIDDeviceGetValue` 的 poll 不是独立 USB 抓包；不能用它与 RAW 的一致性当作两条独立总线证据。
- 旧工具重复注册、RAW 去重确实影响证据质量；但无法凭这两个 bug 解释全部零事件，不能宣布修复工具就修复设备。
- 新软件不列型号/系统版本，只证明没有该项官方支持证据；不能推出旧软件必然无法运行，或私有协议无法重建。本轮未验证旧厂商软件的实际兼容性。
- 软件限幅不能恢复设备端已经削波的音频；近讲问题需要调整距离，并实测设备内部音量/增益是否影响输入。

### 10.4 建议的抢救顺序与通过标准

**保留 C 作为已验证能力评级；协议抢救结论为“值得继续，未确认成功”。**

1. 使用已修正且通过正对照的 probe，用户配合一次绿键样本；只记录按键时刻与 RAW，不凭背光判断。若仍无报告，不重复 idle 全键扫描。
2. 寻找能明确针对 P240 的运行时初始化来源：旧 SDK/组件静态分析，或隔离环境中厂商软件正常工作时的 USB 抓包。关注插入 → 软件启动 → 会话注册 → 按键的差分，而不是继续随机写 LED。取证环境需要实际可用的安装包/系统及用户对该环境的选择；本轮未安装。
3. 只有找到可解释的运行时握手、对应型号与复原方式，才做 Mac 上的最小适配。单纯获得 `SetReport=OK` 不通过：需真实绿/红事件与用户按键一一对应，数字键重复输入无丢失，退出/重新插入后可重新初始化。
4. 若缺少协议来源，音频路线仍可先用 Mac 快捷键或语音触发。LCD、绿红、数字选 Agent 暂时不能列成已交付功能。Windows/Linux 在此可作为**协议取证环境**，并非建议永久迁移使用环境。

不建议为得到一个可用 AI 语音听筒而无限期投入协议逆向；但若目标正是老电话的实体按键体验，现在还没到判定报废的证据强度。

## 11. 最后一版厂商应用（2026-09-12，安装包已拆）

详见 [`p240_hub_reverse.md`](p240_hub_reverse.md)。证据在 `P240_mac/artifacts/protocol/`。

- 仍列出 Calisto 240 的最后一版是 **Plantronics Hub 3.25**（Mac **3.25.0** DMG；Windows exe SHA 对得上 winget `3.25.54307.37251`）。Poly Studio 不认这台。
- 公开 Spokes `DeviceCapabilities.csv` 只有 **AE01 / AE10 / AE11**。**Hub 自带 `PlantronicsDevices.xml` 有 `AE04`**，名称 Calisto 240，处理器与 AE01/AE11 相同：`LatteEvent` / `LatteCommand` / `LatteDeviceListener`。
- `LatteCommand::registerCommand` 在部分 `RegistrationType` 上会写：`FFA0/0x31`（Report 33，mode=2）、Feature `0xC9`（pipe ack）、Feature `0xCE`（display）。IncomingCall 的 LCD 名走 HID pipe **Report 3**，命令 **`0x0A`**，不是 Report 7。
- **未装 Hub，未发这些 vendor 包。** 完整 32 字节帧尚未还原到可复现。通过标准仍是：面板/铃变化 + 绿键 RAW 一一对应 + 可写回 idle。
