# 管理后台两项发现的 fresh 独立复核

日期：2026-10-13；reviewer：cross_admin。候选实查 HEAD 为 `578de7478fb8336ff016e688c6efff92e18f1372`，结论基于当前 dirty 工作区。限定复核 `admin-audit.md` 的 A-01、A-02；不是全后台验收或发布 GREEN。

读取了 `C:/WorkSpace/AGENTS.md`、review 技能入口/正文及运行约定。独立追踪实际源码，未执行初审给出的命令或使用初审 ZIP helper。两个实验均自建纯内存夹具；没有访问真实服务、数据库、云账户、模型、`.env` 或真实秘密，没有启动网关、修改业务代码、提交或远程操作。唯一持久写入是本文，保留原审计稿。

| 编号 | 裁决 | 严重度 | 结论边界 |
|---|---|---|---|
| A-01 | **confirmed** | 维持 P2 | worker 确实先构造并尝试发送超预算文本，主线程接收后才拒绝；未证明浏览器崩溃或实际峰值内存 |
| A-02 | **confirmed** | 维持 P2 | 在线备份服务的同步 hash / verify / restore 阶段占用处理网关请求的 JS 事件循环；未量化真实磁盘下的停顿或断线 |

## A-01：共享字符串投影预算检查晚于分配与发送

### 实际调用链及反证

1. `apps/web/src/owner/personal-artifacts.tsx:55`、`:59`、`:81`：Owner 主动点击只读预览，经 `artifactBytes` 获取校验后的字节，再调用 `artifactDocumentPreview`；这不是收到任意网络包就触发的匿名入口。
2. `apps/web/src/owner/personal-artifact-bytes.ts:4`、`:7`、`:15`：32 MiB 附件上限、流长度检查和 SHA-256 核对存在，但内容哈希不约束 XLSX 投影膨胀。
3. `apps/web/src/owner/personal-artifacts-document-client.ts:3`、`:6`、`:9`：创建独立 Web Worker，10 秒超时/abort 会终止 worker，输入副本通过 transferable 传入。因此不能把解析本身直接称为主线程同步解析，也不能忽略取消能力。
4. `apps/web/src/owner/personal-artifacts-document.ts:22`、`:34`、`:36`：ZIP 条目大小、累计解压量、实际解压长度和 CRC 防护存在。这里的累计量是 XML 字节，不是投影输出。
5. 同文件 `:42`、`:43`：sharedStrings 只存一次的长字符串被每个 `t="s"` 单元格展开；所有行和 sheet 汇总没有累计输出计数。多次 `join` 返回最终文本后，worker `apps/web/src/owner/personal-artifacts-document.worker.ts:2` 才 `postMessage({text: ...})`。
6. 客户端 `personal-artifacts-document-client.ts:7` 的 `text.length > 8*1024*1024` 检查晚于消息生产和接收；检查失败时确实 terminate/reject，因而超限内容不会进入正常预览渲染，但构造开销已经发生。`personal-artifacts.tsx:83` 使用 React `<pre>`，没有发现活动 HTML 执行。

现有 worker 及 10 秒终止减少 UI 阻塞和无限占用时间，不能建立输出内存上限。下面超限样本在模拟边界的实际模块执行中远小于 10 秒即产出，因此不能用该 timer 反证生产阶段已有预算。

### 独立纯内存实验

自行实现 stored ZIP 的 local/central/EOCD 头和 CRC32，没有调用 `tests/helpers/artifact-documents.ts`。构造两条目：`xl/sharedStrings.xml` 中单一 32,767 个 `Z` 的字符串；`xl/worksheets/sheet1.xml` 中每行一个 `A1`、`A2`……单元格，均 `t="s"`、值为 0。包含 worksheet/sheetData/row 层级。对照组 250 行，超限组 260 行。

通过 Node 22.23.2 / tsx 导入真实 `personal-artifacts-document.worker.ts` 与 `personal-artifacts-document-client.ts`。仅以进程内 `self`/`Worker` shim 代替浏览器消息传输：输入通过 microtask 调用真实 worker handler，`self.postMessage` 记录文本长度并 `structuredClone` 后交给真实客户端 onmessage；terminate 被记录。未把 shim 宣称为真实浏览器 worker 或原生线程验收。

实际输出：

