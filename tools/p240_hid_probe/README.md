# P240 HID / Audio probe

先读 [`docs/P240_FEASIBILITY.md`](../../docs/P240_FEASIBILITY.md)。不要重写一套监听，不要发 vendor report。

```sh
./build.sh
./p240-hid-probe [logfile]            # 共享；默认 artifacts/p240/hid-live.log
./p240-hid-probe --seize [logfile]    # --seize 不是 logfile
./p240-hid-snapshot
./p240-hid-led 6 0                    # 仅标准 LED；测完写 0
./p240-play artifacts/p240/tone-1khz.wav
```

`build.sh` 只编 probe。led / play / snapshot 需各自 `swiftc`。
LED 用 `IOHIDDeviceSetValue`，不要叠 `SetReport`。

2026-09-12 复核：probe 源码已按 registry ID 去重注册，并保留连续相同 RAW。
`--seconds 8` 可在 8 秒后自动退出；本轮编译产物位于
`artifacts/p240/recheck-20260912/p240-hid-probe`，旧的同目录二进制未替换。
新增 `P240HIDFeatures.swift` 只读描述符声明的 Feature，使用精确报告长度；
结果需区分 API 成功与报告内容有效，不能从未知位猜测写入命令。
