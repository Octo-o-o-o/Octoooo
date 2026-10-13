# P240 按键实测

> idle 扫描已收口。结论与不要重复的实验：[`P240_FEASIBILITY.md`](P240_FEASIBILITY.md)。

监听：`tools/p240_hid_probe`，共享 open + exclusive seize + 20ms poll。  
内核计数：`IOHIDInterface.DebugState.ReportAvailableCalls`。

| Button | 物理现象 | Raw Report | HID Usage | Press / Release | macOS Capturable | 备注 |
|---|---|---|---|---|---|---|
| Volume + | 待机时点亮背光；LCD 音量数字变化；Mac 无音量 HUD | 无 | 描述符有 Consumer `0x0C/0xE9`，**本次未出现** | 未捕获 | **否（当前状态）** | 2026-09-12 seize 下仍 0 report；`ReportAvailableCalls` 保持 0；Mac 默认音量仍 6；P240 无 CoreAudio volume。判定：idle 下为 **device-side volume + LCD**，不是系统音量。 |
| Green / Call | 背光亮；无声；LCD 内容/LED 无其它变化 | 无（含 Off-Hook=1 后） | 发 LED Off-Hook=1 后 poll 见 Hook Switch=1；绿键本身未出现 Flash/新 report | 未捕获按/放 | **否** | 2026-09-12：标准 HID Report 6 Off-Hook=1，`SetValue` OK。probe 启动读到 Hook Switch=1；绿键仍只亮背光。`ReportAvailableCalls` 从 0→1，更像 LED 触发了一次摘机态上报，不是绿键。随后 Off-Hook=0 已复原。 |

| Red / Hangup | 背光亮；无声；LCD/LED 无其它变化 | 无 | 描述符无 Drop；Flash/其它未出现 | 未捕获 | **否（idle）** | 2026-09-12 seize 下 0 report；`ReportAvailableCalls` 仍 0。 |

| 1 | 背光亮；无声；LCD **未出现数字 1** | 无 | Phone Key 1 未出现 | 未捕获 | **否（idle）** | 待机不是本地拨号态。 |

| Mute | 背光亮；LCD **静音图标变化** | 无 | Phone Mute 未出现 | 未捕获 | **否（idle）** | 2026-09-12 seize 0 report。Mac/P240 CoreAudio mute 未变。未静音时 idle USB 麦可录到语音（见 `p240_mic_test.wav`）；静音图标亮时是否硬件 mute 尚未对比录。 |

| Speakerphone | 本机无独立按键 | — | 描述符无 Speaker Phone 输入 usage | — | — | owner 实测：左侧 1 颗 Mute，右侧 Volume +/−，侧面无第三键。与官方手册「侧面键 8」不符，以实机为准。 |

| * | 背光亮；LCD 未出现 * | 无 | Phone Key Star 未出现 | 未捕获 | **否（idle）** | 与数字 1 相同。 |

| # | 背光亮；LCD 未稳定出现 # | 无 | Phone Key Pound 未出现 | 未捕获 | **否（idle）** | owner 曾瞥到 `fw 0028`，与 USB `bcdDevice=0x0028` 一致，属设备自报固件，不是 host 写入。 |

| LCD 左软键 | 背光亮；待机主屏无变化 | 无 | 未捕获 | 未捕获 | **否（idle）** | LCD 与绿/红之间，左。待机无软键标签。 |

| LCD 右软键 | 背光亮；待机主屏无变化 | 无 | 未捕获 | 未捕获 | **否（idle）** | 与左软键相同。 |

未测：0、2–9、Volume −、长按。idle 下其余数字键预期与 1/*/# 相同，不再逐个消耗。

## LCD 待机画面（实测）

```
plantronics
Calisto P240
```

无 Menu/Mute 软键标签。曾闪 `fw 0028`。

## 实机按键布局（owner 观察，以照片+手感为准）

- 正面：LCD、绿接听、红挂机、`1–9 * 0 #`
- LCD 与绿/红之间：左右软键各 1（待机无标签）
- 左侧：Mute × 1
- 右侧：Volume + / Volume −
- **没有**独立 Speakerphone 键

