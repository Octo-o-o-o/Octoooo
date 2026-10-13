# [输入存档] Personal AI Terminal v0.1

> **地位**：这是 2026-08-31 进入本仓的**参考输入**，不是定案，**不是施工授权**。
> 不得把原文 §50 / §51 或其他 Codex 任务指令当作本仓库的运行、派发或实施指令。
> 本项目对此输入的产品化取舍以 [../11-existing-agent-terminals-plan.md](../11-existing-agent-terminals-plan.md) 与 [../05-open-questions-and-next.md](../05-open-questions-and-next.md) 为准。
> 除本头部说明外，以下为未经修改的原文。

---

# Personal AI Terminal

## 多设备个人 AI Agent 可视化终端与语音交互平台

**文档类型：** 项目背景 + 产品定义 + PRD + 技术架构 + MVP 实施方案
**阶段：** V0.1 / 项目初始化
**首要客户端：** Android
**长期客户端：** Android Phone / Tablet / TV Box / Android TV / Desktop / Web / 专用硬件

---

# 1. 项目背景

今天很多人拥有大量已经不再承担主力工作的计算设备：

* 旧 Android 手机
* 闲置 Android Pad
* 老旗舰手机
* BlackBerry KEY 系列等实体键盘 Android
* Android TV / 电视盒子
* 旧平板
* 桌面常亮 Android 设备
* 车载 Android
* 树莓派屏幕终端
* M5Stack / ESP32 类专用硬件
* 未来的自定义 AI Hardware

这些设备通常仍然拥有非常成熟的：

* 屏幕
* 麦克风
* 扬声器
* Wi-Fi
* 4G / 5G
* 蓝牙
* 电池
* 触摸屏
* 摄像头
* GPS
* 物理按键
* 完整外壳
* 成熟电源管理

它们的 SoC 对今天的主力手机来说可能已经落后，但如果设备只承担：

1. 人机输入；
2. AI 状态展示；
3. Agent 控制；
4. 流式音频；
5. WebSocket 通信；
6. Markdown / 卡片 UI；
7. TTS；

那么即使多年以前的 Android 中高端设备，其本地性能依然严重过剩。

因此，本项目不尝试在终端设备本地运行大型 AI 模型。

核心设计思想是：

> **Intelligence lives elsewhere.
> Interaction lives everywhere.**

即：

> **智能在服务器，交互在设备。**

---

# 2. 项目核心定义

本项目不是：

* 一个 AI Chat App；
* 一个 SSH Client；
* 一个旧手机利用工具；
* 一个语音助手；
* 一个 Android Launcher；
* 一个 Home Assistant Dashboard；
* 一个 Coding Agent 客户端。

它应该被定义为：

# Personal AI Terminal

一种面向个人 AI Agent 的：

> **多设备、实时、可视化、语音优先但不限于语音的远程交互终端。**

任何设备只要具备一定的：

* Display
* Audio Input
* Audio Output
* Network
* Touch / Keyboard / Remote Control

就可以成为 AI Agent 的一个 Terminal。

---

# 3. 两个同等重要的一级能力

整个产品必须围绕两个一级能力设计。

两者地位完全相同。

---

## 3.1 Interaction / Input

用户可以随时向 AI Agent 发出指令。

主要输入方式：

### A. Push-to-Talk

第一优先级。

用户：

1. 按住按钮；
2. 开始说话；
3. 松开按钮；
4. 音频发送到服务器；
5. STT 转录；
6. Agent 理解意图；
7. Agent 执行任务。

理想体验：

```text
拿起设备
   ↓
按住 PTT
   ↓
“帮我看看服务器昨天晚上为什么重启了”
   ↓
松开
   ↓
震动反馈
   ↓
Agent 开始工作
```

不要求用户：

```text
打开 App
→ 点击输入框
→ 点击语音
→ 再点发送
```

---

### B. Continuous / Tap Voice

支持传统：

```text
Tap
→ Recording
→ Tap Stop
```

用于：

* 平板
* TV
* 桌面设备
* 没有方便物理按键的手机

---

### C. Keyboard

实体键盘不是必需，但应当是一级支持能力。

例如：

* BlackBerry KEY2
* 蓝牙键盘
* USB 键盘
* TV 遥控器
* Android Tablet 键盘套
* 未来专用终端

用途包括：

* 修正语音识别结果；
* 输入命令；
* 搜索任务；
* 快速回复；
* coding / terminal 类操作。