```json
{"rows":250,"inputBytes":45136,"xmlBytes":44874,"producedAtWorkerPostMessage":8193416,"outcome":"resolved:8193416","terminated":true,"elapsedMs":38}
{"rows":260,"inputBytes":45626,"xmlBytes":45364,"producedAtWorkerPostMessage":8521156,"outcome":"rejected:文档预览结果无效。","terminated":true,"elapsedMs":21}
```

由此独立验证：两组都远低于输入/解压限额；超过 8,388,608 字符的一组仍被真实 worker 模块完整生产并传给消息边界，客户端才拒绝。对照组正常返回，也证明测试没有一概绕过或破坏客户端拒绝逻辑。这里 `text.length` 是 UTF-16 code unit 计数，不能严格称为“8 MiB 内存/UTF-8 字节预算”；实际堆内存依赖引擎表示，未测峰值。ASCII 样本让字符数与 UTF-8 字节数一致，但不证明全部文档如此。

### 建议与未验

维持 P2：有明确的 Owner 交互前提，影响为客户端资源可用性，不是凭据泄漏或远程执行。建议在 worker 内、每次 push/join 前累加真实展开后的长度及标签/分隔符，跨行跨 sheet 共享预算；明确预算采用 code unit 还是字节，同时保留客户端二次验证。验收应包含上述阈值两侧、多 sheet 累计超限、公式缓存值、取消和超时。

未验真实浏览器 structured clone 的分配策略、worker 强制终止时机、浏览器/桌面宿主峰值内存、页面崩溃及三引擎兼容性；未执行既有完整 Office 测试套件。即使引擎内部共享字符串以减少某些复制，仍不改变生产方允许完整超限结果的事实。

## A-02：在线备份中的同步全量阶段阻塞网关事件循环

### 实际调用链及线程归属

1. `apps/gateway/src/gateway/personal-http.ts:83`、`:94` 先 Owner 校验并分发备份路由；`apps/gateway/src/backup-cloud/owner-http.ts:5`、`:9`、`:10`、`:11` 分别处理 start/resume/pause。不是未认证触发；未配置备份时不进入任务服务。
2. `apps/gateway/src/gateway.ts:495`、`:524` 在网关初始化直接调用 `composeServices` 并持有返回的备份服务。`apps/gateway/src/gateway/composition.ts:225`、`:230` 直接 `new PersonalCloudBackup`，无 worker/子进程包装；`:231` 的 snapshot 回调直接 await `createBackup`。
3. `apps/gateway/src/gateway.ts:390`、`:400` 传输回调直接进入同一 `this.protocol.handleHttp`；`:405`、`:408` 保存 HTTP transport/server，`:410` WebSocket connection 回调也进入同一 protocol。`apps/gateway/src/gateway/protocol-adapter.ts:393` 将同一服务对象传给 personal handler。备份没有独立消息代理/线程边界。
4. `apps/gateway/src/backup-cloud/service.ts:52` 通过 `Promise.resolve().then(()=>this.execute(...))` 启动任务；Promise 微任务仅延后执行，不创建独立线程。`:57` 在 account 的 await 之后仍回到同一 JS 事件循环。
5. 上传前 `service.ts:62`，下载结束后 `:66` 直接调用 `hashRegularFileNoFollow`；后者 `apps/gateway/src/private-fs.ts:1022`–`:1039` 完整执行 open/stat/read/hash/stat/close，其中 `:1030`–`:1034` 每次 `readSync` 64 KiB，直到 EOF，没有 await、yield、signal 或 guard 回调。
6. `apps/gateway/src/backup-cloud/envelope.ts:17`、`:24` 在 seal 的第一个 await 之前同步 `verifyBackup`；`:43` 在解封后再次同步校验。`apps/gateway/src/backup.ts:260`–`:289` 同步逐文件 hash、SQLite integrity_check、附件遍历与 JSONL 校验（`:102`–`:116` 全量读取及解析）。恢复路径 `service.ts:66` 还直接 `prepareRestore`，其 `backup.ts:527` 先 verify，再同步复制/检查 SQLite 及附件，`:549`、`:564`、`:569` 没有线程切换。

这些证据足以确认相关同步阶段与请求处理共享事件循环。即使外层宿主另起整个网关进程，也不会把该进程内的备份与 HTTP/WS 分离；影响应表述为“该网关进程内的调度被阻塞”，不是整台电脑/桌面 UI 必然冻结。

