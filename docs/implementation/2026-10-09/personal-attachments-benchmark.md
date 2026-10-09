# 10GiB 附件真实测试准备

状态：**大负载尚未执行**。仅脚本 TypeScript/ESLint 检查、`--plan` 元数据输出和 3,145,735 字节内存生成器自检已执行。不能据此标记 10GiB、W03 或完整备份恢复通过。

## 冻结依据与数据

- baseline/09 §J 第101行要求“10GiB附件独立存储”，并有100000记录、20范围、10000事件、8GiB参考节点、索引/缓存1GiB等联合约束。本脚本不降低附件数量或背景记录集，也不把宿主机器冒称8GiB参考节点。
- §H 第75行要求一致SQLite快照枚举精确版本/hash并持有GC pin；第77—81行区分限制日志、新鲜度和历史副本删除。这里只测试生产本地备份/隔离恢复，不能代替远端备份后端、限制日志独立复制或离线副本删除验收。
- §M 第131—139行要求AEAD/AAD、锁定停止后续披露及流式并发反例。下载前认证由生产服务承担，客户端逐字节计算独立摘要；已交付的块不承诺撤回。

脚本：`scripts/benchmark-personal-attachments.ts`。准备阶段只接受既有 `artifacts/complete-upgrade-search-benchmark/<目录名>`，验证 synthetic 标记、100000 当前记录和20个记录范围，使用 SQLite backup API 复制一致数据库到独立附件节点。不会修改搜索源fixture，不接受任意数据库路径，不读取用户 `.env`，只使用公开synthetic口令和loopback测试token。

固定10件，每件1GiB，共10,737,418,240字节原始内容，达到生产单件上限。内容由公开固定seed的AES-CTR确定性字节流生成，非零填充、非稀疏占位文件、非可压缩重复正文。原始数据不写明文临时文件。生产端按真实HTTP进入附件库，原件只以生产密文块独立落盘。

Oracle独立阶段重新生成每件完整字节流并计算SHA-256，块长1MiB；上传阶段块长64KiB，不用服务器摘要生成预期值。下载阶段对真实HTTP返回逐块计算摘要和总字节，分别与独立Oracle和1GiB长度比较。小生成器自检比较两种块长对3,145,735字节产生相同SHA：`27b24442106fb9e8ef2ba7f9719c2b1565016118ecccfefa60b0ac2798ccdd42`；这不是大数据结果。

## 执行阶段

统一使用已锁定Node22和tsx，并通过 `scripts/run-upgrade-check.py` 包装每阶段归档source/artifact哈希与日志。必须等主线允许且其他压测已结束再执行大阶段。

```powershell
$node = 'C:\Users\satan\AppData\Roaming\fnm\node-versions\v22.23.2\installation\node.exe'
# 以下仅为命令模板；SOURCE为已验证搜索fixture目录名，RUN为prepare输出的新目录名。
python scripts/run-upgrade-check.py attachment-prepare $node node_modules/tsx/dist/cli.mjs scripts/benchmark-personal-attachments.ts --prepare SOURCE
python scripts/run-upgrade-check.py attachment-oracle $node node_modules/tsx/dist/cli.mjs scripts/benchmark-personal-attachments.ts --oracle RUN
python scripts/run-upgrade-check.py attachment-upload $node node_modules/tsx/dist/cli.mjs scripts/benchmark-personal-attachments.ts --upload RUN
python scripts/run-upgrade-check.py attachment-verify $node node_modules/tsx/dist/cli.mjs scripts/benchmark-personal-attachments.ts --verify RUN
python scripts/run-upgrade-check.py attachment-faults $node node_modules/tsx/dist/cli.mjs scripts/benchmark-personal-attachments.ts --faults RUN
python scripts/run-upgrade-check.py attachment-backup $node node_modules/tsx/dist/cli.mjs scripts/benchmark-personal-attachments.ts --backup RUN
python scripts/run-upgrade-check.py attachment-restore $node node_modules/tsx/dist/cli.mjs scripts/benchmark-personal-attachments.ts --restore RUN
```

prepare要求至少60GiB可用磁盘，为当前JSON/base64密文膨胀、数据库、备份、恢复副本和余量预留；upload/backup/restore各有额外空间检查。空间不足直接拒绝，不自动删旧工件、不缩水。密文实际逻辑字节、文件数、可取得时的allocated blocks会留证；Windows无法取得allocated blocks时写null，不伪造实占。

upload有两个并行真实HTTP请求，每64MiB输出“已生成、尚未确认”的进度，最终只有收到ready及摘要匹配才记录该件完成。同uploadId的已有ready件可对账恢复，但报告`resumedReady`，不能把跳过上传的时间算成新上传性能。

faults创建额外小型测试意图，用SQLite只读观察确认两件真实上传已开始，第三请求必须429；随后锁定/取消，验证请求未完成为ready且客户端生产迭代器退出。另在1GiB真实下载中收到首块后锁定，必须中断且收到总量小于1GiB，记录已交付字节。客户端abort不能单独证明服务socket关闭；Node/Fastify stalled请求收到409完整响应后close由独立HTTP回归覆盖，两类证据都需保留。

backup和restore独立阶段执行生产createBackup/verifyBackup/prepareRestore。restore校验实际复制SQLite与附件清单、清旧pin并隔离权限，随后以Owner手动解锁从恢复节点HTTP重新下载全部10GiB比较Oracle。恢复目录必须是新目录，不自动覆盖失败残留。

## 证据与限制

每阶段写独立JSON，包含elapsed、每件结果/故障结果、100ms采样峰值RSS/V8/external、process.resourceUsage原值、文件字节及状态。保留原始失败与部分进度，异常仍报告failed；只有完成阶段写passed_stage_only。生产附件缓存预留与进程RSS不同，不把观测峰值当硬内存上界。

本脚本保留100k背景库，但并未同时运行10个查询读者/3个活动连接；`jointSearchLoadValidated:false`。真实8GiB参考设备、provider连接、移动浏览器/后台、远端备份、强删除历史副本仍须其他证据。附件原件解析和模型读取不由本基准偷偷引入。最终完整验收不能仅凭这个脚本完成。
