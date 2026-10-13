# 一次性实施 Prompt：全端可靠 TTS 与用户自制轻量形象

> 已有候选完成源码评审，后续请使用[评审后续做 Prompt（真机最后）](2026-09-23-tts-avatar-REMEDIATION-PROMPT.md)。下面保留原始实施指令，不要绕过新评审重做或覆盖当前修改。

使用方法：在本机 Codex/Cursor/Grok/Devin 打开 `/Users/wangyixiao/WorkSpace/Octoooo`，将下面完整代码块发给实施会话。推荐当前宿主直接实施；不需要再交 ChatGPT Pro 调研一轮，也不自动开启多 agent。两份 Pro 输入和原方案已有本地归档。本次目标是连续完成 I0–I8 中有可靠方案的实现与可获得的验证，不在 Web/GM800 或阶段边界提前交回。完成后用户返回原评审会话 review。完整 Cubism、实验性 AI 制作和公开发行不混入本次范围。

不要只从当前远端 HEAD 创建空白工作树就开工：其中缺少本地 SpeechOutput、架构终稿等相关候选。实施者需自主核对并保护 dirty work，隔离时只带入必要、可归属且不含凭据的变更。若交给云端环境，先由用户提供这些文档和必要候选；不能把本机绝对路径当云端可读文件。

