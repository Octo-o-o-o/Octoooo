# 后端全量实施设计与测量分支

日期：2026-10-13。范围是 Anyvia（仓库旧名 Octoooo）后端；本文件只制定方案，没有修复业务代码、运行真实数据或执行性能基准。原审计候选为 `578de7478fb8336ff016e688c6efff92e18f1372` 加当时 dirty 工作区；执行时必须重新核对候选。本轮回看了同步 service/repository、授权 captureLegacy、配对复用分支、事件追加、备份调用、静态资源和两个队列 worker 源码。以下设计不是全后端已完整审计的声明。

依据：[原后端计划](../plans/backend.md)、[初审](../raw/backend-audit.md)、[交叉复核](../raw/backend-cross-review.md)、[A-02 复核](../raw/admin-cross-review.md)、[性能补审](../performance-followup/raw/backend.md)、[性能交叉复核](../performance-followup/raw/backend-cross.md)、[F2 修正](../performance-followup/raw/frontend-packaging-cross.md)、[测量约束](../performance-followup/03-measurement-and-guardrails.md)。裁决优先于初审中已被收窄的表述。全程共同执行 [FP-01～04 基线、证据与长稳要求](foundation-and-execution.md)，未覆盖模块遵守 [覆盖边界](coverage-boundaries.md)，不把本文件扩写解释成已补全审计证据。

## 覆盖、分工与统一执行边界

| 本文件项 | 原编号/线索 | 证据等级与安排 |
| --- | --- | --- |
| B-01 | B-01 | 确认安全缺陷，P1，先修 |
| B-03 | B-03 | 确认同步整读机制，P2 |
| B-02 | B-02 | 确认空 delta 复制与投影，P2 |
| A-02 | A-02 | 确认在线同步完整校验，P2 |
| PB-01 | PB-01 | 确认缺候选仍枚举；scanner 启用条件下优化 |
| PB-02 | PB-02、W-03/M-04 服务端关联 | 确认快照每页全量工作，P2 |
| PB-03 | PB-03 | 确认文件型 token 重读；scanner 启用条件下优化 |
| PF-F2 | F2/PF-F2 | 确认全局 no-store 与静态同步读；后端负责响应与构建资产接口 |
| MB-01 | 500ms 空队列/索引 | 确认调度机制；查询计划、实际收益待测 |
| MB-02 | 目录遍历预算/进程隔离 | 确认同步遍历与输出后截断；容量影响待测 |
| MB-03 | Codex session_index | 确认整读代码；规模、频率与收益待测 |
| MB-04 | captureLegacy | 确认逐设备历史扫描；业务频率、正确增量键待测 |
| MB-05 | 匿名配对资源预算 | 代码迹象；入口部署限制、资源成本未定级 |

所有相对源码路径以仓库根为基准。`apps/gateway/src` 是实现权威，根 `src` facade 不是替代实现。实施前读 `C:/WorkSpace/AGENTS.md`、`CONTRIBUTING.md`、本文件对应章节和交叉复核；记录 HEAD、dirty hash、实际 `process.version`、包管理器版本、workspace 包 realpath。前轮发现 contracts/client 链接指到其他 checkout，必须在隔离候选固定来源；不重装当前活动工作区来消除问题。保留他人修改。

每项先交付基线/可证伪旧行为的回归，再按下列提交边界实施。测试只用任务临时 HOME、合成身份、临时 SQLite/文件和本地隔离服务；不读真实会话、数据库、凭据，不调用真实模型或账户，不部署。本文中的数量是**拟定夹具和验收目标**，不是已测结果；时间阈值须先记录平台基线并在实现前冻结，不能事后挑有利数据。稳定操作计数优先于时间百分比。时间报告至少区分预热/冷态、样本量、中位数/尾部、事件循环最长停顿、RSS 与实际读写字节。

调查项的百分比/耗时门槛用于比较方案，不是拒绝低成本确定收益的硬门槛。移除已证明无用的查询/读取，即使整体CPU落在噪声内，也可凭稳定工作量下降、低维护成本及合同等价证明立项。高复杂度缓存/索引/调度重构则必须给出足以覆盖维护成本的收益依据；成立与否按证据和成本共同裁决。

提交是逻辑拆分方案，不授权自动 commit/push。按现行 CONTRIBUTING 做定向测试及必要 gate；合同变更执行全部公共检查和实际消费者验证，不能手改生成物。Windows、本机 WSL、Mac、目标 Linux 的证据分别记录，未测不能写通过。完成后 `git diff --check`，由 fresh reviewer 对固定候选只读复核。

## B-01：配对挑战唯一拥有者

**触发与目标。** 可接入 WS 的匿名连接匹配合法待批准设备的公开 tuple，当前复用 code 并广播批准 token。目标是一个挑战只有一个可证明拥有者；第二连接不得取得挑战或批准 token。不是取消 Owner 批准、把六位码升级为秘密，也不是将设备权限等同 Owner。

**入口。** `gateway/protocol-adapter.ts` 的 `ClientSession`、`handlePairRequest`、`notifyPairingApproved`、socket close；`gateway/identity-http.ts`；`modules/identity/application/pairing-request.ts`、`administration.ts`；`adapters/sqlite/identity.ts`；`protocol` 配对权威 schema、实际客户端。回看现码确认同 tuple 分支只设置 `pendingCode`，不足以证明所有权。

**提交步骤。**

1. 冻结挑战状态机：pending-owned → approved-consumed / expired / cancelled。服务端生成不可由客户端指定的 challenge identity，绑定 socket session identity；批准取得拥有者快照并原子消费交付资格。同 code 广播改为按 challenge owner 精确发送；所有 close/timeout/revoke 路径失效。
2. 最小兼容版：无恢复证明的另一连接不能复用/夺取活挑战；原连接断开可使原挑战作废，再让旧客户端重新发起并展示新码。Owner 批准旧码返回已失效。明确“批准后发送失败”状态：设备可能已经创建，不能把 token 给后来者；通过现有撤销/重新配对流程恢复，不创建无界 token 保留队列。
3. 如产品需要透明续配，另提交协议扩展：首次返回至少 256 bit 随机恢复秘密，仅服务端存 hash，短 TTL，绑定 challenge、device tuple、generation；恢复时原子转移 owner 并使旧 socket 失去交付权，批准后立即消费。比较/日志脱敏、失败响应、过期回收一并做。该扩展不作为最小安全修复前置。
4. 增加真实临时 HTTP/WS dispatcher 测试及设备 TLS 入口测试，随后协调旧 1.0/1.1、Web/SDK、移动端、桌面和 Tab5 的重新配对/恢复行为。

