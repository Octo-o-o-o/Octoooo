# Mac 日用实例升级接续（2026-10-10）

状态：in_progress。用户已明确授权推送和部署，并指定在完整真实验收后替换此 Mac 当前日用实例。工程候选已提交并推送到 codex/mac-continuation-20261010（b8cdcd43b96af225a7dff71fb59fef3f07ddfe34，已核对远端）；main 仍为 b14e5b1。最新整体门禁与公证制品见末节。尚未完整验收、发布或切换日用服务。

## 实际目标与迁移验证

现有 `com.octoooo.gateway` LaunchAgent 从原 Octoooo 工作区运行构建产物，使用原独立环境文件。原服务 `/health` 返回 200。配置及凭据不复制进仓库，原工作区的既有修改保持原样。

在仓外 0700 私有目录中从只读 SQLite 连接取得约 394 MB 的在线一致快照，并保留原快照及两次演练副本。这是迁移演练输入，不是最终停写备份；切换时仍须停止原写者并取得最终备份。快照有 54 个非 SQLite 内部表，没有 personal_* 表。

第一次启动失败：历史 `pairing.approved` 事件带 `quota:view`，但信封标为 1.0.0，违反冻结的 1.0 schema。新增受限历史读取投影：仅在移除 quota:view 后严格通过原 1.0 契约、保留权限并改用 1.1 信封后也严格通过契约时返回 1.1 视图。SQLite 原始信封不改写；新事件入口及冻结 schema 不放宽，未知/重复/其他新 scope 仍拒绝。该投影不创建设备或授权。

修复后的独立副本启动和健康检查通过，未认证 Owner 请求 401；数据库 integrity_check 通过、foreign_key_check 为 0。但该次演练存在下述用量采样范围问题，不能充当严格隔离验收。

逐表对照发现 51/54 个原表的原始列与全部行保持一致。其余三个是 quota_sampler_state、sync_changes 和 usage_observations：用量初始化/维护和采样启动会更新它们，两个旧用量行被清理。尚不能将此结果称为全部历史逐行不变。独立副本新增到 177 个表。原始数据库与原服务未作迁移。

## 演练范围异常（保留，不撤销）

2026-10-10 14:13:25–14:13:29 UTC，仓外 `runtime-run-2.json` 对应的首次成功启动演练未显式配置 quota.official=false。Gateway 缺省为 official=true，QuotaSampler 在非 Vitest 进程中会进入官方用量采样；该路径可能运行本机官方客户端及读取账号凭据，其中包括 Claude Code 的 Keychain 只读查询。缺省行为在脚本编写时被遗漏。

脚本已结束并 await Gateway.stop。日志仅有通过提示，不含凭据。未查询秘密核实结果，不能据此保证未访问账号或 Keychain；也不能把未看到错误等同于未发生读取。没有恢复、删除或修改任何 Keychain 项。此前 Windows 交接的 Keychain 事故记录继续独立保留。

已告知用户。暂停此类带默认采样的演练。后续必须显式禁用官方采样与命令、关闭外部来源/通知/扫描，并在测试副本上执行恢复隔离；不得使用日用凭据作演练配置。已只读核对原快照和演练副本：agent_messages 仅 1 条 failed、presentation_jobs 为空、agent_attention_requests 56 条 outcome_unknown、agent_attention_outbox 56 条 published，未发现这些队列中的待发任务，状态前后相同。此核查不代替对用量采样的范围异常记录。

## 本轮代码与验证

- 首次设置补全 Claude、Gemini CLI、Cursor CLI、Hermes、OpenCode、OpenClaw、SayDo、其他 ACP 入口；仅保存选择，不增加能力声明或暗中创建连接/派发。
- 新增中断重载验证，覆盖真实 Gateway 持久选择及零自动派发。三浏览器共 12 项通过，eslint 与 Web 类型检查通过。首轮新增测试未等待异步阶段保存导致 3 项失败，修正测试等待后通过，原日志保留。
- 历史 quota 配对读取投影的 4 项服务测试通过：重启/日志恢复、原始字节保留、无设备授权、新入口拒绝、未知/重复/其他新 scope 拒绝。相关 lint 与完整 typecheck 通过。受影响大回归和最终完整 gate 尚需执行。

## 仍需继续，不能据此宣称完整升级

源码核对确认，完整 onboarding 的新建/连接/恢复入口与全 provider 真实首轮仍不完整；现有首次设置的完成证据只接 Codex 独立试运行。W11 生产 verifier 当前接受的确定性编译器为原生状态查询，完整有限代答/代选与维护 AI 尚未实现。W12 已有应用内规则、预算与合并展示，但不等于完整原生推送/回归卡/漏报验证。SayDo 四效果/B1/持续同步、原生全旅程、真实云备份换机恢复等仍须按原合同逐项闭环。

