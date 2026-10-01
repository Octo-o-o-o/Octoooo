# 02 · 设备与 AI 服务清单（v0 起始盘点）

> **2026-09-13 状态说明**：以下库存、到货与接入断言保留原盘点日期。当前软件与实体证据分见 [文档索引](README.md)、[平台边界](profiles/r6-surfaces.md) 和 [固件入口](../firmware/README.md)；不能按旧“未到货/未接入”重新判断现状。

> **地位（2026-08-28 评审修订）**：本文各表是**人读盘点投影**，不是 schema 实例——
> 运行时 Provider 契约以 `docs/contracts/` 与 `devices.yaml` 为准；`integration_reliability`
> 已在机读清单启用。本文不因契约定稿而改写成已接入清单。
> 字段模型刻意薄（见 §1）：等真实需要时再向 GPT 方案的六维模型演进，不预先建满。
> `TBD` = owner 待补充，不做猜测。每格取值的证据档位默认为 `owner-declared`（口述盘点），
> 例外标注 `planned`（尚未到位/未验证）；`observed`（实测）档位待实机观察后升级。
> **历史盘点（2026-08-31，不代表当前接入状态）**：软件收口执行入口是 [10-no-tab5-readiness-IMPL-PROMPT.md](10-no-tab5-readiness-IMPL-PROMPT.md)。
> 已接入 Surface 只有 Web、Mac 通知、ntfy（receiver-only）与 Tab5 通用固件构建；Watch / Apple TV /
> 音箱 / 其他 ESP32 / 云 AI 服务均未接入，不宣称自动互通。编译或历史门禁不等于这些设备端到端交付。
> 既有 Agent × iOS/Android 同期终端是产品规划（[11-existing-agent-terminals-plan.md](11-existing-agent-terminals-plan.md)），
> 不是已接入清单；iPhone 13 mini 仅为 Pocket 场景举例，不表示已持有或已测试。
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

字段说明（2026-08-28 评审补，2026-08-31 对照现行契约）：`kind` 在 `devices.yaml` 已是显式列，
本文人读表仍按章节分组；表中 `A/B` 复合写法表示**候选路径待定**，机读清单须收敛为单值。
可靠度（`integration_reliability`）已在核心契约与 `devices.yaml` 启用；本文人读表仍不展开该列。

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
| `ipad-pro` | iPad Pro | no | touch/keyboard/voice | screen-large/audio | limited | automation（快捷指令/推送）| native app 技术上可行但后台约束高；现阶段主动选择 automation/receiver-only（03 R4）。本轮只要求浏览器访问，不要求装 Node；前台 Web 不承诺后台 push。WebKit 预演不是 Safari 真机。 |
| `matepad-mini` | MatePad mini | no | touch/voice | screen-medium/audio | limited | bridge/automation | HarmonyOS，生态封闭度 TBD。本轮只要求浏览器访问，不要求装 Node。 |
| `android-*` | 安卓手机/平板桶 | mostly | touch/voice | screen-medium/audio | limited | official-api/bridge | 型号 TBD。只装 companion 壳（`org.octoooo.r6.android`）。**不含**桌面智慧屏；后者见 §4 `gm800-smart-display`。docs/11 规划中的餐桌 Android Pad 仍是另一条可移动 Desk，不要和 GM800 并成一台。 |
| `iphone-pocket` | iPhone（Pocket 场景） | no | touch/voice | screen-small/audio | limited | native（planned） | **planned**。iPhone 13 mini 只作尺寸/单手举例，不是已持有或已测试声明。首期 iOS 原生终端目标，见 docs/11；持有、OS、账号、签名、推送、组网、最低版本均 TBD。当前未接入。 |
| `apple-watch` | Apple Watch | mostly（随身） | voice/crown | screen-tiny/haptic | none | receiver-only（推送）| 典型"只收轻通知"面；**当前未接入**，不宣称自动互通。 |

（owner 原盘点未列举 iPhone；上表 `iphone-pocket` 是 2026-08-31 产品场景，不是把持有情况改写成已确认。）

## 4. 环境与 IoT 设备

