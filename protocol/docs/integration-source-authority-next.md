# Source Authority 下一 wire 合同编制

状态为 `CONTRACT_CANDIDATE_NOT_PRODUCT_ACTIVATION`。当前源码编制 1.17 / SDK27，独立 Native Memory namespace/原操作日志分支见 [补充合同](integration-native-memory-scope-next.md)。实际制品目录、版本和摘要以各冻结 manifest 为准。SDK26 / 1.16.0-candidate.2 及更早制品、原严格 schema/向量保持。新候选通过合同/实际 tar 消费检查仍不代表原授权、Native producer、Runtime 或产品验收；必须完成对应 peer 兼容及真实应用准入后才能激活。

1.16 的 PrivateRequest/2 移除冗余顶层 `authorityEpoch`：三类 controller 没有共同的可信 epoch 来源。原 Anyvia parent A 的完整 commandBinding 和真实 authorityEpoch 保留；NativeLocal 保留原 scopeAuthorization ID/revision 与实际 lease；Cloud 保留原授权事实。不能填常量、拿 namespace Recovery leader epoch 替代或从 opaque sourceAccessRef 推导。当前严格 decoder 拒绝旧字段；1.15 原字节归档后仅供原查询/收据/清理，不获得新准入资格。历史 private ACK 清理必须严格匹配同一已知版本/原 schemaDigest、原接受 journal 的 request/response 及接受时的 signer key；不得将历史数据 retag 为当前操作。

Pairing approval 的 receivers 是批准时选定的模型 ID；Native 接收者 UUID 在原批准后分配。Private Trust 必须由当前 Original Source policy、已确认的 Native SourceRegistry receipt 与原当前 receiver 端口装配，精确匹配 UUID/revision/configurationEpoch/subject/binding，不能从请求 JSON 自行注册。B 的七字段传输绑定、批准期限、purpose 与实例签名继续重验；A 的真实工作区/controller/parent 由原任务与 Source 策略分别绑定，B 不取得 A 的执行 scope。历史 receipt 本身既不是当前水位，也不是 SourceUse 许可。Native preflight 的 compiler A 与最终云 receiver 是不同主体，分别核各自原注册。

Plan controller 保留 `root.kind=plan` 和原实际 lease；不改名为 loop、不丢弃租约。Loop 仍必须有 lease；task/session 不接受 lease。提供的 plan/loop lease 仍须匹配原 root ID、workspace、请求期限及 Anyvia parent 的原 epoch；原 Native 最终 writer 继续核真实 lease/revision/fence/预算，协议 helper 不授执行许可。

Native request、Source response/proof 和 Native ACK 使用各自真实时钟。跨域的先后比较使用既有 5000ms uncertainty，不改写 issuedAt/persistedAt，也不放宽期限或扩大有效窗口；Source response/proof 的保守截止仍不得超过其原 request/compiler 截止。实际 fresh nonce、往返/单调时间、原 journal 的 sequence/revision 和最终当前授权检查保持独立。

SDK24 / 1.15.0-candidate.1 保留其独立复核 FAIL 和原字节：两个 closed helper 最后异步 readCurrent 期间原权限撤销而图内容不变时仍返回 eligibility。SDK25 在初次和末次完整图读取返回后重验 Original 与 refresh；初次重验先于 Source 查询。返回值依然只是资格，原 Native 最终同步 compare-and-write 继续核原 scope、图、lease、环境、审批、预算和新鲜水位，不把这些异步检查当一次性执行许可。

共同领域和验收权威仍为 [共同合同](../../docs/plan/2026-10-22-octodesk-full-integration/00-INTEGRATION-CONTRACT.md)，既有标准与回归范围仍为 [协议研究](../../docs/plan/2026-10-22-octodesk-full-integration/01-PROTOCOL-RESEARCH.md)。本文解决已确认的跨权威隐私、实际 parent 和 status 拓扑缺口；不删减任何必需能力。

## 原 Native 完整快照和私有分区

原 Native 读器在真实 provider send、工具/审批、proposal 或 loop 边界读取完整 closed lineage。它必须包含复制/压缩/旧 session 的实际祖先来源和所有 foreign 依赖，验证原 packet/delivery/entry/hash 与 operator registry；缺失、旧 binding_version=0、跨 connection 歧义、已撤来源或读取期间图变化均关闭准入。外部 HTTP/tool/model 参数不能声明这份完整快照。

