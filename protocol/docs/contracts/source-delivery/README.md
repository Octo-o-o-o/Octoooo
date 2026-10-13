# anyvia.source-delivery/1：B1 提供方合同

本地候选，默认关闭，未部署。合同权威在本目录；`docs/contracts` schema 是生成镜像。提供方 required gates 未全部通过前，不放行 SayDo 消费方。修订依据是 SayDo 2026-09-29 方案 v2、提供方 IMPL-PROMPT 及 Codex 修订。B1 不绑定 agent，不提供审批、回发、ACK、heard 或验收。

## 接入与身份

PUT/GET `/v2/source-deliveries/{deliveryId}`。deliveryId 为小写规范 UUID v4；每个消费方在发送前持久保存 ID 和完整不可变请求。Authorization 是专用逐来源 Bearer，另需 `Anyvia-Receiver-Epoch`。GET 无业务参数、无 body。所有成功及业务错误为 closed JSON，Cache-Control: no-store。首次 PUT 201，同内容重复及 GET 200。GET 首版省略 observation；query schema 保留其可选形状。

只接受真实 socket peer 为 loopback、socket localAddress 为 literal 127.0.0.1/::1、Host 精确等于该 literal 和实际端口。拒绝 Origin，包括 OPTIONS；不信 X-Forwarded-For。设备 TLS 和 relay allowlist 不包含本入口。请求应发送到具名 literal 地址，禁 cookie 和自动重定向。未启用/未就绪 503；无探测接收代际的匿名新 API。

设置 `OCTO_SOURCE_DELIVERIES_FILE` 才启用配置；文件必须当前 uid 所有的私有 regular file（0600，无 symlink），最多 65536 字节、32 来源。示例中的零 hash 只是不可用占位，默认 enabled=false。凭据用至少 32 字节 CSPRNG 材料，编码为 base64url；配置仅保存 UTF-8 token 的 SHA-256 hex，按恒定时间比对。不得使用 owner、device 或全局 source token；composition 拒绝复用当前 owner/source hash。B1 token 不被旧认证入口接受。

sourceId 为固定 inventory Provider 身份，格式 `^[a-z0-9][a-z0-9-]{1,62}$`，必须 allowlisted；同时检查配置 enabled 和已有 management_switches。缺登记、任一停用均拒绝，重复 PUT/GET 也重新检查。换凭据保留 sourceId；清账后也禁止把 ID 分给另一来源。这是配置操作者约束，不能根据不透明凭据自动识别“实际来源换人”。本任务没有生产来源登记或设备 grant。

接收代际由私有 SQLite `source_delivery_receiver` 保存；普通重启不变。启用前由操作者从已核验的本机候选账本读取 epoch 并与消费方固定配置对应；不能通过失败响应猜真实 epoch。

## 严格请求和摘要

固定 schema 见 request.schema.json。所有字段必填、所有层 closed，不 trim、不补默认、不规范化 Unicode。title/body 按 Unicode 码点分别 1–200/1–10000；字符串为纯文本，HTML/脚本不得执行；actions 固定为空。sourceRef 只是不透明关联，不授权；来源及 Activity ID 均由服务端决定。

日期必须实际有效 UTC `YYYY-MM-DDTHH:mm:ss.sssZ`，createdAt < acceptBefore，跨度 <= 24h；首次受理要求接收时钟严格早于 acceptBefore。来源时间不改 Activity 的服务端 created_at。JSON 读取上限 65536 字节，同时限制声明长度与 chunked 流；无压缩，仅 application/json 或 UTF-8 charset。请求读取最多 5 秒；拒绝非法 UTF-8、BOM、孤立 surrogate、重复/转义重复 key、未知字段及类型强转，嵌套最大 16。