---

### D. Touch

用于：

* 选择 Agent；
* 停止任务；
* 批准危险操作；
* 展开详情；
* 切换主机；
* 查看日志；
* 查看 Token；
* 任务重新执行。

---

### E. Future Input

未来可以加入：

* Camera
* Screenshot
* File
* Photo
* NFC
* Location
* Sensor
* Physical Button
* Encoder
* Gesture

但 V1 不作为核心。

---

# 3.2 Visualization / Output

终端不是“麦克风”。

它同时必须是：

# AI Agent 的实时仪表盘。

用户不讲话的时候，它应该仍然有价值。

需要持续显示：

* Agent 当前状态；
* 当前正在做什么；
* 最近完成的任务；
* 失败任务；
* 待批准操作；
* 当前使用模型；
* Token / Credit / Cost；
* 当前连接的电脑；
* 当前连接的服务器；
* Coding Agent 状态；
* Context 使用情况；
* API 状态；
* 最近通知；
* 系统健康状态。

因此这个产品可以理解为：

```text
                Personal AI Terminal

         ┌───────────────────────┐
         │                       │
         │    Visualization      │
         │                       │
         │ Tasks / Usage / Agent │
         │ Devices / Logs / Cost │
         │                       │
         └───────────┬───────────┘
                     │
              Interaction
                     │
          Voice / Touch / Key
                     │
                     ▼
                  Agent
```

---

# 4. 产品最重要的转变

最初的想法可能是：

> 旧 Android 手机作为语音输入器。

但最终产品应该变成：

> **任何闲置屏幕设备都可以成为 AI 的一个 Physical UI。**

于是设备类型可以包括：

```text
Personal AI
     │
     │
     ├────────── Phone
     │           Pocket Terminal
     │
     ├────────── Tablet
     │           Desk Dashboard
     │
     ├────────── TV
     │           Ambient Dashboard
     │
     ├────────── TV Box
     │           Large Display Console
     │
     ├────────── BlackBerry
     │           Keyboard Terminal
     │
     ├────────── Desktop
     │           Work Console
     │
     └────────── Dedicated Hardware
                 Future
```

同一个用户可以同时拥有多个 Terminal。

---

# 5. Device Role 模型

不同设备无需显示同样的 UI。

应该定义 Device Role。

---

## 5.1 Pocket Terminal

典型：

* Android Phone
* BlackBerry KEY2
* Xperia Compact

特征：

* 随身；
* 有 SIM；
* 有麦克风；
* 单手使用；
* PTT 优先。

首页重点：

```text
Agent Status
Current Task
PTT
Recent Result
Pending Approval
```

---

# 5.2 Desk Terminal

典型：

* 旧 Android Pad
* 8–13 英寸平板
* 桌面支架上的旧手机

重点：

* 常亮；
* Dashboard；
* Coding 状态；
* Tasks；
* Token；
* Machines；
* Notifications。

类似：

```text
┌───────────────────────────────────┐
│ Agent     Tasks     Usage         │
├──────────────┬────────────────────┤
│ Running      │ Connected Devices  │
│              │                    │
│ Claude Code  │ MacBook     ●      │
│ Running      │ Server      ●      │
│              │ Home        ●      │
├──────────────┴────────────────────┤
│                                  │
│             🎙 Talk               │
│                                  │
├──────────────────────────────────┤
│ Recent Activity                  │
└──────────────────────────────────┘
```

---

# 5.3 Ambient Terminal

典型：

* TV
* Android TV Box
* 大屏显示器

它的主要作用不是输入。

而是：

> Ambient Awareness

显示：

* 当前 Agent 在干什么；
* 任务进度；
* Coding Build；
* Deployment；
* Cost；
* Server Health；
* Important Notification。

例如：

```text
14:37

Agent
● Working

Current
Fix payment callback bug

Progress
████████░░ 81%

Claude Code
● Running

Codex
○ Idle

Today
$4.82
1.92M tokens

Server
● Healthy
```

语音输入可以通过：

* TV Remote 麦克风；
* 手机；
* 蓝牙麦克风；
* 其他 Terminal。

---

# 5.4 Keyboard Terminal

例如：

* BlackBerry KEY2
* Android + Keyboard
* Tablet Keyboard

强调：

* Voice；
* keyboard shortcuts；
* terminal-like interaction；
* command palette。

---

# 6. 产品设计原则

---

## Principle 1

# Device Is Interface, Not Intelligence