`IntegrationMemoryClosedSnapshot` 只在原 Native 内部保留。实际 durable journal 在首次边界生成并保存 snapshotId、随机 commitmentNonce、useOperationId、原 nativeEntity 和 controller，以及全部有序边。unknown 的同一 use 继续核对原快照，不能生成新 ID 或新 payload 绕开幂等。nonce 不随 projection 发送，避免另一权威通过猜测其余边对全图摘要做查询；它不是新授权密钥。

foreign 边的 route 来自真实 Native operator 导入的 SourceAuthority registration，明确 sourceAuthorityId、registration/revision 和该来源的 transport connection/epoch。不能从 Recovery namespace authorityId、Native scopeAuthorization、sourceAccessRef、当前 B 连接或 caller JSON 推造登记。每条边同时保留原 packetId、deliveryId、sourceAccessRef、nativeSource 和 immutable OriginalSourceRef。Native 自有边由原所有权/lineage 证明为 native_owned，不把含 foreign 祖先的材料改标 local。

每个实际 registration/transport 收到自己的完整 ordered dependencies 和 `closedSnapshotDigest`，没有其他权威的 refs、标题、数量、全局边位置或本地自有来源。snapshot/global digest、useBoundaryDigest、useOperationId、nativeEntity 和 controller 共同绑定；不能拿 A 快照的 proof 拼给 B 快照或另一次 provider attempt。完整 controller 仅为原执行审计绑定，没有原输入正文、模型密钥或新的行动许可。

useBoundaryDigest 必须从实际 pending 用途、subject、原登记 receiver ID/revision/configurationEpoch/bindingDigest、purpose、处理位置和不可变 prepared target 生成。外来 payload 不能定义期望用途。它防止将合法 host_transfer 或 read 证明拼入实际 model_send；不同来源可以有各自的原 data grant，但不能给同一原副作用混用不同用途/接收方。preflight 的边界同样绑定实际 compiler subject、接收方和完整 preparation claims 摘要。

原 Native 最终边界从真实 DB 重读完整快照，按其中的实际 route 建立必需集合，再核每个 partition/proof/fresh status 全覆盖。期望集合不能由请求参数或收到的 proofs 定义。所有分区成功仍不等于可执行：原 scope/lease、当前对象 revision、环境/Memory/审批/预算和实际同步 engine writer 继续重验。`assertIntegrationMemoryProjectionCoverage` 仅为 canonicalization/reference helper，不能代替该原读器或上述准入。

preflight 同样私有。原 Native 完整读器先核全图，再由真实已登记 compiler key 对本源 projection、closedSnapshotDigest、useBoundaryDigest、实际 compilationRef 和 preparation claims 签名；完整图不离开 Native。各 SourceAuthority 只授权本源并签 preflight/2。Native 对全图派生的全部本源 preflight 和自己新发起的 source status 做闭合重验，才可签 opaque private-preparation 给原 cloud reserve；此元数据不含任何 source refs、标题、正文或 commitmentNonce。原 cloud 核实际接收方/namespace/ACL、Native compiler 的原登记和完整签名 envelope，再对其中每份 Source preflight 自己发 fresh nonce 查询；接受后仅能建立无正文的 prepared 行。原 Native compiler 的真实全图读器仍为信任边界，签名/hash/reference helper 本身不能证明数据库完整。

## 实际控制 parent 和数据 transport 分开

Anyvia 控制 parent 是同次严格 decoder 与 Host2 commandDigest/bindingDigest 验证通过后，Native 从原 command/ticket 持久保存的实际 `verified_dispatch_json`。按收到的 v2 事实包，它保留 7 项真实 ticket 字段（effectId/origin/operationId/grantRef/authorityEpoch/commandDigest/bindingDigest）及 15 项 commandBinding：contract/schema、connection/epoch、tenant/actor/device/Host/instance/workspace、operationId/operation/payloadDigest/grantRef/authorityEpoch。其它原命令内容仍由原两摘要绑定，不能从当前 B 身份补造其值；原 root/revision/fence/lease 在实际 Native boundary 单独保存。旧 GC 行缺 commandBinding 不回填。Plan/Loop 子任务取原 budgetOperationId 指向的实际控制账本，不能给合成 step ID 编 Anyvia effect。

