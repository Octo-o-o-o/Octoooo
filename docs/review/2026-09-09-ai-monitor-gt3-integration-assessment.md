# AI Monitor 手机 Bridge / GT3 与 Octoooo 整合评估

日期：2026-09-09。状态：宿主只读评估与建议，待 owner 采纳；不是施工授权或新的独立 GREEN。

后续范围更新：用户补充三端同期、外网个人试用、系统版本、开发者账号和其他设备后，当前推进建议见[个人多端接入方案](../plan/2026-09-09-personal-multi-surface-integration-plan.md)，范围记录见 docs/05 Q10。本文源码评估保留；“单手机 / 同网优先 / 原生表后置”等早期阶段建议以新计划为准。本次补记不改变历史验收或启动实施。

仓库结论更新（2026-09-15）：§“仓库与目录建议”中的“现在不移动”已过期。AI_Monitor r6 候选的原生工程于 2026-09-15 并入 Octoooo 主仓 `surfaces/`，合同改为单一来源；见 docs/05 当前增量。本文其余源码评估保留。

## 结论

选择 **Octoooo 公共核心 + 独立 AI_Monitor 客户端工程**。手机是可独立使用的正式 Surface，并附带 GT3 Bridge 模块；手表是权限更窄的下游终端。现在对齐身份、权限和语义，不建立第二套生产配对、路由、已读及动作账本。

但不应把“统一核心”理解成迁走 Aindle 所有采集器、把原 Agent 的执行状态交给 Octoooo，或等完整 Octoooo 产品就绪才做手机。Octoooo 适合做注意力与访问控制核心，尚不是现成的任务/额度/可信回复后台。第一步做手机接入的窄闭环，同时尽早验证 GT3 真机通道；真实数据与可信回复分阶段加入。

本结论认可建议的主要组织方向，不认可“接上现有 API 就完成整合”的隐含期待。最重要的新增成本是小屏读模型、桥接授权、稳定来源身份和跨段回执，不是手机页面。

## 证据范围与状态

已完整阅读指定整合建议、PROJECT_REQUIREMENTS、README，并核对 Octoooo 主仓、独立 CORE 候选、合同/路由/设备/回复/呈现源码、最终评审和门禁记录；阅读 Aindle、Q10、圆盘当前源码与相关实验记录。没有全仓逐文件审计，没有重跑产品测试，没有操作设备或读取真实任务正文。运行核查仅查看监听进程归属及两个只读 health。

本仓没有 docs/README.md，根 README 的文档地图指定 docs/05 为唯一裁定状态源、docs/contracts 为机器合同、docs/review 为评审档案。初次评估只新增本报告；后续按用户补充另存计划并在 docs/05 记录需求范围，技术建议仍未写成已裁定。未修改 GT3 施工文档。

### 当前源码、候选、设计、运行四档

| 对象 | 本轮核实 | 可以下的结论 |
|---|---|---|
| Octoooo 主仓 | main，HEAD `96d2605da609d660dc0d2b5539fb0c8c3f61614a`；tracked 无修改，已有未跟踪设计/演示资料 | 已有 Activity、SQLite/Event、配对、撤销、scope、WS、历史、路由与 Web/PWA；未包含 CORE 候选修复 |
| CORE 独立 clone | 同 HEAD，`codex/daily-use-convergence`；30 tracked 修改 + 69 untracked 文件；尚未提交 | owner 查询、旧资格迁移、高敏投影、Reply/Event 原子性、Web 协商/状态恢复、permission_prompt 示例已在候选实现 |
| CORE 有效验收 | `review-12` 25 项语义 GREEN；其后 `final-checks.json` 七项门禁 exit 0，937 tests，93 三引擎 browser，recovery 专项 1 通过、19 非选中项跳过 | 当前候选仍对应该软件验收；不是本轮重跑或新独立验收，也不是部署/日用通过 |
| CORE 真实接入 | O1 仍为准备清单；演示为合成数据 + Gateway + test-inbox | 真实 Agent 回传、真实 hook 安装、推送、GT3/手机及七天使用没有被上述 GREEN 证明 |
| GT3 工程 | 本轮目录不在 Git 仓库内；README/M1 明确合成只读；Python 服务运行，health 返回 readonly=true、phone_path=false、g0_claimed=false | 有可用开发素材，没有手机伴侣/Wear Engine/真实源接入证据；不能称“M1 三端已通过” |
| 既有原生终端/Watch | docs/11、16、21 及 device-surface-kit；部分 W0 是独立历史实验 | 不等于正式 iOS/Android/GT3 已实现；不能因设计图存在推断有客户端 SDK |