**合同/迁移/回滚。** 最小版不加 wire 字段，但改变匿名重连复用语义，要提供明确重试提示。持久 pending 行若没有可证明 owner，升级后失效而非猜测拥有者；只失效未批准挑战，不改已配对设备。恢复版统一 schema 字段，生成合同，版本协商；不允许某客户端自行发明恢复字段。回滚到有漏洞的广播不可作为安全回退，保留“禁用复用、重新配对”降级路径；恢复列可加法保留，旧实现不得启用不安全共享。

**量化验收。** 同 tuple 2/20 sockets 中非拥有者批准 token 数为 0，合法拥有者成功鉴权 1 次；覆盖批准/关闭竞态、错误/缺失/过期证明、同证明并发恢复、重复批准、重启、旧码批准、撤销/轮换、TLS。实际批准 target 使用合同允许值，不能沿用 mock 的非法 `tab5` target。已批准 token 不打印。

**依赖。** 后端先冻结兼容语义，跨端只消费统一合同；MB-05 可后续增强容量，不能代替本修复。

**独立实施 prompt：**

```text
在 Anyvia/Octoooo 隔离候选实施 B-01，先读 C:/WorkSpace/AGENTS.md、CONTRIBUTING.md、docs/review/2026-10-13-security-performance/full-program/backend.md 的统一边界与 B-01，以及 raw/backend-cross-review.md。核 HEAD/dirty/实际 Node 与 workspace realpath；保留他人改动，不读真实数据、不调用模型、不部署、不自动提交。当前 gateway/protocol-adapter.ts 按公开 tuple 复用 pendingCode 并向同 code socket 广播 token。实现挑战唯一 owner 与原子消费，旧无证明客户端断线后重新配对；如要透明恢复，另做统一协议扩展，以独立高熵秘密证明所有权并原子转移，不能依赖 device_id/六位码。处理发送失败、过期、重启与批准竞态。通过真实临时 HTTP/WS 和设备 TLS 入口证明第二匿名连接获 token 数为 0，合法设备正常鉴权；覆盖旧客户端及所有状态转换。按文档拆提交，运行受影响检查，交付候选、兼容策略、量化结果、未测端与安全回退。
```

## B-03：JSONL 追加只读取安全尾部

**触发与目标。** 正常完整 JSONL 持续增长，热缓存仍每次 `readRegularFileBuffer`。目标是正常热追加尾部读取 O(1)，异常尾部按块恢复；不是去掉审计、去重或启动 reconcile。

**入口。** `events.ts` 的 `writeJsonl`、`discardIncompleteJsonlTail`、`jsonlEventIds`、`reconcileJsonl`；`private-fs.ts` 安全打开/追加/截断/身份验证。当前 SQLite `afterCommit` 之后追加，必须保留失败补偿责任。

**提交步骤。** ①加完整文件/半行/追加失败/替换的旧行为回归与读字节计数；②在 private-fs 增加安全尾检查和恢复 helper，持同一已验证可读写句柄检查末字节，完整时只读 1 byte；异常时固定块（建议 64 KiB）逆扫找最后 LF，在同句柄截断并重新验证身份；没有 LF 时截断至 0。分块限制峰值内存，不声称异常扫描总量恒定；超大坏尾可转受控恢复并拒绝继续写，不能静默丢整份合法历史；③恢复实际截断或发现替换时使 event-id 缓存失效，避免不同文件沿用 Set；④补启动 SQLite→JSONL reconcile 与异常重试，确认进程单写者前提，不引入跨进程并写。

**合同/迁移/回滚。** 无 schema/wire 变化，不改既有事件顺序与 SQLite 权威。安全 helper 必须在 Windows ACL/no-follow 与 Unix 身份校验路径一致。回滚代码恢复原完整读取即可，文件格式相同；不得回滚已成功提交事件或删除日志。共享 private-fs 与 A-02 串行集成。

**量化验收。** 10/100 MiB 合成完整日志各追加 1,000 次，预热 ID 缓存后尾检查读量最多每次 1 byte（身份 stat 不算读取字节）；大小增加 10 倍不增加热路径读取字节。空文件、重复 event_id、CRLF、无 LF、残 UTF-8、短写、截断失败、替换、重启均验证；历史事件数量/内容与 SQLite 对账，重复写入 0。单独记录启动全读和异常恢复，不能混入热路径宣称零全读。

**依赖。** 优先于其他高频事件来源优化；private-fs helper 不得为性能扩大路径权限。

```text
在 Anyvia/Octoooo 隔离候选实施 B-03。读 C:/WorkSpace/AGENTS.md、CONTRIBUTING.md 和 docs/review/2026-10-13-security-performance/full-program/backend.md 的边界/B-03、raw/backend-cross-review.md，核候选与依赖 realpath，保留 dirty。仅改 events.ts/private-fs.ts 相关热路径，正常完整文件同一安全句柄读末字节，异常块式逆扫并安全截断，保留文件身份、no-follow、追加失败补偿、SQLite afterCommit 和重启去重；处理替换后的 ID 缓存失效。仅用临时 10/100 MiB 日志验 1,000 次热追加的读量恒定，并覆盖半行/短写/重启。不得访问真实日志或删除历史，不部署、不自动提交。拆基线/helper/集成提交，给工作量与延迟对照、受影响 gate 和回退证据。
```

## B-02：空增量、游标和可见集合有界化

**触发与目标。** 已授权客户端频繁空 delta，现码仍调用 `items()` 投影/排序，并每次写 `visible_json`。目标分别消除空请求复制和全量投影，限制保留状态；不牺牲合法旧 cursor 重放、授权 reset、删除 remove。

**入口。** `modules/sync/application/service.ts`、`domain/records.ts`、`ports/repository.ts`；`adapters/sqlite/sync.ts`；`gateway/resources-http.ts`；备份清理涉及 sync 表的路径。源码有 refreshTimedProjections，因此“没有外部事件”不等于没有时间投影变化。

**提交步骤。**

1. 先做无 wire 变化的空响应复用：保持 active/fingerprint、时间投影刷新、gap 检查。在 through 未推进且已证明可见边界未变时返回原 opaque cursor，不生成副本。续期限制为接近过期时的一次替代或受控滑动续期；不能通过随意延长旧 token 使 change log 永不回收。暂未有可靠对象 revision 时只消除复制，保留保守投影。
2. 用不可变可见集记录 + cursor 引用替代整 JSON 副本，去重键包含设备 binding/generation 和集合内容，避免跨权限域复用。新集合只在 known 有增删时创建；引用计数或 mark/sweep 在事务内回收。不可让旧 cursor 指向可变集合，否则旧重放被未来响应污染。
3. 设计明确预算：按设备同时活跃分支数、cursor 数、可见集字节、回放年龄；候选默认数值由 1/5/20 设备压力夹具定，不能把 7 天既有有效期悄悄改短。若引入提前 reset，作为合同变更发布并由客户端验恢复。预算触发返回既有/扩展的明确 reset，不丢 silent delta。用“限定分支 + TTL”约束旧请求持续分叉。
4. 加 expires_at 索引及 delta position 清理路径的适用索引，以真实 EXPLAIN 选择，不重复建冗余索引。游标、快照和 change log 最小保留水位必须同事务计算。
5. 与 PB-02 共享可靠 policy/object revision 后，再做空 delta 无全活动投影、少量变化按 id 投影；时间窗口造成的 source/usage 变化继续产生 change。逐对象可见性变更必须能 reset 或正确 remove，不能只看 watermark 就短路。