同一 Native use 中，控制 parent 可属于 A，B 的数据 projection 走 B 原登记的 connection/epoch。外层 transport B 只标识获准数据通道，不改 parent A，不创造 B Execution，不授予或声称 B 持有 A 的执行许可。B 通过自己的原 DataAccess 授权实际 Native subject/recipient/use；原 Native 控制器独立验证 A 的行动许可和当前 lease。native_local 仅保留原 local journal operation、Native actor/scope/root/lease；cloud_memory 保留实际云业务操作和原 session/namespace ACL，不冒名 Anyvia 或 Native local-user。

## fresh status 走明确登记的通道

下一 AuthorityRegistration 必须显式区分 `statusTransport`：真实 HTTPS endpoint，或固定 connectionId+connectionEpoch 的 `host_outbox`。HTTPS 的协议/用户名/密码/query/hash/path 检查保持严格；没有 listener 时不填假 URL，不降低为 HTTP，不用 loopback proxy，不借 Host mTLS 私钥给 Native。

host_outbox 使用同一既有受控 Host 出站连接。真实接收 Native/cloud 自己生成 fresh nonce 和本机 wall+monotonic observation，持久 status request，绑定 originalProofDigest、原 useRequestDigest、同一 useOperationId/实际 origin 和快照。status 的原用请求/响应必须从原认证 durable journal 按精确 request digest 查询，不接收 HTTP 回显充当原账本。status caller 可以是实际 cloud reserve，保留原 Native preflight projection，同时单独绑定 cloud 自己的当前 caller/session/namespace；不能把 cloud 冒充 Native local-user。SourceAuthority 原服务查询最新恢复/撤权/删除水位和原数据授权，返回原签名 authorization status；SourceResponse 外层也签名并绑定原 request。status 不新占正文额度、不生成新 use，也不把 unknown 副作用换 ID 再执行。

cloud processor 使用自己的 operator 登记 key 和 durable outbox，经显式批准的 Native relay 转送原签名请求/响应。relay 的连接签名不能冒充 cloud caller；Native relay ACK 只能证明 relay 持久收到，不能代替云接受方保存响应和自己的 nonce/observation。必须保留云原 outbox 直到其原接收方的精确签名确认，不能由 Native ACK 宣布云已使用或已停止。离线、未知、nonce 超时及缺最新水位均拒绝新的副作用。

## 仍须实现和验证

Native operator registry/import/rotate/revoke 及原控制 UI 只接受实际 operator 授权，返回真实 Native registration ID/revision/operator receipt。Anyvia 原 Source signing key 留原 Vault，所有变更锚定独立 Recovery；public bundle 不含私钥、模型凭据或权限提升。登记不是 data grant。所有 proof/status 仍逐用途重核原 processor_read 和 recipient_disclosure、当前 B 接收方/配置/凭据、原固定 A refs、期限及删除 epoch。

whole-case lossless 约束传递仍为必需工程。当前 record-text packet 的拒绝 guard 防止丢 expectations/hardConstraints；下一实际 packet/context envelope 与 proof 必须保留原获准完整约束、原 Case binding 和最终 engine 注入，不能把约束拼进 record text 后伪造原 record digest。

目前作者源码已有严格 private request/response/ACK/poll/page v2、compiler projection、private preflight/2 和 opaque private-preparation codec，以及本机单次 nonce observation 与前后全图/登记重读 helper。两个有限合成测试文件 25 项通过；这不是真实 producer 或 Native 数据库验收。原 Host/IPC 的 1 MiB 上限保留，超过完整图/分区/消息容量时必须明确拒绝相应边界，不能删边继续。原 source authorizer/最终 Memory writer、真实 Native registry/closed reader/引擎、多权威实际联验和旧 context 遗忘仍为未完成工程。J/P、原 FAIL、SLO 和真实 72 小时分母保持原样。

## 原生本机确认的 assurance