CORE 身份核验：最终 `candidate-files-sha256.json` 的 **99 个文件全量 SHA-256 一致**，变更集合无新增/缺失，tracked diff 与 `candidate-tracked.diff` 一致，staged diff 与 candidate-14 一致；七份门禁日志 SHA-256 全部匹配 final-checks。最终身份为 `git-diff-v1:6d719b681a7ff02e56d4536fd05903db3887688e628411b17df341f5d48a0bd3`。不是仅比较 HEAD。

曾对照的 `before-final-green-*` 是早期快照（95 文件），不能用它证明当前候选失配；最终 99 文件快照才与 review-12 / final-checks 对应。候选 readback 首页仍记 repair-13 前后的失败上下文，review-12 中七项门禁 pending 也只是其当时状态；后续 final-checks 与 final-delivery-validation 才完成最终链条。旧 RED 与失败日志继续保留。

证据入口：本机任务证据中的 `final-checks.json`、`review-12-last.md`、`final-delivery-validation.json`、`candidate-files-sha256.json`（任务证据未随仓库提交）。

运行反例：当前本机 8787 监听进程 cwd 是 **Aindle**，health 正常；8791 属于 GT3 合成服务；8741 进程 cwd 是 Round Agent Monitor。不能按端口号认定 Octoooo 已部署。本轮未取得可归属的 Octoooo 正式运行实例证据，也未核验其他主机，结论是“未证实”，不是断言全世界没有部署。

## 前三个尝试真正积累了什么

| 尝试 | 当前依据 | 可反哺内容与不可外推部分 |
|---|---|---|
| Aindle | HEAD `0255ccb902b449f09bed3ed6627e08921b08d3f8`，工作区干净；packages/core/src/schema.ts、packages/agent、README；本机 Hub health 正常 | 可复用来源采集、账户/窗口口径、direct/derived 信心与弱屏投影经验。Aindle 继续做来源归一化/聚合，不需要为了统一而重写成 Octoooo。Hub 存活不证明每个来源实时正确；部分 API 不稳定，必须保留未知/过期 |
| Q10 | HEAD `d11b2d1f204686c92704d744882e2c42b799a039`，工作区干净；ai-terminal/q10_monitor.py、docs/SHARED_FOUNDATION.md | 已有“设备只看和按、同一份 Aindle snapshot”的实践，键盘分页、旧端缓存/换源值得保留。记录中有 USB 拉真实快照和 Term49 安装证据；本轮未做真机复验。不是通用 Android 安装产品，也不是 Octoooo 已配对 Surface |
| ESP32 / Round Agent Monitor | 父资料目录不是 Git；实际产品位于 experiments/round-agent-monitor，HEAD `04ea2c38e5d5f67a591a577f342fa7caf22960d3`，仅设计文件脏；mini/host/broker.py、claude_hook.py、父 docs/06 | 已有采集、问题 broker、revision/帧绑定、历史、USB/LAN、语音和发布/刷写记录。可复用身份、迟到包、截断、点击绑定的反例；不可移植整幅图协议到 GT3，也不能把 ACK 当肉眼/触摸/原 Agent 收答 |

圆盘最新定向提问另在候选中。当前 `records/2026-09-08/project-voice-scope/STATUS.md` 已更新到 review-8 RED（跨 session 历史、retry 状态、长 host 身份冲突），并记 repair-9 活调用；父实验笔记的“三次评审 RED”较旧。本轮不干预、不将该候选算成正式能力。它恰好说明：稳定身份与会话隔离不是已经解决、可直接复制的通用底座。

## 八项逐项裁决