### 保护措施和平台反证

- `service.ts:29`、`:52` 提供 single-flight 与 15 分钟 deadline；限制同时运行数量，但 timeout 和 pause 请求都需要事件循环有机会执行，不能抢占同步 hash。
- `envelope.ts:15` 使用异步 scrypt；`:28`、`:38`、`:42` 的加解密/解封每块有 `await yieldIO()`。因此不能说“整个在线备份都无 yield”；问题是这些有让步阶段前后的同步全量校验，恢复准备也有同步全量阶段。
- `backup-cloud/config.ts:15` 允许 maxBytes 配置到 1 GiB；这只证明存在较大输入配置，不证明每个节点都实际配置为 1 GiB。64 KiB 缓冲限制 hash 临时缓冲占用，不限制一次事件循环占用时长。
- `private-fs.ts:3`–`:13` 的 `readSync` 来自 Node fs；Windows `windows-private-fs.ts:67`–`:80` 的 native open/stat/close 仍是同步接口，非 Windows 分支也回到同步 fs。`composition.ts:225`–`:234` 的备份实例化没有按平台转入其他进程。Windows 适配并没有消除此共享 TypeScript 路径的问题。
- 完整性、文件身份和恢复隔离检查必须保留。本文不以删除校验、简化为 size 比较为建议，也不将离线 CLI 的同步 API 本身列为缺陷。

### 独立纯内存调度实验

从当前 `private-fs.ts` 精确截取 `hashRegularFileNoFollow` 函数，TypeScript transpile 后置于隔离 VM context，函数体不作行为更改。仅替换 fs/身份检查依赖为内存 adapter：固定普通文件身份，大小 4 MiB，64 KiB 零字节分块，共 64 次有数据读取和一次 EOF；每个非 EOF read 用 `Atomics.wait(...,1)` 模拟同步 I/O 延迟，不访问任何文件。SHA-256 使用实际 `node:crypto`。

调用前排一个零毫秒 timer，返回后记录 timer 状态，再主动 await timer。实际输出：

```json
{"fixture":"exact-source-function-with-memory-fs-stubs","bytes":4194304,"readCalls":65,"timerRanAtReturn":false,"elapsedMs":758}
{"timerRanAfterYield":true}
```

实验独立确认精确函数在完整读取之前不给事件循环调度 timer。758 ms 是本机人工延迟 adapter 的观测值，**不是**真实磁盘、真实网关或 4 MiB 文件通常耗时；Windows 定时粒度与机器调度可放大 Atomics.wait 时间。线程归属来自上述在线调用链源码，不能用这个函数级模拟冒充端到端网关实测。

### 建议与未验

维持 P2，属于正常授权大备份操作可触发的节点响应性问题，不提升为匿名 DoS。先为在线包 hash 提供异步分块版本并按块检查取消/边界，保留句柄身份和前后元数据检查；同步 verify/prepareRestore 需要受控 worker/维护进程或等价可让步在线实现。同步 CLI API 可以继续存在。

最终修复/验收应归共享网关后端；Windows 当前只能说明本机模拟和源码证据，Linux 网关目标需实测，macOS/Windows 若运行该网关也需对应回归。不因本机主要承担 Windows 适配就将问题误归 Web 页面，或宣称其他平台已经实测。

未验实际磁盘延迟、HTTP/WS heartbeat 和取消延迟、完整隔离备份/恢复服务、真实大小数据库与附件、Windows native adapter/NTFS 端到端、WSL/Linux/macOS 运行及云传输；没有调用真实数据库。尚不能给实际超时概率、断线率或固定停顿阈值。

## 覆盖边界与收口

深读 Office 生产/worker/client 全文与附件预览入口；备份 service/envelope/config/owner handler 全文及 gateway composition、protocol、HTTP 分发、backup verify/prepareRestore/hash 的相关完整方法。Windows private-fs 读取同步包装分支，未审计 native 实现。其他 Owner 功能和初审排除候选不在本次二项复核范围。

上述两项裁决都是 confirmed；同时收窄影响表述：A-01 是生产阶段预算失守，客户端最终拒绝有效；A-02 是具体同步阶段占用网关事件循环，异步/每块让步阶段确实存在。运行证据只覆盖明确说明的纯内存实验，不能据此声称全系统安全或全部平台验收通过。
