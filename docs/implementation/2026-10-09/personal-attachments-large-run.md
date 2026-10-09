# W03 10 GiB 真实附件独立执行台账

状态：**新fixture的prepare/oracle/upload/verify/backup/restore全部通过各自阶段；faults-v2真实失败保留，生产修复后同10GiB夹具faults-v3已稳定通过。全部负载进程已退出，证据已持久归档。** 这是28.8GiB Windows主机独立附件负载，不是8GiB参考机、联合搜索负载或完整W03验收。

## 审阅范围与执行隔离

执行脚本由 provider 维护：`scripts/benchmark-personal-attachments.ts`，本执行者不修改它。2026-10-09 21:38 核对 SHA256 为 `52d09f6f6db245a164fa32084989a641efa44288e0096d259e3940048e8ba140`；正式运行前重新核对最终版本。

源只限公开 synthetic 搜索 fixture：`artifacts/complete-upgrade-search-benchmark/2026-10-09T12-42-44-314Z`。prepare 先确认 manifest 100000 记录/20 空间，再用 readonly SQLite 连接验证实际数量和零附件，调用 SQLite backup 写入全新私有目标目录。不会把附件写回源；不读取用户 `.env`，目标新建空白 `.env` 仅供备份路径合同。正式 prepare 前后将记录源 DB/WAL/事件日志指纹，确认无业务数据变更。

目标固定在 `artifacts/complete-upgrade-attachment-benchmark/<新时间戳>/`，所有阶段只能接收安全目录名，拒绝路径和符号链接。恢复目标固定为该新 fixture 的 `restored-node`，生产 restore 拒绝覆盖已有目录。失败原目录、阶段 JSON 和 runner 日志均保留，不清理或覆盖来制造成功。

## 容量与数据口径

`--plan` 已运行：`test-results/complete-upgrade/20261009T133815671370Z-attachments-large-plan`，exit0，source/artifact 均未变化。计划明确 `state:not_run`。

- 10 个附件，各 1073741824B，总明文目标 **10737418240B（10 GiB）**；生产上传并发 2。
- 上传生成器每块 65536B，独立 oracle 每块 1048576B，公开固定 AES-CTR seed 生成相同不可压缩字节流，均不创建明文临时文件。不同块大小的同算法 oracle 是独立重生成并 SHA256 校验，不声称两个算法实现。
- prepare 预检阈值 64424509440B（60 GiB）；21:38 可用 650271461376B。大写入前脚本仍会重查，upload/backup/restore 阶段另有容量阈值。
- 密文采用真实生产 JSON/base64 AEAD 帧，磁盘扩张实际测量，不能只把理论 4/3 比例当证据。Windows `stat.blocks` 可能不可用；若为 null，补只读 NTFS 分配大小查询，未查到时明确 unknown，不把 logicalBytes 写成物理分配。
- 主机物理内存 30923472896B，Node22.23.2；不是 8 GiB 参考节点。本脚本单独附件负载，不等于与 10 搜索读者/3 连接同时运行的联合验收，也不代表真实 provider/外部备份站点验证。

## 逐阶段核对

| 阶段 | 已审阅实际行为 | 当前状态 |
|---|---|---|
| prepare | readonly 检查并复制完整搜索库、事件日志到新私有目录；附件表必须为空 | passed_stage_only |
| oracle | 分别重生成 10×1 GiB，逐文件字节数和 SHA256；不落明文 | passed_stage_only |
| upload | 真实 loopback Owner prepare + octet-stream PUT，两并发；每个 ready 长度与 oracle SHA 一致才记成功；重试 ready 会显式标 resumed | passed_stage_only |
| verify | 每个附件真实 GET 解密流，逐字节 SHA/长度、octet-stream/no-store 检查 | passed_stage_only |
| faults | 两个真实上传占槽，第三个必须429；锁库取消并检查生成器结束；真实下载锁中断且少于1 GiB | failed_before_lock_assertions |
| backup | 生产 createBackup + verifyBackup，真实快照/附件文件与 pin 生命周期；独立新 backup 目录 | passed_stage_only |
| restore | 生产 prepareRestore 到不存在目录，解锁仍 quarantine，再完整下载并验证全部10 GiB | passed_stage_only |

faults 的上传部分主动 client abort，因此脚本明确**不把它当服务端关闭 stalled socket 的证明**；服务端 stalled/backpressure/socket 行为另由主线实际 Node/Fastify 回归证据覆盖。两个证据不能互相冒替。

每个非 prepare 阶段在 finally 写独立带时间戳结果，包含成功/失败、阶段耗时、100ms RSS/heap/external 峰值、`process.resourceUsage`、实际目录大小和逐项结果；runner 另保存命令、exit、日志 hash、源码/产物前后指纹。prepare/plan 由 runner 与 manifest 独立归档。失败不得仅看最后一行或忽略退出码。

