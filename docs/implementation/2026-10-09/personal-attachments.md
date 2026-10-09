# W03 加密附件实施记录

状态：in_progress。独立附件、Owner HTTP、浏览器及一致备份已接线；关联管理增量正在接线。不是 W03/W14 结项或完整升级验收。

## 生产路径

组合根以 `${databasePath}.attachments` 配置独立文件目录，`PersonalAttachments` 绑定当前 SQLite/vault；Gateway 关闭前等待附件流销毁。Owner 先鉴权后读请求，原件以 PUT 原始流上传、GET 原始流下载。文件名、MIME 和原始 SHA256 保存在加密对象，SQLite 只保存必要状态、引用和密文块摘要。文件上传成功不代表已解析、提炼 memory 或向外部 Agent 披露。

每个附件使用独立随机 DEK、每 1MiB 块独立 AES-GCM、随机 nonce 和绑定节点/所有者/空间/附件/版本/块序号/长度的 AAD。认证成功后才输出该块。1GiB 单文件上限、至多 2 上传和 2 下载、每流保守 32MiB 预留；这只是资源预留上界，不是进程 RSS 验证。超过 2MiB 的单个输入块会被拒绝。上传意图 uploadId + 相同元数据可恢复 pending/ready；成功版本不可覆盖，丢 ACK 后 prepare 对账，未知结果不自动当失败重传。

UI 支持真实分页、选文件、取消、失败重试、下载、双确认删除；锁定、空间/代次或 Owner 更换时中止请求并清理敏感状态。32MiB 内采用有界 Blob，大文件需要浏览器真实原生文件写入流，不支持时明确显示限制。未验证的大文件保存分支不能标记为完成。OwnerClient 以零预读流阻止旧身份未读块残留；401 同步处理失效，避免旧响应取消回调清掉新的 Owner 身份。

## 引用和删除

附件引用必须绑定同空间的当前资料及 revision。关联本身不确认资料、不授予处理或披露权。显式解除最后一条关联保留独立文件；删除仍关联的最后一条资料，在同一事务擦除附件元数据，事务提交后才停止流和回收文件，多条引用保留。备份 pin 可以暂时保留已删除的密文；删除响应区分 removed 与 retained_by_pin，并保留 externalRetention=not_erased。文件 unlink 不代表物理介质或历史备份已擦除。

新增 GET/POST `/v3/owner/personal/attachment-links` 正在实现分页当前标题、版本和 CAS 关联/解除，不沿用之前的 HTTP/浏览器通过结论。

## 一致备份与恢复

含附件的新库在 IMMEDIATE 事务中建立 pin 并序列化同一数据库快照，复制附件期间保留 pin，成功和普通异常均释放；硬崩溃 pin 恢复仍待演练。清单绑定 checkpoint/restrictionSequence/vaultGeneration/附件 id、revision、keyId 及每块路径、长度和密文 hash。独立文件复制使用私有目录、拒绝符号链接/异常路径，并以 64KiB 流式摘要核对身份与长度，避免整文件读入。

verify 在同一次临时数据库检查中执行 integrity_check 和清单与快照 inventory 的精确比较。prepareRestore 对实际复制的数据库再次核对 hash、大小和 inventory，然后核对真实复制的所有密文块。恢复目录清除旧 pin，保持 restoreQuarantined，撤销旧设备和旧行动权。当前数据库 serialize 仍整体占用内存；尚未实现云后端、最新删除水位独立获取或完整 W14，不能声称旧备份不含后来删除的数据。

## 已观察证据

- `20261009T130749275053Z-attachment-restoration-security`：4 文件 74 pass/1 平台 skip；源码/制品稳定。包含 Node/Fastify 实际流、OwnerClient 身份切换、损坏/短上传，以及备份失败释放 pin、复制期间删除、实际字节恢复和恢复期间替换 manifest 拒绝；修复后的 ops 回归通过。
- `20261009T130841248259Z-attachments-ui-stream-three-engines-v3`：Chromium/Firefox/WebKit 六项真实流旅程通过。制品稳定；源码漂移仅其他 `tests/personal-search.test.ts`。原始上传 ACK 丢失由本地真实流代理制造；浏览器的自动 PUT 重试 409 如实保留。移动宽度截图已检查，但不是手机真机验收。
- 早期测试失败及诊断保留在 evidence-index 中，不覆盖、不算通过；关联增量需重新构建测试。

待办：完整 10GiB 附件压力与进程内存预算、1GiB 原生磁盘保存、硬崩溃 pin 清理、隔离解析与候选提炼、完整迁移与历史往返、真实 NAS/OneDrive/Google Drive 恢复以及原生设备验证。

## 关联整合回归（进行中）

`20261009T131658195736Z-attachment-links-http` Node/Fastify + 备份/OwnerClient 回归通过，源码和制品稳定；`20261009T131706437274Z-personal-attachment-links-services` 49/49 服务测试通过但并行源码变化。GET 关联分页显示当前标题、类型、状态、版本；签名游标绑定节点、vault/限制/附件与记录水位；旧版本变更拒绝，显式解绑末引用保留文件。已同步 HTTP/API 写入台账和严格响应 schema。