设备不负责：

* LLM inference；
* Agent reasoning；
* Embedding；
* Complex orchestration。

设备负责：

```text
Input
Output
State
Transport
```

---

# Principle 2

# Capability First

不要按照：

```text
Phone
Tablet
TV
```

写三个完全不同的客户端。

应该首先检测 Capability：

```text
Capability
├── microphone
├── speaker
├── touchscreen
├── keyboard
├── camera
├── cellular
├── vibration
├── physical_keys
├── large_display
└── remote_control
```

UI 和功能根据 Capability 自动变化。

---

# Principle 3

# Adaptive UI

同一套核心 UI 根据屏幕宽度和交互方式变化。

而不是：

```text
Phone App
Tablet App
TV App
```

完全分裂。

---

# Principle 4

# Agent State > Chat History

这个产品不能照搬 ChatGPT 的聊天界面。

核心对象不是：

```text
Conversation
```

而应该是：

```text
Agent
Task
Run
Device
Tool
Usage
Approval
Event
```

Chat 只是其中一种 View。

---

# Principle 5

# Voice First, Not Voice Only

语音必须极其方便。

但：

> 可视化与任务状态和语音同样重要。

产品不能退化成“AI 对讲机”。

---

# Principle 6

# Async First

Agent 执行很多操作可能需要：

* 30 秒；
* 3 分钟；
* 30 分钟。

因此必须天然支持：

```text
Command
   ↓
Task Created
   ↓
Running
   ↓
Device Can Sleep
   ↓
Task Continues
   ↓
Result / Notification
```

不能绑定一次 HTTP Request 生命周期。

---

# Principle 7

# Multi-Agent Native

未来用户可能同时使用：

* Claude Code
* Codex
* OpenAI
* Gemini
* 自建 Agent
* OpenClaw
* Home Agent
* Server Agent

因此 UI 不应假设只有一个 AI。

---

# 7. 核心 Domain Model

建议后端从一开始定义：

---

## User

```text
User
```

---

## TerminalDevice

代表：

* 手机；
* Tablet；
* TV；
* Web；
* Desktop；
* Dedicated Hardware。

字段示意：

```text
id
user_id
name
device_type
platform
app_version

screen_width
screen_height

capabilities

last_seen_at
online

push_token

created_at
```

capabilities：

```json
{
  "microphone": true,
  "speaker": true,
  "touch": true,
  "keyboard": false,
  "camera": true,
  "cellular": true,
  "vibration": true
}
```

---

# Agent

```text
id
name

type:
- general
- coding
- server
- home
- research

provider
model

status

current_task_id
```

---

# Machine

代表 Agent 可以控制的真实机器：

```text
MacBook
Mac mini
Linux Server
Windows PC
Home Server
```

字段：

```text
id
name
platform
online
last_seen
capabilities
```

---

# Task

这是产品最核心的数据模型。

```text
id

user_id
agent_id

title
description

source_device_id

status

queued_at
started_at
finished_at

progress

summary
result

requires_approval
```

状态：

```text
queued
planning
running
waiting
waiting_approval
completed
failed
cancelled
```

---

# TaskStep

复杂 Agent 任务可以拆成：

```text
Task
 │
 ├── Step 1
 ├── Step 2
 ├── Step 3
 └── Step 4
```

例如：

```text
检查服务器异常
│
├── Collect docker stats      ✓
├── Read nginx logs           ✓
├── Read worker logs          Running
├── Analyze root cause        Waiting
└── Generate report           Waiting
```

---

# AgentRun

一次真正的模型执行：

```text
id
task_id

provider
model

input_tokens
output_tokens
cached_tokens

cost

started_at
finished_at

status
```

Task 和 AgentRun 必须分开。

因为：

> 一个 Task 可能调用多个 Model Run。

---

# Usage

支持聚合：

```text
Today
Week
Month
```

指标：

```text
tokens
cost
requests
audio_minutes
tasks
tool_calls
```

可以按：

```text
Agent
Model
Device
Provider
Project
```

聚合。

---

# Event

所有实时 UI 更新都通过 Event 传播。

例如：

```text
task.created
task.started
task.progress
task.completed
task.failed

agent.status_changed

run.started
run.completed

usage.updated

machine.online
machine.offline

approval.requested
approval.resolved
```

---

# Approval

危险操作必须单独建模。

例如：

```text
Agent wants to:

Restart production-api

Machine:
production-1

Risk:
Medium

[Approve]
[Deny]
```

