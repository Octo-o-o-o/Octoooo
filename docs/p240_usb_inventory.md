# Plantronics Calisto P240 — USB / Audio / HID inventory

> 结论与踩坑（后续 AI 先读）：[`P240_FEASIBILITY.md`](P240_FEASIBILITY.md)。  
> 实测时间：2026-09-12。本机 macOS Darwin 27.0.0（Apple Silicon）。  
> 方法：`ioreg`、CoreAudio、libusb/`pyusb` 只读枚举、HID Report Descriptor 解析。  
> 未拆机、未刷固件、未改 EEPROM、未装 Plantronics/Poly 软件、未改系统默认音频设备、未发送未知 USB control。  
> 原始转储：`artifacts/p240/`。

## 1. 设备身份

| 字段 | 实测值 |
|---|---|
| Manufacturer | Plantronics |
| Product | Plantronics Calisto P240 |
| VID | `0x047F` (1151) |
| PID | `0xAE04` (44548) |
| USB version (`bcdUSB`) | `0x0200`（USB 2.0） |
| Device speed | Full Speed 12 Mbps |
| Device class / subclass / protocol | `0 / 0 / 0`（class 在 interface 上定义） |
| Composite? | **是**。匹配 `AppleUSBHostCompositeDevice` |
| Configurations | 1 |
| Firmware / `bcdDevice` | `0x0028` |
| Serial | `AE040520220101000000000000001758` |
| Location ID | `0x02143300` |
| USB address | 16 |
| Bus / port path | bus 2，port `1-4-3-3`（经 USB2 hub） |
| Max packet EP0 | 64 |
| Power | 400 mA，bus-powered（`bmAttributes=0x80`） |

## 2. 拓扑（实测，不是预设）

```
P240  VID:047F PID:AE04  USB 2.0 FS composite
├── Interface 0  Audio Control          (class 1 / subclass 1)  EP: none（控制走 EP0）
│     owner: usbaudiod
├── Interface 1  Audio Streaming OUT    (class 1 / subclass 2)
│     alt 0: 0 endpoints（idle）
│     alt 1: EP 0x06 OUT Isochronous  32 B / 1 ms
├── Interface 2  Audio Streaming IN     (class 1 / subclass 2)
│     alt 0: 0 endpoints（idle）
│     alt 1: EP 0x86 IN  Isochronous  32 B / 1 ms
└── Interface 3  HID                    (class 3 / subclass 0 / protocol 0)
      EP 0x83 IN Interrupt  64 B / 4 ms
      owner: AppleUserUSBHostHIDDevice
      无 HID interrupt OUT；Output / Feature 走 control EP0
```

没有 CDC interface，也没有独立的 vendor USB interface。厂商私有能力全部叠在 HID vendor usage pages 上。

## 3. USB Audio

Audio class-specific 描述符（config extra）与 CoreAudio 一致：

| 方向 | USB terminal | USB 格式 | CoreAudio 设备 | 通道 | 采样率 | 位深 |
|---|---|---|---|---|---|---|
| Playback | Input Terminal = USB Streaming → Output Terminal = **Handset `0x0401`** | PCM，1 ch，**16-bit**，**16000 Hz** | `Plantronics Calisto P240` UID `...:1` | 1 | 仅 16000 | 设备 16-bit；CoreAudio 虚拟格式 32-bit float LPCM |
| Capture | Input Terminal = **Handset `0x0401`** → Output Terminal = USB Streaming | PCM，1 ch，**16-bit**，**16000 Hz** | `Plantronics Calisto P240` UID `...:2` | 1 | 仅 16000 | 同上 |

Isochronous `wMaxPacketSize=32` 正好等于 `16000 × 2 bytes / 1000 ms`，与 16-bit / 16 kHz / mono 对齐。

CoreAudio 补充（未改默认设备）：

- 系统默认输出仍是 DELL Slim Soundbar；默认输入仍是 MacBook Pro Microphone。
- P240 是两个独立 CoreAudio device（out `:1` / in `:2`），不是一个 aggregate。
- `bufferFrameSize=512` ≈ 32 ms @ 16 kHz。
- latency：input 26 frames + safety 26；output 18 + 18。
- 可用采样率列表只有 `16000`。没有 stereo、没有 48 kHz。
- USB terminal type 是 **Handset**，不是 Speakerphone。听筒 / 免提切换如果存在，更像设备内部路由，而不是第二条 USB audio 设备。本机无独立 Speaker 键。

### 3.1 Capture 实测（idle，未改默认输入）