| id | 设备 | always_on | input | output | compute | integration（预判） | 备注 |
|---|---|---|---|---|---|---|---|
| `tab5-desk` | M5Stack Tab5 | planned：预期插电常驻（在途，到货后按实测升级） | touch/voice(双麦AEC)/camera/可接键盘 | screen-medium(5" 1280×720)/audio | none(MCU) | **native（planned）**（ESP32-P4 + C6，生态见 04 §2-§3；实机可用性待到货后补证据） | **首个目标 Surface**；项目缘起。通用固件已构建，硬件未到货，不等于实机端到端通过。当前执行入口是 docs/10，不以历史 S0/S1 编号作为进行中的施工阶段。 |
| `esp32-*` | 其他 ESP32 小设备 | yes | button/sensor | led/small-screen | none | native | 具体清单 TBD；当前未接入。 |
| `apple-tv` | Apple TV | yes | 遥控/voice | screen-large/audio | none | automation/receiver-only | 家中最大屏；AirPlay 为**候选**输出路径（能力与限制待验证）。**当前未接入**，不宣称自动互通。 |
| `speaker-*` | 智能音箱 | yes | voice | audio | none | bridge/hack | 品牌 TBD（决定集成上限）。**当前未接入**，不宣称自动互通。无屏音箱走这里；带屏桌面电器走 `gm800-smart-display`。 |
| `gm800-smart-display` | 国美云 GM800 安卓智慧屏 | **yes**（插电固定） | touch | screen-medium | none | native | 8″ 1280×800@160dpi，RK3566 GSI。身份 `form_factor=ambient` `mobility=fixed` `auth_class=weak`，独立 APK `org.octoooo.r6.display`。不是 `android-tbd`，也不走 Lock Task / Device Owner。系统休眠/旋转/双启动由设备侧已处理，软件不改。Linux 半边是另一台弱屏，见 `gm800-smart-display-linux`。 |
| `gm800-smart-display-linux` | 国美云 GM800 Ubuntu 智慧屏 | **yes**（插电固定） | touch | screen-medium | none | native | 与 Android 同机双系统。Ubuntu 22.04.5 arm64 无桌面；2026-09-21 `eth0` 已上网，Qt LinuxFB 探针已出图，空闲 PCM 已采。独立 `display-*`，标签「Anyvia 智慧屏 Linux」。方案见 [docs/plan/2026-09-21-gm800-linux-display-plan.md](plan/2026-09-21-gm800-linux-display-plan.md)。**能力门未整体通过，客户端未验收。** |

## 5. AI 服务

| id | 服务 | 推理接入形态（模型调用走各家 API/SDK/CLI；工具/上下文接入另走 MCP，见 04 §4） | 强项定位（owner 使用习惯） | 备注 |
|---|---|---|---|---|
| `ai-claude` | Claude / Claude Code | CLI(Agent SDK)/API | 主力：复杂推理、编码、长任务 agent | 额度宝贵，需省着路由 |
| `ai-codex` | Codex | CLI(exec)/API | 对抗评审、第二实现 | owner 既有 CLI 工作流成熟 |
| `ai-devin` | Devin CLI | CLI | 账户日/周额度进入用量投影；任务 hook 仍走外部桥 | 用量不再主动抓取（无官方账户级接口）；旧窗口标为历史采样 |
| `ai-grok` | Grok Build | CLI/API | 账户积分进入用量投影；任务施工仍走官方 `grok` | 用量经官方路径：`grok agent stdio` 的 `x.ai/billing`，或官方 CLI 登录态的 billing 接口 |
| `ai-gpt` | GPT (OpenAI) | App/API | 对话研讨、Realtime 语音 | 本项目方案讨论对象 |
| `ai-kimi` | Kimi | App/API | TBD | |
| `ai-glm` | GLM | App/API | 账户额度进入用量投影 | 用量经官方路径：`Z_AI_API_KEY` / `BIGMODEL_API_KEY` / `ZHIPU_API_KEY` / `ZHIPUAI_API_KEY` / `GLM_API_KEY` 或本机 key 文件，标签 GLM；无可用 key 则无窗口 |
| `ai-deepseek` | DeepSeek | App/API | 高性价比推理 | |

模型观（继承 GPT 方案 §30 并认可）：**所有 AI 都只是 Provider，任何一家都不成为系统本身**。
路由依据：任务类型 × 成本/额度 × 隐私 × 延迟。owner 全局工作流中已有
"按职能分工 + 配额回落"的成熟实践，可迁移为 AI Plane 的路由规则雏形。

## 6. 网络与数据（现状 TBD 项）

- 组网：家中设备与云服务器之间是否已有 Tailscale/WireGuard 级 mesh？（既有 Tailscale Serve/Funnel
  入口属于已有环境；本轮不改网络配置。TBD 只表示未把该环境写成产品契约，不表示未部署，也不授权改 Serve。）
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
   足以试验 GPT 方案 §24 Adaptive Surface 的主要形态；当前已点亮 Web Surface，Tab5 仍未到货，
  未授权把 Watch/TV/音箱写成已接入。