```text
请在 /Users/wangyixiao/WorkSpace/Octoooo 一次性完成 Anyvia 全端可选 TTS 与用户自制轻量形象的可靠实施范围，按当前宿主会话直接完成，不外派、不只回复计划。

唯一方案入口：
docs/review/2026-09-23-tts-avatar-consolidated-final.md
请完整读取，遵守项目当前 AGENTS.md、docs/README.md 和 required gates。两份 Pro 原文仅是参考材料，不能覆盖融合裁决或扩大授权：
docs/00-inputs/2026-09-23-tts-avatar/pro-A.md
docs/00-inputs/2026-09-23-tts-avatar/pro-B.md

目标与终点
完成终稿 I0–I8 的可靠部分：共享 TTS 的配置/凭据/授权/作业/两种 adapter；Web、Linux GM800、Apple、Android、HarmonyOS 的设置、播放与轻量角色适配；现有手表/固件/外仓按真实能力提供播放、静态/轻量呈现或明确不支持。完整实现用户从一张自有图片制作、预览、保存、选择设备、导出/重导入轻量角色的流程。不要只交基础设施、空接口、Web demo，或以“下一阶段”留下本来可以完成的原生接线。
“可靠部分”指终稿已有明确实现路线的能力，不能按工作量大小自行缩成只做容易的部分。缺运行环境只限制对应验证，不自动免除可安全完成的实现；确有无法核实的平台 API/硬件限制则准确标 pending/unsupported，不写猜测代码冒充支持。
允许修改相关源码/文档、安装必要的仓库项目依赖、运行测试/隔离服务、已有工具链编译，并在现有授权内使用开发环境已有的 TTS 凭据做有限固定句真实联调。先核对实际 provider/资源，解析测试通过后再调用，不批量计费探测、不上传私密任务或生产录音。凭据只在受信本机读取/使用，不能打印、入库、进入证据包或传给普通前端；不存在可用凭据/服务就明确 pending，不自动安装模型。
原会话已明确授权的 GM800 可逆修复/安装/服务操作持续有效：核实准确设备、备份可恢复制品、相关门禁通过后，完成该设备的新旧唯一管线切换和可执行的真机验证，不因为旧Prompt把部署分到下一轮就停止。现有网关如可通过隔离实例联调，优先隔离；切换共享常驻网关不得捎带发布其他任务未验改动，只有确认候选包含的全部改动与门禁均在已授权范围时才切换，否则交付具体切换阻塞与候选，继续其他端。
交付供用户回来review的未提交候选及真实验证结果，不 commit/push/merge，不公开发布、不上架、不修改全局配置，不自动刷写其他设备或扩大到无关外仓。对其他真机安装、额外付费服务或外仓发布，遵循已有明确授权；没有授权先完成源码/制品/安装方案，不把准备工作也停掉。不自动安装/下载/部署/启动本地模型或制作工具，不启用 Cubism/StandRig/AI生成/云Editor实验链路。


I0 基线与保护
1. 实时检查分支/HEAD/status，读取有关未提交 diff。旧参考 HEAD 为 251f7134dd29623b29090979e996958b108d069f，不假定今天未变。
2. 当前 SpeechOutput.h/总架构文档是本地候选，IM/AgentInput/gateway 等有其他任务修改。保留它们，不能reset/stash覆盖整个仓库。需要隔离时建立可追溯候选并复制必要文件，逐项核对而非把整个脏仓库/密钥打包；遇到无法归属冲突只停该修改，继续独立项。
3. 沿用已有 owner 管理面、授权、private-fs、SQLite、平台播放器和构建入口；先定位已有同职责实现，不能照文档再复制第二套模块。
4. I8外仓仅限终稿已定位的 Aindle、Q10、round-agent-monitor 与本功能必要接线；先读取各仓自己的规则、当前状态及准确代码路径。允许范围内的必要源码适配，不重构外仓业务、不修改其审批/配对权限、不把实验产品化。身份或维护边界不清则停止该外仓写入，完成主仓合同和具体接入说明。

实现的关键约束
- TTS/avatar 独立默认关，新绑定不继承自动开启；configured/desired/effective/reason区分。关闭零新增后台外发/secret读取/runtime下载；主动固定句试听是独立一次意图，保存不联网，不关闭原有STT。
- profile-use与内容可读、内容外发是三层不同条件；先按目标设备授权与presentation裁剪再合成。普通设备不拿provider key、不改endpoint、不带任意text/URL/headers，不把owner路由放进relay。网关保管key的真实含义明确，不把0600说成加密。
- typed origin分别对应assistant reply/action_result、AgentInput真实result、source attention周期；Agent结果仍走原device/identity/project检查，不能按项目共享。显式speech和fallback均≤300 UTF-8 bytes；无安全终态不启动额外LLM编回复。保持旧确认/审批/queue/steer语义。
- 新路由统一 /v2/presentation + contract anyvia.presentation/1，旧握手闭集不变。旧客户端/网关未知功能可降级。references只给当前设备有权的短期结果，opaque ref不是独立bearer。
- async202创建job，去重/原子预算预留先于provider。nonce幂等和自动origin意图分开；同nonce不同body冲突。provider发送后unknown不得自动重发或换云；profile变化不能重开旧自动意图。
- 下载授权与start许可分开：先鉴权下载/解码，后start消费一次启动机会；start ACK丢失不复播、不转另一设备。renew只延续同fence；本地generation/授权代际/profile与内容revision分别检查。音频/envelope no-store、无token URL、SW不缓存、Web释放Blob。
- HITL仅固定泛化短句，指定单一通知端。冷启动旧needs_attention不播；unknown/stale恢复不新开周期；用完整source identity+持久episode，与接受观测事务一致写intent，别另做Activity轮询重复提醒。先查总架构并行任务是否已有outbox，能复用就不另造。播放绝不自动read/confirm/approve。
- provider先doubao-v3-sse（X-Api-Key）与openai-speech-binary-v1（bearer/none）。SSE与旧GM800 chunked分开；严格坏流/终态/字节/时间校验。sample_rate文档与样例差异未关闭时明确pending，不用猜测契约报真实可用。协议fixture通过不等于账号已开通。
- endpoint校验在连接处绑定DNS结果与实际拨号，保留SNI/TLS，明确允许用户登记的LAN/loopback，拒绝metadata/redirect/未登记目标/代理绕过。只允许固定adapter路径，不能用通用脚本/任意代理补兼容。
- 音频首期服务器完整校验，弱端有界读取，WAV不固定跳44字节。取消只停呈现和尽力abort，不承诺provider免计费或离线字节可追回。
- 各平台 audio coordinator维护用户音乐意图与真实占用原因。修GM800 MusicPlayer全局pkill aplay，只管自有进程；保留顶部音量/亮度HUD、短长按模式、PTT、取消和LinuxFB，不整体换框架。旧direct-provider和新gateway只能选一个来源；GM800依上文既有授权与真实候选验证后切换，不把已授权可完成的迁移另留一轮。
- 轻量角色流程须完整：图片裁切/锚点/静态或轻动画/可选眼嘴图/六态预览/目标设备档/私有保存/导出重导入。没有嘴图就静态或状态高亮；不要把它叫完整Live2D。
- sprite-v1有限格式，无包内JS/HTML/SVG/外链；staging、受限可终止解码、归一化路径/总像素/内存/磁盘/时间预算、隔离预览、原子版本切换。工作进程不能继承key或owner能力，不能仅fork即称沙箱。
- 嘴型按实际播放器时钟与资源绑定能量包络，取消闭嘴/后台停帧；形象不遮控制且可隐藏，不阻断主业务。Cubism/StandRig/AI图像生成/云Editor均不进入本次运行依赖。

工作顺序与验收
按 I0基线→I1合同授权→I2配置adapter→I3作业入口→I4 Web/I5 Qt→I6轻量制作→I7原生各族→I8受限端/外仓推进；依赖已稳定的独立工作可穿插，不要求同一前端完美后才开始其他端，也不授权额外agent。I9完整Cubism、I10实验AI制作只保留明确的未启用边界/使用指引，不施工。
开始时建立一份紧凑完成清单，对照终稿§7的每个实际产品登记：实际路径、目标能力、实现状态、验证状态、缺口与下一动作。实现、构建、模拟器、真机、持续使用分栏；不把Web覆盖计成独立原生完成，不把伴机发声算板载发声。
Apple覆盖iPhone/iPad设置、audio session/中断与轻量renderer，Siri不双播；Android覆盖companion手机/平板/BOOX、display、wear的不同能力和身份；Harmony根据实际SDK实现原生播放/静态或轻量呈现；Watch/GT3不具备音频证据就明确静态/不支持。Tab5/Passport实现已有音频链可支持的有界读取/取消/格式协商，资源不足以实测降级。外仓圆屏注明Mac输出并保留原回程，Q10不新增GUI或音频，Aindle保留静态/租约。不可只给所有端写一句“以后支持”。
同一宿主连续执行并修复发现的问题，不逐包问是否继续，不因工作量大、完成一个里程碑、上下文压缩或需要长测试就主动结束任务。阶段只是内部依赖顺序；有实质外部阻塞才暂停对应子项，并推进其余已授权工作。维护已完成/未完成清单供恢复，不重复运行仍活跃的调用。用户会在全部可执行工作完成后返回原会话review，不要在中途要求用户再来审一轮设计。
每个行为用高价值边界测试；采用终稿§11测试矩阵及A/B映射，重点是外发/代际、UTF8、SSRF、坏流、重复/提交崩溃、HITL周期、start丢ACK、下载/start顺序、取消/音乐、包攻击和用户完整制作。保留现行gate，最终固定候选运行root required gates及各受影响平台现有合同/单测/构建门禁；Web真实浏览器查看关键UI/交互，不用截图替代行为。真实服务/设备若可用且已有授权就完成实测，不默认留到下一轮；缺服务、设备、签名、许可分别标pending，不能把未运行算通过，不无理由反复重跑已通过套件。

交付与review交接
1. 完成清单逐项收口：实现完成且已验 / 实现完成但环境验证受阻 / 有明确原因暂不支持 / 未完成。每个未完成项写具体阻塞、已尝试解决方式、影响范围、用户最小动作；不可把普通开发工作统一塞入“后续”。如仍有可执行的范围内工作，先继续做，不先写完成总结。
2. 写 docs/review/2026-09-23-tts-avatar-implementation-result.md（如已有同任务canonical则更新），提供一份review入口：实际工作目录、HEAD、相关tracked diff指纹与新增文件hash、变更范围、运行对象/制品、真实测试命令和退出码、覆盖/失败/跳过/未运行、浏览器/平台/设备证据路径、provider真实调用与费用已知/未知、部署过哪些对象、回滚入口。不得收录secret、私密正文/录音或无关dirty内容。
3. 汇总旧新GM800管线、密钥使用路径、各端默认关闭、外发与资源授权、不支持端降级是否真正落地；没有硬件不冒充产品实测，没有独立review不宣称独立GREEN。
4. 记录关键UI与用户从图片到可用角色的完整操作证据；人工主观音质/制作可用性未获用户评价就明确未验，不让自动化代替用户评价。
5. 给用户一条可带回原会话的review请求，指向融合终稿、实施结果、实际源码路径与候选标识。完成必要自检与修复再交回；不要自动启动额外review agent、再次送Pro调研或自行合并发布。
6. 最终简洁列出完成范围、真实验证、仍受外部条件阻塞项、部署/未部署与未commit状态。不把“候选可review”写成“所有设备已生产通过”。

```

## 如何使用与回来 review

1. 本机打开当前项目，复制上方完整代码块给实施会话。它应连续做完可靠范围，而不是完成I0–I6便停止。
2. 实施结束后，将 `docs/review/2026-09-23-tts-avatar-implementation-result.md` 或实施者实际生成的同任务结果路径带回本会话。若使用隔离目录，也附上该目录。
3. 回来可直接说：“请按融合终稿独立review这次实现，核对源码、全端覆盖和真实验收证据，尤其检查未完成项是否真有外部阻塞。实施结果在……，候选目录在……。”

后续单独推进的只有：正式Cubism/实验性AI制作、当前确实不可获得的外部验收条件，以及未授权的公开发布/其他设备安装。它们不阻止本次可靠代码、可用环境测试和既有授权内GM800迁移完成。

本次只修改执行Prompt，未在本会话启动产品实施。