只读发现生产 `prepareRestore` 仍会为数据库最终 SHA 读取整份约918MB DB Buffer；附件流本身有界并不代表整个备份/恢复进程恒定小内存。阶段 maxRSS 将据实记录，不删去此峰值。

## 已准备的命令

显式 Node22 和现有 tsx，不安装或重编译根依赖。主线通知后才执行以下各阶段，一次一个，检查当前阶段结果后再继续。

```powershell
$node22 = 'C:\Users\satan\AppData\Roaming\fnm\node-versions\v22.23.2\installation\node.exe'
$env:PATH = 'C:\Users\satan\AppData\Roaming\fnm\node-versions\v22.23.2\installation;C:\Users\satan\AppData\Local\Programs\Git\usr\bin;' + $env:PATH
python scripts/run-upgrade-check.py attachments-large-prepare $node22 node_modules/tsx/dist/cli.mjs scripts/benchmark-personal-attachments.ts --prepare 2026-10-09T12-42-44-314Z
# 从上述成功输出记录实际新目录名；不得把源目录名用于写入阶段。
# 对 oracle / upload / verify / faults / backup / restore 逐个执行：
# python scripts/run-upgrade-check.py attachments-large-<phase> $node22 node_modules/tsx/dist/cli.mjs scripts/benchmark-personal-attachments.ts --<phase> <实际新附件fixture目录名>
```

阶段 raw 和 SHA 索引将在本目录 `evidence/` 中持久压缩归档；不把10 GiB payload、完整DB、blank/真实 env 或任何密钥打入代码归档。

## POSIX 删除边界只读评估（执行前记录）

读取`private-fs.ts`可见`captureOwnedPathFailClosed`核对type/dev/ino后仍返回retained，`cleanupOwnedFailClosed`明确保留原路径、不调用pathname rename/unlink/rmdir/rm。这是既有安全设计，不应为附件清理覆盖成先检查后删除。正在开发的`windows-private-fs.ts#removePrivateSync`对非Windows明确ENOTSUP，尚不能据此称POSIX已有精确对象删除能力。