**合同/迁移/回滚。** opaque cursor 字符串无需客户端理解存储。新表加法迁移，旧 `visible_json` 支持惰性转换或在 TTL 内双读；不要一次阻塞转换所有旧行。收紧重放窗口须单独冻结合同。回滚需提供新引用→旧 JSON 的有界兼容恢复或只回退 reader 且保留新 writer 关闭；旧二进制不能读新 token 时明确安全 reset，客户端先验可恢复。迁移不碰业务活动。验证备份/恢复对新临时表的清理行为。

**量化验收。** 1k/10k 对象、1/5/20 设备、每设备 1,000 空 delta：同一链游标与 visible 副本数量不随空请求线性增长；revision 优化后空轮全活动投影次数 0（首轮/失效回退另计）。记录实际 better-sqlite3 数据库/WAL、payload 字节、EXPLAIN、查询数。旧 token 并行重放、分叉、七天边界、变更超 MAX_DELTA、删除、禁用 source、父设备/敏感度改变、时间窗口跨界、崩溃恢复均测。初次建立集合 O(N) 合理，不能宣称全部同步恒定成本。

**依赖。** PB-02 同一 sync owner 顺序集成；Web W-03、移动 M-04 负责客户端原子提交/重试而非服务端存储。先低风险空副本修复，再 revision 优化。

```text
在 Anyvia/Octoooo 隔离候选实施 B-02。读 C:/WorkSpace/AGENTS.md、CONTRIBUTING.md、docs/review/2026-10-13-security-performance/full-program/backend.md 边界/B-02/PB-02 与 raw/backend-cross-review.md，核 HEAD/dirty/runtime/realpath。当前 ConsistentSync.delta 空结果仍投影全部并写整份 visible_json，七天 token 全保留。先空 cursor 复用/受控续期，再不可变可见集引用与有界分支、expiry 索引；可靠 policy revision 覆盖前不能跳授权投影。保留时间投影变化、旧 cursor 重放、删除 remove、撤权 reset 和同事务水位；收紧有效期须明确合同与客户端恢复。用临时真实 SQLite 做 1k/10k 对象及每设备 1,000 空 delta，对照行数/字节/WAL/查询；做迁移、回滚和并发重放测试。只用合成数据，不部署、不自动提交，给分步候选与所有未测边界。
```

## PB-02：快照按页存储、按变更复核

**触发与目标。** 多页首次同步每页读取完整 items_json，对全部活动 `getActivity` 与 cap；全部对象仍存在且不提前 reset 的夹具才有 N×P reads、2N×P caps。目标首次 O(N)、后续按页读数据并按可靠变化判定失效。非目标是取消整快照授权一致性，或只核本页。

**入口。** 同 B-02；另 `modules/authorization/application/service.ts`、SQLite authorization adapter、store 活动/交付写路径、management switch、父设备绑定/撤销。现存 `tests/sync.test.ts` 要求已暂存及未返回页对象降权都使整个快照失效。

**提交步骤。** ①列出所有影响 cap/fingerprint/source/sensitivity 的写路径和事务边界，建立变更矩阵；②保守的首版在同事务记录 policy revision，任何相关变更 reset 全快照。不能仅复用现有 sync_changes：它含普通内容变化、也未证明覆盖全部授权表。独立全局 policy revision 安全但可能过度 reset，先计数再细化；③迁移快照为 header + `(snapshot_id, ordinal, item_json)` 行或固定页面，索引按 ordinal 范围取页，header 存 total/watermark/fingerprint/revision/TTL；初始化顺序稳定，limit 改变仍按 offset 读；④在后续页事务里先验 active/fingerprint/全局 revision，再读本页，原子决定 complete 与最终 cursor；⑤若全局 revision 造成重置过多，再引入按 binding/source/object 的变更索引，对整个快照 membership 做交集判定，无漏项才替代保守 reset。

**合同/迁移/回滚。** 页面 schema/offset/total/完整 snapshot 原子提交不变；保守 reset 可能改变重试频率，要测用户可完成性，不能发生持续写入就无限 reset 的隐藏退化。普通内容变化不能无依据全部归 policy revision。新旧快照双读最多既有 15 分钟 TTL，或升级明确重置旧临时快照；快照不是可删除的业务记录。回滚读旧 header/JSON 或清新临时快照并返回明确 reset，不能发送一半新一半旧页。

**量化验收。** N=100/1k/10k、页长 50，首次构建以外每页 JSON 解码只覆盖 ≤50 项；稳定权限完整遍历的额外逐活动 cap/getActivity 不再 N×P。量实际 SQL trace 和解码字节；无变化不重复整快照 decode。每一种 policy 写入分别发生在已返回页、未返回页、请求事务前后，要求旧投影泄露 0；测 source/父设备、时间变化、删除的既有语义、TTL、旧分页 token 重放、limit 切换。对不存在的 activity 保持现有语义，不在性能提交中悄悄改产品删除合同。

**依赖。** B-02 共享 revision/migration；客户端 W-03/M-04 单独测。revision 写覆盖证明是上线前置，未完整时使用原授权检查回退。

```text
实施 Anyvia/Octoooo PB-02，先读 C:/WorkSpace/AGENTS.md、CONTRIBUTING.md、docs/review/2026-10-13-security-performance/full-program/backend.md 的边界/PB-02/B-02、performance-followup/raw/backend-cross.md。固定候选与依赖来源，不碰真实数据。ConsistentSync.snapshot 每页 JSON.parse 全集并复核全活动，既有合同要求页外授权改变也 reset。先枚举所有授权影响写路径建立事务内 policy revision，再 header+ordinal 行按页存储；不能只检查当前页，不能假定 sync_changes 已覆盖所有授权。先保守安全 reset，量测过度 reset 后再细化。100/1k/10k 合成活动、50分页测 SQL/解码/授权次数，并覆盖所有跨页降权、父设备/source、TTL、重放和旧快照迁移/回滚。与 B-02 串行合并同模块，运行受影响测试，报告未验项；不部署、不自动提交。
```

## A-02：在线备份完整校验可取消且不占主循环

**触发与目标。** 在线上传前/下载后 hash，seal/open 前后 verifyBackup，prepareRestore 全量同步。目标主网关可处理 heartbeat/只读/取消，同时保留完整校验与恢复隔离；非目标是删除同步 CLI、降低 hash/GCM 或把 prepared 当已恢复。