| 议题 | 裁决 | 依据、必要修正及反例 |
|---|---|---|
| 1. Octoooo 作公共核心 | **采纳，限定职责** | README 定位和 src/types.ts:1、42、190，src/routing.ts:284、src/gateway.ts:974 支持注意力/设备/路由复用。缺 task/usage/question 合同、设备读接口有界分页、代理身份与可靠 source receipt。若只做一块临时额度屏，直接读 Aindle 更省事；但本次目标是持续使用、跨端读态与后续交互，独立建第二个核心的长期成本更高 |
| 2. 手机角色 | **修改为正式 Surface + 可选 Bridge** | Device.role 已有 surface，form_factor 有 mobile/wearable（src/types.ts:132–170），但 target 只有 web-surface/mac-notification（:135）。手机无手表仍能看信息；Bridge 是模块，不是新增第二个设备角色枚举。手表不能共享手机 full/owner 身份 |
| 3. Activity/任务/问题/回执 | **采纳分域，否决两个有效性权威** | Activity.status 只有 unread/read/dismissed；docs/11:124–136 明确 agent-projection 拟新增。Question 有效性由原 Agent/具名 broker 原子裁决；Octoooo 保存投影与动作审计。不能以 Activity.read、SDK ACK、Reply 202 推断完成或批准 |
| 4. 分仓/同仓 | **采纳分仓，明确选分仓** | 当前 CORE 独立候选、GT3 在途工程、不同工具链/发行节奏支持分离。反例：同仓能原子改合同，确有收益，但现在可用版本固定与双端合同测试解决，无需搬工程。现状准确说是独立工作区，GT3 尚非独立 Git repo；未来建仓另按授权，不在本轮初始化 |
| 5. 保留 Cursor 成果 | **采纳保留，修改生产定位** | 保留页面、分页、fixtures、协议大小检查与测试。desktop/aimonitor/service.py 是 synthetic World + readonly ActionStore；server.py 无生产鉴权且有场景切换入口，不能直接开放真实数据。HTTP fetch 换成统一传输接口，页面继续消费同一种小屏 DTO |
| 6. 弱端/test-inbox/真实回传 | **否决直接接通** | 主仓 gateway.ts:1029 / activity-service.ts:249；候选 activity-service.ts:287 只修事务，仍 test-inbox、side_effect_allowed=false。不能把现有 reply 入口转接圆盘 submit，不能 owner 解锁后让手表继承强授权；source 支持与 Octoooo 允许是两个门槛 |
| 7. 与既有规划 | **修改阶段定位，有实质冲突** | docs/11:154 明定 iOS/Android 同期产品；docs/16:114 腕上裁决无低风险直接执行例外；docs/21:63 排除 CORE 原生手机/手表与 S3。GT3 Android 能力验证可独立进行，但不得宣布替代 iOS 首期；GT3“点选直达带工具会话”必须另立受控输入合同 |
| 8. 下一步 | **修改顺序与退出条件** | 手机最小接入先做；GT3 安装/双向/后台能力尽早与它交错验证，不等手机功能做全。第一阶段不要求完整 task/usage/可靠回复体系；仅合成链路通过不能叫日用版或完成 GT3 需求 P0 |

## 最小架构与状态权威

```text
Aindle collectors / 原 Agent / 具名问题 broker
          ↓ 来源 adapter（稳定身份、观察信心、采集时间）
Octoooo：设备授权、Activity 读态、路由、受控投影、审计
          ↕ 版本化核心合同
手机 Surface：收件箱、连接、受限缓存、平台通知
          ↕ Bridge：面向已绑定弱终端的投影与传输
GT3：只读小屏、导航；后续再接明确允许的输入
```

| 对象 | 权威位置 | 关联与规则 |
|---|---|---|
| Task / Session / Turn | 原来源 | 用 instance/host/source/session/task 稳定身份；Octoooo 不变成调度器，断线不是完成或失败；观察值保留 direct/derived/unknown |
| Usage | 来源的账户/统计窗口 | account + metric + window 去重；used_pct 与剩余比例不可混；不跨来源加百分比；保留来源采集时间，网关时间另列 |
| Question | 原 Agent 或唯一具名 broker | question_id、revision、原会话、有效期/当前有效性；客户端不凭缓存判断可批准。没有稳定身份就只做 observation |
| Activity | Octoooo | 针对“需要关注”的事件建立，关联 task/question；同题更新投影，真正新一轮注意力才新建通知。必须有来源事件到 Activity 的稳定映射与去重，不能每次轮询都创建；当前 POST /v1/events 不等于已有来源幂等接口 |
| Delivery / 应用 ACK / 人工已读 | Octoooo 记录各终端证据 | phone 收到、SDK 接受、watch 应用收包、用户 read 分开。当前 callbacks 只支持 ntfy/mac 固定 surface（gateway.ts:713–747），不是任意手表 ACK 接口 |
| Action / Receipt（后续） | Octoooo 持久受理和审计；来源最终接受 | action_id 绑定身份、revision、内容；来源原子接受一次，回执可查询。不宣称仅靠网关本地锁解决原电脑同时回答；源无幂等/查询则转交不明为 UNKNOWN，禁止盲重放 |
| 本地选项/阅读位置/缓存 | 手机与表本地临时状态 | 可以保存阅读位置和待选草稿；不另立全局已读账本。离线已读意图如首期不支持，就明确未提交，联网后用户重做 |

