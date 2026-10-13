> **历史交接 Prompt，现已由 Codex 接手实施。** 不再按本页旧阻塞或旧轮次执行；现行缺口与证据见[第六轮评审](2026-09-23-tts-avatar-code-review.md)。

# 第五轮复审后续做 Prompt：运行闭环优先，真实服务和真机最后

建议继续刚才的 Cursor 会话。以下内容可完整复制；新会话也能使用，但仍打开同一个工作区。

```text
请继续完成 Anyvia 全端可选 TTS / 用户自制轻量形象的可靠范围。直接实施、验证和记录，不仅回复计划，不自动外派或另开 reviewer。我会带回 Codex review。真实 TTS、共享网关切换和真机调试放在全部可完成的软件工作之后。

工作区 /Users/wangyixiao/WorkSpace/Octoooo
HEAD 基线 251f7134dd29623b29090979e996958b108d069f
实际候选是当前大量 tracked/untracked 未提交文件，含其他任务及五轮评审者修复。不得从干净 HEAD 重建、reset、整体 stash、整文件覆盖或回滚评审修复。保持其他任务工作，未授权 commit/push/merge、公开发布或修改全局配置。

先读项目规则和 docs/README.md，再完整读取：
1. docs/review/2026-09-23-tts-avatar-code-review.md 顶部第五轮裁决与 E1–E6；旧轮次仅作历史。
2. docs/review/2026-09-23-tts-avatar-consolidated-final.md：唯一原始产品范围。
3. docs/review/2026-09-23-tts-avatar-implementation-result.md：原实施记录及顶部纠正提示。
4. artifacts/tts-avatar-review-round5-20260923/candidate.json、gate-final.json/log、ios-final/android-final/harmony-final/tab5、c-regression、qt/qt-retry 证据。核对当前变化，不信旧 hash 就是当前候选。

已证实的进展，不重做或推倒：
- Apple/Android/Harmony 有真实 poster/mouth renderer 和独立开关，Apple 自动/HITL 已接 presentation.speech，手动文字入口独立并提示可能计费。不能继续写成“没有 renderer”。
- Web baseline 重试/新 HITL 与历史区分有回归；最终根 gate exit 0：74 文件1385测试、Chromium56测试、e2e/build通过。三族原生编译、Swift focused、C ASan/UBSan、Tab5链接通过。原生尚无模拟器运行/截图。
- 五轮评审修复必须保留：来源授权/版本grant/预算/fence/身份快照；Web取消及迟到回执；严格C解析；私有解码进程/隔离；Apple包络异步且不延迟watchdog、播放前检查期限、PlayGate加锁、旧回调不释放新focus；Android包络在start之前且网络不持播放锁、player读状态与release同步；三族形象epoch保护；Harmony ready后取包络；MCU start回执后再验总准备预算。新C测试在旧实现上确实失败。
- Harmony preferences POST是服务端支持的兼容方法，不要再次改成SDK不支持的PATCH枚举。
- Qt没有成功编译：Docker可用，两次临时容器安装Qt依赖被Debian镜像502阻断，不能说Docker不可用或已构建。Passport仅HTTP init探针超出factory4496字节，没有产品调用者。

第一优先级 E1：从真实原生运行发现并修完问题
使用本机已有模拟器/SDK或项目局部可恢复环境，启动实际应用，连接隔离测试网关，使用授权sprite包及明确标注的本地TTS fixture。验证默认关闭、形象和朗读独立、静态poster、有嘴图跟实际player clock、自然结束闭嘴、自动语音回复/HITL/手动入口；给截图/录像和可核对的播放与请求轨迹。不要只再加静态说明或纯函数测试。
注入envelope/renew悬挂、start ACK丢失、取消后回调、后台、重绑定、撤权、录音打断、音乐恢复。证明本地停止不等待HTTP，期限失效后不出声，旧回调不影响新轮，unknown不自动再计费。
重点修Apple speechSerial/SwiftUI连续事件可能合并丢失、HITL baseline失败恢复/有界队列；Android连接世代没有完整隔离，hitlReady/seen/pending未在断线/重绑定完整重置，baseline失败无重试。协议generation必须与当前身份和授权匹配。重连不补播历史，baseline期间新事件不能丢。测试必须穿过实际入口，不只测辅助函数。

随后连续完成其余软件项，不把阶段当请示节点：
E2 Qt：在项目局部临时容器/构建环境中建立可复现Qt5+ALSA完整构建；修依赖镜像问题时不关闭签名校验，不修改共享容器。明确编译系统/Qt版本与GM800 Ubuntu22.04 Qt5.15.3的差异，不能把容器binary直接当板上制品。
修SpeechOutput头像加载依赖speech live()/speech_allowed()的问题，用独立avatar epoch和binding；关闭/撤权/包版本变化清空frames，验证manifest版本，避免相同asset路径混旧图。avatar开关不能依赖朗读开关。认证/重连与正在播放请求不能抢同一个reply_或混身份；补取消和终态。ffmpeg启动墙钟不是已消费PCM时钟，改成有证据的播放进度或诚实静态降级。编anyvia-display.pro整个ALSA目标并测播放器生命周期，不用tests/tts.pro或纯核心测试替代。
E3 MCU：继续修ESP请求绝对期限、独立停播及codec跨线程所有权。timeout只在open时计算，不能据此声称write/headers/read总计不会越界；每次阻塞前后检查并限定剩余预算，同时分析底层调用实际保证。codec持锁写入、取消等待、录音/PTT与音乐竞争要有宿主故障注入和完整链接证据。保持严格解析、未对时fail closed、已修late start预算。主机通过仍不算板上峰值/实时性通过。
E4 Passport：根据map测完整HTTP下载播放路径的实际增量，评估已有transport复用与不删除现有产品能力的体积优化。init探针不是最终功能，4496字节不是完整接入所需空间。不得盲扩factory或覆盖cardid；若确需布局迁移，先形成兼容、备份、恢复方案并明确需要用户决策的事项。不能把没完成接入归类成已证明硬件不支持。
E5 隔离：实际验证Linux bwrap、Node可执行与动态依赖路径、网络/文件权限、退出清理与总内存策略。RSS采样+512MB测试阈值不是生产硬上限；无法满足隔离时明确关闭相关导入，不能退回主进程。保留真实存储额度填满、失败保留已授权旧版及撤权回归。
E6 产品旅程/其他前端：走完单图→裁切锚点→发布→授权→运行播放→导出编辑工程→再导入继续编辑。按原终稿逐端核对watch/Wear/GT3/Tab5/Passport/Q10/Aindle/圆屏等，区分静态形象、嘴型、音频输出各自能力；没有扬声器不等于不能画静态图。不能自缩全端范围，也不要动无关dirty。

固定产品原则：朗读/形象默认分别关闭；试听不打开自动开关、不关闭STT；保存配置不计费。用户配置已有云端/本地API，本地不自动安装模型。不引入Cubism/复杂Live2D或自动AI建模扩大可靠范围。密钥不进入日志、截图、Git或Prompt。并行任务的未验改动不随本功能部署。

验证与执行：
普通工作当前宿主连续完成。允许范围内源码/文档修复、既有工具链、隔离测试网关/模拟器和可清理的项目局部构建环境；不要修改共享运行实例或其他任务容器。缺一个工具只阻塞相关项，继续其他项；没有做可用模拟器测试不是外部阻塞。长命令有超时、日志、退出码和本任务清理，不重复启动活任务。
先针对失败的行为写有效回归，证明旧实现会失败；最终pnpm gate及每个受影响平台的真实构建。根gate与重型平台构建错开，不降低断言换绿。原生状态机必须有运行证据；编译通过、helper测试、fixture服务、真实provider、设备体验分别登记。

最后才进入真实服务和真机：
软件工作及其必要门禁完成后，沿用已有授权从指定开发配置位置查找TTS密钥，绝不输出值；固定少量短句的真实豆包probe验证adapter/sample_rate/格式，记录次数与费用actual/unknown。再隔离网关联调，最后已授权可用真机。
GM800核对可信SSH主机指纹，不关闭校验或盲删known_hosts；临时known_hosts缺失不是永久阻塞。任何切换前备份本任务可归属binary/config并准备恢复，保留LinuxFB、顶部音量/亮度HUD、按键及Wi-Fi修复。验证语音回复/HITL、取消/录音/音乐恢复、重启、断网重连和插拔网线不重播。需要用户实物操作或主观音质评价的项最后明确提出，不伪造。

交付：
更新现有implementation-result，不新建一套平行方案。逐项回应E1–E6及原终稿范围，列代码/制品/模拟器/真实服务/真机证据、所有未完成项及具体阻塞。不以测试数增加、无qmake或探针超限代替产品闭合。不能自行缩范围宣布完成。
保留失败与成功日志，记录实际HEAD、tracked diff哈希及算法、相关untracked文件哈希和运行时对应的候选；不得把旧hash当最终状态。未commit/push。不自称独立GREEN。给简洁总结和文档路径，我会回来review。
```