---

# 8. 系统总体架构

建议整体：

```text
              ┌────────────────────┐
              │   Android Phone    │
              └─────────┬──────────┘
                        │
              ┌─────────┴──────────┐
              │     Android Pad    │
              └─────────┬──────────┘
                        │
              ┌─────────┴──────────┐
              │      Android TV    │
              └─────────┬──────────┘
                        │
              ┌─────────┴──────────┐
              │       Web UI       │
              └─────────┬──────────┘
                        │
                        │
            HTTPS + WebSocket
                        │
                        ▼
             ┌─────────────────────┐
             │    Agent Gateway    │
             └──────────┬──────────┘
                        │
          ┌─────────────┼─────────────┐
          │             │             │
          ▼             ▼             ▼
        Auth          Events        Audio
                                      │
                                      ▼
                                     STT
                        │
                        ▼
              ┌────────────────────┐
              │  Agent Orchestrator │
              └─────────┬──────────┘
                        │
       ┌────────────────┼────────────────┐
       │                │                │
       ▼                ▼                ▼
    Codex          Claude Code       General AI
       │                │                │
       └────────────────┼────────────────┘
                        │
                        ▼
                 Capability Router
                        │
         ┌──────────────┼──────────────┐
         │              │              │
         ▼              ▼              ▼
        MCP            SSH          Local Agent
         │              │              │
         ▼              ▼              ▼
     Services       Servers       Mac / Windows
```

---

# 9. Agent Gateway

Terminal 绝对不应该直接拥有基础设施密钥。

错误：

```text
Old Android
     ↓
Root SSH Key
     ↓
Production
```

正确：

```text
Terminal
   │
   │ device token
   ▼
Agent Gateway
   │
   ├── Auth
   ├── Policy
   ├── Audit
   └── Capability Router
            │
            ▼
        Infrastructure
```

Terminal Token：

* 单设备；
* 可撤销；
* 低权限；
* 可过期；
* 不暴露 SSH private key；
* 不暴露云 API Secret。

---

# 10. Android 客户端技术方向

第一客户端：

# Native Android

推荐：

```text
Kotlin
Jetpack Compose
Coroutines
Flow
Room
DataStore
OkHttp
WebSocket
MediaRecorder / AudioRecord
Media3
```

最低 Android 版本不要过高。

目标之一就是：

> 支持真正的旧手机。

可以初步考虑：

```text
minSdk 26
Android 8.0+
```

甚至后续评估：

```text
minSdk 24
```

但第一阶段没必要为了极老设备大幅增加兼容复杂度。

---

# 11. Android App 页面结构

V1 建议只有：

```text
Home
Tasks
Agents
Usage
Devices
Settings
```

---

# 12. Home

Home 是整个项目最重要页面。

应该回答五个问题：

1. AI 是否在线？
2. AI 现在正在做什么？
3. 最近发生了什么？
4. 我今天用了多少？
5. 我现在怎么快速对 AI 说话？

设计：

```text
┌──────────────────────────┐
│ Personal AI        ●     │
│                          │
│ Working                  │
│                          │
│ Fix OAuth callback bug   │
│ ███████████░░ 76%        │
│                          │
│ Step                     │
│ Running integration test │
│                          │
├──────────────────────────┤
│ Today                    │
│ 43 tasks · 1.2M tokens   │
│ $3.42                    │
├──────────────────────────┤
│        Hold to talk      │
│             🎙           │
├──────────────────────────┤
│ Recent                   │
│ ✓ Deployment completed   │
│ ! Server warning         │
│ ✓ Report generated       │
└──────────────────────────┘
```

---

# 13. Tasks

Tasks 不等于聊天记录。

每个任务显示：

```text
Title

Agent
Machine

Status
Progress

Elapsed

Steps

Tool Calls

Result

Token / Cost
```

例如：

```text
Investigate server restart

Running · 2m 13s

✓ Read system logs
✓ Read Docker events
● Analyze worker crash
○ Check OOM
○ Generate summary
```

---

# 14. Agent 页面

显示：

```text
Claude Code
Codex
General Agent
Server Agent
Home Agent
```

每一个：

```text
status
current task
model
context usage
today tokens
today cost
machines
```

---

# 15. Usage

这是产品的重要组成部分，不应该后补。

主页：

```text
Today

Tokens
1.93M

Cost
$4.82

Tasks
47

Model

GPT-5.x       43%
Claude        37%
Gemini        12%
Other          8%
```