一条事项已读，不等于问题已解决：手机标 read 后，GT3 可以清“未读提醒”，但仍有效的待处理题不能因此从待处理投影消失。反向也一样：问题在电脑解决可使可操作按钮消失，并不自动证明人在表上读过。

权限取交集：核心授予最终终端的能力 ∩ 来源允许能力 ∩ 当前会话/有效期。手机本地通知策略只能进一步抑制，不能提升核心 DND/披露级别。高敏默认在 weak 或 life 设备上只呈现“有更新”（候选 visibility.ts:46、presentation.ts:75）；这会限制“腕上看清问题”的目标，不能静默把所有来源标 low 或所有手机标 strong 绕过。

第一阶段只登记手机一个 Device，以普通 surface 凭证访问，不携带 owner token。可暂用明确注明的 web-surface **兼容 target** 与 mobile profile，复用现有客户端通道语义；这不等于已有正式 mobile/GT3 target。若要区别手机路由、单独策略或交付正式原生 target，应做具名小增量，同时更新 types、gateway 校验、routing channel cap、provider inventory/schema 和兼容测试，不能只加一个字符串。

GT3 能力试验先把消息编号/ACK 留在试验诊断，不写成核心的 watch delivery。正式 Bridge 接入时再增最小“手机代理哪个手表、绑定世代、撤销、投影上限、回执归属”合同；手表拥有独立逻辑身份，可由手机代管受限凭证，但核心必须验证绑定关系。当前并无这种代理合同。不要现在做通用设备图或插件平台，也不要用手机登录态掩盖它的缺失。

CORE 对历史可见性 fail-closed：新配对的手机不自动继承之前发给其他设备的历史（候选 visibility.ts:16）。第一批测试应在手机配对后发消息；若产品要“新手机找回旧消息”，是独立授权的历史分享需求，不能转用 owner 全库接口解决。

## Cursor 现有工程的保留与必要调整

以下为后续采纳建议，本轮没有改其文件或发送实施指令。

1. **保留 watch/pages 与分页交互**；在 common 层提供同一读取接口，使合成 HTTP、真实 phone Bridge 都输出相同页面 DTO。当前 common/http.js:1 用 @system.fetch、默认 localhost；这不是 Wear Engine，手机/手表的 localhost 也不是电脑。
2. **生产断线不能自动展示新鲜合成数据。** 当前 common/http.js:76 回退静态 fixture，并以第二参数标识；tasks/index.js 的回调只接 env。真实模式应显示最后一次真实缓存及过期/无数据，合成模式明确独立选择并全局标识。
3. **保留 normalize 的语义实验，不能直接认证为通用转换。** normalize.py:37 把 idle → running，与 Aindle schema.ts:21 和 Q10 的空闲语义冲突；建议保留 idle 或映射为带原状态的非运行观察。:152 用 hosts[0].seen_at 补 quota 采集时间，多主机顺序一变就改变新鲜度；应使用该来源/额度采样时间，无证据则未知。
4. **观察性问题与可回答问题分开。** normalize.py:292–297 用 task ID 回退 question ID 且 revision 固定 1；现在 allowed_actions=()、computer_only=true 尚能保持只读，未来绝不能直接解锁按钮作为真实题目标识。
5. **machine.py 保留为模型/测试素材。** ActionStore 用内存字典，recover_after_crash 接受外部布尔值，不证明真正进程崩溃可恢复；状态机存在不等于生产持久化动作账本。最终 receipt 设计还须明确 UNKNOWN 如何接受迟到确证，不要把“结果未知”当永久不可查询的业务终态。
6. **aimonitor.v1 可以保留，但仅作为小屏 wire/view 合同。** 不把它冒充 Octoooo 1.1.0。核心 Activity/投影 schema 由 Octoooo canonical 管；GT3 展示格式在 AI_Monitor 管，各自一个权威，映射/黄金样例固定版本与校验和。并非所有协议文件都必须搬到 Octoooo。
7. **跨版本并非任意解析已知字段就安全。** aimonitor version.md 对高版本只读容忍，Octoooo 对未知协议版本拒绝；客户端应明确协商/转换两层版本，不向核心发整数 1。未知 major 默认不读业务语义，只有声明兼容的版本才只读降级；信封 schema 中松散 payload 还不足以跨语言验证各业务类型。

