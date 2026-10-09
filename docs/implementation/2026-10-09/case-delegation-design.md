# W04 Case 与委托：实现与增量设计

## 2026-10-09 23:47 实施状态（以下历史草案按此更新）

本地 Case 增量已生产接线：`personal-cases.ts`、`personal-case-http.ts`、Gateway composition/lifecycle、personal schema/backup registry、Owner contracts/API index，以及 `apps/web/src/owner/personal-cases.tsx`。以下旧“未合入/not_run”描述保留设计演变，但不得当作当前测试结论。Obligation、close/reopen、Mandate、原生事件映射及完整W04仍未完成。

T03.410–418/420服务、419/421双HTTP入口共14项在 `152927905492Z` 通过（精确run名称以evidence-index为准）；初版422三引擎通过。审查发现423/424用户草稿丢失，修复正复验；不能沿用初版结果声明最新UI通过。425真实HTTP半包跨锁定解锁红测返回200；请求合同新增 mandatory `expected:{nodeId,authorityEpoch,vaultGeneration,restrictionSequence}`，每个POST由客户端捕获原始权限边界，服务事务内复核。过期409，不自动按最新权限重绑。`154028336466Z`三文件16/16通过。

硬规则是否为空也读取认证AEAD正文，不信任可篡改metadata计数；未编译规则拒绝派发。当前正文仅保存latestAmendment，完整版本在独立不可变历史；创建/修订预留未来控制操作及最大理由空间，避免允许大正文后无法暂停。Case读取与历史读取前后检查真实变化水位，避免另一个连接已删除却返回旧明文。

2026-10-09。完整重读baseline09 A–O、baseline05 W04及experience11/14/15；当前仅docs和ignored artifacts/w04-case-development，未改正式生产/测试、未执行草案。不是W04完成。

## 本轮聚合与界限

Case稳定id、spaceId、revision CAS、controlGeneration、hardConstraintsRevision。默认统一空间但服务端严格按space取对象；originOwner固定创建来源，communicationHost可与之不同。首个增量仅支持Anyvia来源、owner沟通主持；nativeRef=null/remote.state=unknown/executionConnected=false，不伪造外部工作完成或取消。后续受认证native映射才能接受真实connection/account/instance/session/request/epoch标识，用户粘贴ID只是候选。

加密正文保存本人rawStatement（创建后不可改写）、逐次amendments、解释candidate、期待完整数组、hardConstraints完整数组、控制理由。解释不覆盖规则、不生成Grant、不成为owner批准。本人更正自己的要求不等待外部准许；一切解释/委托候选与实际授权分开。规则文本按完整版本保存仍不等于已有确定性效果编译器；W05/W11须把可执行硬限制与效果匹配完成，不准让任意文字case自动出站。

本轮方法create/get/amend/control(pause/takeover/resume)。control必须理由+Owner actor+预期revision，所有改动write encrypted current+encrypted immutable revision+metadata projection+audit同事务。pause/takeover提升control并停本地关联旧授权；resume提升control回open但不恢复旧Grant。关闭/重开需理由和Obligation有权验收，本草案不提供伪造完成按钮。

## 现有权威盘点

personal-dispatch.ts已有唯一DispatchGrant：固定host/connection/session/nativeRequestId、purpose、space、recordIDs、parameterDigest、expiry和最大calls/cost；最终admit原子预算reservation，consume再验证epoch/generation/限制和record版本；unknown预算不能lease重放。HTTP当前executionConnected:false，并无真实native worker出站闭环。

现vault.writeServiceObject只允许dispatch/grant/budget，固定unified，不能直接用其混存Case跨空间正文。草案新增内部writeCaseObject/readCaseObject，调用同一vault.put AEAD/AAD及空间校验；写必须已有事务、对象kind/space/revision CAS，历史ID只许创建一次。当前Case原文不会进入PersonalRecord检索或自动context。

既有codex-connector.ts有真实SessionRef/turn ref与native状态映射，旧agent_sessions/agent_messages/agent_attention等另有生命周期及restore quarantine；不能把旧会话ID字符串直接当个人Case的原生批准绑定。新Case服务当前未消费这些事件，remote unknown。完整W04需显式映射及coverage/reconnect对账；09B/L的冻结呈现/challenge和原生requestRevision仍是后续依赖，不能用Case CAS替代native授权。

## 经主线确认的唯一Grant关联扩展

不另建另一种可授权Grant。DispatchGrantInput增加可选caseBinding={caseId,spaceId,controlGeneration,hardConstraintsRevision}；新personal_case_grants只是metadata关联，grant_id PK，保存上述绑定。createGrant既有Owner边界与资料校验之外检查Case作用域、未暂停/终态及版本。