**入口。** `backup-cloud/service.ts`、`envelope.ts`、`backup.ts`、`private-fs.ts`，现有 single-flight/deadline/guard/job journal。校验不只有 hash，还含 SQLite integrity_check、附件、JSONL，不能只改一个 hash 即称完成。

**提交步骤。** ①在临时文件与慢 I/O adapter 建立分阶段阻塞和取消基线；②增加在线异步安全 fd 分块 hash，每块 signal/guard、前后元数据/身份比对，保持同步 helper 的窄 CLI；③把完整 verify/prepareRestore 放受控 worker 或子进程，输入限为本任务私有暂存目录、job id/epoch，不把活动数据库连接或不必要长期密钥传入。维护进程返回结构化阶段结果，父进程重新验证 job/节点边界才能持久化 prepared；④取消先协作，宽限后终止，join/回收后将半成品明确标无效；处理 worker crash、超时、父进程重启，保存原有未知/失败语义；⑤单独验证 Windows ACL 与 Unix 安全文件访问，部署包包含 worker 入口与所需原生 SQLite。

**合同/迁移/回滚。** 保留 journal phase、checkpoint、restrictionSequence/dataSnapshotAt、quarantine；worker 输出不直接宣布可恢复。若需新增 phase 用版本兼容映射，旧版本对未知阶段只能保守中止/重验。回滚允许回到同步维护模式但在线入口必须明确不可用/维护中，不悄悄恢复长阻塞。临时失败文件依安全归属清理，不能删除用户备份。加密口令若确需传递只限单任务最小生命周期，禁止日志/命令行承载。

**量化验收。** 128/512 MiB 合成包并发 heartbeat/只读/取消；主循环最长停顿不随总文件字节线性增长，取消在约定块/worker宽限内结束。建议预设测试调度取消上限 1s、worker终止 5s，平台实测后冻结，不能当现有保证。固定样本记录 P95/最大值；hash/GCM/路径替换/源变化/附件损坏/SQLite不完整/restriction变化拒绝率 100%，取消后的 prepared 成功回执 0，遗留活动 worker 0。

**依赖。** Admin A-02 只需状态/取消界面配合；private-fs 与 B-03 串行，构建人员核 worker 包含性。

```text
在 Anyvia/Octoooo 隔离候选实施 A-02。先读 C:/WorkSpace/AGENTS.md、CONTRIBUTING.md、docs/review/2026-10-13-security-performance/full-program/backend.md 边界/A-02、raw/admin-cross-review.md，核 runtime/依赖来源。在线 backup-cloud/service/envelope 的 hash、verifyBackup、prepareRestore 有完整同步阶段。按阶段改成可取消的安全 fd 异步 hash 与受控 worker/维护进程完整校验，保留单飞、deadline、job epoch、完整性、quarantine 和 restriction 水位；同步 CLI 可保留。不能只改 hash 即算完成。仅用临时 128/512 MiB 合成包或明确标识慢 I/O 夹具测主循环/请求/取消，验证篡改与身份替换拒绝、worker崩溃和无遗留。串行集成 private-fs，核最终包 worker 可用；不读真实备份、不连接云、不部署、不自动提交，交付阶段结果、迁移回退和未测平台。
```

## PB-01：有 Devin 候选才枚举进程

**触发与目标。** scanner 已启用，Devin 根缺失/空/过期/无锁仍查询进程。目标没有可用锁 PID 候选时 0 枚举，多根单轮至多一次。安装产物和新 gateway.env 默认关闭扫描；不能称干净桌面默认每分钟必发生。非目标是关闭必要会话观察。

**入口。** `adapters/session-scan.ts` 的 scanSessions/scanDevin/devinLivePids；`windows-process-list.ts`。查询失败的 pidAlive 回退、inFlight、超时保护保留。

**提交步骤。** ①提取 DB 候选与锁 PID 识别，先做存在/有效时间过滤；②以单轮 lazy process snapshot provider 共享 Windows/Unix 查询，只有第一个真实需求才执行；失败结果在本轮复用以避免失败风暴，但逐 PID 回退保持原语义；③测量仍有候选时同步查询成本，若有可重复主循环长停顿，转异步 execFile/受控 worker，设置总超时/输出上限/取消，作为 MB-02 联动提交。

**合同/迁移/回滚。** 不改观测字段、provider 状态判定或默认开关；缓存只在一轮内，不能跨轮把已退出 PID 永远当活跃。无存储迁移，回滚仅恢复旧扫描顺序；不得改变 Windows 隐藏进程窗口约定。

**量化验收。** 缺 DB/空 DB/过期/无锁各 processCalls=0；2 个 Devin 根、多个有效候选每轮 ≤1 次；查询失败走原 pidAlive、扫描禁用总调用0；Windows/Unix分别记录候选情况下实际耗时。5s timeout 不能描述为每轮耗时。

**依赖。** 与 PB-03/MB-02 同 scanner owner 协作，不一起重写所有 provider。

```text
实施 Anyvia PB-01，读 C:/WorkSpace/AGENTS.md、CONTRIBUTING.md、docs/review/2026-10-13-security-performance/full-program/backend.md 边界/PB-01 及 performance-followup/raw/backend-cross.md。固定隔离候选/正确依赖，不读用户会话。session-scan.ts 在 scanner 启用且缺 Devin 数据时仍查询进程；安装默认关闭扫描，不扩大暴露面结论。先取有效会话/锁 PID，无候选零枚举，多根共享单轮 lazy 快照，保留失败 pidAlive、超时和观察语义。以合成 DB/进程适配验证四类空候选0、有候选至多1次；Windows/Unix时延分别验，后续异步化按测量决定。无业务迁移，不部署、不自动提交，交付计数、回退及未测平台。
```

## PB-03：文件型 token 扫描复用解析事实

**触发与目标。** DSH/CodeBuddy/Qwen/Qoder 的近期未变文件反复读取解析，DSH 压缩文件还可能启动 zstd。目标热轮复用时间桶事实、窗口随时间推进；OpenCode SQL 路径单独量测，不归入全部日志整读结论。

**入口。** `adapters/session-tokens.ts`、`session-local.ts`、SessionScanner.perform、gateway ingestUsage/forgetSubscriptionTokens。保留文件大小、压缩输出限制、错误回退。

**提交步骤。** ①定义有界缓存 `provider+root+canonical file identity+size+mtime(+可用ctime)+parserVersion` → 按事件时间聚合事实，含已解析位置/残尾；mtime/size 不是对敌对改写绝对可靠的身份证明，权限/身份不可信时重读或失效；②先只做未变复用，缓存条数/估算字节/TTL/LRU 均有限，provider/root配置变化清空相关项；③每轮以当前时钟重算24h/7d桶，不缓存永久总计；错误不得把旧事实冒充本轮完整观测；④再为确认 append-only 的普通 JSONL 做增量偏移，保留不完整尾行，替换/截断/同长改写保守重建；压缩文件按身份缓存完整解压结果摘要，不任意按压缩字节偏移续解码；⑤结合 MB-02 输出完整度，部分扫描不得触发全量忘记或把总额归零。