圆盘 broker 的直接反例：mini/host/broker.py:229 在 socket send 成功后记 replied，:284 的匹配 PostToolUse 才推进 accepted；:637 客户端 submit 没有新的 action_id 幂等合同。复用时先区分“写到 hook socket”“源工具生命周期证据”“原任务收到所选答案”，不能把 replied 映射 SOURCE_RECEIVED。普通 AskUserQuestion 也可能影响带工具会话，不能以“只是回答问题”绕开弱端授权。

## 仓库与目录建议

保留现有路径和工程运行。后续在合适收口点采用下列组织，**现在不移动**：

```text
Octoooo/
  docs/contracts/             核心 schema + 新的最小 projection 合同
  src/                       Gateway / Activity / routing / storage
  src/adapters/              来源 adapter（采用现有风格）
  tests/                     核心及跨版本/映射合同测试
AI_Monitor/
  mobile/                    独立手机 Surface；按实际平台选择原生工程
    ...                      连接、收件箱、缓存、watch bridge 模块分开
  watches/huawei-gt3/         现有 watch 工程的未来归属
  protocol/                  小屏 DTO、固定核心合同引用、映射 golden fixtures
  tools/synthetic-host/      现有 desktop/aimonitor 的未来归属
  docs/                      兼容矩阵、安装与真机验收
```

近期继续在 HuaWei_GT3 内开发；可以暂放 phone-android 但业务模块不依赖 GT3 SDK。若实机是 HarmonyOS 5+，先核对应原生通道再定工程，不能把 Android 优先假设当已选平台。Aindle、Q10、Round 各自保留，先通过只读 adapter 贡献协议和数据，不要求一起迁仓。Python 归一化模块若短期作为受限来源 sidecar 继续运行也可接受；“一个核心”不是“只能一个进程”，禁止的是第二套权限/事项/动作权威。

## 第一阶段实施范围与验收建议

阶段名建议 **M-phone-0：电脑→手机注意力闭环**，避免与 GT3 文档现有 M1 三端完整目标混淆。这是可评审的下一阶段范围，并非本轮开始施工。

服务端基线：以已核实 CORE 最终候选为后续隔离集成基线，不在其原目录叠加施工；固定服务版本/构建身份、合成环境、独立数据目录和可达地址。第一阶段不合并主仓、不占用当前 Aindle 的 8787，不要求重做 W0 或启动 S3。部署到真实日用环境另按 O1 的具体对象和窗口执行。

### 范围

- 一台电脑、一台手机、一个普通 Surface；配对/连接页、收件箱、详情、明确的手动已读、刷新、断线/过期状态。
- 先让配对后的手机收一条合成低敏 Activity，再用现有正式 CLI/webhook 发一条用户手工撰写的非敏感真实消息。后者证明可实际使用的电脑到手机通道，不称真实 Agent 接入。
- 一条高敏合成消息验证固定公开文案；暂不在手机实现 owner 全库解锁。
- 只读使用有界缓存，断线不发动作；用户在 Web 标 read 后手机重连收敛。
- 另做极小 G0 实机试验：GT3 安装、一条带编号文本、应用 ACK、退出/锁屏后的通知观察。不要为此先完成任务/用量全部页面；任何单项结果都与手机闭环分别记账。

### 可判定验收