[Node22官方fs.unlinkSync文档](https://nodejs.org/docs/latest-v22.x/api/fs.html#fsunlinksyncpath)暴露的是path参数，不是已打开目标句柄。[Linux man-pages unlinkat](https://man7.org/linux/man-pages/man2/unlink.2.html)采用dirfd+path，描述的flag只有AT_REMOVEDIR。由接口可推断：锚定父目录并不提供“仅当叶项仍匹配expected inode才删除”的原子条件；额外lstat/fstat后再unlink仍有间隙。这是当前Linux接口与本仓库实现边界的判断，不是声称所有POSIX系统都永远不存在平台专用primitive。OpenGroup页面两版本均403，未用其未取得内容作证据。

建议非Windows当前明确返回/记录`retained_by_platform`：逻辑删除与物理留存分开，保留需要重试/盘点的附件文件账本，不能文件还在却删除GC台账或返回removed。是否采用具体API类型与恢复策略由主线/provider完成，本执行者未修改生产接口，也没有进行Linux/Mac真机删文件实验。不能用盲recheck、pathname改名后删除或未经证明的dirfd替代冒充跨平台安全闭环。

## 首次执行历史：prepare与oracle完成时

安全删除独立回归及完整personal回归后，主线授权运行。脚本SHA仍为已审阅的52d09f6f…；prepare成功创建`artifacts/complete-upgrade-attachment-benchmark/2026-10-09T13-43-44-631Z`。runner `20261009T134341603115Z-attachments-large-prepare` exit0，sourceChanged=false，artifactChanged=true（并行Web构建，未隐去）。

源主DB918429696B SHA256=`b2fb37ed09af2de525f28607187e7fbbc774a76a71ef6ddd7170a69826e7cd47`，活动日志22515078B SHA256=`d0f96de5d1d1db8ca9f8b40551eda86a5de8b86937a74d35b9bb8da6ccd08a17`，prepare前后完全相同。readonly SQLite仍新建了0B WAL和SHM读锁侧车，因此严格目录指纹断言false（保留原JSON，不改成true）；没有业务数据写回。该断言后PowerShell继续执行了只针对新目标的oracle，现已明确记录；主线确认保留侧车，不清理掩盖。

Oracle阶段`20261009T134409005494Z-attachments-large-oracle` exit0，10个1GiB全部独立重生成并记录SHA256，10.810秒，RSS采样峰135888896B。sourceChanged=true来自运行期间wrapper证据scope补强；artifactChanged=false仅旧scope，不能冒称当时覆盖native helper。

原wrapper遗漏实际开发fallback native二进制，主线已补显式路径。prepare后补充hash见native-addon-supplement.json：private-fs.node=`13a550167893c0edd1718045faf1ef73a213f7ec9b9ecac117730ab202427436`，decoder=`74e30f6bc5fcbe8b53e3119612353a38483830cf644583260fe4df33df5617dc`。这是事后补充指纹，不追溯伪造prepare前后绑定；后续阶段使用新wrapper scope。upload等待主线短时独立native安全回归完成通知，不与回归压力并行。

## upload首次失败：压测副本文件未完成private ACL设置

主线新native scope独立回归`134512025021Z`稳定通过后启动上传，runner `20261009T134617341077Z-attachments-large-upload` **exit1/sourceChanged=false/artifactChanged=false**。Gateway构造在`assertSafeWritableFile(fixture.sqlite)`抛“持久化文件权限过宽”，阶段实际耗时8.6ms，尚未上传任何附件。RSS采样为0是失败早于100ms采样，不解释成零内存；resourceUsage.maxRSS=88652KiB保留。

只读ACL核对目标fixture.sqlite及activity-events.jsonl均AreAccessRulesProtected=false，owner为BUILTIN\Administrators。prepare虽创建private目录，但SQLite backup/copyFileSync/writeFileSync创建的新文件尚未经production finalizeNewPrivateFile/private copy/write收口。已通知拥有脚本的provider窄修，不放宽Gateway/文件权限校验。失败目录和upload JSON保留，不自动删除或覆盖。准备修复或续跑方式由明确的synthetic目标限定。

主线明确后续采用**新prepare＋新oracle＋完整阶段**，不原地修旧失败fixture或覆盖归档。旧oracle hash可用于比较新stage独立重生成的一致性，但不能替代新oracle实际执行。

首轮失败持久归档：[attempt-1-acl-failure.zip](evidence/attachment-large/attempt-1-acl-failure.zip)，1393770B，SHA256=`dc45632c7598753a6b4d0056c21e9df5fe7faf1d03fac47c8e0e5cb2ea2df148`；[逐成员hash索引](evidence/attachment-large/attempt-1-index.json)。已ZIP CRC及全部解压成员SHA校验；只含阶段metadata/原始输出/runner指纹/脚本快照，未含DB、payload、任何env正文。

## 第二次新fixture历史：私有ACL正确，启动真实upload

复核修后脚本SHA256=`e9a855fb28723864c9f94b4fb0dcdacf27f6707dd38c04028540057c16907e88`：新DB先private exclusive创建再backup/finalize；event用private copy，blank env/state/report用private write。未改生产ACL规则或旧失败目录。

`20261009T134932086108Z-attachments-large-prepare-v2` exit0/source稳定/artifact稳定，新目标`2026-10-09T13-49-34-578Z`。实际四文件ACL均owner=WANGYIXIAO_WIN\satan且protected=true，证据prepare-acl-success.json。`20261009T134951103892Z-attachments-large-oracle-v2`亦双稳定exit0，重新实际生成10 GiB；10个SHA逐项与首轮相同。upload-v2现正运行，producer进度只是已生成未确认字节，不提前累加为已完成附件。

## upload-v2 已完成，阶段边界暂停

20261009T135019023592Z-attachments-large-upload-v2 exit0，source/artifact 均未变。10 个 ready 回执分别验证 1073741824B 与独立 oracle SHA，共 10737418240B；无 resumedReady。阶段 283724.341ms，100ms 采样 RSS 峰 2375462912B，resourceUsage.maxRSS=2327856KiB（2383724544B）。此峰含客户端生成与同进程真实服务端，不能解释成单独服务内存。按主线 checkpoint 请求暂停，verify 尚未启动。

独立只读 NTFS FILE_STANDARD_INFO 句柄查询（ntfs-allocation-20261009T135842Z.json）确认 10 blobs、10240 chunks：密文逻辑 14317598720B，实际 AllocationSize 合计 14344519680B；均非 sparse/compressed。不是仅逻辑长度或稀疏占位。辅助脚本首次 PowerShell false 缺少美元符号失败，修为布尔值后成功；未写入或改动任何附件。方法见 [Microsoft FILE_STANDARD_INFO](https://learn.microsoft.com/en-us/windows/win32/api/winbase/ns-winbase-file_standard_info)。

## verify通过，faults真实失败，继续独立backup/restore

verify wrapper 20261009T135848388105Z exit0，source/artifact均稳定；10次GET各1073741824B，逐项SHA匹配oracle；224154.0788ms，采样RSS234815488B，maxRSS229496KiB。

faults wrapper 20261009T140336232215Z exit1，source/artifact均稳定。第三个正在传输128KiB body的上传在预期429处（脚本line180）收到 fetch failed / ECONNRESET，samples为空，阶段18630.1522ms；锁库上传/下载后续断言未执行，不能记为通过。finally取消释放两个held client。原faults JSON和完整stderr保留；主线/provider独立定位，不用既有单测通过覆盖。本次backup/restore按授权继续，未先修生产或降低断言。

## backup-v2通过，restore已启动

20261009T140435709669Z-attachments-large-backup-v2 exit0，源码/产物双稳定。生产createBackup及再次verifyBackup通过，真实完整密文快照目录20261009T140438170Z-dc267659。阶段587305.1914ms，resourceUsage.maxRSS=1995364KiB（2043252736B）。100ms采样rss/heap/external均0：同步复制与校验阻塞定时器，不是零内存证明；先前Windows Get-Process只读观察同一峰值，最后落盘补观测时进程已退出，该补充JSON明确not_observed，不作测量。restore-v2继续原fixture/完整10GiB，不先修faults失败。

## 最终阶段结果与持久证据

restore wrapper 20261009T141514042805Z-attachments-large-restore-v2 exit0/sourceChanged=false/artifactChanged=false，baselineHead=218b56e93d6a3d8b47c4c873b1750ceadedf7642。阶段640826.015ms，采样RSS236285952B，maxRSS243588KiB（249434112B）。恢复仍quarantined，10次真实HTTP各验证1073741824B且SHA匹配独立oracle，共10737418240B。流式restore DB SHA已生效；不能将backup整DB serialize峰混为restore峰。

独立readonly数量复核：当前资料100000、历史版本104000、资料空间20；只证明数量保存，**不等于逐版plaintext往返**。源搜索fixture主DB/事件日志的最终hash与首次prepare之前一致，证据source-core-final.json；先前readonly产生SQLite侧车的事实保留。14:26:49Z进程核对无search/attachment benchmark Node进程。

| 阶段 | wrapper时间前缀 | exit | source/artifact变化 | 结果 |
|---|---|---:|---|---|
| prepare-v2 | 134932086108Z | 0 | false/false | 私有副本创建完成 |
| oracle-v2 | 134951103892Z | 0 | false/false | 独立重生成完整10GiB |
| upload-v2 | 135019023592Z | 0 | false/false | 10GiB ready、SHA全部一致 |
| verify-v2 | 135848388105Z | 0 | false/false | 10GiB完整GET校验 |
| faults-v2 | 140336232215Z | 1 | false/false | 第三上传ECONNRESET，锁/下载断言未到达 |
| backup-v2 | 140435709669Z | 0 | false/false | 真实复制+生产及独立verify |
| restore-v2 | 141514042805Z | 0 | false/false | quarantine+全部10GiB重验 |

upload与verify之间主线checkpoint只改根台账和UI测试尾空行；各阶段自身均稳定。所有完整runner指纹保留，不声称签名RC。faults失败不能被其余成功阶段或早前单测覆盖；主线已接手修复窗口，后续复验必须另存新证据。

持久归档：[attempt-2-full-stages.zip](evidence/attachment-large/attempt-2-full-stages.zip)，2304519B，SHA256=b937935748c4781e4458628b893416e6a216ea12964e4b46bda8f9f24a2efd58；[逐成员索引](evidence/attachment-large/attempt-2-index.json)。ZIP CRC与每个成员解压SHA均已验证。包含全部7阶段原始结果/log/完整源码与制品指纹、oracle、数量/空间分配/进程/源hash证据、执行脚本原始e9a855fb快照；不含数据库、payload chunks或env正文。10GiB实际数据及backup/restored-node保留在隔离artifacts以便后续真实复验。

## faults-v3：同夹具修复复验通过

主线/provider修复第三上传正在发送请求body时429响应被reset后，按原脚本与同一10GiB夹具单独重跑。`20261009T143317184073Z-attachments-large-faults-v3` exit0/sourceChanged=false/artifactChanged=false，阶段18284.0814ms；采样RSS230723584B，maxRSS225316KiB。真实第三路得到429；两个held上传最终transport_aborted，producerClosed均true；锁下载在已传3145728B时中断，低于完整1GiB。客户端abort仍不单独证明服务端stalled socket关闭，该边界由独立Node/Fastify回归覆盖。

原faults-v2的exit1与此前归档均不覆盖。新增归档[faults-v3-fixed.zip](evidence/attachment-large/faults-v3-fixed.zip)，327057B，SHA256=`c2d00f2b8235842542ab3361d079dd428ebff62951ba64619394fb8600c26d49`；[成员索引](evidence/attachment-large/faults-v3-index.json)，CRC及每个成员SHA已验证。wrapper自然退出后已通知主线开放源码集成，未再启动大负载。
