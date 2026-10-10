# Mac 上线前独立核对（第一轮）

候选：b14e5b1 上的 262 项未提交输入，冻结摘要位于本机工具目录 `review-candidate-inputs.json`。四位 reviewer 均为 fresh、只读且不继承作者实施历史；未使用真实账号或修改文件。此轮结论对应修复前候选，不给后续修复或最终签名包背书。

## 产品与 onboarding 原稿

结论：不建议将当前候选标为“完整产品交付／可替换日用实例”。固定清单的 262 个文件 SHA 全部匹配；以下是当前源码确认的可修实现缺口，不是外部账号阻塞。

1. [P1] 首次设置无法接受目前已实现的受控请求路径。
`apps/gateway/src/adapters/sqlite/personal-onboarding-source.ts:14` 只列举 Codex trial；23、33–34 行拒绝或固定判定其他 provider 未就绪。38 行又强制 toolsDisabled 与 networkDisabled 都为 true，而连接中心实际允许的 codex-owned-stdio-scoped-linux 两者都是 false。
触发：用户选 OpenCode/OpenClaw/Claude，完成其独立请求；或者选受管 Linux Codex 完成真实试运行，再回首次设置核对。前者永远找不到测试，后者仍被判工具隔离未验证，完成按钮不能启用。
替代路径已证伪：连接中心虽挂载各 provider 请求组件，Onboarding source 没有读取它们；“保留进度，先使用本地功能”只能退出，不能完成首次往返验收。需要按 provider／execution scope 读取各自真实证据，不能直接放宽成任意诊断成功。

2. [P1] 已提交 OpenCode/OpenClaw 请求在离开页面后失去历史与停止入口。
`apps/web/src/owner/personal-opencode-invocation.tsx:6` 和 `personal-openclaw-invocation.tsx:9` 仅在组件 preview state 保留请求 ID。查询历史、状态和取消均依赖它，全部入口也受 preview 条件控制。
触发：发出请求后按提示切到“待回应”，再返回连接中心；或切换浏览器标签导致连接中心隐藏时清除 vault、卸载 Scope。新组件生成新 UUID，旧请求无法重开。用户只能创建新请求，无法从正常 UI 对账未知结果或停止原请求。
替代路径已证伪：`apps/gateway/src/gateway/personal-opencode-http.ts:5` GET 必须知道请求 ID，没有列举入口；`adapters/sqlite/personal-workspace-history.ts:19` 的记录投影没有 OpenCode/OpenClaw invocation/history 域；连接历史仅显示连接版本。需要可按空间／连接／事项列举已保存请求并重开详情的服务和 UI。

3. [P1，完整范围缺项] 成果库仍没有生产入口与成果版本闭环。
`apps/web/src/owner/main.tsx:39` 的 Owner 页面目录没有“成果”；`workspace-records.tsx:74` 明确只展示本地资料／事项版本，且其实际事件类型也不含成果。对 Owner、personal 协议及 SQLite personal 域检索没有找到 ArtifactVersion／artifactId 对应实现。
后果：外部 Agent 返回文件后，无法走 experience/11 §4 要求的独立成果导航、稳定版本、来源会话回访及修改版本回流。已有资料附件和新增输入图片上传不提供这一闭环。此项属于实现缺口，不能归为等待消费产品 API 开放。

覆盖边界：本轮只读检查生产 UI、Onboarding source、请求 HTTP／SQLite、记录投影与现有验证报告，未执行作者给出的命令、未运行账号／网络测试。已有完整 gate 和三引擎报告可证明其列明的测试，不能证实以上未覆盖旅程。真实供应商账户、Mac 实际问答、实体移动设备、7 天连续使用和 5 位非开发者试用均未在本轮验收；不判 PASS。

## 协议与连接原稿

协议方向结论：不能按完整产品闭环验收；发现 1 个确定的日用可靠性问题，另确认已有生产接线缺口。

1. [P1] OpenCode/OpenClaw 任务通道将在次日硬过期。
`apps/gateway/src/modules/shared/opencode-model-target.ts:18–22` 把价格证据截止时间写死为 2026-10-11T00:00:00Z，即台北时间 10 月 11 日 08:00。新 OpenClaw 在 `adapters/openclaw-linux-scope.ts:23` 复用该编译器，OpenCode 同样调用；到期后配置、账号均正常仍无法准备任务，模型最后出站检查也拒绝。
独立证据：只读调用现有构建产物的纯函数，截止前 1ms 接受，截止时及七天后均返回 OpenCode price evidence unavailable or expired。未使用账号、网络或写状态操作。
证伪检查：搜索生产源码及 scripts，没有发现可更新的价格证据源或续期入口；重启和重新 prepare 无法解决。该常量来自既有基线，本轮新增 OpenClaw 接线继承问题。应提供有验证依据的维护/续期机制，不能直接删除失效保护。

2. 完整交付阻塞：Claude/ACP 等仍有确定的生产实现缺口，不能仅列缺账号。
- `gateway/composition.ts:131`：Claude 执行 scope 仅依赖构造注入；实际生产入口 `src/index.ts:9`、`src/installer.ts:217` 均不注入。`personal-claude-managed.ts:24` 因此固定拒绝任务准备。
- `gateway/personal-acp-runtime.ts:27`：执行绑定固定返回 422，仅诊断。
- OpenCode/OpenClaw 的默认受控执行宿主仅 Linux；Mac 诊断通过不证明任务通道可用。SayDo 装配在 composition.ts:119 仅限 Windows。
替代路径核查：软件测试可以注入 scopes；这不是实际启动入口。既有 Linux 宿主也不能自动证明 Mac 已通过远程 connector-host 接通。状态文档已经承认这些未完成项，属于实现范围欠账，不是本次新回归。