| ID | 验收与通过条件 |
|---|---|
| P01 身份 | 手机实际安装启动、电脑确认配对；重启复连仍是同 Device，未批准/错误 token 拒绝；记录手机/OS/包 hash/服务基线 |
| P02 真实显示 | 配对后发送 1 与 20 条具名测试消息，手机显示身份/来源/时间正确；真实手机肉眼核对，合成标签明确 |
| P03 状态收敛 | 手机显式 mark read 后 Web 同步；Web read 后手机重连不复活未读；read 不改变 task/question 业务状态，也不生成执行动作 |
| P04 故障恢复 | 网络断开、电脑停止、手机重启分别显示正确状态；恢复后以服务快照收敛；不得用静态 fixtures 冒充真实连接 |
| P05 撤销与隐私 | revoke 后现有连接/重连/读操作均拒绝；识别撤销后清 token 和缓存；切换实例无串缓存；高敏数据不进弱端 title/body/action label/通知或日志。离线设备无法实时收到撤销，注明不能追溯抹除已看内容 |
| P06 协议 | 合法 1.0/1.1 与未知版本都有明确结果，去重不靠标题；没有自动重发 reply；普通手机凭证不能访问 owner API |
| P07 历史边界 | 新手机不看到未经授权的旧历史；验证“无权限/无路由”与“网络断线/无数据”可区分，不用 owner token 越权补齐 |
| P08 稳定性 | 真机前台 30 分钟、至少 3 轮断连恢复、应用重启与撤销重配；无崩溃、无错误身份、无假成功；记录延迟及人工救援，不能仅以构建通过收口 |
| G0 单列 | 在实际 GT3/手机组合安装与收发；100 个编号验证重复/缺失，ACK 不能记 read；后台/锁屏/断蓝牙/通知权限拒绝分别记录。没有实机则该项未验，不阻塞只称手机闭环，但阻止扩投完整 GT3 产品 |

第一阶段排除：真实 Agent 审批/答题、test-inbox 转接、自动重试动作、task/usage 全量生产接入、语音、任意 shell、云中继/多租户、自动 presence、完整多手表插件平台、正式市场发行、迁仓/合并 CORE。软件合同检查、手机实测、GT3 能力试验分别验收。

紧接的第二步应是**一个具名 Aindle 来源的真实只读 task/usage 投影**，保留 idle/direct/derived/unknown、账户窗口和采集时间，验证同名项目/重复额度/来源失联/大量任务分页；不能长期停在 hello 通知就称日用价值成立。GT3 双向与后台通道成立后再把这些受限投影送表。可靠问题回复最后单列合同，原源实际收答与并发/崩溃/UNKNOWN 全链路通过才开放。

GT3 需求当前完整首发包含可信回复、通知、普通用户安装、7天试用和发行 G0–G6。本报告建议的手机阶段不删除这些门槛，也不宣称替代完整首发；只读版若要成为正式对外产品，必须另行裁定缩减范围。

## 与现有规划如何最小兼容

- docs/11 的 iOS/Android 同期方向保持。当前单平台手机作为 GT3 能力验证与可复用模块；如要直接把 Android 版当 Octoooo 正式首发，需要 owner 明确修改 Q7，而不是通过新仓库绕过。
- docs/16 的通知镜像及 draft-only 约束继续；“GT3 有按钮”不构成低风险直达 Agent 的授权。需要回源的能力统一纳入明确的受控输入合同，但不预先启动整个 T0–T3。
- docs/21 的 CORE S0/S1/S2/S4 软件验收保持原范围；手机和 Bridge 是新的小合同，S3 可靠回发仍后置。
- docs/11 的旧“冻结 1.0.0”条款与现行 1.1.0 不一致，接入以当前 docs/contracts 和实际协商为准；未来采纳时只勘误相关合同入口，不重写全仓规划。

## 确实需要 owner 决定的事项

1. **第一阶段定位**：建议先采纳“个人电脑实例 + 手机只读注意力闭环 + GT3 能力验证”，可靠回复与对外发行后置。这与当前“先最小手机”意图一致；不要求本轮逐步批准技术选择。
2. **实际平台组合**：GT3 型号/尺寸/固件、手机型号/系统及可用调试设备。这决定 Android 还是 HarmonyOS 原生路线，不能由架构推断。
3. **使用网络**：第一轮是否同网足够；若“离开电脑”实际意味着外出蜂窝使用，需要单列受控远程连接，不能把 LAN 版描述成随处可用。
4. **产品首发范围**：是否仅个人试用，还是近期提供给他人；后者才需要确认发行主体/账号与安装分发。如果希望 Android-only 正式首发或腕上直接回源，需明确裁定与原规划冲突；本报告不默认启用。

不需要现在决定 UI 框架大一统、最终品牌、所有手表型号、全仓迁移或多租户商业后台。

## 外部平台核验边界与本轮改动