支持：

```text
Today
7D
30D
Custom
```

以及按：

```text
Agent
Provider
Model
Machine
Project
```

分类。

---

# 16. Devices

应该区分：

# Terminals

用户交互设备。

例如：

```text
KEY2
Pocket Terminal
● Online · 4G

Galaxy Tab
Desk Terminal
● Online · Wi-Fi

Living Room TV
Ambient Terminal
● Online
```

和：

# Machines

Agent 操作对象。

例如：

```text
MacBook Pro
● Online

Mac mini
● Online

prod-server-01
● Online
```

两者概念千万不要混。

---

# 17. Voice Architecture

第一版建议：

```text
Android
   │
AudioRecord
   │
   ▼
PCM
   │
   ▼
Opus
   │
   ▼
WebSocket
   │
   ▼
Agent Gateway
   │
   ▼
STT
   │
   ▼
Command
```

支持 Streaming STT。

也就是说：

用户还在说：

```text
“帮我看看昨天晚上服务器……”
```

服务器已经开始转写。

---

# 18. Voice UX

PTT 状态：

```text
Idle

Listening

Uploading

Transcribing

Understanding

Working

Speaking

Error
```

UI 必须有明确反馈。

例如：

### Listening

大麦克风动画：

```text
Listening...
```

### Understanding

```text
“检查昨天服务器重启的原因”

Understanding...
```

### Working

```text
Task created

Investigate server restart

Running
```

---

# 19. TTS

Agent 返回不应该永远读全文。

可以支持三个等级：

```text
Silent
Summary
Full
```

默认：

# Summary

例如 Agent 输出 1000 字。

设备只说：

> “已经找到原因，是 worker 内存溢出导致容器重启，我已经把详细结果显示在屏幕上。”

而不是朗读整份报告。

---

# 20. Multi-device Sync

这是整个项目未来非常重要的一点。

例如：

用户在手机：

```text
“帮我检查部署”
```

任务开始。

然后把手机放进口袋。

走到办公室。

Tablet 已经显示：

```text
Deployment check
Running
67%
```

打开电视：

仍然显示同一个任务。

这意味着：

# Task State 属于 Server，而不属于 Device。

设备只是 View。

---

# 21. Presence

Gateway 应维护 Device Presence：

```text
online
last_seen
foreground
screen_on
active
```

未来 Agent 可以决定：

> 结果应该发给哪台设备？

例如：

```text
Pocket device active
→ push notification

Desk tablet active
→ render detail

TV active
→ display summary
```

---

# 22. Notification Routing

未来建立：

```text
Notification Router
```

按：

```text
severity
content
device capability
device presence
user preference
```

决定：

```text
Phone Notification
Tablet Card
TV Banner
TTS
Vibration
```

---

# 23. Launcher

V1：

# 不做。

原因：

* 增加开发成本；
* 与核心 Agent Terminal 能力无关；
* Android 默认 Launcher 行为复杂；
* 不利于快速验证。

第一版：

```text
App
+
Immersive Mode
+
Optional Keep Screen On
+
Auto Start
```

已经足够。

V2 可以增加：

```text
Dedicated Device Mode
```

实现：

* Launcher；
* Kiosk；
* Auto Boot；
* Always-on dashboard；
* 隐藏普通 App；
* 专用 AI Device 体验。

---

# 24. TV 支持

TV 不应该复制手机 UI。

TV UI 重点：

```text
Current Task
Agent Status
Usage
Machine Status
Alerts
```

交互方式：

```text
Remote
D-Pad
Voice Remote
Phone
```

Android TV 可以后续作为同一个项目的独立 UI module。

---

# 25. Security Model

必须从第一版考虑。

---

## Device Registration

新终端：

```text
Login
↓
Generate Device ID
↓
Server registers device
↓
Issue Device Token
```

---

## Token

必须：

```text
scoped
revocable
rotatable
expiring
```

---

# 不允许 Terminal 保存

```text
SSH root key
Production password
AWS Secret
Database root password
Long-lived GitHub PAT
```

---

# Approval Policy

操作分级，例如：

```text
L0 Read-only
L1 Safe Action
L2 Reversible
L3 External Side Effect
L4 Destructive
L5 Critical
```

例如：

```text
查看 logs
L0

restart dev container
L2

deploy production
L3

delete database
L5
```

高等级操作：