摘要为 `sha256:` + lowercase SHA256(UTF8(JCS(严格校验的完整 PUT JSON)))。JCS 使用 RFC 8785 Appendix A 的 ECMAScript primitive serialization 与递归 UTF-16 key 排序；数值序列化由 ECMAScript JSON.stringify 承担，不自定义数值或 Unicode 规范化。依据：[RFC 8785](https://www.rfc-editor.org/rfc/rfc8785)。本合同请求无业务数字。jcs-vectors.json 保存独立预期 canonical 文本、UTF-8 hex 和 Python hashlib 摘要，覆盖完整 PUT、RFC 数值、UTF-16 supplementary 排序、转义和未规范化 Unicode。

schema 不能表达所有跨字段约束和原始字节要求；消费者须同时遵循本文。fixtures.json 包含语言无关的正反 JSON 文本。严格 validator 位于 protocol/src/source-delivery.ts，不依赖 Anyvia 内部 src；外仓可消费本目录的 schema/fixtures/vector/manifest 包。

## 事务、幂等与恢复

唯一键是 (sourceId, deliveryId)，token、epoch、摘要都不进入键。身份/权限/epoch/形状检查后，在 Store.runInTransaction 同步事务内查 K：同摘要返回原记录，不创建也不重新主动路由；异摘要 409；无记录才检查期限和资源限额。Activity + SQLite Event + 受理记录 + pending 恢复状态原子提交；提交后才返回 accepted。并发 SQLite 事务保证唯一 K。accepted 只证明本机受理持久化，不能证明投递、展示、播放或业务知悉。

本次确认普通 Activity 旧链路没有提交后补投责任，故 source_deliveries 上增加最小 state/event_id：pending → sending → published/unknown。ready 阶段和每秒 worker 每批最多 64 条；只恢复 pending。sending 的 claim 在网络/JSONL/路由前持久提交；进程在 claim 后终止或副作用异常，则保留 unknown，重启不盲发。Activity 提交后路由前、尚未 claim 的进程退出，可由 ready worker 使用原 Activity/Event 恢复。claim 后但真正副作用前的窗口也保守记 unknown；不承诺跨进程 exactly-once。

复用现役 ActivityDelivery 的 routing、WS projection、native push/ntfy、DND、隐私与设备呈现政策；恢复时重新按当前政策判断。Activity 已 read/dismissed 时跳过主动呈现并结束责任。恢复引用缺失则 unknown。已受理记录不因正文清理、Activity 删除、期限过期或来源暂时停用而删除。重复相同请求即使过期仍返回原记录；改变期限/正文仍 409。

网络中断、响应丢失、未知错误不说明“未受理”；认证当前代际 GET 后按原 ID、原完整内容重传，绝不换 ID 猜测。404 只在已认证、当前 epoch、健康账本上成立。read/dismiss/choice 不输出 SayDo ACK、heard 或批准；GET 不返回正文、设备清单、delivery summary 或授权指纹。

## 冻结资源上限和错误

新受理按稳定 sourceId 使用 token bucket：10 条/秒、burst 20；幂等重取和 GET 不消耗新增受理 bucket。bucket 为进程内 admission 保护，重启恢复 burst；持久容量不重置。总受理账本最多 10000 条（跨来源累计，含 pending/unknown/tombstone），B1 不自动清理。容量边界与实际 10000 条 Activity/受理的本地 SQLite 容量探针见交付证据；上限是有界本机候选参数，不是长期负载或设备吞吐承诺。

| HTTP | code |
|---|---|
| 400 | invalid_request |
| 401 | authentication_failed |
| 403 | scope_denied / source_disabled |
| 404 | delivery_not_found |
| 409 | idempotency_conflict / receiver_epoch_mismatch |
| 410 | acceptance_expired |
| 413 | payload_too_large |
| 415 | unsupported_media_type |
| 422 | unsupported_protocol |
| 429 | rate_limited |
| 503 | history_unavailable / temporarily_unavailable / capacity_exhausted |

capacity_exhausted 是 prompt 要求的独立持久容量错误：时间流逝或普通重启不解除，须操作者扩容并冻结新参数版本或安排经批准的保全/核对迁移；不能删 unknown 或 tombstone 换空间。rate_limited 为暂时新增受理限流，等待 refill 后以原 ID 重试。错误只有 protocol/code，不输出正文、路径、凭据或其他来源对象。

## 备份恢复、关闭与限制

受支持的 backup prepare-restore 流程保留映射，关闭 history.available，切换 epoch，把 pending/sending 隔离为 unknown。旧 epoch PUT/GET 在任何写入前 409，当前新 epoch 暂时 503 history_unavailable；不得“找不到即重建”。恢复 receiver 存在而 ledger 缺失时也关闭历史；账本读取失败 503。没有自动重新启用或空账本自愈。需要操作者保全并核对丢失区间/完整账本后，另行提供受审阅的恢复候选；本轮不代替人工核对，也不实现一键解隔离。

绕过受支持流程、手工替换整个数据库/同时删除两表或新建数据库，无法自动发现历史连续性破坏；不能声明对此提供跨备份 exactly-once。不得在旧消费方仍持有 epoch 的情况下启用一个未经核对的新账本。

关闭：移除启动配置文件选择，或关闭该来源配置/management enabled；不删除账本。源码回滚只关闭新能力并保留两表、Activity/events 和 unknown/tombstone；无 down migration。默认关闭候选没有真实通知、grant、设备、global hook、发布或生产重启证据。真实账号、设备前后台/锁屏与原生平台呈现均 NOT_RUN；A1 原生宿主缺口仍保留。提供方本地 required 检查已在隔离固定候选通过（1723 项通过、2 项既有跳过，Chromium 62/62，E2E、package 与 delivery 通过）；decoder 使用已有本地 node:22-bookworm 镜像，不拉取或改全局环境。该结果是提供方本地自检，不是独立验收或真实设备验收。manifest 的 providerLocalRequiredPassed 记录本地门禁；consumerReleaseAllowed=false 表示消费方自身准入、真实启用和发布尚未执行。

Windows 配置文件的私有性通过现有 `windows-private-fs` 原生适配检查 owner/DACL，不使用 Node 模拟 POSIX mode。无法验证 ACL、重解析点或共享访问时仍拒绝加载；实际 Windows 检查见 Windows candidate CI，本机 macOS 自检不代替 Windows 验证。
