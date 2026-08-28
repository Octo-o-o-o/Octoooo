# 02 · 设备与 AI 服务清单（v0 起始盘点）

> **地位（2026-08-28 评审修订）**：本文各表是**人读盘点投影**，不是 schema 实例——
> 唯一规范的 Provider 清单 schema 待三份核心契约定稿（05 §0②）时另行定义。
> 字段模型刻意薄（见 §1）：等真实需要时再向 GPT 方案的六维模型演进，不预先建满。
> `TBD` = owner 待补充，不做猜测。每格取值的证据档位默认为 `owner-declared`（口述盘点），
> 例外标注 `planned`（尚未到位/未验证）；`observed`（实测）档位待 spike 后升级。
> **私有层标注**：本文含 owner 真实环境信息——公开快照时必须整体移出或替换为示例
> （参照 SayDo"私有开发 → 公开快照 + 隐私探针"发布模式）。建档：2026-08-28。

## 1. v0 字段模型（薄版）

每个 Provider 只记 7 件事：

| 字段 | 含义 | 取值示例 |
|---|---|---|
| `id` | 稳定标识（不用 IP） | `macbook-pro`、`tab5-desk` |
| `kind` | 类别 | computer / mobile / tablet / wearable / ambient / iot / cloud / ai-service |
| `always_on` | 是否 7×24 可达 | yes / no / mostly |
| `input` | 人可以从它输入什么 | keyboard / touch / voice / camera / button / none |
| `output` | 它能向人呈现什么 | screen-large / screen-small / eink / audio / notification / none |
| `compute` | 能否替系统干活（跑 agent/任务） | full / limited / none |
| `integration` | 预计集成方式（`integration_mode`） | native / official-api / bridge / automation / receiver-only / hack |

原则（继承 GPT 方案 §25 并认可）：集成方式分级是一级信息——
关键交互不路由到低可靠度 Provider。

字段说明（2026-08-28 评审补）：`kind` 由本文的章节分组体现，机读化（M2）时补为显式列；
表中 `A/B` 复合写法表示**候选路径待定**，机读化时收敛为单值或显式列表；
可靠度（`integration_reliability`）维度本文未启用，待契约定稿引入。

## 2. 计算与工作设备

| id | 设备 | always_on | input | output | compute | integration（预判） | 备注 |
|---|---|---|---|---|---|---|---|
| `macbook-pro` | MacBook Pro（主力） | no（随人移动） | keyboard/voice/camera | screen-large/audio | full | native | owner 主工作面，大多数 Intent 的发起地 |
| `mac-mini` | Mac mini（家中） | **yes** | —（常无人直接操作） | —（可外接） | full | native | 天然的 Home Core / 常驻 agent 宿主候选 |
| `win-desktop` | Windows 主机（家中） | TBD（可唤醒?） | keyboard | screen-large | full | native/official-api | 重算力 Worker 候选（GPU? TBD） |
| `cloud-*` | 云服务器 × N | **yes** | none | none | full | native | 台数/配置/用途 TBD；公网可达的中继与执行点 |

## 3. 移动与随身设备

| id | 设备 | always_on | input | output | compute | integration（预判） | 备注 |
|---|---|---|---|---|---|---|---|
| `ipad-pro` | iPad Pro | no | touch/keyboard/voice | screen-large/audio | limited | automation（快捷指令/推送）| native app 技术上可行但后台约束高；现阶段主动选择 automation/receiver-only（03 R4） |
| `matepad-mini` | MatePad mini | no | touch/voice | screen-medium/audio | limited | bridge/automation | HarmonyOS，生态封闭度 TBD |
| `android-*` | 安卓设备 | mostly | touch/voice | screen-medium/audio | limited | official-api/bridge | 型号 TBD；安卓可装常驻 app，可编程性最好的移动端 |
| `apple-watch` | Apple Watch | mostly（随身） | voice/crown | screen-tiny/haptic | none | receiver-only（推送）| 典型"只收轻通知"面 |