**合同/迁移/回滚。** 首版缓存仅内存、可全部丢弃，避免私有 token 明细持久化；保留 usage key、幂等与窗口定义。若增加 completeness/status 字段，先冻结 ingestion 合同及消费者处理。回滚清缓存回完整扫描，不能重复累计已经 ingest 的事实。

**量化验收。** 100/1k 合成文件连续两轮，第二轮未变文本读0、解析0、压缩进程0（stat可有）；24h/7d跨界正确衰减；追加只处理新完整记录、残尾次轮一次计入；轮转/截断/替换/坏压缩/时钟回退结果等价基线；LRU压力下缓存峰值不超过配置预算，驱逐只降性能不改统计。单文件8MiB/4MiB限制与多文件预算分别测。

**依赖。** MB-02 预算完整度合同是截断扫描前置；PB-01共享测量基础但算法提交独立。

```text
实施 Anyvia PB-03。先读 C:/WorkSpace/AGENTS.md、CONTRIBUTING.md、docs/review/2026-10-13-security-performance/full-program/backend.md 边界/PB-03/MB-02 和 performance-followup/raw/backend-cross.md，固定候选依赖，不读真实会话。针对 DSH/CodeBuddy/Qwen/Qoder 文件型 token 路径增加有界文件身份/mtime/size/parserVersion 缓存，缓存时间桶事实，每轮仍计算24h/7d窗口；先未变复用，再独立追加偏移优化，压缩文件保持安全输出限制。OpenCode SQL 不套文件结论。100/1k 合成文件未变二轮读/解析/解压0，验时间跨界、尾行、替换、截断、轮转和驱逐结果；不把部分扫描当完整零用量。保持usage幂等，无真实数据/部署/自动提交，报告量化与回退。
```

## PF-F2：公开构建资产的缓存、预压缩和异步交付

**触发与目标。** 网关 `handleHttp` 全局设置 no-store，静态 GET 不覆盖且同步整读。目标仅明确公开且内容寻址的构建资源可重用、协商编码与条件请求；个人 API/附件继续 no-store。非目标是删除全局保护或扩大 SW 缓存。

**入口。** `gateway/static.ts`、`gateway/protocol-adapter.ts` 静态分支；`scripts/build-delivery.ts`、Web构建/资产 manifest；`scripts/serve-web.mjs` 是另一入口需单独对齐。源码 allowed regex 允许任意安全名 js/css/svg，**不能用该 regex 就认定含内容 hash**；Owner HTML还有URL重写和embedded meta注入。

**提交步骤。** ①构建生成公开资产精确 manifest（URL、内容hash、MIME、identity/br/gzip长度），排除 sourcemap/私有文件；②构建期生成 br/gzip，静态 resolver 返回经过白名单验证的文件描述与缓存类别，HTTP 层解析 Accept-Encoding q值及 identity拒绝语义，选择实际存在版本；③响应 Vary: Accept-Encoding，编码特定强 ETag 或设计正确的弱 ETag，匹配 If-None-Match 返回304无body；hash JS/CSS明确 immutable，HTML/SW保持重验证策略，Owner主HTML如需保守继续no-store，不能一律immutable；④异步安全打开/流式发送，或有字节预算的不可变 asset 缓存，合并并发首读，客户端断开释放 fd；⑤HTML ETag基于最终注入/重写字节；legacy非hash文件只重验证，不长期缓存。HEAD、错误、压缩缺失、Range支持与否明确测试，不宣称新增范围请求能力。

**合同/迁移/回滚。** URL/content同一hash不可改变；发布原子切换manifest+文件，活会话引用的旧hash按发布策略保留，避免升级404。编码只改变传输不改CSP/MIME；304保持必要安全头。压缩文件缺失/不可用只能在协商允许identity时回退identity；客户端拒绝identity且其他可接受表示也不可用时按HTTP协商合同拒绝，不能无条件降级。回滚可关闭压缩/immutable特例回到no-store，但仍尊重协商，旧hash内容仍应可取。构建输出是新增制品合同，打包任务负责复制，后端不能假定CDN代劳。

**量化验收。** identity/br/gzip解压字节hash完全一致；q=0不选择被拒编码，identity也不接受时正确406；第二次条件请求304 body字节0；热immutable浏览器实际网络传输0（浏览器测）；无重复同步readFileSync热请求；并发100请求打开句柄最终回到基线、缓存不超预算。私有API/Authorization请求/路径穿越/未列manifest/map不能获得公开缓存；HTML/SW升级立即可重验证。对最终安装产物做HTTP矩阵，不能只测dev server。

**依赖。** 与Web F1构建资产、发布PK打包接口配合；Owner/Device不同origin语义保持。最终策略先写响应头矩阵再实现。

```text
在 Anyvia/Octoooo 实施 PF-F2 后端部分，先读 C:/WorkSpace/AGENTS.md、CONTRIBUTING.md、docs/review/2026-10-13-security-performance/full-program/backend.md 边界/PF-F2 及 performance-followup/raw/frontend-packaging-cross.md。固定隔离候选。当前 protocol-adapter 全局 no-store 涵盖静态，static.ts 每次同步整读，允许文件名regex不证明内容hash。以构建manifest精确识别公开hash JS/CSS，提供br/gzip协商、Vary、编码正确ETag/304，异步流或有界缓存；保留API/附件no-store、CSP与白名单。HTML注入后的字节决定验证器，SW/legacy重验证，Owner主HTML可保守no-store。测q=0/identity/406、304、完整解压、路径穿越、并发释放及最终包资产。协调Web构建/打包，不扩大SW范围，不触真实服务、不部署、不自动提交；给响应矩阵、传输计数和安全回退。
```

## MB-01：500ms 空队列与索引——先测再选分支

**状态/触发/目标。** `HumanResponseWorker` 与 `PersonalNativeStatus` 每500ms tick，即使无待处理任务。两个worker有running保护，查询带游标/limit，不是已证实无限全扫；终态记录多时收益待测。目标降低空闲查询/准备/扫描成本，保持 durable outbox、锁定恢复和禁止 admitted/unknown自动重放；不因“页面没打开”停掉后台责任。

**入口。** `adapters/sqlite/human-response-worker.ts`、`personal-native-status.ts`、`personal-schema.ts`、`personal-native-status-schema.ts`、`personal-dispatch.ts`，`gateway/personal-human-runtime.ts`。Human SQL以 d.state='pending'、d.id>? 排序limit4联接 attempts/requests，同时要求r.erased=0；native SQL以a.erased=0、a.quarantined=0、d.state='pending'、a.id>?，按a.id排序limit4，并以d.id=a.id联接。回看已确认这两条实际查询，但未测执行计划，不能仅凭case索引不匹配就建索引。