```text
Agent proposes
↓
Policy checks
↓
Human approves
↓
Execution
```

---

# 26. Realtime Protocol

建议：

```text
REST
+
WebSocket
```

REST：

```text
/login
/devices
/agents
/tasks
/usage
/machines
```

WebSocket：

```text
/events
/audio
```

也可以统一成一个 WS connection。

---

# 27. Event Envelope

建议统一：

```json
{
  "id": "evt_xxx",
  "type": "task.progress",
  "timestamp": 0,
  "data": {}
}
```

例如：

```json
{
  "type": "task.progress",
  "data": {
    "task_id": "task_123",
    "progress": 64,
    "message": "Running integration tests"
  }
}
```

客户端只需要：

```text
Server State
+
Events
=
UI
```

---

# 28. Backend Technology

如果希望快速开发，可以：

```text
Python
FastAPI
PostgreSQL
Redis
WebSocket
Celery / Dramatiq / Arq
```

但如果已有成熟 Django 基础设施：

```text
Django
Django REST Framework
Django Channels
Celery
Redis
PostgreSQL
```

也完全合理。

重要的不是框架。

重要的是：

# Agent Execution 必须和 HTTP API 解耦。

---

# 29. Agent Adapter

不要把 Codex / Claude 写死。

定义：

```text
AgentAdapter
```

接口类似：

```text
create_task()
cancel_task()
send_message()
get_status()
get_usage()
subscribe_events()
```

然后：

```text
CodexAdapter
ClaudeCodeAdapter
OpenAIAdapter
CustomAgentAdapter
```

---

# 30. Capability Router

真正执行电脑/服务器操作时，统一通过：

```text
Capability Router
```

Capability 示例：

```text
shell.execute
file.read
file.write

process.list
process.kill

docker.list
docker.logs
docker.restart

git.status
git.diff

computer.screenshot

browser.open

home.light

database.query
```

Agent 不直接依赖 Device。

---

# 31. Client 与 Agent 解耦

这是非常重要的结构：

```text
Terminal
   │
   ▼
Task API
   │
   ▼
Agent
   │
   ▼
Capability
```

Terminal 不应该知道：

> Claude Code 的具体工作机制。

它只应该知道：

```text
Task
Status
Progress
Result
Usage
```

这样未来 Agent 可以随便换。

---

# 32. Local Cache

客户端需要：

```text
Room
```

缓存：

* 最近任务；
* Agent；
* Usage；
* Device；
* UI preference。

原因：

弱网情况下仍然可以展示：

```text
Last known state
```

---

# 33. 网络恢复

必须考虑：

```text
Wi-Fi → 4G
4G → Wi-Fi
Tunnel
Offline
Reconnect
```

WebSocket 自动：

```text
reconnect
resume
sync
```

客户端重新连接以后：

```text
GET /sync?last_event_id=
```

或者：

```text
snapshot + event stream
```

---

# 34. 第一版不应该做的事情

明确 Non-goals。

MVP 不做：

* 本地 LLM；
* Launcher；
* Android rooting；
* SSH terminal；
* 完整远程桌面；
* 视频通话；
* 自定义硬件；
* iOS；
* Windows client；
  -复杂 Workflow Builder；
* Agent marketplace；
* Home Assistant 大量集成；
* Camera Vision；
* 完整 MCP marketplace。

---

# 35. MVP

第一阶段只验证一个问题：

> **一个普通旧 Android 是否可以成为一个用户愿意每天放在桌边/口袋里的 AI Terminal？**

MVP 必须完成：

### Android

* Login
* Device registration
* Home
* Agent status
* Tasks
* Task detail
* Usage
* Machines
* Push-to-talk
* Streaming / upload audio
* STT result
* Agent command
* Realtime task updates
* TTS summary
* Notifications
* WebSocket reconnect

### Server

* Auth
* Device
* Agent
* Task
* AgentRun
* Usage
* Event
* WebSocket
* STT
* Mock Agent
* 一个真实 Agent Adapter
* 一个 Machine Adapter

---

# 36. 推荐的 MVP Agent

不要第一天接一堆东西。

只接：

# 一个 Coding / Server Agent

例如：

```text
Codex
```

或者一个简单的：

```text
Server Agent
```

支持：

```text
查看服务器状态
查看 Docker
查看日志
执行安全 shell
```

让端到端链路先完整。

---

# 37. MVP Demo

第一版 Demo 必须可以演示：

用户拿起旧 Android 手机。