已抽查连接组合根、OpenClaw 任务/事件/历史/取消、原生回应组合、SayDo 诊断及事件入口；相关冻结候选文件摘要匹配。未做全量协议验收、真实付费推理、源端批准消费、断线恢复或七天日用观察；没有新增“真实服务通过”结论。

## 数据安全与授权原稿

只读审查完成：未确认本轮新增的高影响数据安全或授权缺陷。这不是生产安全认证，也不替代真实环境验收。冻结清单 262 个文件 SHA-256 全部匹配。

已核对的边界：
- 唯一派发：媒体沿既有 admit → consumePermit → unknown → withConsumedDelivery 路径，重复请求只观察；最终回调重新验证授权。参见 `personal-opencode-invocations.ts:32–41`、`personal-dispatch.ts:400–435`。继续追查了 managed runtime、model relay 的实际写出调用，未发现绕过该回调的新增媒体发送路径。
- Native Human 回复：回应先经 live channel 精确校验；OpenClaw 仅允许源端提供的 deny/allow-once，允许操作仍需绑定具体效果的 step-up，并在最终派发重新验证。参见 `native-human-permissions.ts:5`、`personal-human-decisions.ts:49,76`、`openclaw-human-requests.ts:29–41`。也核对了拒绝路径：省略 step-up 不省略本人会话及原生身份校验。
- 媒体上传与披露：设备身份、原输入许可、草稿版本、上传会话、附件 hash 均绑定；上传成功本身不产生披露权。最终发送要求两类 DataGrant、原目标及附件精确一致。参见 personal-device-media.ts、personal-device-input-media.ts:27、personal-data-access.ts:260。
- 删除/轮换：附件删除会清除相关授权历史及编译上下文；预备字节在锁库/删除时失效。轮换通过锁库和 authority epoch 变化使旧上传边界失效，即使媒体表未单独标 quarantined，也不能重新使用旧许可。参见 personal-vault.ts:305、personal-device-media-bytes.ts:18、personal-key-rotation-journal.ts:84–96。
- 历史 quota 配对：兼容只挂接事件读取处；先按 1.0 校验去除 quota 的副本，再按 1.1 校验原 scopes，未改写源证据或直接修改设备权限。参见 historical-event.ts:9–19、store.ts:1494。
- 账号扫描：缺省 Gateway quota 已关闭，新 installer 写入 OCTO_QUOTA_OFFICIAL=0。但 loadConfig() 的既有默认仍为启用：不能把新安装行为概括成所有旧部署均不扫描。参见 gateway.ts:878、installer.ts:102、config.ts:122。

本轮未执行测试、未访问真实账户、未读秘密、未修改文件。未验范围包括 Mac 实际运行隔离、真实 provider 原生批准消费、并发网络故障、真实备份恢复及日用观察；这些仍需对应运行证据。没有需要主会话复核的已证实高影响 finding。

## 测试、迁移与运维原稿

结论：本角度未确认新增、可修复的源码缺陷；持久化变化已解释清楚，但现有证据不足以宣称日用替换验收通过。

- 冻结输入一致：262 个文件均无漂移，签名制品所在目录的 manifest.json/candidateFiles 与冻结输入全部匹配。
- 迁移未发现历史记录丢失：quota_sampler_state 仅 configured 从 1→0；usage_health 的 codexbar 来源改为 unconfigured；4 条 Cursor 用量被现存 quota_windows 的较新数据更新，2 条 dsh token 汇总被既有 money 视图压缩；sync_changes 仅追加对应 4 次 upsert、2 次 remove，原 50,477 行逐行相同。对应源码 gateway/composition.ts:106、modules/usage/application/service.ts:91–94、quota-sampler.ts:41–45，均符合启动逻辑，不应报告为迁移缺陷。
- 备份恢复替代路径已核对：新媒体使用现有 PersonalAttachments 字节存储，纳入附件备份清单；media、OpenClaw、SayDo、attention 新表均已进入恢复隔离，未确认遗漏。

仍待补齐的工程证据：
1. 旧 full gate 和三浏览器结果早于本次 onboarding、历史事件兼容及 quota 改动，不能覆盖冻结候选。
2. 签名模块直引启动仅证明 Gateway；尚未证明精确 .app 经桌面启动器、环境文件与原实例配置完成迁移启动。
3. 在线副本不是最终停写备份；尚需最终备份、原运行组合保留及回退恢复演练。
4. notarized:false、真实设备/provider、七天观察属于明确未完成项，不能由本次只读审查或部署授权替代。

全程只读，未运行候选测试、未修改文件、未接触日用服务或秘密。

## 主持后续处理（与原稿分开）

2026-10-10：已直接核实产品请求恢复缺口和价格硬过期问题；新增服务器只读分页及恢复入口，OpenCode 离开页后恢复、OpenClaw 刷新页后恢复与零重复发送的实际浏览器针对性回归已通过。价格由固定官方地址核验后更新有界证据，仍保留到期拒绝，并新增至少覆盖后续 8 天的发布门禁；没有取消价格控制。受控 Linux Codex 的 onboarding 判定已修复，精确历史回执和当前绑定仍必需，相关 14 项测试通过。其他 provider onboarding、Mac 受控执行、成果库等原稿缺项尚未据此关闭。新修复仍待完整门禁与独立复核。

用户已明确选择“等完整真实验收完成后再切换”。日用实例保持原状；不得将这些工程修复或付费 ACP 连通性测试当成全产品上线许可条件已满足。