2026-09-12 20:34，`ffmpeg -f avfoundation -i ":0"`，设备列表 `[0] Plantronics Calisto P240`。  
产物：`artifacts/p240_mic_test.wav`（10.00 s，16 kHz / 16-bit / mono / 320078 B）。

| 项 | 值 |
|---|---|
| 默认输入（录前/录后） | 仍是 MacBook Pro Microphone |
| LCD 静音图标 | 无 |
| 峰值 | 满幅（约 6.75–7.00 s 有 181 个 clip sample，0.113%） |
| 全程 RMS | 1528（4.66% FS） |
| 语音窗（0.25 s，RMS>200） | 17 / 40 |

结论：**待机即可从 host 打开 USB 麦**，不需要先按绿键 / 进通话态。近讲会削波；P240 无 CoreAudio 输入增益可调。`say -a '?'` 只列出 DELL Soundbar 与 MacBook Pro Speakers，**没有 P240**，TTS 需先落到文件再定向播放。

### 3.2 Playback 实测（idle，未改默认输出）

2026-09-12 20:42，`tools/p240_hid_probe/p240-play` 用 AudioQueue `kAudioQueueProperty_CurrentDevice` 指向 UID `...:1`。

| 素材 | 听感（owner） |
|---|---|
| `artifacts/p240/tone-1khz.wav`（2 s / 1 kHz / 文件内 volume=0.08） | 听筒里有细的「嘀——」 |
| `artifacts/p240/tts-test.wav`（3.52 s 英文 TTS） | 听筒里有英文 TTS |

默认输出录前/录后仍是 DELL Slim Soundbar。声音没有从显示器音响漏出。  
结论：**待机即可定向播放到听筒**，不需要先按绿键，也不需要把 P240 设为系统默认输出。

### 3.3 Full-duplex 实测（idle，未改默认设备）

2026-09-12 20:44：`ffmpeg` 从 `:0` 录 12 s，同时 `p240-play` 在约 t=1.0–4.5 s 播放 `tts-test.wav`。  
产物：`artifacts/p240_duplex_test.wav`（12.00 s，峰值 16.02% FS，0 clip，语音窗 18/48）。

| 时段 | 麦侧 |
|---|---|
| 0.00–0.75 s | 有语音（播放开始前） |
| 1.00–4.25 s（TTS 播放中） | 接近静音（RMS 约 6–37），未见明显播放回灌 |
| 6.00–10.00 s | 有语音，未削波 |

默认输入/输出录前录后未变。机器侧：**收发可同时打开**；播放期间麦没有把 TTS 录回去。  
owner 听感：听筒里**有 TTS**；说话时听筒里**没有自己的声音**（无硬件 sidetone）。若产品要侧音，需 host 回灌。

## 4. HID

Primary usage：Consumer Control (`0x0C / 0x01`)。  
`DeviceUsagePairs` 同时声明：

| Usage Page | Usage | 含义 |
|---|---|---|
| `0x000C` | `0x0001` | Consumer Control |
| `0x000B` | `0x0004` | Telephony Headset |
| `0xFFA0` | `0x0002` | Vendor（Plantronics-style 软电话/状态） |
| `0xFFB0` | `0x0005` | Vendor（大块 63-byte report，疑似 LCD/blob） |
| `0xFF99` | `0x0001` | Vendor（更多 feature/output） |

`DeviceOpenedByEventSystem = Yes`；`WindowServer` 已打开 `IOHIDEventServiceUserClient`。这是系统消费 HID，**不等于**用户态读不到。HID 已被 `AppleUserUSBHostHIDDevice` 认领，不是“只有厂商驱动才存在的接口”。

### 4.1 标准输入（按键候选）

Report 1（Consumer）：

- Volume Decrement `0x0C/0xEA`
- Volume Increment `0x0C/0xE9`

Report 2（Telephony Headset）：

| Usage | 名称 | 备注 |
|---|---|---|
| `0x0B/0x21` | Flash | relative |
| `0x0B/0x20` | Hook Switch | absolute，No Preferred State |
| `0x0B/0x2F` | Phone Mute | relative |
| `0x0B/0xB0`–`0xB9` | Phone Key 0–9 | relative |
| `0x0B/0xBA` | Phone Key Star | relative |
| `0x0B/0xBB` | Phone Key Pound | relative |
| `0x0B/0x24` | Redial | relative |
| `0x0B/0x07` | Programmable Button | relative |
| `0x09/0x01` | Button 1 | relative |

描述符里**没有** `Drop (0x26)`，也**没有** `Speaker Phone (0x2B)` 输入 usage。Speaker 键可能落在 Programmable Button / Button 1 / vendor report，不能预先认定。绿/红键同样必须靠 raw report 验证，不能只靠名字猜。