**测量→立项→提交。** ①用实际schema/better-sqlite3建0/1k/100k终态、0/4/100 pending夹具，记录两条SQL EXPLAIN、每tick查询数/耗时、空闲15分钟CPU；②若计划和扫描计数证明terminal增长拖累pending查询，加候选 `personal_dispatches(id) WHERE state='pending'` 或 `(state,id)`，按联接顺序选择；验证 requests/attempts连接键已有索引后才加缺项。索引有写放大，比较两种方案取一，不能照建议全加；③若SQL已廉价但空轮占比大，引入事务commit后合并唤醒+低频兜底（初始候选5s），入队/解锁/来源重连唤醒；使用one-shot调度、lost-wakeup序号、running finally检查待唤醒。启动强制扫描，timer漏报仍兜底；④只有基线证明有收益才合入，低于冻结噪声带就保留计数测试/报告并关闭优化，不把测量候选变必改。

**合同/迁移/回滚。** 索引加法迁移可保留回滚；调度不改admit/consumePermit/unknown状态机、不新建权限、不重放不确定结果。唤醒发生提交后，回滚事务不得派发；重启以数据库事实恢复。可配置回退500ms定时；不能丢待办、删终态或降低锁定边界换性能。

**量化验收。** 目标空闲15分钟查询数较当前每worker约1,800次理论ticks降至少80%，以实测有效tick计；唤醒后新pending处理延迟不劣于基线500ms轮询分布，兜底最大等待≤配置interval+单轮受控工作预算。restart/丢唤醒/入队与tick竞态/解锁/断线重连/停止后无timer/unknown重试数0；索引验证终态×100不造成pending扫描×100。80%是拟定门槛，不是预测收益。

**依赖。** 与个人资料dispatch owner评审；未完整审读所有入队点时不能移除原500ms兜底。

```text
处理 Anyvia 测量候选 MB-01。读 C:/WorkSpace/AGENTS.md、CONTRIBUTING.md、docs/review/2026-10-13-security-performance/full-program/backend.md 边界/MB-01，固定隔离候选。两个personal worker 500ms空轮是代码事实，全表扫描和收益尚未确认。先用实际schema与合成0/1k/100k终态测EXPLAIN/查询/CPU，完整读两条tick SQL和全部入队点；依据证据分别选择pending索引或commit后合并唤醒+低频兜底，不无证据批量加索引。保留outbox、启动恢复、锁定、running与admitted/unknown禁止自动重放；验lost wakeup、事务回滚、重启与停止。冻结量化门槛后决定实施或带数据关闭。不读真实DB、不调用实际原生Agent、不部署、不自动提交，给各分支决策与回退。
```

**条件实施 prompt（调查已支持所选设计时直接派发）：**

```text
实施 Anyvia MB-01 已选分支。读 C:/WorkSpace/AGENTS.md、CONTRIBUTING.md、docs/review/2026-10-13-security-performance/full-program/backend.md 的统一边界/MB-01及该项调查产物，核候选、真实EXPLAIN和已批准设计；若证据缺失先补齐而不臆造索引必要性。在隔离候选按证据只加适用pending索引，和/或实现commit后合并唤醒+可回退兜底，分开提交。保留durable outbox、未知结果禁止重放、锁定及running；验丢唤醒、并发入队、回滚事务、restart和dispose。量比较空轮查询与派发延迟，低成本确定收益不因总体CPU噪声否决。不得读真实DB/调用Agent/部署/自动提交；给索引迁移、调度回退和独立验收包。
```

## MB-02：目录遍历、每轮预算与昂贵适配隔离

**状态/目标。** `session-local.ts` walkFiles递归先列全树；MAX_SESSIONS只限制输出，不能限制扫描和独立token分支。机制确认，真实树规模/延迟未测。目标总目录/字节/时间有预算且不会把部分扫描当完整结果；非目标是随机截前500个或默认关闭功能。

**入口。** `adapters/session-local.ts`、`session-scan.ts`、`session-tokens.ts`、`windows-process-list.ts`、gateway scanner ingestion。普通状态日志已有head/tail上限，保留；不写成所有日志无限整读。

**测量→立项→提交。** ①合成宽树/深树0/100/1k/10k项、最近/过期混合、权限拒绝/链接/压缩错误，统计目录项、stat、读取、解析、进程、最长不可让步片段；②若遍历占比明显，改显式迭代器与预算对象，每轮限定项数/字节/耗时，在provider间公平轮转，记录continuation，避免全量数组；③先增加内部complete/partial/failed及generation语义，并改ingest/forget仅在完整覆盖后消失判定，部分结果保留旧事实并标新鲜度；④使用异步目录/进程API或专用受控worker隔离已测热点，控制并发和输出，不无界Promise.all；取消、stop和下一轮只保留一个进行中任务；⑤默认预算由固定平台基线确定，产品显示部分状态不得伪装完整。

**合同/迁移/回滚。** 只要截断就涉及完整度，不是纯内部加break。若协议新增状态，统一合同；内存continuation重启可从头扫，持久continuation需绑定root/provider版本且不能保存额外私密正文。目录变动使continuation失效重扫；不依赖Windows与Unix同样目录排序。回滚取消预算，恢复完整扫描；已缓存事实不能重复累计。

**量化验收。** 每轮访问项/读字节不超过配置预算加单项允许上限；低负载全部结果等价旧实现；持续繁忙provider不会饿死其他provider，静态树在ceil(工作量/预算)+约定调度轮次内完成；部分扫描造成的错误forget/零化0；symlink循环、极深树、文件消失、stop后fd/子进程0。异步化实际平台记录主循环停顿，不能以人为adapter时延宣称生产提速。

**依赖。** PB-03完整度/缓存、PB-01进程快照；预算语义先于执行截断。

```text
处理 Anyvia MB-02，读 C:/WorkSpace/AGENTS.md、CONTRIBUTING.md、docs/review/2026-10-13-security-performance/full-program/backend.md 边界/MB-02/PB-03。仅合成树与隔离进程适配，固定候选，不访问真实会话。先测session-local walkFiles、scanner状态/token两条链的目录项/读字节/阻塞，不能用MAX_SESSIONS输出上限当扫描预算。收益成立时先设计complete/partial/failed与ingest/forget边界，再做公平迭代预算/continuation和有证据的异步或worker隔离；不能截断后上报完整零用量或误删会话。测0/100/1k/10k树、循环/权限/取消/重启、无饥饿及资源释放。无收益则保留测量关闭实施分支。不给真实Agent发请求、不部署、不自动提交，交量化与回退。
```

**条件实施 prompt：**