同一grant所有字段仍在vault加密对象，intent依赖既有grantId/revision；metadata用于原子定向收紧，不是第二权限源。enqueue/admit/consume共同validate再读当前Case投影及精确metadata绑定，缺失/错space/旧control/旧hardRules一律拒绝。通过create不意味最终发送有效。

personal_case_dispatches记录dispatchId→caseId以避免解密全队列定位。pause/takeover/amend在现有业务事务调用**内部收紧专用**tightenCaseDispatches：先确认同db及已在事务，停用所有case-linked grant并增加其版本；pending本地cancelled（尚无reservation），admitted转unknown、unknown仍unknown，均保留已有reservation。该helper无网络、不提升权限、不开放公共外层事务旁路；原dispatch公共time()拒外层事务不改变。仅authenticated reconciliation的真实not_executed/completed证据才能结算预算，不能把Case暂停当源端cancel成功。

被暂停后的旧permit也因row unknown或grant inactive拒绝消费，已实际交出payload的动作仍需remote reconcile。恢复Case不恢复Grant，必须新显式授权。无caseBinding旧Grant保留既有兼容语义，绝不能偷偷把它挂到Case免校验。

## 表、迁移、文件归属

草案表：personal_cases(metadata projection)、personal_case_revisions(仅encrypted object reference)、personal_case_grants、personal_case_dispatches。正文和历史封装仍在personal_objects AEAD；personal_audit仅operation/id/revision/time。新表必须由root统一登记personalObjects/API写界/backup restore registry；未登记前不得合并。草案迁移已移入 personal-schema 唯一入口并登记五表（含 personal_case_state 事务变更序列）；服务构造函数不再做 DDL。尚未实际迁移测试。

provider归属建议：sqlite personal-cases.ts、新service tests、vault最小Case内部接口、dispatch关联与内部收紧；schema登记由root协调，protocol DTO/HTTP/client/UI由root及UI代理。现ignored保存了上述真实SQLite实现草案和6个非mock测试草案。

前置：Owner身份由HTTP可信上下文赋予，不信用户传actor；同DB实例校验；vaultclock固定一次观察；恢复状态不授外发权；事务失败不可半保存Case/审计/撤销。Case控制变更需进入最终限制日志复制合同，当前authority根水位隔离仍保留；不能声称已有独立远端限制日志replication。

## 体验与后续明确缺口

experience11：普通问答默认外部Agent、当前会话不随默认漂移、云端可以无物理host、个人空间不同于Agent workspace。Case服务不创建内部通用Agent、不自动路由外部；输入先保存不意味着发送。

experience14：未读与待回应分开，稍后不是拒绝/批准/延期；Case暂停也不是已读。ResponseDraft绑定request/version/space/native session/正文附件/披露和幂等键；本地决定、outbox attempt、remote结果分组，不能靠Case.state表达全部。原始上下文与来源可见、跨设备旧卡失效尚待HumanRequest/Presentation闭环。

experience15：松手仅提交表达，最终转写/能力/授权校验后才派发；此草案没有语音、转写或gesture确认许可。旧草稿、当前屏幕、外部问题不得自动并入Case发送载荷。离线草稿与unknown outbox不能合并成自动重发。

草案已补分页签名cursor、稳定创建ID、Case删除及历史/关联dispatch正文擦除；全部未运行。尚未完成：源资料删除对Case引用的传播、close/reopen/Obligation、MandateRevision候选与有界代表、communicationHost交接/覆盖完整性、原生事件认证映射、Presentation/challenge、case限制日志复制、完整backup迁移故障及UI。需按依赖继续实现，不能以本聚合草案当W04结项。

## 草案验证计划（全部not_run）

T03.410原话/候选/硬规则分离、无自动grant、加密无旁路正文、跨空间/锁态/CAS；411pause审计故障全事务回滚、pending取消/admitted unknown保预算、resume不复活、真实受信回执才结算；412最终admit/consume在另一写者改变case水位后阻断；扩展真实磁盘重启/旧库迁移与restore、Case删除历史/关联传播、两个Owner竞答/来源native旧事件回退、硬规则预算不可丢。ID最终由主线ledger统一登记，当前不运行以免干扰W03回归与冷probe。


## 合入前第二轮草案（未运行）

`CaseInput` 为 `{clientId:string(UUID),spaceId,rawStatement,interpretation?:string,expectations:string[],hardConstraints:string[]}`。clientId 全节点唯一；HMAC digest 绑定规范原始输入。同内容重试返回当前 Case 修订，不回退 UI；不同输入或已删除的 clientId 返回409。删除后保留不可删除的 metadata tombstone 和 digest，正文 current/history envelope 置空，关联 outbox payload 擦除，unknown/reservation/receipt 留待真实对账。此范围不承诺旧备份或外部已收正文擦除。