Native source-registry 的本机原操作使用真实当前 local vault/OS 用户或已登录 account 主体、受信设置窗口/sender、每次不可缓存的 exact operation/payload/revision/target 确认、fresh nonce/expiry 与原库 CAS/一次性确认记录。该边界记为 native_confirmation，不冒称 OS 用户验证、MFA 或 WebAuthn UV；也不能作为 Anyvia strongAuthRef 或远端 execution 强认证。共同合同明确要求的 Anyvia Passkey/强认证、Owner→actor/device 链接及具体原 handler 的 user_verified 要求保持；缺所需证明的 handler 拒绝该保证。原生本机 confirmation 接口不可开放给模型或普通 integration caller 自授信任。原 Native namespace ACL 和原源 data grants 继续独立，不由登记产生。

新增 scoped `connection.modelRoute` 只读命令与 `model_route` 严格结果：保留实际 Native instance/fingerprint、完整请求 target、真实全 receiver 和同一路由快照的 family evidence。model_send 的 exact target 字段保持不丢失，不传 raw ModelConfig/apiKey。仅实际 direct HTTPS api.deepseek.com 依据可声明 deepseek；代理或无已验证依据输出 unknown，不能由 catalogId/UI 名称推断。ready/unavailable 明确，无模型/未登记 receiver 不能空数组伪装健康。实际 Native producer/可信 collector 仍未实现；codec/signature 不能把 JSON 自报变为可信观察。

## Native source registry 历史回执与当前状态

`integration-memory-authority` 导出 public ImportPolicy，明确省略 Native 自己分配的 format/registrationId/revision。AuthorityReceipt/1 由实际 Native instance key 签名，包含实际 receiptId/operationId/payloadDigest、import/rotate/revoke、实例/连接/epoch、previousRevision、原 registration/3、policyDigest、active/revoked、committedAt，以及实际已消费 operatorAuthorization.id/nativeBindingDigest/assurance。digest 保留原 confirmation 服务编码，不借 shared strongAuthRef 冒充；Native UI 精确 policy preview 与最终同库 CAS 继续由原服务实现。import 从 revision1 开始，rotate/revoke 严格 previous→next，来源标识和原 metadata 不由 Recovery authorityId 推造。

回执是 durable 历史事实，不是当下授权或可复用确认。`memory.sourceAuthorityGet` 为获准 sourceAuthority/实际 registrationId 的同一 command-service 只读查询，当前状态有原 Native observedAt 和精确连接绑定；接收方仍必须核真实 authenticated binding/nonce、当前原 scope 和最新 Recovery，离线旧备份不能拿旧 receipt 自行激活。一般连接被撤后，该通用读取不能成为旁路；只保原 operation 最小收据/清理通道。JSON/签名 helper 不证明 Native 确认 UI 已执行，实际 producer/组合仍在两仓实现中。

## 1.18 独立 compilerGet 当前观察

`memory.compilerGet` 与 sourceAuthorityGet 分开；payload 为 sourceAuthorityId、compilerRegistrationId、requestNonce。Source 必须自行产生并先持久化 nonce 与业务 operation，再经原 Personal/Execution/Host 路径查询；来自 incoming projection 的 key、registration 或 nonce 不建立信任。结果为 `{kind:'memory_compiler',compiler:...}`，compiler 为原 Native instance key 签名的 `octodesk.native.memory-compiler-state/1` 完整共同 envelope，含 contractVersion/schemaDigest、实例和连接/epoch、原 sourceRegistrationId/revision、compilerRegistrationId/revision、原 registeredRecipientId、当前 receiverBindingDigest、requestNonce、observedAt/expiresAt 与 registration。active 顶层 ID/revision 必须等于 registration；revoked 仍保留实际 ID/revision，registration/receiverBindingDigest 为 null，不用旧 registration 继续使用。

观察最多30秒，需核本地 wall/monotonic 往返、保守时间边界、配对的原 Native key 与 Source 原批准的确切 receiver/purpose。当前 Native 公开实现仅为一个原 non-cloud receiver 与一个 purpose 分配 compiler，原 Source 行、原 ACL、原 operator confirmation 和独立 keystore/current snapshot 检查继续由 Native 执行；共同 codec 不将此范围扩成 cloud compiler，也不捏造本地 bodyless capture 的 preparation 或 revision。此观察只供 Original Source 明确审批/当前复核使用；审批、nonce/outbox、撤销反回滚和最终实际 engine writer 仍需产品实现与联合验收。