`20261009T131922946857Z-attachment-links-ui-three-engines` 的三引擎整合观察为 7 pass / 2 fail（实际目录名以 evidence-index 归档为准）。新增关联旅程揭示父个人页恢复缺陷：远端编辑令搜索快照失效后，catch 更新状态并清空空间，但未重新加载空间，可能永久显示“正在读取个人空间”。这是待修复产品问题，不能把服务或 HTTP 通过写成关联完整验收。主线将保留身份变化清敏感状态语义，并重新加载当前空间；专门以真实响应屏障重现再验证。

底层上传取消后 iterator/request 释放正在独立检查；未证实前不记为已修复或完整资源回收通过。


## 已修复的关联/取消回归

父页恢复问题先用 `UPGRADE.T02.923` 的真实搜索响应屏障稳定复现（`20261009T132525703770Z-attachment-snapshot-recovery-red`，源码和制品均稳定）。修复保留清除旧代次正文/草稿/选择，并重新加载选定空间；后续无空间的 unlocked 轮询也能重载。新构建 `20261009T132627626608Z-personal-snapshot-recovery-web-build` 后，`20261009T132724886084Z-attachment-links-recovery-three-engines` 12/12 通过；制品稳定，源码变化仅独立附件benchmark脚本。旧资料/导入/历史旅程另行回归，不继承结论。

上传清理已补：中止时向源 iterator 请求 return，但不等待可能永不完成的 return；移除 next 的 abort listener，避免关闭过程挂起。密钥/缓冲 setup 在预留slot之前完成，setup失败不泄露slot或completion。下载在响应前同步拒绝第三个已超限流，并保留generator内二次保护。

HTTP 使用不自动销毁 IncomingMessage 的 iterator，异常未读完的 PUT 回复 Connection:close 并丢弃排队输入，让 HTTP 优雅完成拒绝后关闭。首次在 response.finish 强行 destroy 导致 Windows 下重传收到 ECONNRESET，失败证据 `20261009T132522218212Z-attachment-stalled-http-lifecycle` 保留；已去掉该过早destroy。`20261009T132729103194Z-attachment-stalled-http-graceful-close` 12/12、源码/制品稳定：两个真实传输均验证半途不结束的上传在锁定后获得409、socket关闭、slot释放、unlock后保持pending；同时旧真实流、备份及Owner身份安全回归通过。


## 独立删除安全复核与当前平台边界

独立 `UPGRADE.SEC03.941` 真实 Windows junction 替换反例分别证明显式删除和备份释放后的路径 unlink 可误删根外文件；两条红测 `20261009T133707931735Z-attachment-review-gc-races-red` 保留。已统一接 `removePrivateAttachmentBlob`：选择对象时保存 dev/ino/type，Windows 原生 addon 固定全部祖先句柄、拒绝 reparse/硬链接、核对私有 ACL 与身份，再用 FileDispositionInfo 删除精确句柄。没有 pathname unlink 回退。`20261009T134134611600Z-attachment-review-safe-removal` 独立5/5通过；两次攻击均确实发生，根外内容均保留；三条锁定/背压复验亦通过。

备份成功或普通异常释放 pin 后，对本次 pin 的候选 blob 在 IMMEDIATE 事务重新检查没有当前有效/待上传对象和其他 pin，再调用同一安全删除函数。真实 T11.301 不再用测试侧手动GC掩盖生产接线；备份返回时源删除密文已回收。restore.json 数据库摘要也改用64KiB有界hash，不再额外读入完整约918MB恢复数据库；createBackup的serialize仍整库占用，未被此改动消除。

**Linux/macOS精确对象回收仍未完成。** 遵循既有私有文件系统保守保留设计，非Windows返回 `retained_for_safety`，保留密文和文件清单，UI明确告知；不能叫removed或全平台GC完成。原子/安全删除不可用不影响当前资料撤销、擦除包装元数据与拒绝未来使用，但历史副本、介质取证与未回收密文不宣称抹除。需后续实现和平台验证，并补管理视图中的待回收可见性。

`20261009T134130161569Z-attachment-safe-delete-integration` 20文件210pass/1平台skip，源码/制品稳定；`20261009T134225435627Z-attachment-typecheck-final`稳定通过。lint首次只发现流式hash重构遗留未使用helper，已清理，`20261009T134304403478Z-attachment-lint-clean`稳定通过。生产完整build `20261009T134333696345Z-attachment-safe-delete-production-build`源码稳定、制品因构建改变。新storageDisposition仅补诚实保留状态；不会继承此前三引擎制品hash。

证据runner此前制品scope没有包含开发时fallback加载的 `artifacts/windows-native/anyvia-private-fs.node` 和 decoder.exe，旧稳定标志仅限原scope。现加入两文件并通过runner测试 `20261009T134426133993Z-evidence-native-inputs`；关键原生/竞态测试重跑以绑定实际addon字节，旧证据不追溯改写。
