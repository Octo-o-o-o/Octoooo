# [输入存档] Personal Computing Fabric v1.1（GPT 方案原文）

> **地位**：这是 owner 与 GPT 于 2026-08 前后讨论后，由 GPT 产出的架构方案原文，**原样存档**。
> 它是 Octoooo 项目的重要**参考输入**，不是定案。对它的逐条评估见
> [../03-assessment.md](../03-assessment.md)；本项目采纳/拒绝了其中哪些内容，以评估文档与后续 ADR 为准。
> 存档日期：2026-08-28。除本头部说明外，以下为未经修改的原文。

---

# Personal Computing Fabric v1.1
## 一套可从"只有一台手机"伸缩到"拥有几十种设备、AI、服务器与物理终端"的个人计算基础设施
---
# 0. 一句话定义
**Personal Computing Fabric（个人计算织网）**是一套以"人的意图"为中心的个人计算基础设施。
它把不断出现和消失的：
* 手机
* 平板
* 电脑
* 家庭服务器
* NAS
* 云主机
* AI 模型
* Agent
* 智能家居
* ESP32 / IoT
* 电子墨水屏
* 可穿戴设备
* 汽车
* 机器人
* 3D 打印机
* 摄像头
* 传感器
* 网络设备
* SaaS 服务
统一抽象为可动态发现的 **Capability Provider**。
系统根据：
* 用户当前的 Intent
* 可用 Capability
* Context
* Permission / Policy
* 数据所在位置
* 计算资源
* 风险
* 成本
* 当前正在使用的设备
自动决定：
> **在哪里执行、由谁执行、需要哪些数据、是否需要确认、失败以后如何恢复，以及结果应该出现在什么设备上。**
用户不再需要思考：
> "这件事情应该在哪台设备上做？"
只需要表达：
> **"我要做什么。"**
---
# 1. 产品愿景
最终体验应该接近：
> **Your devices become one computer.**
不是把所有设备镜像成同一个屏幕，而是：
> **所有设备共同组成一台动态变化的个人计算机。**
一个只有 iPhone 的用户，可以使用这套系统。
一个拥有：
* 手机
* Mac
* 家庭服务器
* NAS
* Home Assistant
* AI 眼镜
* 汽车
* Tab5
* Kindle
* 机器人
的用户，也使用**同一套核心架构**。
区别只在于：
> 后者拥有更多 Capability。
---
# 2. 十四条核心原则
整个项目的所有架构决策都应符合这些原则。
## 2.1 Capability-driven
系统不应该围绕具体设备编写逻辑。
错误：
```text
if device == Tab5
if device == Kindle
if device == iPhone
```
正确：
```text
这个 Provider 能做什么？
```
---
## 2.2 Device-agnostic
品牌和型号只是 Provider Metadata。
系统核心不应该依赖：
* Apple
* Huawei
* M5Stack
* Xiaomi
* Amazon
* Microsoft
任何一家厂商。
---
## 2.3 Context-aware
同一个结果在不同场景下应该以不同方式呈现。
例如：
用户坐在 MacBook 前：
```text
→ MacBook
```
用户走路：
```text
→ Watch / Passport / Earbuds
```
用户正在开车：
```text
→ Audio only
```
用户正在阅读：
```text
→ 不打扰
```
---
## 2.4 Policy-governed
AI 不能因为"能做"就自动去做。
必须经过：
```text
AI proposes
Policy decides
Capability executes
Audit records
Human controls
```
---
## 2.5 Durable by default
任务不能因为：
* Mac mini 重启
* Worker 掉线
* Core 进程退出
* Wi-Fi 暂时中断
就消失。
Task 必须是持久化的一等对象。
---
## 2.6 Control Plane / Data Plane 分离
控制面传：
```text
Task
Metadata
Reference
URI
Policy
```
大文件走独立数据面。
绝不能让：
* MQTT
* WebSocket
* Event Bus
* Core API
承担数 GB 文件传输。
---
## 2.7 Every decision is explainable
系统必须能够回答：
> 为什么刚才选择了 Windows Worker，而不是 Mac mini？
而不是只返回：
> "AI 决定的。"
---
## 2.8 Continuity-first
用户在：
```text
Phone
→ Tablet
→ Mac
→ Tab5
```
之间移动时：
**Session 不应该重新开始。**
---
## 2.9 Local-first, not local-only
私人数据、家庭设备、Personal Memory 优先本地。
但云计算、公共 API、模型服务可以正常参与。
---
## 2.10 Cloud-capable, not cloud-dependent
互联网断开：
* 本地家庭自动化继续
* 基础设备控制继续
* 本地 Task 可以继续
* 已缓存信息仍能显示
---
## 2.11 Gracefully degradable
系统应该允许能力消失。
例如 Windows Worker 关机：
```text
Windows capability disappeared
↓
Router recalculates
↓
Mac mini / Cloud fallback
```
而不是整个系统报错。
---
## 2.12 Progressively extensible
用户增加设备：
```text
+ Watch
+ Home Assistant
+ NAS
+ Tab5
```
系统自动增加能力。
不需要重新部署 Core。
---
## 2.13 Schema evolvable
所有 Capability、Action、Event 都必须可版本演进。
不能依赖固定 JSON 字段永远不变。
---
## 2.14 Multi-user / Multi-tenant ready
第一版可以只服务一个人。
但数据结构从 Day 1 就不要堵死：
```text
tenant
household
user
provider
```
未来演化路线。
---
# 3. 系统基本对象：Provider，而不是 Device
系统最重要的抽象不是 Device。
而是：
# Provider
定义：
> **任何能够向 Personal Fabric 提供一种或多种 Capability 的实体。**
Provider 可以是：
```text
Human
Device
Computer
Mobile
Wearable
AI
Agent
Service
Storage
Home
Sensor
Actuator
Vehicle
Robot
Network
Power
Fabricator
Instrument
Object
Place
```
---
# 4. Provider 六维模型
所有 Provider 都使用统一的六维描述。
## 4.1 Identity
```text
Who are you?
```
例如：
```text
provider://wang/mac-mini
provider://wang/tab5-desk
provider://wang/iphone
```
Identity 必须稳定。
不能使用：
```text
192.168.1.23
```
作为设备身份。
---
## 4.2 Capability
```text
What can you do?
```
---
## 4.3 Availability
```text
Can you do it now?
```
例如：
```text
online
busy
battery_low
sleeping
unreachable
```
---
## 4.4 Permission
```text
What are you allowed to do?
```
---
## 4.5 Location
```text
Where are you?
```
---
## 4.6 Context
```text
Who / what are you near?
What state are you currently in?
```
例如：
```text
Wang near MacBook
Wang using MacBook
Passport worn_by Wang
Tab5 located_in Study
```
---
# 5. Capability 模型
Capability 不应该无限扩展成字符串。
例如不应该这样：
```text
display.eink.large.touch.pen.v3
```
应该采用：
```text
Capability Type
+
Schema Version
+
Attributes
```
例如 Kindle Scribe：
```yaml
capability: display.render
version: 2
attributes:
  technology: eink
  refresh: slow
  color: grayscale
  touch: true
  pen: true
```
Tab5：
```yaml
capability: display.render
version: 2
attributes:
  technology: lcd
  refresh: realtime
  width: 1280
  height: 720
  touch: true
```
---
# 6. Capability 的三类接口
借鉴 W3C WoT 思路，一个 Provider 暴露：
## Properties
状态：
```text
battery
cpu
temperature
brightness
online
location
```
## Actions
动作：
```text
show_message
run_command
take_photo
turn_on
start_print
```
## Events
事件：
```text
button_pressed
battery_low
task_finished
motion_detected
```
但 Personal Fabric 不绑定 WoT。
因为它还需要描述：
```text
AI
Compute
Files
Agent
Cloud
Human
```
所以采用：
> **WoT-inspired, not WoT-bound**
---
# 7. Schema Registry
所有：
```text
Capability
Action
Event
Artifact
```
都应该有 Schema。
例如：
```yaml
action: display.message
version: 1
input:
  text: string
  priority: enum
  duration: integer?
  icon: string?
```
Planner 调用前：
```text
Generate arguments
↓
Schema validation
↓
Policy validation
↓
Execute
```
这样可以避免 AI：
> "凭感觉构造 API 参数。"
---
# 8. Action 必须描述副作用
每个 Action 除了输入输出，还需要：
```text
side_effect
idempotency
risk
confirmation
compensation
```
例如：
```yaml
action: light.set_state
idempotent: true
risk: L2
compensation:
  restore_previous_state
```
而：
```yaml
action: payment.execute
risk: L5
idempotency:
  key_required: true
compensation: none
```
这让 Task 重试真正安全。
---
# 9. 三张核心 Graph
Personal Fabric 最重要的智能基础不是单纯 Vector DB。
而是三张不同的图。
---
# 9.1 Capability Graph
回答：
> **现在这个世界能做什么？**
```text
Provider
    ↓
Capability
```
例如：
```text
Windows Worker
├ ffmpeg
├ browser.chrome
├ compute.x86
└ filesystem
```
---
# 9.2 Context Graph
回答：
> **现在是什么情况？**
```text
Wang
├ at → Home
├ using → MacBook
├ near → Tab5
└ carrying → Passport
```
---
# 9.3 Knowledge Graph
回答：
> **过去发生了什么，这些东西是什么关系？**
例如：
```text
Idea
 ↓ belongs_to
Project
 ↓ executed_by
Codex Task
 ↓ produced
Commit
 ↓ deployed_to
Server
```
Planner 实际使用的是：
```text
Intent
+
Capability Graph
+
Context Graph
+
Knowledge Graph
↓
Plan
```
---
# 10. Intent Plane
用户永远从 Intent 开始。
例如：
> "把昨天的视频压成 1080P 放到 NAS。"
Intent 进入 Planner。
Planner 不直接调用 Worker。
而是生成：
# Plan
Plan 再生成：
# Durable Task
---
# 11. Durable Task Plane
这是架构 v1.1 最重要的新增层。
Task 状态必须持久化。
推荐状态：
```text
created
queued
running
waiting_input
waiting_approval
retrying
succeeded
failed
cancelled
compensating
compensated
```
---
# 12. Task / Step / Attempt
任务模型：
```text
Task
│
├ Step A
│  ├ Attempt #1
│  └ Attempt #2
│
└ Step B
   └ Attempt #1
```
例如：
```text
Transcode Task
Attempt #1
→ Windows
→ lost
Attempt #2
→ Mac mini
→ succeeded
```
Task 本身仍然是同一个 Task。
---
# 13. Watchdog 与 Timeout
必须同时监控：
## Provider heartbeat
```text
Worker offline
```
以及：
## Task heartbeat
```text
Worker alive
but task stuck
```
两者完全不同。
所以每个运行中的 Attempt 都应具备：
```text
heartbeat
timeout
progress
lease
```
---
# 14. Data Plane
大数据与控制信息必须完全分离。
例如：
```text
Task:
transcode artifact://video/821
↓
Data Plane
NAS
→ SMB / HTTP / Object Store / P2P
→ Windows
```
---
# 15. Artifact 是一级对象
任何文件、模型、图片、视频、报告，都应该成为：
# Artifact
例如：
```yaml
artifact_id: video_821
size: 4.2GB
mime: video/mp4
hash: sha256...
locations:
  - nas://media/video.mp4
  - worker://windows/cache/821
classification:
  private
access_policy:
  household-only
```
Router 可以依据：
# Data Locality
做调度。
---
# 16. Event Fabric
系统应该高度 Event-driven。
统一事件例如：
```text
provider.connected
provider.capability.changed
task.created
task.completed
task.failed
artifact.created
person.arrived_home
passport.button_pressed
server.health.changed
```
底层可以根据场景使用：
```text
MQTT
WebSocket
Internal Event Bus
```
但上层语义统一。
---
# 17. Decision & Observability Plane
这是另一项必须成为一级组件的能力。
系统必须记录：
```text
Intent
Plan
Policy Decision
Routing Decision
Execution
Result
Delivery
```
全部共享：
```text
correlation_id
```
于是用户问：
> "为什么任务跑到了 Windows？"
系统可以回答：
```text
Windows was selected because:
1. ffmpeg capability available
2. NAS locally accessible
3. 27 GB free memory
4. Mac mini already had two priority tasks
5. no cloud transfer required
```
---
# 18. Metering
长期需要采集：
```text
latency
CPU
memory
energy
network
tokens
API cost
financial cost
success rate
retry count
human override
```
这些数据以后才能支持真正的智能 Routing。
---
# 19. Routing v1 不应该使用复杂加权模型
第一版不要：
```text
score =
0.21 latency
+ 0.14 energy
+ ...
```
这种权重没有真实依据。
应该：
# Constraint → Policy → Preference → Fallback
例如：
```text
requires:
  ffmpeg
  nas_access
```
先过滤。
然后：
```text
policy:
private_data cannot leave home
```
再过滤。
最后：
```text
preference:
1. data locality
2. idle worker
3. memory
```
长期积累实际数据以后，才考虑：
```text
Learned Routing
```
---
# 20. Policy Engine
风险分级：
| Level | 示例                | 默认行为     |
| ----- | ----------------- | -------- |
| L0    | 查询状态              | 自动       |
| L1    | 显示信息              | 自动       |
| L2    | 开灯                | 通常自动     |
| L3    | Restart server    | 按 Policy |
| L4    | Production deploy | 通常确认     |
| L5    | 删除数据 / 开门 / 支付    | 强确认      |
最终权限判断：
```text
User
×
Provider
×
Capability
×
Context
×
Risk
```
---
# 21. Experience Plane
用户看到的不是 Provider。
用户看到的是：
```text
Activity
Session
Surface
```
---
# 22. Activity / Unified Inbox
不要分别维护：
```text
iPhone notification
Tab5 notification
Kindle notification
```
应该有唯一：
# Activity
状态：
```text
unread
read
acknowledged
dismissed
resolved
```
不同设备只是不同 Presentation。
所以：
你在 iPhone 已经看过：
```text
Activity.read = true
```
Oasis 下一次刷新就不应该继续显示。
---
# 23. Session / Continuity
Session 应该是一等对象。
例如：
```yaml
session:
  user: Wang
  intent:
    architecture discussion
  current_task:
    design-v1.1
  current_artifact:
    proposal.md
  previous_surface:
    MatePad
  current_surface:
    MacBook
```
支持：
```text
attach
detach
handoff
resume
```
于是：
```text
iPhone
→ MatePad
→ MacBook
→ Tab5
```
不会重新开始。
---
# 24. Adaptive Surface Engine
不要给：
```text
Tab5
Passport
Kindle
iPhone
```
分别从头写业务逻辑。
Surface 声明：
```text
display
touch
keyboard
audio
refresh
size
mobility
power
```
UI Component 自己声明需求。
例如：
```yaml
component:
  codex-live-monitor
requires:
  display
preferred:
  refresh: realtime
  interaction:
    - touch
    - keyboard
eink_friendly: false
```
而 Daily Brief：
```yaml
refresh:
  30min
eink_friendly: true
```
UI Composer 自动匹配。
---
# 25. Integration Openness
不同设备可集成程度完全不同。
Provider 必须描述：
```text
integration.mode
integration.reliability
```
Mode 可以是：
```text
native
official_api
standard_protocol
bridge
automation
receiver_only
hack
```
Reliability：
```text
stable
best_effort
experimental
```
例如：
```text
Tab5
native
stable
```
越狱 Kindle：
```text
hack
best_effort
```
这样 Router 不会把关键通知放到不可靠 Surface。
---
# 26. Consistency by Domain
不要所有数据都上 CRDT。
不同领域采用不同一致性模型。
## Identity / Policy
```text
authoritative
strong consistency
```
## Audit / Task Events
```text
append-only
```
## Device Telemetry
```text
eventual consistency
timestamped observation
```
## User Preference
v1：
```text
last-write-wins
```
## Collaborative Document
真正需要多人实时编辑时：
```text
CRDT
```
原则：
> **Consistency by Domain。**
---
# 27. Offline / Degradation
系统关键能力必须分层自治。
例如：
```text
Personal Fabric
      ↓
Home Assistant
      ↓
Lights / Climate
```
Fabric 崩了：
Home Assistant 仍然应该能正常运行。
互联网断：
本地家庭控制继续。
Windows Worker 关：
Mac mini fallback。
Mac mini 重启：
基础 Home / Native Device 功能继续。
---
# 28. Core 可恢复性
v1 不要做复杂 Active-Active。
第一阶段：
```text
Mac mini
Primary Core
   │
   ├ DB
   ├ Registry
   ├ Task State
   │
 snapshot
   ↓
 NAS
   ↓
 encrypted backup
   ↓
 Cloud
```
目标先做到：
# Recoverable
而不是一开始就解决分布式共识。
---
# 29. Physical Plane
现实世界不要重新发明。
推荐：
```text
Matter
Thread
Zigbee
Xiaomi
ESP32
Sensors
Locks
Climate
      ↓
Home Assistant
      ↓
Personal Fabric Home Provider
```
Fabric 不负责理解所有品牌协议。
---
# 30. AI Plane
所有模型都只是 Provider。
例如：
```text
GPT
Codex
Grok
Claude
Gemini
Local Model
```
Capability：
```text
ai.reason
ai.code
ai.vision
ai.search
ai.long_context
```
Planner 根据：
```text
Task
Cost
Privacy
Latency
Capability
```
选择。
任何一家模型都不应该成为整个系统本身。
---
# 31. Compute Plane
例如：
```text
Mac mini
Windows Worker
MacBook
GPU Server
Cloud Worker
```
都动态注册：
```text
compute
memory
storage
runtime
tools
data_access
```
---
# 32. Provider 自动生命周期
一个 Node 第一次出现：
```text
Discover
↓
Pair
↓
Verify identity
↓
Capability Manifest
↓
Permission request
↓
User approval
↓
Credentials
↓
Registry
↓
Ready
```
离线：
```text
heartbeat timeout
↓
Unavailable
↓
Router recalculates
```
---
# 33. Provisioning
未来产品化时，新设备应做到：
```text
Power on
↓
Discover Fabric
↓
Pair
↓
Provision
↓
Register
↓
UI automatically adapts
```
而不是要求用户填写：
```text
IP
Port
MQTT Topic
GPIO
```
---
# 34. 推荐协议分工
不尝试"一种协议解决全部问题"。
| 领域                  | 推荐                           |
| ------------------- | ---------------------------- |
| Capability Manifest | WoT-inspired JSON            |
| IoT Telemetry       | MQTT                         |
| Realtime Event      | MQTT / WebSocket             |
| Core API            | HTTP                         |
| Surface Realtime    | WebSocket                    |
| AI Tools            | MCP                          |
| Agent Nodes         | OpenClaw-like WS             |
| Smart Home          | Home Assistant / Matter      |
| Discovery           | mDNS + explicit provisioning |
| Auth                | OAuth / Device Credentials   |
| Remote Network      | WireGuard / Tailscale-like   |
| Large Files         | HTTP / Object Storage / P2P  |
| Internal Tasks      | Durable Queue                |
---
# 35. 开源生态的角色
不要寻找一个项目来"统治全部"。
而是组合。
## OpenClaw
参考：
```text
Gateway
Node
Pairing
Capability
Permission
Presence
Agent Node
```
适合作为：
> AI / Compute Node 层参考或部分底座。
---
## Home Assistant
直接承担：
> Physical World。
不要重写智能家居。
---
## W3C WoT
参考：
> Thing / Property / Action / Event / Schema。
作为 Capability Manifest 理论基础。
---
## ThingsBoard
参考：
```text
Provisioning
Device Profile
Fleet
Multi-Tenant
```
---
## OpenRemote
参考：
```text
Asset
Digital Twin
Edge
Rules
```
---
## Activepieces / n8n 类工具
作为：
> SaaS Automation Provider。
不进入 Fabric Core。
---
# 36. Personal Fabric 自己真正应该掌握的核心
真正值得自己开发、不能被第三方架构绑住的是：
## 1. Capability Registry
谁能做什么。
## 2. Context Graph
现在应该让谁做。
## 3. Policy Engine
谁允许做什么。
## 4. Durable Task Plane
任务如何可靠执行。
## 5. Task Router
任务交给谁。
## 6. Artifact / Data Plane
数据在哪里以及怎么移动。
## 7. Decision Ledger
为什么这么做。
## 8. Session / Continuity
人换设备以后如何继续。
## 9. Adaptive Surface Engine
结果在哪里、如何呈现。
这九项才是 Personal Fabric 的核心资产。
---
# 37. 用户伸缩等级
## Level 0：只有手机
```text
Cloud Fabric
    │
  Phone
```
提供：
```text
AI
Capture
Memory
Tasks
Notifications
```
已经是完整产品。
---
## Level 1：手机 + 电脑
自动获得：
```text
Files
Browser
Local Compute
Coding
Desktop Automation
```
---
## Level 2：Home Core
增加：
```text
Mini PC
NAS
```
出现：
```text
Always-on Agent
Private Storage
Local AI
Home Automation
```
---
## Level 3：Rich Personal Fabric
例如：
```text
Phone
Tablet
Laptop
Mac mini
Windows Worker
NAS
Home Assistant
Tab5
Passport
Kindle
TV
Speaker
Cloud
```
---
## Level 4：Extreme
继续加入：
```text
Watch
Ring
AI Glasses
XR
Car
Robot
Drone
3D Printer
CNC
Energy
Cameras
GPU Servers
Lab Equipment
```
核心仍然不变。
---
# 38. 最完整 Provider 范围
未来系统应该能够覆盖：
```text
PERSON
│
├ Wearables
│ ├ Watch
│ ├ Ring
│ ├ Earbuds
│ └ AI Glasses
│
├ Mobile
│ ├ Phone
│ └ Tablet
│
├ Computers
│ ├ Laptop
│ ├ Desktop
│ ├ Home Server
│ ├ GPU Server
│ └ Cloud
│
├ Ambient Interfaces
│ ├ E-ink
│ ├ Smart Display
│ ├ TV
│ └ Speaker
│
├ Data
│ ├ NAS
│ ├ Cloud Storage
│ └ Personal Memory
│
├ Home
│ ├ Lights
│ ├ Climate
│ ├ Sensors
│ ├ Security
│ ├ Appliances
│ └ Energy
│
├ Mobility
│ ├ Car
│ ├ Bike
│ ├ Drone
│ └ GPS
│
├ Robots
│ ├ Vacuum
│ ├ Robot Arm
│ └ Household Robot
│
├ Fabrication
│ ├ 3D Printer
│ ├ CNC
│ └ Laser
│
├ Infrastructure
│ ├ Router
│ ├ Switch
│ ├ AP
│ ├ UPS
│ └ PDU
│
└ Objects
  ├ Keys
  ├ Backpack
  └ Trackers
```
---
# 39. 一个完整场景
用户说：
> "把昨天拍的活动视频压成 1080P，完成以后告诉我。"
系统：
```text
Intent
↓
找到 Yesterday Video
↓
Artifact reference
↓
Plan
↓
Task persisted
↓
Capability query
```
得到：
```text
Mac mini      ffmpeg ✓
Windows       ffmpeg ✓
Cloud         ffmpeg ✓
```
Context / Policy：
```text
video is private
Cloud rejected
```
Data locality：
```text
NAS directly accessible by Windows
```
Router：
```text
Windows selected
```
执行：
```text
Attempt #1
```
期间 Windows 重启。
```text
lease timeout
↓
Attempt #1 lost
```
Router 重算。
```text
Attempt #2
→ Mac mini
```
成功：
```text
Artifact generated
↓
stored on NAS
↓
Activity created
```
用户正在外出。
Context：
```text
Wang away_from_home
using MatePad
```
Delivery：
```text
MatePad
+
iPhone silent notification
```
用户在 MatePad 查看。
```text
Activity.read = true
```
Oasis 第二天刷新：
> 不再展示该提醒。
所有决策写入 Decision Ledger。
这就是完整闭环。
---
# 40. Reference Deployment
在一个高级用户环境中，可以这样部署：
```text
                    INTERNET
                       │
                 Cloud Workers
                       │
                  Secure Mesh
                       │
           ┌───────────┴───────────┐
           │                       │
       Mac mini                Windows Mini
    PERSONAL CORE              HEAVY WORKER
           │                       │
           └───────────┬───────────┘
                       │
                      NAS
                 Persistent Data
                       │
───────────────────────┼────────────────────────
                       │
              Personal Surfaces
                       │
    ┌──────────┬───────┼───────┬──────────┐
    │          │       │       │          │
 Phone      Tablet    Tab5  Passport    E-ink
                       │
                 Physical World
                       │
                Home Assistant
```
---
# 41. 构建路线
不要一次实现全部。
## M0 — Golden Path
目标：
```text
Intent
→ Durable Task
→ Provider
→ Result
→ Activity
→ Surface
```
第一个场景：
> "在某个 repo 执行测试。"
实现：
```text
Identity
Provider registration
Capability
Task lifecycle
Router
Execution
Audit
Activity
Web Surface
```
---
## M1 — Data Plane
加入：
```text
Artifact
NAS
Large File Reference
Data Locality
```
开始处理：
```text
video
documents
images
large datasets
```
---
## M2 — Physical World
接入：
```text
Home Assistant
```
实现：
```text
Physical Provider
L0–L2 Policy
```
---
## M3 — Experience
实现：
```text
Unified Inbox
Notification Routing
Session
Handoff
```
---
## M4 — Multi-Surface
加入：
```text
Tab5
Passport
E-ink
Family Dashboard
```
开始 Adaptive Surface。
---
## M5 — Personal Memory
建设：
```text
Knowledge Graph
Project Memory
Decision Memory
Personal Search
```
---
## M6 — Intelligence
积累真实数据后再做：
```text
Learned Routing
Predictive Context
Adaptive UI Generation
Proactive Agents
```
---
# 42. 明确暂时不做的东西
v1 不做：
```text
Active-Active Core
Complex CRDT Everywhere
Learned Router
AI-generated arbitrary UI
Full Enterprise RBAC
Distributed Consensus
Universal Device Driver
Custom Smart Home Platform
Custom Workflow Platform
```
否则很容易永远做不出完整闭环。
---
# 43. 商业化原则
数据模型 Day 1 可以包含：
```text
tenant_id
household_id
user_id
provider_id
```
但第一版产品：
```text
Single User First
```
不要第一天开发：
```text
Enterprise SSO
Billing hierarchy
Organization Admin
```
---
# 44. 品牌与架构分离
"Personal Computing Fabric"更适合：
> 内部架构名称 / 技术范式。
未来产品品牌应该独立命名。
避免被"Fabric"这个词限制品牌空间。
---
# 45. 最终标准架构
```text
                              HUMAN
                               │
                            INTENT
                               │
                               ▼
                     ┌─────────────────┐
                     │ EXPERIENCE PLANE│
                     │ Session / Inbox │
                     │ Surface / Handoff│
                     └────────┬────────┘
                              │
                              ▼
                     ┌─────────────────┐
                     │  INTENT PLANE   │
                     │ Planner / Agent │
                     └────────┬────────┘
                              │
           ┌──────────────────┼──────────────────┐
           │                  │                  │
           ▼                  ▼                  ▼
   Capability Graph      Context Graph      Knowledge Graph
           │                  │                  │
           └──────────────────┼──────────────────┘
                              │
                              ▼
                       POLICY ENGINE
                              │
                              ▼
                    DURABLE TASK PLANE
                    Task / Step / Attempt
                              │
                              ▼
                         TASK ROUTER
                              │
        ┌─────────────────────┼──────────────────────┐
        │                     │                      │
        ▼                     ▼                      ▼
     AI PLANE            COMPUTE PLANE          PHYSICAL PLANE
 GPT / Codex / Grok     Mac / PC / Cloud     Home / IoT / Robot
        │                     │                      │
        └─────────────────────┼──────────────────────┘
                              │
                         EVENT FABRIC
                              │
             ┌────────────────┼────────────────┐
             │                │                │
             ▼                ▼                ▼
         DATA PLANE     DECISION / AUDIT     ACTIVITY
         Artifacts       Observability         Inbox
             │                │                │
             └────────────────┼────────────────┘
                              │
                              ▼
                    ADAPTIVE SURFACE ENGINE
                              │
       ┌─────────┬─────────┬──┼──────┬──────────┬──────────┐
       ▼         ▼         ▼         ▼          ▼          ▼
     Phone     Tablet      Mac      Tab5     Passport     E-ink
                                                      TV / Audio
```
---
# 46. 最终严格定义
> **Personal Computing Fabric 是一个以人的 Intent 为中心，把动态出现和消失的设备、计算节点、AI、服务、数据与物理世界抽象为统一 Capability Provider，并利用 Capability Graph、Context Graph、Knowledge Graph 与 Policy Engine 生成执行计划，通过 Durable Task 和独立 Data Plane 可靠地完成任务，同时利用 Session、Activity 和 Adaptive Surface Engine 将同一个持续上下文以最合适的形式呈现在用户当前可用终端上的个人计算基础设施。**
---
# 47. 它最终解决的并不是"多设备管理"
最终用户不应该感觉自己在使用：
> Device Manager。
也不应该感觉是在使用：
> Smart Home。
更不是：
> AI Dashboard。
真正体验应该是：
> **我有一个数字环境。**
这个环境知道：
```text
我有什么
我在哪里
我在做什么
什么设备现在可用
什么 AI 适合当前任务
数据在哪里
哪些动作被允许
任务执行到了哪里
我在哪块屏幕上最适合看到结果
```
设备只是这个环境不断增加的：
> **感官、记忆、计算资源、显示界面和手脚。**
最终用户只负责一件事情：
# 表达意图。
剩下的事情，由 Personal Computing Fabric 在用户授权范围内完成。
