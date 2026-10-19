# Octoooo 设备固件

每种板卡单独构建；复用网关契约、设备身份与配对授权，不复用其他芯片的二进制或屏幕坐标。

当前四设备界面包含个人事项只读摘要、HITL 待处理提醒和已授权用量。GM800、Tab5、AI Passport 直接读取各自获准的 v3 摘要；微雪通过独立配对的 USB 伴随程序读取相同投影。摘要仅保留共享名称、状态和原版本，连接、许可或短期显示租约失效后清除旧内容。提醒的“已读”同步不代表批准工具执行。

语音待命页显示待处理提醒数量，录音期间不自动切换页面。GM800、Tab5 有提醒入口；Passport 待命时长按上查看提醒、长按下查看摘要；微雪轻点左右切换语音、摘要、提醒和用量。各设备录音上限均为 180 秒，录音动效必须跟随实际麦克风电平。

| 设备 | 固件入口 | 当前边界 |
|---|---|---|
| M5Stack Tab5 | [tab5](tab5/README.md) | ESP32-P4 + C6，横屏触摸、语音及 SD 媒体；真机抓屏见该目录「真机抓屏」；实机历史见该目录 |
| FoloToy AI Passport | [ai-passport](ai-passport/README.md) | ESP32-C3，240×320、三个按键；2026-09-12 已刷入、配对及真实用量同步；修正版物理体验待验 |
| Espressif ESP-Mosaico | 已归档 → [../artifacts/mosaico-firmware/](../artifacts/mosaico-firmware/ARCHIVE.md) | 设备已退货（2026-09-29）；源码保留于归档目录，IDF master v6.2.0 编译已过，真机未验证 |
| Waveshare ESP32-S3-Touch-AMOLED-1.75C | [round-175c](round-175c/README.md) | USB 摘要与项目语音候选；录音、转写、确认发送和回复仍须逐项实机验收 |

## 微雪项目的整合结论（2026-09-12）

建议统一到 Octoooo 的产品、身份、数据协议和设备管理体系；分阶段迁移，保留板级工程与适合圆屏的 UI。当前不能通过合并目录直接达到功能统一。

本次核对的正式源码：`~/WorkSpace/esp32/waveshare-ESP32-S3-Touch-AMOLED-1.75C/experiments/round-agent-monitor`，干净 HEAD `150ffae`（Add scoped project and work-topic voice queries）。父目录是设备实验资料库，`experiments/octoooo-mini` 是早期实验，`round-agent-monitor-project-voice` 是另一工作目录；正式迁移应以确认过的产品仓库为来源。

现有实现是 Aindle `snapshot.v2` → Python collector/bridge → USB RGB565 画面或 LAN 取图，USB 同时承担触摸回执与录音。`mini/host/protocol.py` 是自定义二进制帧协议，不是 Octoooo 的 WebSocket。`voice_bridge.py`、`broker.py` 还维护 Claude 问题绑定、确认回执、历史和项目/主题定向语音。README 明确完整 Octoooo 配对尚未实现。

应共享的内容：

- Octoooo 网关的设备配对、独立 token、scope、撤销和重连；每台设备独立身份。
- Activity、quota 的含义与新鲜度；未知用量不能当成零，离线不能当成完成。
- 经明确授权的 Agent 回程接口，以及可追溯的请求、确认和结果。

应保留为板级或专属模块的内容：

- 微雪 CO5300/CST9217、466×466 圆屏、触摸/BOOT、电源、ES8311 音频和 ESP32-S3 内存配置。
- 圆屏分组与分页、表盘、息屏、PTT 和唤醒手势。
- 现有 USB/LAN 恢复链路，至少保留至正式网络 Surface 完整验收。
- 原固件、备份、问题历史数据库、hook 和当前服务配置，不复制进公共固件或清理掉。

迁移顺序建议：

1. 先让现有 bridge 成为有独立身份的 Octoooo Surface，替换数据输入，保留已跑通的设备传输和圆屏渲染。
2. 将 Claude 确认与定向语音通过正式适配器接入；逐项验证过期、重连、撤销、取消、多题、完整内容呈现和精确一次回执。
3. 稳定后再抽取 C 端公共协议库，并按需要新增 `firmware/waveshare-1.75c` 原生 WebSocket 路径。没有必要为仓库整齐而提前改写已经可用的整条链路。

不能直接替换的关键差异：微雪已有受支持的 Claude AskUserQuestion 真回程，而当前 Tab5/Passport 固定回复只进入 `test-inbox`。直接把微雪改成 Tab5 UI/协议客户端会损失能力；也不能把测试回复改接真实 Agent 来假装兼容。

本次只完成评估。未改微雪源码、Git 历史、hook、运行服务或固件。正式迁移的验收应覆盖真实多来源数据、未知/旧数据、圆屏分页、真实 PTT、项目范围、Claude 多题回程、取消、USB/LAN 断线恢复与历史持久化，并分别记录软件与物理设备结果。
