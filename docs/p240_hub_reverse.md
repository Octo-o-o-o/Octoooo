# P240 — 最后一版厂商应用与离线逆向

> 2026-09-12。按 owner 要求找「还支持 Calisto 240 的最后一版应用」并逆向。  
> **未安装** Hub / Lens / Studio。**未向设备发送 vendor Output / Feature SET。**  
> 安装包已由 owner 提供，并在 `P240_mac` 里只做 expand / 字符串 / 反汇编。

结论先看这里；十六问与踩坑仍以 [`P240_FEASIBILITY.md`](P240_FEASIBILITY.md) 为准。

---

## 1. 安装包身份（已哈希）

| 文件 | SHA-256 | 身份 |
|---|---|---|
| `P240_mac/artifacts/protocol/PlantronicsHubInstaller.dmg` | `eed83a70e05dde51ead7ae7bbd1c013864a8fd994cd1b576dd06de8b64524948` | Mac Hub **3.25.0**。Developer ID `Plantronics, Inc. (SKWK2Q7JJV)`，公证时间戳 2022-12-10，stapled ticket |
| `P240_mac/artifacts/protocol/PlantronicsHubInstaller.exe` | `e386741608604faea8ebb51c8c6bcdbf5493ff006968f0234751745e5ec5cd4c` | Windows Hub 最后一版（winget `3.25.54307.37251`，约 2023-11 / 2024-05 线） |

Mac 包签名摘录：`codesign` Authority 链到 Apple Root CA；pkg 内 `Spokes3G.framework` 是 **x86_64** Mach-O（Apple Silicon 上若真跑，要走 Rosetta；本轮没跑）。

拆包位置（不要当已安装）：

- Mac：`P240_mac/artifacts/protocol/mac-expanded/`
- Windows x64 MSI 内容：`P240_mac/artifacts/protocol/msi-x64/`

---

## 2. 设备表：公开 SDK 没有 AE04，Hub 二进制有