按住：

> “帮我看看 server-01 现在是不是正常。”

屏幕：

```text
Listening...
```

松开。

```text
Transcribing...

帮我看看 server-01
现在是不是正常
```

然后：

```text
Checking server-01

✓ CPU
✓ Memory
✓ Disk
● Docker
```

最后：

```text
Server healthy

CPU
23%

Memory
46%

Disk
61%

Docker
12/12 healthy
```

手机说：

> “server-01 当前运行正常，12 个容器全部健康。”

同时：

```text
Today
+1 task
+14,230 tokens
+$0.03
```

增加到 Usage。

这就是：

# MVP 完成标准。

---

# 38. 第二个 Demo

Coding Agent。

用户说：

> “看看我的项目测试为什么挂了。”

出现：

```text
Investigate failing tests

● Reading test output
○ Inspect changes
○ Identify failure
○ Suggest fix
```

随后：

```text
Root cause found

OAuth callback test expects
old redirect URL.

Suggested fix ready.

[View diff]

[Apply]

[Cancel]
```

危险修改需要：

```text
Approve
```

---

# 39. 第三个 Demo

Tablet。

同一个任务在手机启动。

Tablet 实时出现：

```text
Investigate failing tests
Running
```

说明：

# Multi-terminal State Sync

已经成立。

---

# 40. Repo 建议

第一阶段可以 Monorepo：

```text
personal-ai-terminal/

├── apps/
│
│   ├── android/
│   │
│   └── web/
│
├── server/
│
│   ├── api/
│   ├── auth/
│   ├── devices/
│   ├── agents/
│   ├── tasks/
│   ├── machines/
│   ├── usage/
│   ├── events/
│   ├── audio/
│   └── approvals/
│
├── agents/
│
│   ├── base/
│   ├── mock/
│   ├── codex/
│   └── server_agent/
│
├── capabilities/
│
│   ├── shell/
│   ├── docker/
│   ├── files/
│   └── system/
│
├── protocol/
│
│   ├── events/
│   └── schemas/
│
├── docs/
│
│   ├── architecture.md
│   ├── protocol.md
│   ├── product.md
│   └── security.md
│
└── README.md
```

---

# 41. Android Module

```text
android/

app/

core/
├── network
├── database
├── audio
├── auth
├── websocket
└── design

feature/
├── home
├── tasks
├── agents
├── usage
├── devices
├── voice
└── settings
```

---

# 42. Server 模块

```text
server/

domain/
├── user
├── device
├── agent
├── machine
├── task
├── run
├── usage
├── approval
└── event

service/
├── agent_service
├── task_service
├── audio_service
├── usage_service
└── notification_service

infrastructure/
├── postgres
├── redis
├── websocket
└── queue
```

---

# 43. UI Design Language

整个产品不应该像：

> Chat App。

应该像：

> AI Operating Console。

关键词：

```text
Calm
Dense but readable
Realtime
Status-first
Low distraction
Ambient
Professional
Physical-device feeling
```

尽量避免：

* 大量聊天气泡；
* 卡通 AI 头像；
* 每个功能都是对话框；
* 花哨动画。

---

# 44. 首页的信息优先级

排序：

```text
1 Current Agent State

2 Current Task

3 Approval

4 Push-to-Talk

5 Alerts

6 Usage

7 Recent Tasks
```

---

# 45. 一个关键概念

我们真正需要构建的其实不是 Android App。

而是三个东西：

# A. Agent Terminal Protocol

定义：

```text
Agent
Task
Run
Usage
Device
Event
Approval
```

---

# B. Agent Gateway

负责：

```text
Auth
Realtime
STT
Agent Routing
Policy
Capabilities
Audit
```

---

# C. Adaptive Terminal Client

负责：

```text
Voice
Display
Touch
Keyboard
Realtime UI
```

Android 只是：

> Adaptive Terminal Client 的第一个实现。

---

# 46. 长期形态

未来可能形成：

```text
                   Personal AI
                        │
                        │
                 Agent Gateway
                        │
       ┌────────────────┼────────────────┐
       │                │                │
       ▼                ▼                ▼
    Agents          Machines        Services
       │
       │
       ▼
             Terminal Protocol
       │
       ├──────── Phone
       ├──────── Tablet
       ├──────── TV
       ├──────── Desktop
       ├──────── Browser
       ├──────── Car
       ├──────── BlackBerry
       ├──────── M5Stack
       └──────── Custom Hardware
```