本轮尝试重新读取[华为轻量级穿戴开发指南](https://developer.huawei.com/consumer/cn/doc/lite-wearable-guides/lite-wearable-bpta-guide)及[Wear Engine 官方入口](https://developer.huawei.com/consumer/cn/hms/huawei-wearengine/)；首次取得页面入口，后续针对后台/GT3 fetch/系统版本的正文定位请求失败。因此没有把原需求中的平台断言升级为本轮独立确认，更没有当作具体手机/GT3组合通过。本报告的架构结论不依赖预先认定这些能力可用，G0 必须实测。

本轮只新增本评估 Markdown；没有修改产品代码、移动工程、初始化仓库、合并候选、commit/push、启动或重启服务、部署/刷机、修改 hook/权限、联系 Cursor 或干预在途任务。产品测试未重跑；完成的是源码/合同/状态核对和历史有效验收的完整性复核。


## 补充评估：三端同期、跨网络与个人持续试用（2026-09-09）

用户新增信息：希望首版 iPhone / HarmonyOS / Android 同期推进；持有 iPhone 15（用户报 iOS 27 beta）、MatePad Mini（系统具体版本待补）、Android 平板（型号/版本待补）、HUAWEI WATCH GT 3（用户报 HarmonyOS 4.0.0）、Apple Watch S9（用户报 watchOS 26）。首轮希望外出跨网络可用，先个人持续试用。上述为用户提供的设备信息，不是本轮连接设备核验结果，也不据此认证 iOS 的“最新”版本。

### 调整后的建议

**支持三端同期推进。** 将第一阶段从“一台手机、同网优先”调整为“三个原生 Surface、同一核心合同、跨网络个人试用”。三端共同实现配对、收件箱、详情、显式已读、缓存/过期、重连与通知状态；按同一验收矩阵逐端通过，不把一端编译通过算三端交付。两台平板可验证各自系统客户端，但不能冒充对应品牌手机小屏或 GT3 Bridge 已验证。

保留独立 AI_Monitor 客户端工作区，未来 mobile/ios、mobile/harmonyos、mobile/android；watch 模块分别隔离 apple-watch 与 huawei-gt3。推荐原生 SwiftUI、ArkTS/ArkUI、Kotlin/Compose，HarmonyOS 工程在确认 MatePad 系统代际与目标 SDK 后锁定。共用业务合同、错误码、黄金样例与状态语义，UI/系统通知/密钥存储/生命周期各自实现。无需为减少三套 UI 而新增跨平台运行时工程。

这与原 iOS/Android 同期方向相容，新增 HarmonyOS 为同级 Surface。同步推进不等于五个完整客户端同时首发：S9 先走 iPhone 通知镜像；GT3 保留既有只读页面，优先验证配对/通信/后台通知，正式双向应用与真实回源仍后置。

### 远程网络要拆成两条链路

- **主动查看/读态同步**：统一 HTTPS/WSS 服务地址，三端用独立 device token。优先复用可核验的现有私有入口；若无三端都能使用的入口，建议电脑主动建立隧道到受控 HTTPS 入口，入口只转发必要客户端接口，核心状态仍在电脑。不要公开开发 HTTP 端口或把 owner 管理入口整套开放。
- **锁屏提醒**：核心经相应平台推送适配器发最小通知，打开应用后再拉授权快照。iOS 走 APNs；原生 HarmonyOS 评估 Push Kit；Android 按具体平板可用服务选系统推送，不能默认有 GMS/HMS，也不能仅用后台 WebSocket 代替。签名、账号和推送能力是待核实前置，不因个人使用自动具备。

建议跨网络使用标准 HTTPS/WSS，避免把未验证的 HarmonyOS VPN 客户端作为三端共同前置。Tailscale 可复用为某些设备的个人连接方式，但不预先宣称原生 HarmonyOS 已有等价官方支持。Cloudflare Tunnel 等出站隧道是可评估的传输方案，不是本轮指定部署对象；实际地区可达性和 WSS 重连须验，第三方 TLS 终止/信任边界需在选型中明确。隧道不是第二套任务后台，也不引入云端状态权威。

该补充取代前文“第一阶段排除所有云中继”的过宽表述：现在需要远程传输入口，可复用基础设施；仍排除自建多租户云后台、云任务库和无关账户平台。电脑关机/休眠不可达时，终端显示最后同步时间和离线；收到推送不代表电脑现在可访问。

### 两种手表分别判定

S9：先实测 iPhone 应用通知的系统镜像，无需为第一个提醒预建完整 watchOS App。镜像受配对、锁定、通知设置等条件影响，不保证手机与表同时提醒；源投递、系统路由、腕上肉眼显示分别记录，不能借镜像伪造独立 watch delivery。若后续需要自主打开历史/任务，再加入 watchOS 客户端及同步。

GT3：用户已明确型号，不再重复询问“是不是 GT3”。还需尺寸/完整固件、当前绑定设备、运动健康版本和开发通信可用性。MatePad 能跑我们的鸿蒙客户端，并不证明这台平板能承担该 GT3 的第三方 Wear Engine Bridge；也不从“平板”二字直接判不支持。保留当前配对，不为评估解绑或恢复出厂。GT3 的 HarmonyOS 4.0.0 与手机/平板 SDK 代际、watch app API 版本不是同一编号体系。

### 首轮交付顺序与验收增量

1. 固定窄核心合同和远程入口方案；三端各自完成安装、配对和第一条消息，同期推进，先通过的一端可先个人使用，不把未通过端写成完成。
2. 在同一阶段接一个具名来源的真实只读摘要，逐步补 task/usage，保持此前身份/新鲜度反例约束；三端不各写采集器或任务状态机。
3. 验证三端平台通知及 S9 镜像，GT3 小能力工程同步验证；不依赖后台常连保活。
4. 三端闭环稳定后开始七天个人试用，真实回复另立合同。

网络验收：iPhone 关闭 Wi-Fi 走蜂窝，两个平板接另一网络/热点，电脑留在原网络；三端能获取同一新消息并收敛已读。分别测试 Wi-Fi/蜂窝切换、锁屏至少30分钟、应用退出/系统限制、隧道中断、电脑休眠与恢复、撤销 token、通知点击时电脑已离线。通知权限拒绝仍可前台主动读取；通知成功率/延迟与前台取数分开报告，不把 APNs/厂商接受消息当实际展示。真实 beta OS 上记录精确 build；个人试用接受该限定环境，但不宣称稳定系统兼容已验。

持续使用还包括签名有效期、安装包更新与重启恢复；个人版本不要求本阶段上架市场，但不能靠几天后失效且无续装说明的包称长期可用。七天记录漏提醒、错状态、耗电、断连次数和手工救援，不代填用户收益。

待补的必要信息：MatePad 完整系统版本、Android 平板型号/版本与可用推送服务、GT3 现配对设备、Apple/Huawei 开发者账号状态。三端目标、外网优先、个人试用已明确，不再次询问这些偏好。

### 本轮官方资料核验

- [SwiftUI](https://developer.apple.com/swiftui/)、[Android Compose](https://developer.android.com/develop/ui)、[HarmonyOS 开发入口](https://developer.huawei.com/consumer/cn/develop/)支持上述原生工具路线；框架推荐是本报告判断，不是用户已指定。
- [Apple Watch 通知](https://developer.apple.com/documentation/watchos-apps/notifications)说明无需 watchOS app 也可由已配对 iPhone 转发通知；[后台通知](https://developer.apple.com/documentation/usernotifications/pushing-background-updates-to-your-app)说明低优先级后台更新不保证送达。
- [Android 前台服务](https://developer.android.com/develop/background-work/services/fgs)要求可见通知并有启动限制；[华为 Push Kit](https://developer.huawei.com/consumer/cn/sdk/push-kit)提供系统通知能力，不证明当前账号/平板组合已通过。
- [华为手机/平板配对指南](https://consumer.huawei.com/cn/support/content/zh-cn16053505/)和[Wear Engine 申请](https://developer.huawei.com/consumer/cn/doc/HarmonyOS-Guides/wearengine_apply)是核查入口，不能据此承诺 MatePad Mini + GT3 具体组合支持。
- [Tailscale Android](https://tailscale.com/docs/install/android)、[HarmonyOS NEXT 支持请求](https://github.com/tailscale/tailscale/issues/18207)、[Cloudflare Tunnel](https://developers.cloudflare.com/tunnel/)用于网络选型边界；未安装或配置任何网络工具。

本轮继续仅评估并补充报告，没有启动三端实施、改变在途 CORE/Cursor、部署远程入口或申请服务。