### 4.2 标准输出（LED，host 可写）

| Report ID | LED usage | 名称 |
|---|---|---|
| 5 | `0x08/0x09` | Mute |
| 6 | `0x08/0x17` | Off-Hook |
| 7 | `0x08/0x18` | Ring |
| 8 | `0x08/0x1E` | Speaker |
| 9 | `0x08/0x2A` | Hold |

2026-09-12 已发送：

- **Report 6 Off-Hook**：`SetValue` 1 → OK，再 0 → OK。发 1 后 GetValue/poll 见 Hook Switch=1，内核 `ReportAvailableCalls` 从 0 变为 1。绿键仍无新 USB report，LCD 只亮背光。
- **Report 7 Ring**：`SetValue` 1 → OK，再 0 → OK。owner 观察：LCD / 铃声 / 机身 **完全没变化**；`hid-ring.log` 无新 input report。

未发送 Mute/Speaker/Hold，也未发送 vendor report。

### 4.3 Vendor reports（只读结论）

- Report 3：32-byte Input **和** Output（`0xFFA0/0x30`）。Hub `HidPipeDataEncode` 的软电话命令块（来电名命令 `0x0A`）。**未写。**
- Report 33：4-byte Input **和** Output（`0xFFA0/0x31`）。Hub `setHIDPipeMode`。待机快照为 0。**未写。**
- Feature Report 23：含 `0xC9`（pipe ack）与 `0xCE`（enable display）。只读过 `17 06 00 00 00`。**未写。**
- Report 29 / 30：63-byte Input **和** Output（`0xFFB0`）。块大小像 LCD 文本或厂商通道。
- 另有 Feature reports 17–25，以及若干 vendor input（26, 27, 34, 35）。
- `MaxInputReportSize=64`，`MaxOutputReportSize=64`，`MaxFeatureReportSize=5`，`ReportInterval=4000` µs。

LCD 判断（第一阶段，未主动写）：

- 待机实测两行：`plantronics` / `Calisto P240`（设备自绘，与 USB 产品名一致）。
- 曾闪过 `fw 0028`，与 `bcdDevice=0x0028` 一致，固件自报，host 未写。
- 按键可改本地 UI（背光、音量数字、静音图标），host 收不到 HID。
- 标准 HID 没有 LCD usage；有大块 vendor IN/OUT。
- 当前判定：**A 为主（firmware 自管）+ C 潜在 vendor 通道未验证**。未发送任何 LCD/vendor output。

## 5. 其它观察

- WeChat / ChatGPT / Google Chrome 对这台 USB 设备有 `AppleUSBHostDeviceUserClient`。它们在看设备，但不等于独占 HID。
- `system_profiler SPUSBDataType` 在本轮后半段返回空（0 bytes）；USB 身份以 `ioreg` + libusb 为准。`SPAudioDataType` 正常。
- 未安装 Plantronics Hub / Poly Lens。当前枚举全部来自系统自带栈 + 只读 libusb。

## 6. 原始文件

| 文件 | 内容 |
|---|---|
| `artifacts/p240/ioreg-subtree.txt` | IOService 子树 |
| `artifacts/p240/usb-descriptors.json` | libusb 枚举 |
| `artifacts/p240/usb-config-descriptor.bin` | 完整 Configuration Descriptor（195 B） |
| `artifacts/p240/hid-report-descriptor.bin` | HID Report Descriptor（730 B） |
| `artifacts/p240/hid-report-descriptor.decoded.json` | 解码后的 collection/report |
| `artifacts/p240/coreaudio.json` | CoreAudio 格式 / latency |
| `artifacts/p240_mic_test.wav` | idle 下 P240 定向 10 s 麦录 |
| `artifacts/p240/tone-1khz.wav` | 低音量 1 kHz 听筒测试音 |
| `artifacts/p240/tts-test.wav` | 定向播放用英文 TTS |
| `artifacts/p240_duplex_test.wav` | idle 下边放 TTS 边录 12 s |

## 7. 仍未验证（不要和「没做过」的结论搞混）

已有结论见 [`P240_FEASIBILITY.md`](P240_FEASIBILITY.md)。这里只留尚未对比的细项：

- 静音图标亮着时，USB 麦是否硬件 mute（未静音时麦可录）
- Volume −、数字 0/2–9、长按（idle 预期与已测键相同，不必再扫）
- 标准 HID LED Mute / Speaker / Hold（Off-Hook / Ring 已试）
- vendor LCD/软电话通道（**未授权发送**）