公开 Spokes [`DeviceCapabilities.csv`](https://github.com/pltdev/Samples/blob/master/wrappers/DeviceCapabilities.csv) 里叫 Calisto 240 / P240 的只有 **AE01 / AE10 / AE11**。那张表**没有** `AE04`。

Hub 自带的 `PlantronicsDevices.xml`（Mac `Spokes3G.framework` 与 Windows `msi-x64/` **同一份**）纠正了这件事：

| ProductId | UsagePage | Name | Handler |
|---|---|---|---|
| `AE11` | `FFA0` | Calisto 240 | `LatteEvent` / `LatteCommand` / `LatteDeviceListener` |
| `AE01` | `FFA0` | Calisto 240 | 同上 |
| **`AE04`** | **`FFA0`** | **Calisto 240** | **同上** |

`AE02` / `AE03` 在同一张表里叫 **Cinnamon**（`FFA2` + `BaseHostCommand2`），**不是** P240。  
Hub XML **没有** SDK 里的 `AE10`。

所以：

- 「SDK CSV 没有 AE04」≠「Hub 不认这台」。
- 本机 `047F:AE04` 在 **Hub 3.25 设备表里就是 Calisto 240**，和 AE01/AE11 **同一套 Latte 处理器**。
- 这仍**不能**推出「在 macOS 27 上装 Hub 就能 attach」。表项存在 ≠ 进程能跑、能独占 HID、能过公证/Rosetta。未装、未测。

---

## 3. Hub 控制模型（会话，不是 idle 键盘）

Hub 对软电话暴露的不是裸 HID，而是本机服务：

- REST：`https://127.0.0.1:32018/Spokes`（字符串 `IncomingCall` 在 `Spokes3G` 里）
- Windows 另有 COM：`Plantronics.COMSessionManager`

应用侧流程（官方示例 + 二进制符号一致）：

1. `Device.attach`
2. `Plugin.register` / `DeviceRestService::SendRegisterCommand(..., eRegistrationType)`
3. **`IncomingCall(contactname)`** → `CallManager::processIncomingCall` → 显示层 `setCallerId` → **HID pipe 发主叫名**
4. 再 `answerCall` / `terminateCall` / mute / hold
5. 数字键走 `DialedKey` / `CallRequested`，不是 Telephony Report 2

这解释了已做实验：idle 绿/红/数字 0 USB 包；标准 Ring LED 物理无效；Off-Hook LED 只能置摘机态。

---

## 4. Latte `registerCommand` 会写哪些 HID usage

`LatteCommand::registerCommand` 先调 `BaseHostCommand::registerCommand`。成功后，仅当 `RegistrationType` 落在位掩码 **`0x2022`**（类型 **1 / 5 / 13**）时，依次虚调用：

| 顺序 | 符号 | 实参 | 落到本机描述符 |
|---|---|---|---|
| 1 | `setHIDPipeMode` | `HIDPipeMode = 2` | Output **Report 33**，`FFA0/0x0031`，4×8 bit。`setHIDPipeModeBase`：先探测 usage `0x31`，再 `setOutputValue(0x31, mode)` |
| 2 | `setEnableHIDPipeAck` | `true` | Feature **Report 23** 里的 **`FFA0/0x00C9`**（1 bit） |
| 3 | `setEnableDisplay` | `true` | Feature **Report 23** 里的 **`FFA0/0x00CE`**（1 bit）。实现是 `setFeatureUsage(0xCE, bool)` |

Report 23 本机只读过：`17 06 00 00 00`。描述符把 `0xB5 / 0xCF / 0xC9` 和 `0xCE` 打在同一 Feature 里；**不要**把 `0x06` 猜成「Ack 已开」或「Display 已开」。未做 Feature SET。

Report 33 快照值曾为 0。未写。

`initSignOnExclusive` 推 `0x8D` / `0x8F` 更像通用 sign-on，**不一定是 Latte**。不要当 P240 握手。

---

## 5. IncomingCall 之后：HID pipe，不是 Report 7

LCD / 主叫名不走标准 Ring LED，走 vendor **HID pipe**：

- 通道：Output **Report 3**，`FFA0/0x0030`，32 字节（本机 inventory 已标为软电话命令块）
- 编码器：`HidPipeDataEncode::sendmsg(HIDPipeCommand, vector<uint8>)`
- 来电名字：`SendCallerName` → 内部 `packnam(GUID, wchar)` → **`HIDPipeCommand = 0x0A`**
- 友好名：`SendFriendlyName` → **`0x0B`**

同一编码器里还能看到（只作静态对照，未发）：

| 方法 | `HIDPipeCommand` |
|---|---|
| `SetLocale` | `0x06` |
| `SetDateTime` | `0x07` |
| `SetPresence` | `0x08` |
| `SetMultiCallState` | `0x09` |
| `SendCallerName` | `0x0A` |
| `SendFriendlyName` | `0x0B` |
| `SetDateTimeFormat` | `0x0C` |
| `SetDefaultSoftphone` | `0x0D` |
| `SetSoftphoneName` | `0x0E` |
| `SetDfuData` | `0x11` |

`sendmsg` 会先组约 9 字节头（含命令号、长度，以及常量 `0x01FF`），再拼 payload。**完整 32 字节帧还没还原到可以安全复现的程度。**  
数字键回收走 `LatteCommand::SetDialedKey` / `DialedKeyArrival` / `onHIDPipeEventReceived`，依赖 pipe 已打开。

---

## 6. 和本机实验的对应

| 已做 | Hub 模型怎么解释 |
|---|---|
| idle 绿/红/数字无 USB 包 | 设备在等 **register + Incoming/OutgoingCall**（以及 HID pipe mode），不是 HID 键盘 |
| Off-Hook LED 能置 Hook Switch=1 | 标准 Telephony LED；Hub 的「通话」是 CallCommand，不是只写 Report 6 |
| Ring LED 物理无效 | 响铃/LCD 走 IncomingCall + HID pipe `0x0A`，不是 Report 7 |
| Feature 23 能读 | 含 Display / PipeAck 位；未写，语义未确认 |
| 公开 SDK 无 AE04 | 那张 CSV 过时；Hub XML 有 AE04 |

**仍然没有**一份已验证、可复原的 vendor 字节序列。`SetReport=OK` 不算通过。

---

## 7. 本轮明确没做

- 未安装 Hub（也未改 login item / 后台服务）
- 未向 P240 发送 Report 33 / Report 3 / Feature 23 SET，也未发 `0x8D`/`0x8F`
- 未在 macOS 27 上运行 Hub 进程，因此 **不能**声称「3.25 能 attach AE04」
- 未还原 IncomingCall 的完整 32 字节帧

通过标准（若以后要真机握手，需单独授权）：

1. IncomingCall 等价序列后面板 / 铃 / LCD 有变化  
2. 绿键 RAW 与按下一一对应  
3. 退出后能写回 idle（Report 33 / Feature 23 / 通话态可复原）