最终四角度独立审查、精确签名 RC/SBOM/安装升级回退、真实账号/设备与五人试用、至少七天观察均未完成。部署目标已明确；以上工程和验收条件不能由该授权自动视为通过。继续完成独立可做内容，未达到切换条件前保留原服务。


## 2026-10-11 凌晨接续状态

成果生产切片已接通 Owner 导航、来源事项/请求、不可变文件版本、父版本与本人验收，以及显式删除整份成果。删除旧附件或含最后引用的资料时，若仍有成果版本引用则拒绝并完整回滚；不能静默删除无关已验收新版。隐藏 state/缺失投影的加密残留按认证内容扫描擦除。尚无 Agent 文件自动返回、修改版本完整回流及 Office 预览，不能将此切片称为成果闭环全部完成。

OpenCode/OpenClaw 已有本地请求分页与重新打开；暂停/移除连接后仍能读本地历史，远端动作继续受限。切换 OpenClaw 请求会重置历史游标。第二轮四路审查及后续局部 fresh 复验原稿完整保存在 MAC-PRE-DEPLOY-REVIEW-2.md；旧 RED 不覆盖或删除。

最新整体门禁仍为 gate12 失败，gate11 的全量通过早于最后观察者修复；针对失败补验三引擎通过但不能代替最终整体结果。源码其他 provider onboarding/受控执行、完整 W11/W12/SayDo/移动端与云备份仍分别开放。

Apple Developer ID 签名身份已确认；Keychain 的 WQ_NOTARY profile 实际只读 history 请求成功。尚未公证本次最终候选。设备清单实际可见 iPhone 与 iPad，用户明确设备均可用，但参与者只有本人；五人试用和至少七天观察未豁免。没有切换此 Mac 日用服务。


## Mac 复审候选与公证制品（2026-10-11 01:04 +08:00）

四组候选集成之后，新增成果版本/本人验收生产切片、请求本地历史恢复、历史 quota 严格兼容读取、默认官方采样显式选择及价格证据更新。四路独立评审与三轮局部 fresh 复验发现并修复附件引用删除旁路、隐藏状态密文残留、回滚误发观察通知和历史游标问题。原稿与旧失败保留在 MAC-PRE-DEPLOY-REVIEW-2.md。

最新 `combined-full-gate-13` 单次退出 0：主测试 2313 pass / 55 skip，tooling 311，smoke 1，native 9，Chromium 163 pass / 4 skip，Firefox+WebKit 272 pass / 22 skip；E2E、API 索引通过。前一轮 T03.609 失败截图证明空原话触发浏览器 required 校验；补足初始读取等待与输入断言后定向三引擎及整体通过，输入丢失的独立根因未关闭。

Developer ID 签名制品 `architecture-delivery-kX0RsQ` 的 7360 个输入摘要与构建后源码一致；App 和 DMG 均获 Apple Accepted 且 stapler 验证通过。DMG SHA256 为 b8c4a4b742c617591d5163f4dfcd94436cb72ebba10188c1fc9991f448b834c6。先前 WQ_NOTARY 在提交前找不到配置，实际改用已成功读取历史的 OctoDesk-Notary；不是重复提交。此机 Gatekeeper enforcement disabled，不充当默认策略干净机器安装通过。未配置专用 provisioning profiles，未打包本地解锁及 MCP Keychain 专用 helper，不能据公证推断这些能力已完成。

精确制品的嵌入 Node + Gateway 在历史快照私有副本上启动：health 200、未认证 Owner 401、integrity_check ok、foreign_key_check 0。54 个历史表中 50 个原列原行相同；用量状态/健康/观察与 sync_changes 4 表按既有启动维护发生变化，不能称全部数据逐行不变。已显式关闭官方采样与命令，无外部来源/通知配置。该探针不是 GUI 启动器、完整安装升级回退、原生真机或日用切换验收。私有 SQLite/事件不进入证据包或 Git。

证据见 mac-reviewed-candidate-results.json 与 mac-reviewed-candidate-evidence.zip。源码缺项仍包括其他 provider 完整 onboarding/受控执行、Agent 成果文件回流与 Office 预览、完整 W11/W12/SayDo/原生旅程和真实云备份恢复。五人试用与至少七天观察未完成且未豁免。当前只是可保存的工程候选，完整升级未验收、未发布、未切换此 Mac 日用实例。