```text
实施 Anyvia MB-02 经调查选定的遍历预算/隔离设计。先读 C:/WorkSpace/AGENTS.md、CONTRIBUTING.md、docs/review/2026-10-13-security-performance/full-program/backend.md 边界/MB-02/PB-03、调查计数与批准设计；固定隔离候选。先落实complete/partial/failed与ingest/forget合同并测试，再以公平迭代、continuation、目录/字节/时间预算替代全量数组；仅隔离已测昂贵调用，保留单飞、取消和资源上限。验静态树最终完整覆盖、持续变化下公平、部分轮次不误删/零化、重启及stop无资源残留；按合同变化跑实际消费者检查。仅合成数据，不访问用户目录、不部署、不自动提交，交分步结果和恢复完整扫描的回退。
```

## MB-03：Codex session_index 名称索引

**状态/触发/目标。** 回看 `loadCodexNames(home)` 确认 `session_index.jsonl` readFileSync全读并逐行覆盖Map，最后有效同id名称获胜；尚未量化调用频率与实际规模。目标避免未变重读、支持有限内存与名称更新；不读取用户索引取样，不把名称缺失变成会话不存在。

**入口。** `adapters/session-scan.ts` loadCodexNames及调用点，`session-local.ts`可复用文件身份工具。Codex安装版本/格式演进应通过合成兼容夹具，不启动真实Codex会话。

**测量→立项→提交。** ①合成1k/10k/100k行，含重复id改名、坏行/尾行、长标题，计每轮load次数/字节/内存；②若重读占稳定成本，增加按root+身份/mtime/size的单份Map缓存、标题继续clip，先未变复用；③追加文件采用偏移+残尾，按顺序更新最后值；替换/截断/同长改写失效重建；④大索引内存不合预算时只保留本轮候选session的名称或有界LRU，缺失回退现有标题，不能任意截尾误报旧名；测量后才选择磁盘索引，避免为名称引入持久私有明文库。

**合同/迁移/回滚。** 无wire变化，先内存缓存、root移除清理；保留坏索引忽略和标题裁剪行为。回滚清cache重读。若做有限名称缓存，遗漏只影响标题，不能遗漏session/usage；缓存跨provider/用户绝不共享。

**量化验收。** 未变二轮索引读取0；追加只读取新增字节+有限尾部；重复id最后有效记录胜出；末行完整JSON无LF是否立即生效沿用基线并专门测，不擅改为必须换行；替换/轮转/坏行/时钟异常等价基线；缓存条数和字节有上限。实际耗时门槛先测后定。

**依赖。** MB-02目录预算不能导致本轮名称Map空就删除会话；PB-03 helper可共享但格式与统计缓存分离。

```text
处理 Anyvia MB-03。读 C:/WorkSpace/AGENTS.md、CONTRIBUTING.md、docs/review/2026-10-13-security-performance/full-program/backend.md 边界/MB-03，固定候选与依赖。session-scan.ts loadCodexNames全读session_index.jsonl机制确认，规模收益未测。只造1k/10k/100k索引，先量调用/字节/RSS，收益达冻结门槛后做有界root/文件身份缓存与追加偏移，保留最后有效同id名称、clipTitle、坏行回退、无LF完整尾行现有语义；替换/截断重建，名称缓存失效不能删除session。未变二轮读0、追加有限字节、资源有界；无收益则交测量关闭分支。不读取真实Codex索引、不模型调用、不部署、不自动提交，交基线与回退。
```

**条件实施 prompt：**

```text
实施 Anyvia MB-03 已批准的Codex名称索引缓存设计。先读 C:/WorkSpace/AGENTS.md、CONTRIBUTING.md、docs/review/2026-10-13-security-performance/full-program/backend.md 边界/MB-03和合成调查证据，固定隔离候选；不读取真实Codex索引。先有界root/文件身份未变缓存，再单独提交已确认append-only场景的偏移/残尾处理；保留最后有效名称、标题裁剪、无LF完整JSON与坏行基线语义，替换/截断保守重建，名称缺失不影响会话存在性。以1k/10k/100k合成索引验二轮读0、增量读量、结果等价与缓存上限。清缓存可回退，不建立无必要私有明文持久库，不调用模型/部署/自动提交，交计数与兼容证据。
```

## MB-04：captureLegacy 扫描与权限账本增量

**状态/触发/目标。** `QueryAuthorization.captureLegacy` 对每个有效legacy设备调用listActivities(true)，按authorization_started_at、since_activity_sequence过滤，再routing.why/写grant。调用点含初始化ensure、activity device-query、delivery、gateway；重复成本确认，频率/收益未测。目标减少重复取全集，保持既有授权种子及不可扩大权限；不是删除legacy回退或把“曾不匹配”永久当不匹配。

**入口。** `modules/authorization/application/service.ts`、`ports/repository.ts`、`adapters/sqlite/authorization.ts`；`modules/activity/application/device-query.ts`、`delivery.ts`、gateway接线、routing/活动sequence写路径。`captureLegacy`当前INSERT OR IGNORE，应保留已捕获presentation的单调/冻结语义。完整routing影响矩阵本轮未审读，增量索引的正确性尚不能确认。

**测量→立项→提交。** ①在1/5/20 legacy设备×1k/10k活动、空查询/新增/路由变化场景计list/sequence/why/insert次数，建立与旧算法等价oracle；②低风险先每次全体capture只listActivities一次并复用不可变列表，再repository按现有起始时间/sequence条件过滤，批量取必要字段，避免每对象单次sequence查询；③高收益才做增量：使用独立processed watermark而非修改授权since_activity_sequence；候选集必须包含新增活动和所有可能改变“尚未captured”活动资格的routing/delivery/device变更。旧captured grant不能因重算扩大；④未证明变化覆盖时保持保守全扫fallback，可按binding+revision复用“无新资格变化”结果，不能只记录maximumSequence就永久跳过旧对象；⑤事务内完成grant写与processed marker，崩溃不能先推进水位后漏写授权。

**合同/迁移/回滚。** grant ledger是授权事实，不是缓存，禁止清空重建来简化。新增processed状态绑定binding/generation，rebind/explicit replace/父设备变化清理缓存；authorization_started_at/since_activity_sequence原意保留。加法迁移，未知revision走旧算法；回滚忽略新processed列/表但保留grant。与B-02/PB-02 policy revision衔接，不能相互漏记。

**量化验收。** 1/5/20设备各1k/10k对象结果与oracle逐binding逐activity逐cap完全一致，越权/漏授0；低风险阶段全体capture的listActivities次数由D降至≤1；增量阶段无相关变化全历史扫描0，新增k项按O(D×k)处理，变化fallback单独计。验旧活动后来变eligible、路由更新、rebind、撤销、explicit replace、崩溃/事务回滚和并发查询。若无法证明全部变化覆盖，停在低风险批量阶段并记录完整增量待办。