（iPhone 未在 owner 列举中出现——是否有 iOS 手机：TBD。）

## 4. 环境与 IoT 设备

| id | 设备 | always_on | input | output | compute | integration（预判） | 备注 |
|---|---|---|---|---|---|---|---|
| `tab5-desk` | M5Stack Tab5 | planned：预期插电常驻（在途，S0 后按实测升级） | touch/voice(双麦AEC)/camera/可接键盘 | screen-medium(5" 1280×720)/audio | none(MCU) | **native（planned）**（ESP32-P4 + C6，生态见 04 §2-§3；可用性待 S0/S1 实测） | **首个目标 Surface**；项目缘起 |
| `esp32-*` | 其他 ESP32 小设备 | yes | button/sensor | led/small-screen | none | native | 具体清单 TBD |
| `apple-tv` | Apple TV | yes | 遥控/voice | screen-large/audio | none | automation/receiver-only | 家中最大屏；AirPlay 为**候选**输出路径（能力与限制待验证） |
| `speaker-*` | 智能音箱 | yes | voice | audio | none | bridge/hack | 品牌 TBD（决定集成上限） |

## 5. AI 服务

| id | 服务 | 推理接入形态（模型调用走各家 API/SDK/CLI；工具/上下文接入另走 MCP，见 04 §4） | 强项定位（owner 使用习惯） | 备注 |
|---|---|---|---|---|
| `ai-claude` | Claude / Claude Code | CLI(Agent SDK)/API | 主力：复杂推理、编码、长任务 agent | 额度宝贵，需省着路由 |
| `ai-codex` | Codex | CLI(exec)/API | 对抗评审、第二实现 | owner 既有 CLI 工作流成熟 |
| `ai-grok` | Grok | CLI/API | 实施/施工 | owner 既有 CLI 工作流成熟 |
| `ai-gpt` | GPT (OpenAI) | App/API | 对话研讨、Realtime 语音 | 本项目方案讨论对象 |
| `ai-kimi` | Kimi | App/API | TBD | |
| `ai-glm` | GLM | App/API | TBD | |
| `ai-deepseek` | DeepSeek | App/API | 高性价比推理 | |

模型观（继承 GPT 方案 §30 并认可）：**所有 AI 都只是 Provider，任何一家都不成为系统本身**。
路由依据：任务类型 × 成本/额度 × 隐私 × 延迟。owner 全局工作流中已有
"按职能分工 + 配额回落"的成熟实践，可迁移为 AI Plane 的路由规则雏形。

## 6. 网络与数据（现状 TBD 项）

- 组网：家中设备与云服务器之间是否已有 Tailscale/WireGuard 级 mesh？（TBD——决定远程可达性方案）
- NAS / 集中存储：是否存在？（GPT 方案多处假设 NAS；owner 列举中未出现，**不假设存在**）
- 智能家居：是否已有 Home Assistant / Matter 设备？（owner 列举了音箱/Apple TV，
  但未提灯/传感器等；物理世界一层 v0 不做，见 05）

## 7. 从这份清单读出的三个当前假设（待证，2026-08-28 评审改判）

1. **常驻算力大概率充足**：Mac mini（7×24）+ 云服务器若干——"总有一个大脑在线"
   在云服务器可用性确认（§6 TBD）后方可视为成立。
2. **输入无处不在，输出严重割裂**：几乎每台设备都能发起语音/文字输入，
   但输出各自为政（各设备通知互不知晓已读状态）——统一 Activity 语义是最高杠杆点。
3. **Surface 光谱覆盖面广**：从 screen-large（Mac/TV）到 audio-only（音箱）、
   haptic（Watch）、MCU 屏（Tab5），另有 eink 候补（当前清单中尚无 eink 设备）——
   足以试验 GPT 方案 §24 Adaptive Surface 的主要形态；但 v0 只需先点亮其中一块非传统屏（Tab5）。