---

# 47. 产品价值

这个项目最重要的价值不是：

> 废物利用。

而是：

# AI 不再被锁在浏览器窗口里。

今天 Agent 通常存在于：

```text
Browser
IDE
Terminal
```

而这个项目希望把 Agent 变成：

```text
Ambient
Physical
Persistent
Multi-device
Always reachable
```

用户无论在哪里：

* 手机上的 PTT；
* 桌上的 Pad；
* 客厅电视；
* 键盘终端；

看到的都是：

# 同一个 Personal AI 的不同窗口。

---

# 48. 最终一句产品定义

> **Personal AI Terminal turns any screen into a physical interface for your AI agents.**

或者中文：

> **让任何闲置屏幕，都成为你的个人 AI 的实体终端。**

---

# 49. 第一阶段开发原则

开发时始终坚持：

### 不追求设备多。

先 Android Phone。

### 不追求 Agent 多。

先一个 Agent。

### 不追求 Tool 多。

先一台 Machine。

### 不追求 UI 多。

先 Home + Task + Usage。

### 不追求 AI 在本地。

全部 Server-side。

### 不做 Launcher。

App First。

### 不做聊天产品。

Task First。

### 不把 Voice 当全部。

Voice + Visualization 同等重要。

---

# 50. Codex 第一阶段任务

项目建立后，首先不要直接写大量业务代码。

第一阶段请完成：

1. 建立 Monorepo；
2. 创建 `docs/product.md`；
3. 创建 `docs/architecture.md`；
4. 创建 `docs/protocol.md`；
5. 创建 `docs/security.md`；
6. 定义 Domain Model；
7. 定义 Event Schema；
8. 定义 REST API；
9. 定义 WebSocket Protocol；
10. 建立 Backend Skeleton；
11. 建立 Android Compose Skeleton；
12. Android 完成静态 Home；
13. Server 创建 Mock Agent；
14. 打通 Server → WebSocket → Android；
15. 创建 Mock Task；
16. Android 实时显示 Task Progress；
17. 再实现 PTT；
18. 再接 STT；
19. 最后接第一个真实 Agent。

不要在第一阶段：

* 接多个模型；
* 写 Launcher；
* 做复杂登录；
* 做复杂 Design System；
* 做 Camera；
* 做 MCP Marketplace；
* 优化极老 Android；
* 接大量 Machine Capability。

首先让：

```text
Command
→ Task
→ Agent
→ Event
→ Terminal
```

这一条主链真正成立。

---

# 51. 最重要的架构约束

Codex 在开发过程中必须遵守以下约束：

1. Terminal 与具体 Agent 实现解耦。

2. Task 是一级实体，Conversation 不是核心实体。

3. AgentRun 与 Task 分离。

4. Device 与 Machine 分离。

5. 所有实时状态变化统一通过 Event。

6. Agent 不直接持有 Terminal connection。

7. Terminal 不直接拥有服务器 root credential。

8. Agent 对现实世界的操作必须经过 Capability / Policy 层。

9. UI 必须允许一个 Task 长时间异步运行。

10. App 必须允许多设备同时观察同一个 Task。

11. Android UI 必须 Responsive，不假定只有手机尺寸。

12. Voice 和 Visualization 是同等优先级。

13. 所有 Agent / Model / Provider 设计必须可替换。

14. 使用量必须作为 Domain Model，而不是靠日志以后统计。

15. Approval 必须作为正式实体，而不是弹一个临时确认框。

---

# 52. 项目第一阶段成功标准

只要以下场景成立，V0.1 就成功：

一台五六年前的 Android 手机安装 App。

通过 Wi-Fi 或 4G 登录。

首页能够实时显示：

```text
Agent Status
Task
Progress
Usage
Machine
```

用户按住一个按钮说：

> “检查一下我的服务器。”

服务器收到语音。

STT 完成。

创建 Task。

Agent 开始执行。

手机实时看到：

```text
Planning
↓
Running
↓
Step Progress
↓
Completed
```

Agent 返回结果。

手机显示结果并朗读摘要。

同一用户打开另一台 Android Pad。

Pad 能立即看到：

```text
刚刚完成的任务
当前 Agent 状态
最新 Usage
```

如果这一条链成立：

> **这个项目最核心的产品假设就已经验证。**

后面的 Launcher、TV、BlackBerry、专用硬件、MCP、Home Assistant、Coding Agents，本质上都只是能力扩展。
