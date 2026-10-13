# 给原实施任务的下一步 Prompt

以下全文复制到原实施任务；先在末尾附上环境清单中的已准备项。未填的外部操作保持未授权，不开启新任务或自动委派。

---

继续 Anyvia 已有架构候选，在原 worktree `/Users/wangyixiao/WorkSpace/Octoooo-architecture-p0-p1` 工作，当前宿主直接完成。主仓 `/Users/wangyixiao/WorkSpace/Octoooo` 默认只读。不要另起一套架构或反复要求“继续 P3–P8”。

先读项目约定、`docs/README.md`，以及：

- `docs/review/2026-09-22-architecture-consolidated-final.md`
- `docs/review/2026-09-22-architecture-continuation-execution.md` 的“剩余验收与整合准备”追加段
- `docs/review/2026-09-22-architecture-acceptance-review.md`（最新裁决）
- `docs/review/2026-09-22-architecture-environment-handoff.md`
- `artifacts/architecture-acceptance-review/final-candidate.json` 和对应日志；这是代码验收时的固定基线，后续“先模拟器、发布前真机”文档修订不在该旧指纹内，不要按旧清单覆盖新文档；旧 acceptance-integration 清单是历史基线

先查询 HEAD/分支/dirty 和当前内容，核对交接后新修改，完整保留。原 HEAD 为 `251f7134dd29623b29090979e996958b108d069f`、分支 `codex/architecture-p0-p1`。不 reset、stash 覆盖、删除 artifacts 或对移动中的主仓直接 apply。

本次目标是先完成模拟器/合成环境调试、目标编译与架构整合，所有物理设备测试统一放在对应平台正式发布前。真机未提供不阻塞当前开发和整合；不要现在索要真机、连接物理设备、安装真机 App、刷写或操作目标板。不是重做已通过内容。没有环境变化就不要循环运行已知失败的 Harmony image/Wear/Linux 查询。

必须保留最新修复：

1. Vitest 根配置排除 `artifacts/**`。旧整合/主仓快照在 artifacts 中保留；各快照 gate 只能从自身 root 执行，防止重复计数和误收集 GT3 node:test。
2. mock Gateway 的 `pairing_approvals` 记录成功批准次数；iPhone/display 断线前后比较真实批准次数，不能退回只比较 Set 设备数。
3. DisplaySyntheticUiTest 位于 `src/androidTestDisplay`，不进入 companion 测试 APK；保留下一页第17条断言、关闭详情不等于 dismissed 的语义。
4. 前序 SDK 401/403 清缓存、Web 项目撤权清正文、TLS 精确预检白名单、SW v9、生成 bundle check、TTL/SessionRef/中立端口、attention intent 恢复和 unknown 不盲重投全部保留。

整合流程：

- 如果我提供冻结窗口，先固定双方 tracked+untracked、HEAD、执行位、symlink 完整快照，确认两次读取无并行变化，再在独立临时副本三方整合。
- 上轮 1356/47 只属于历史 integration-latest；主仓后来有飞书依赖和 AgentInput/Gateway/Codex/Web/Linux 新修改。不得把旧结果冒充最新整合通过。
- 主线已有 start/stop、timer、只读反向请求拒绝等修复必须保留并映射到候选分层；不要用旧架构包覆盖最新主线。对飞书/依赖、Linux 音量按键等重叠路径逐项核对行为，不能只信文本自动合并。
- 当前候选最后 gate 是 1333 Node/47 Chromium。数字不是必须保持的指标，以新快照真实唯一用例、失败/skip/not-run 为准。新整合执行完整 gate、仓外 delivery、受影响合同包/平台检查。Qt 目标编译、模拟器运行与真机验收分层记录，Node pass 不能代替它们；真机待验只限制相应正式发布，不阻塞当前整合。
- 没有写回/commit/push 授权就交付具体临时整合候选和补丁，不碰主仓。若已明确授权相应动作，按范围完成并在最终操作前核对双方未漂移及 required gate，不每步重复请示。

环境验收：

- 按我填的环境字段先确认版本、目标和唯一模拟器实例；无需填写真机字段。使用任务专属模拟器/目录/端口/临时数据，结束只清理自己创建的资源。
- Harmony 先在独立 unsigned 副本确认 inspection hook 真正落盘，取精确任务图并在执行前停止；确认无 SignHap 才构建指定任务。不能再发生“先构建、后取图”。若安装需要签名，先给具体要求，不擅用个人签名或改原 profile。
- Wear 必须使用 Wear image；Linux 优先开发环境/虚拟机编译与可运行 UI，目标 LinuxFB/ALSA 留到发布前真机验收。ESP32/GT3 等无等价完整模拟器时先做目标编译、协议/状态机和 host 测试；不能伪称整机模拟通过，也不为凑数开发新模拟器。C3/P4 已编译通过，无相关变化不重复构建。缺少模拟器时记录具体运行缺口，继续其余工作，不改用真机。
- Claude 只在我批准的专属项目/会话和预算内操作。先核对官方精确 resume 语义和锁定 SDK/CLI 组合，权限批准不由 observer grant 代替；不读私人历史，不自动重投 delivery_unknown。账户登录不等于授权。
- Windows/macOS 若没有独立产品工程，本阶段可按我选择的 PWA 边界交付，不为了矩阵凑数造壳。

发布前真机门禁：

- 当前仅记录“真机待发布前验收”，不算通过，不要求现在准备设备。到对应平台正式发布前，再集中核对目标型号/固件、安装/升级/恢复、授权/撤权/重连及适用音频、输入、推送、后台、资源和长驻能力；明确设备操作授权后执行。失败修复并重验，未验平台从该次正式支持范围排除或保留待发布，不用模拟器结果替代。
- 真实 Agent 接口验证并非真机测试；合成 Agent 可先调试，真实接入支持仍须在已有授权与预算内验证。其他 required gate、许可证和外部动作授权保持原边界。

验证与收尾：

- 新代码使用适当测试，保留失败原日志；只在变化、失败原因修复或未解决问题需要时重跑。既有源码和制品一致的检查可复用并注明，不把复用写成独立执行。
- 固定最终 HEAD + 完整 binary patch，在临时目录重建核对集合、字节、执行位和 symlink；核对主仓入口/结束差异，区分其他任务写入与本任务操作，不能把主仓并行变化抹平。
- 更新最新 review/执行记录，保留旧历史；给出本轮完成、具体回报、真实验证、制品范围、剩余阻塞和一次性所需决定。未验的真实服务/硬件/远端 CI/正式发行单列。
- 已授权可完成部分持续做完，不阶段性问是否继续。不启用监督编排，不自称独立 GREEN。

我提供的条件/操作授权：
真机统一延期到对应平台正式发布前。
（这里仅填写当前整合/模拟器/构建环境及可选真实 Agent 条件；不需要真机字段。缺省外部动作不授权。）