`PersonalCase` 完整字段见 ignored personal-cases.ts；关键值 `originOwner:{kind:'anyvia',nodeId}`、`communicationHost:'owner'`、`remote:{state:'unknown',nativeRef:null}`、`executionConnected:false`。解释固定 candidate，不产生授权。状态类型预留 open/active/waiting/paused/closed/abandoned，但本轮没有原生批准或成功关闭入口。

分页接口 `list(spaceId,limit=20,cursor?) -> {cases:PersonalCase[],nextCursor:string|null}`；`history(spaceId,id,limit=20,cursor?) -> {caseId,highestRevision,entries:{revision,recordedAt}[],nextCursor}`；`version(spaceId,id,revision) -> {historical:true,case:PersonalCase}`。limit最大50；游标签名绑定 node/space/vaultGeneration/restrictionSequence/caseSequence，历史额外绑定 id/highestRevision。锁定、重启代次和已提交 Case 变更使旧游标拒绝，不返回假空页；正文历史绝不成为当前授权。`delete(...)->{deleted:true,remoteState:'unknown',externalRetention:'not_erased'}`。

UTF8 单文本最大8192字节，单规则2048字节、每组最多64项，序列化 Case 每版总计32KiB。current 仅保留 `latestAmendment:{revision,text}|null`，不累积全部修订数组；原话固定不变，完整逐次修订通过不可变 history 分页查阅。历史随用户实际操作增长，不设255/256生命周期上限，不裁剪真实历史；未来磁盘/全局资源政策需单独实施并确保收紧不被历史数量阻断。

T03.413草案使用磁盘SQLite真实重启、丢ACK重试、不同payload冲突、历史分页、删审计故障rollback、删除后重启抑制；414覆盖UTF8/aggregate拒绝与创建审计rollback；415使用真实 createBackup/verifyBackup/prepareRestore，验证历史回读与恢复隔离旧Grant不可admit。均 not_run，需窗口内实际合入并完成编译、定向测试及独立review后才能记录证据。旧库迁移故障、长期多次修订、跨连接分页写入、Case删除未知派发对账仍应扩展测试，不把未编译草案视生产闭环。

## Owner 接线草案与本轮安全审查（not_run）

新增 `artifacts/w04-case-development/integration/`，每个既有文件都保留 original 快照与 SHA256；`integration.patch` 只供主线按序 review/rebase，不直接覆盖正在工作的生产文件。

顺序：① schema/vault/dispatch/Case 服务与单测；② protocol/src/personal-node.ts DTO（由现有 types export * 导出）；③ gateway/personal-case-http.ts 和 personal-routes.ts；④ personal-http.ts context/分流/Grant caseBinding 白名单；⑤ gateway/composition.ts 创建同 DB/vault Case 实例；⑥ gateway/protocol-adapter.ts 与 gateway.ts 运行期赋值/getter/stop 清理。必须再由主线补 contract wire schemas/API-entrypoints registry及生成、HTTP测试、OwnerClient/UI，当前草案不伪装这些已完成。

Owner handler 在任何 body 读取前执行强 Owner token 校验，固定 actor="owner"，没有用户可传的 actor。GET仅指定空间的 list/get/history/version，POST create使用clientId，action仅amend/pause/takeover/resume/delete；不提供native approve/close/completed按钮。不扩代表/设备QueryGrant权限。只读Case路由0持久写；create/amend/control/delete写上界包括 vault_clock, personal_objects, personal_cases, personal_case_revisions, personal_case_state, personal_audit；收紧/删除额外 personal_dispatches 和加密 grant/dispatch 对象，不改 budget reservation。最终表级HTTP账本仍需主线生成验证。

本轮发现并修草案：原 hardConstraints 仅版本关联，未校验实际效果，足以让“禁止外发”被任意 parameterDigest 绕过。现 projection 增 hard_constraints_count（正文仍加密，get验证计数与正文一致）；最终共享 assertCaseBinding 在 createGrant/enqueue/admit/consume 拒绝任何非零未编译规则，明确422能力错误。T03.416 草案覆盖四入口。未来必须有确定性结构化约束编译器，不能文本直接授予权力、不能自动清规则。无规则的Case也仅走原Owner显式Grant，原话/候选解释绝不自动建Grant。null caseBinding另改400校验，避免隐式跳过或500。

删除同事务擦Case当前/全历史与已关联dispatch正文，暂停/删除不释放未知动作预算；恢复retain Case/历史但旧 outbox/节点代次/restore quarantine 拒绝继续消费。Case来源导入关联尚不存在，因此不能声明源资料删除传播已闭环。任意旧备份携被删数据恢复的全局删除水位仍依赖后续限制日志同步，不承诺跨离线备份不可复活。

7个服务测试草案及所有新Owner接线均未执行/未编译；protocol schema、实际HTTP鉴权/大body/请求丢ACK/backup schema兼容需正式合入窗口后验证。生产源、二进制、正式tests均未修改。