**依赖。** 授权owner与同步revision一起评审；legacy真实必要性不能只凭函数名推定可删除。

```text
处理 Anyvia MB-04。读 C:/WorkSpace/AGENTS.md、CONTRIBUTING.md、docs/review/2026-10-13-security-performance/full-program/backend.md 边界/MB-04/PB-02，固定隔离候选。captureLegacy逐设备全历史扫描属源码事实，收益和安全增量键未确认。用1/5/20合成legacy设备×1k/10k活动量list/why/sequence/insert并建旧算法oracle。先一次取列表/批量过滤；收益成立且routing/delivery/device所有资格变化可追踪才加独立processed revision。不能推进authorization since水位替代处理进度，不能漏掉旧活动后来eligible，不能清授权ledger或改INSERT OR IGNORE冻结语义。验逐cap等价、rebind/撤权/路由变化/事务崩溃；无法证明就保留保守fallback并明确未完成增量。不读真实授权DB、不部署、不自动提交，交证据、迁移回退。
```

**条件实施 prompt：**

```text
实施 Anyvia MB-04 已批准的captureLegacy优化分支。读 C:/WorkSpace/AGENTS.md、CONTRIBUTING.md、docs/review/2026-10-13-security-performance/full-program/backend.md 边界/MB-04/PB-02和调查oracle/资格变化矩阵，核隔离候选。先每次全体capture复用列表/批量过滤；只有全部资格变化覆盖证明成立才加独立processed revision，未知变化走全扫fallback。严禁清空grant账本、改变INSERT OR IGNORE冻结cap、推进authorization since作为进度；grant写和进度同事务。1/5/20设备×1k/10k合成对象逐cap比旧oracle，覆盖旧对象后来eligible、路由更新、rebind、撤权、崩溃，越权/漏授均0。加法迁移回滚只忽略新进度不回滚授权事实；不读真实DB、不部署、不自动提交，交工作量和安全证据。
```

## MB-05：匿名配对资源预算

**状态/触发/目标。** 初审提示新tuple可创建pairing.requested与追加事件，尚未完成网络限流配置调查和容量测试，不标已确证DoS。目标限制未认证入口资源消耗且正常配对可用；非目标是用限流代替B-01所有权修复，或删除审计。

**入口。** `gateway/transport.ts`、`protocol-adapter.ts`、`modules/identity/application/pairing-request.ts`、SQLite pairings、事件journal及配置。部署代理是否有限流未知，只读确认用户提供的部署配置，不访问生产流量。

**测量→立项→提交。** ①临时WS服务合成0/10/100并发连接、同/异tuple、无Origin native/受允许Origin，量pending行/事件字节/每请求CPU/内存；先核既有身份/超时/过期清理限额；②若无有效预算且放大成立，分层token bucket：全网关未认证创建速率/同时pending/socket上限，再按来源地址软限流，IPv6归并/NAT误伤/反代可信IP策略单列；不信任任意X-Forwarded-For，不能仅按device_id限流；③超预算在持久化前拒绝，响应有可理解的重试退避；审计合并计数且自身有界，成功挑战、Owner批准/已认证连接不被匿名配额无限饿死；④与B-03修复前后各量一次，区分日志放大与入口本身成本。

**合同/迁移/回滚。** 新错误码/Retry-After或WS事件按合同统一，旧客户端需能显示重新尝试；限额配置有默认值和操作说明。无业务数据迁移，回滚保留全局紧急上限，调大配置而非开放无界。不得要求改防火墙、放宽Origin或TLS来测。

**量化验收。** 超配额时新增持久pairing/事件数量受配置边界限制，内存不随无限不同device_id增长；NAT下多个合法设备有公平机会，Owner批准已有挑战仍成功；重启/时间回退/突发/过期释放/可信代理矩阵。具体速率根据合成设备批量配对需求冻结，不预填生产阈值。结果不足以定级则仅交容量证据/建议，不宣称已修复漏洞。

**依赖。** B-01优先，B-03减轻单请求放大；部署保护调查不能代替应用边界。

```text
处理 Anyvia MB-05配对资源测量候选。先读 C:/WorkSpace/AGENTS.md、CONTRIBUTING.md、docs/review/2026-10-13-security-performance/full-program/backend.md 边界/MB-05/B-01/B-03。固定隔离候选，不访问真实流量或改变网络安全配置。当前只存在匿名新tuple写pending/事件的迹象，尚非确证DoS。用临时WS与合成0/10/100并发量CPU/RSS/pending/日志并核已有配额；证据成立后实现持久化前全局+来源软限流、有界pending/socket、合并审计与统一重试语义，考虑NAT/IPv6/可信代理，不信任任意转发头。验超限资源有界、已有挑战仍可批准和B-01所有权不退化。阈值先冻结，不部署、不自动提交，交分支决策、错误合同和回退。
```

**条件实施 prompt：**

```text
实施 Anyvia MB-05 经容量调查批准的匿名配对资源预算。读 C:/WorkSpace/AGENTS.md、CONTRIBUTING.md、docs/review/2026-10-13-security-performance/full-program/backend.md 边界/MB-05/B-01/B-03及容量证据、现有部署保护调查、批准阈值；证据不支持时不宣称DoS。隔离候选中在写pending/审计前做全局配额、来源软限流和有界socket/pending，明确NAT/IPv6公平、可信代理及退避合同；审计合并自身有界。保留B-01唯一owner、现有审批幂等、已有挑战审批通道，不能让匿名耗尽影响Owner。测突发/重启/时钟/过期释放/多设备共享IP与零越权，按合同跑消费者。仅临时WS/合成身份，不改真实防火墙或服务、不部署、不自动提交，交配置回退与原始资源对照。
```

## 集成顺序与完成条件

1. B-01独立先行，B-03随后；A-02在private-fs接口稳定后集成。B-01恢复扩展与最小安全修复分开，可先交付后者。
2. B-02空副本/expiry索引 → policy revision覆盖证明 → PB-02分页存储 → B-02按变化投影。一个owner串行改sync，不重复建两套revision。MB-04先测量，其授权变化矩阵可反哺revision，但不强行阻塞低风险修复。
3. PB-01 → PB-03未变缓存 → MB-02预算完整度/隔离；MB-03按实测决定是否共享helper。所有测量候选都要有结论、原始指标和关闭/实施理由，不能因低优先级无声消失。
4. PF-F2与Web/打包协同；MB-01和MB-05可独立测量，但不得同时写共享授权/dispatch模块。

每项完成包包含：固定候选与依赖来源、旧行为回归、分步代码、合同/迁移/回退、量化前后原始记录、实际命令/退出码、未测平台、独立复核。测量分支还须留下“阈值已满足进入实施”或“收益不足/正确性未证明，保留现状”的明确裁决。全部方案准备好不表示全部优化必须立即改，也不表示任何修复已验收。
