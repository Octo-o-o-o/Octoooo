# 04 · 生态调研：可站的肩膀

> 证据档位（2026-08-28 评审改为四档，定义见 06 术语表）：`[存在]` → `[上游声明支持]` →
> `[本项目实机构建通过]` → `[端到端通过]`；断言只能标实际达到的档位。
> `[待核]` = 来自 GPT 方案或旧知识，未独立核实，采用前需查证。检索日期：2026-08-28。
> 结论先行：**owner 想要的"不重新造轮子"路线，生态供给是够的**——连接层、设备端、
> 物理世界、AI 工具协议四块都有现成件；真空在 Activity 统一已读语义、个人呈现路由策略与
> 决策留痕（Decision Ledger）三层（恰是 03 §4 裁定要自建的三件）。

## 1. OpenClaw —— 连接与网关层的参考架构 [存在]

开源（MIT）个人 AI 助手平台；前身于 2025-11 发布，2026-01 定名 OpenClaw，此后生态爆发
（历史表述依 2026-08-28 评审按官方资料修正）。官方资料可确认的设计：
单一 Gateway（WebSocket 控制面）统一管理多渠道与 client/node、设备以配对模型接入并带授权审批。
在此之上，本项目**拟借鉴的抽象**（我们的目标形态，未逐项核对其源码实现）：
消息规范化为统一格式、渠道以 adapter/插件形态接入、事件在渠道与节点间路由。
另注：其官方架构明确事件流"不重放、gap 后刷新状态"——可靠投递同样不是白捡的（关联 05 S3 的取舍）。

对本项目的用法（owner 2026-08-28 裁定）：**参考项目，不是预设底座**。
具体借鉴哪一层（只抄概念 / 兼容其 node 协议 / 引为可选组件）是待决问题 Q1（见 05）。
风险记录在案：迭代快、破坏性变更多（owner 亲历），深度绑定有维护税。

- 官方：https://openclaw.ai/ · 架构文档：https://docs.openclaw.ai/architecture
  （S2 执行时记录所核版本/commit）

## 2. ESP32 设备端组件 [存在；对 Tab5 的可用性未验证]

**两个组件角色不同，不可互换**（2026-08-28 评审 A8 修正——早先版本曾把两者并列为同类路径）：

- **esp-openclaw-node**（Espressif 官方，ESP Component Registry v1.0.0）[存在]：
  ESP-IDF 组件，实现 OpenClaw 的 **node 协议**（challenge、签名握手、node 调用），
  让 ESP32 应用作为 OpenClaw Node 经 WebSocket 接入 **OpenClaw Gateway**。
  它**不是**可连接任意裸 WS server 的通用客户端——因此它只服务 Q1 的协议兼容路线（05 S1 的 Q1-B）。
  https://components.espressif.com/components/espressif/esp-openclaw-node/versions/1.0.0/readme
- **ESP-Claw**（M5Stack 官方发起）[存在]：受 OpenClaw 启发、在芯片本地运行的 agent 框架
  （本地事件响应 + LLM 决策 + 本地执行），已支持 CoreS3 等 ESP32-S3 板。
  它是**设备端本地 agent**，不是 gateway-node adapter——对本项目仅作设备端能力参考，
  不在 S1 实验路径中。
  https://github.com/m5stack/ESP-Claw ·
  报道：https://www.cnx-software.com/2026/04/23/espressif-systems-esp-claw-framework-builds-local-ai-agents-for-esp32-devices/
- 社区实现另有 openclaw-esp32、WireClaw 等多条路线（参考实现，不代表官方支持）：
  https://github.com/akdeb/openclaw-esp32 · https://dronebotworkshop.com/wireclaw/

对 **ESP32-P4**（Tab5 主控）的适用性当前只到 `[存在]` 档：组件注册表的 target 声明
不等于与 Tab5 的 BSP、屏幕栈和 C6 网络协处理器能共同工作——P4 **无原生 Wi-Fi**，
联网须经 C6 走 Wi-Fi remote/expansion 栈，这是真实的适配面而非细节；Tab5 亦有过
显示/触摸驱动修订记录。升级到 `[实机构建通过]` 由 05 的 S0/S1 实测完成。

## 3. M5Stack Tab5 硬件规格 [上游声明支持]

首个目标 Surface 的硬件底子好于预期，是一台天生的"AI 终端"：

- ESP32-P4（RISC-V 双核 360MHz，16MB Flash + 32MB PSRAM）+ ESP32-C6 无线协处理器；
- 5 英寸 1280×720 IPS 触摸屏（LVGL v9 生态成熟）；
- ES8388 codec + ES7210 双麦阵列（回声消除）+ 1W 扬声器——语音输入输出硬件齐备；
- 2MP MIPI-CSI 摄像头、USB Host、RS485、M5-Bus 扩展、可拆卸 NP-F 电池、可外接 CardKB 键盘；
- 社区已有终端模拟器/多屏 demo 项目可参考（如 Jasionf/M5Stack-Tab5）。

https://docs.m5stack.com/en/core/Tab5 ·
https://shop.m5stack.com/products/m5stack-tab5-iot-development-kit-esp32-p4 ·
https://github.com/Jasionf/M5Stack-Tab5

## 4. 其余版图（结论式）

| 领域 | 现成件 | 本项目态度 |
|---|---|---|
| AI 工具/上下文接入 | **MCP**（该领域的广泛采用协议，owner 日用） | AI host 接入工具、数据与可调用能力的优先协议；**模型推理**由各 provider 的 API/SDK/CLI 承担，不经 MCP（2026-08-28 评审 A9 修正层次） |
| 物理世界 | **Home Assistant**（+ Matter/Thread/Zigbee） | GPT 方案 §29 正确：将来整个物理层只做一个 HA adapter，绝不自建智能家居平台；v0 不接 [待核-现状版本] |
| 私有组网 | Tailscale / WireGuard | 默认答案；owner 环境现状 TBD（02 §6） |
| 任务持久化 | SQLite 队列 / 各语言 durable queue 库 | 用现成件，不自写调度器 |
| 消息推送（封闭设备兜底） | APNs 途径（Bark 类）/ ntfy 等 | receiver-only 级设备的默认通路 [待核-选型] |
| Capability 描述理论 | W3C WoT（Thing/Property/Action/Event） | 借概念不绑规范（GPT 方案 §6 的"WoT-inspired, not WoT-bound"成立）[待核] |
| 设备车队管理 | ThingsBoard / OpenRemote | 仅作参考阅读；个人尺度用不上 [待核] |
| SaaS 自动化 | n8n / Activepieces | 作为一种 Provider 接入，不进核心 [待核] |

## 5. 同类项目扫描结论 [评估判断]

扫描方法与限度（2026-08-28）：本轮为**有限扫描**——少量英文 web 检索
（关键词围绕 personal AI orchestration / multi-device / unified inbox / OpenClaw 生态），
未系统遍历 GitHub topic 或非英文社区；**结论不构成不存在性证明**。
在此限度内：以"个人多设备 AI 编排"为完整命题的开源项目未发现直接同类
（OpenClaw 最接近，但其重心是**消息渠道**与 agent 运行时，Activity 统一已读语义、
跨设备呈现路由、决策留痕这几层未见覆盖）。
这既是机会（真空可能存在），也是警示（此前无人做成，需警惕 03 §2 列的历史死因）。
判断有效期短——此领域月度出新，M0 方案定稿前应再扫一轮并记录方法。
