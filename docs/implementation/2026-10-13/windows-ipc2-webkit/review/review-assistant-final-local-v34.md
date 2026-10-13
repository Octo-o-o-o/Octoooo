# Assistant 最终本机候选独立终审 v34

限定结论：所提供终态证据支持 Assistant 最终本机可执行范围 PASS，未发现本范围 P1/P2。Windows 原 release 命令仍为 FAIL，其 POSIX openat 前置在本机 Windows 为 BLOCKED，不能转写 PASS。托管 CI、推送、main 合并、公开发布和真人验收在报告封存时均为 NOT_RUN。本结论不替代另一个 reviewer 的 Anyvia 产品终审。

固定代码为 Assistant `454430f083485f8ff274ac7e0bde3a63a9bd86ea`、配对 Anyvia `2e7c78146d3314278d1b260f10c1f29f3f89f8e0`。作者的候选创建快照中 full CI、installed acceptance 为 NOT_RUN，属于当时记录；本次判断使用其后同候选的实际终态，不修改早期快照。

## 输入与审查方法

唯一主输入为 `evidence/final-local-v34-review-inputs/manifest.json`：163 份物理副本、21 份显式 Git blob 副本及 manifest，共 185 个物理输入。逐份校验字节数与 SHA256，21 个 blob 使用明确的 `git show <40位SHA>:<path>` 与副本比对。没有读取 live 源码、HEAD/status、当前运行目录或数据库，没有启动产品测试、服务、管理员命令、安装器或终止进程。

另获授权的小附录为 `evidence/final-post-report-v34-review-addendum/manifest.json`，7 份副本及 manifest，共 8 个输入；前后哈希另存 addendum-freeze。获授权的两个 emoji 工具从同一 Assistant 固定提交提取，保存到本评审 tools 目录，不改变原输入或产品。其 SHA256 分别为 shell `c79d1d0b0a6a39316393ead9d36a2d10fd8a737caf7d3dc2ff2b8703ab2472f3`、Node checker `dc6843517c0423657d4c8d0deeb59584293f15631b300c576faca38a5bbd40cb`。

freeze、check、journal 和 closeout 记录全部输入及查询。日志正文只读用于诊断，评审报告不复制原始日志正文或凭据；原日志留在任务目录。报告/索引中的制品路径是固定执行记录的标签，本次没有访问 live exe、tgz、缓存、证书或安装目录重新计算摘要。因此制品身份结论是对固定来源链和真实执行记录的独立复核，不是另一次产品执行。

## 最终源码门禁

| 最终原命令 | PASS | 原 SKIP | 真实 exit / 秒 |
|---|---:|---:|---|
| Windows `pnpm ci:node` | 4098 | 46 | 0 / 331.452 |
| Linux 原生 WSL `pnpm ci:node` | 4086 | 58 | 0 / 115.489 |
| Windows `pnpm test:tools` | 命令通过 | 未折算 | 0 / 7.093 |
| Linux `pnpm test:tools` | 命令通过 | 未折算 | 0 / 2.128 |
| Linux 完整 `pnpm test:release` | 原完整链通过 | 未折算 | 0 / 23.694 |
| Windows 原 `pnpm test:release` | FAIL | 不能改成 SKIP | 1 / 0.736 |

Windows 五包末尾汇总为 contracts162、platform149、CLI77/1S、Console658、daemon3052/45S，合计4098P/46S。Linux 为 contracts162、platform121/28S、CLI76/2S、Console658、daemon3069/28S，合计4086P/58S。程序只取各包最后的顶层 Tests 汇总，避免把嵌套 Vitest 的预期失败误加到主计数。

两平台原 `cleanup-timeout.fixture.ts` 内层确有真实 10000ms hook 超时、非零退出和永久 pending 证据，外层 `cleanup-state.test.ts` 的11项全部通过；内层失败是外层负测所要求的证据。两平台最终主汇总没有 FAIL，没有新的 Unhandled Errors 汇总或主清理错误。测试标题里的“不得 unhandledRejection”不是实际未处理错误。

最终 Windows 原 tier1-executor158项全部执行通过；Linux 同文件158项中156P/2原平台S。两平台 memory-foundation29项、HF terminal9项、HF round6项均通过。Linux 是独立 clone、Linux ELF IPC2 Node 和自身依赖，不将 Windows exe 算作 Linux 工具。

管理员 audit `b5369d9072c7479fbdbbb0f8c6435b10` 的 outer ExitCode0 仅表示 runner 收口，五个内项实际依次为 CI P、tools P、Windows release F、emoji P、privacy P，与各项固定 metadata 相符。Windows release 原 physical-evidence 自测通过后，provenance 调用在 `release-file-transaction.mjs:159` 被 `openatSupported()` 保护拒绝；该 run 的后续 `&&` 项 NOT_RUN。Linux 完整 release 执行经过 provenance、脱敏、配对85项、mobile128项、安装脚本及 notices，不能用于宣称 Windows 原命令通过。

最终 Windows emoji 原门 PASS，privacy 原门 PASS、0命中。Python159项、Console66项和 Source respond业务10项等按实际旧 SHA 明确沿用；本轮最终全 CI 内 Owner 浏览器另有新生成证据。对 v30 到 v34 的完整显式 Git diff 核对，只有9个 `packages/daemon/test/` 路径变化；生产、Console、Python、分发、运行时与工作流输入不变，支持这类限定沿用，不冒称新重跑。

## 当前分发、实际安装与 IPC

原 `pnpm --filter @saydo/cli verify:distribution` 实际 PASS，102.138秒。固定日志记录原 startup、恢复、并发、不同 HOME、默认占用端口和审批/续办流程；原 pid/birth 身份检查继续执行。最终为 tracked9、pinned9、closed9，证明方式是实际 signaled process handles。固定代码在实际 OpenProcess 后同句柄核验 birth，保留查询/等待句柄至原身份、无孤儿和 registry 清理后，要求真实等待结果 signaled，再真实 CloseHandle；未知查询/等待/关闭错误汇总并保留 scratch。句柄只使用查询/同步权限，没有新增任意 PID 终止权。

当前 npm pack 实际 PASS，2.108秒。固定 tgz 为37,777,936字节、SHA256 `2ce421681b3820664486f56a32d193b4d65c493862947c66bd61d8d9103bd06d`。随后 PS7 委托系统 PS5 对这个摘要绑定的私有副本实际安装，16.936秒、exit0，新目录 ac34、没有修改用户 PATH。来源与安装器固定代码仍拒绝既有目标、重解析归档/祖先、归档篡改和不可信缓存；只从已校验实际安装包提取项目运行时并生成固定 launcher。此处不是原公开安装网站已经发布新候选，也不是真人 SmartScreen 点击。

安装后实际 node 身份为 `v22.23.2-anyvia-ipc2`、ABI127、win32，execPath 位于新候选包 `dist/runtime/windows-x64/node.exe`，87,026,688字节，SHA256 `fbed59a9307c2a37f2c2336d3673c7a36c9fbfa961a2a38d5686d59a28e58bb1`，NotSigned。原官方构建工具的供应商验证和自建 unsigned project runtime 的来源链分别保留，不冒称自编 exe 获得官方签名。

安装后实际复测如下。每组结果绑定自己的父/子夹具摘要与实际 Node；执行 metadata、固定 JSON 和日志相互对应。

| 安装后组 | 实际结果 | 限定 |
|---|---|---|
| 未 ACK Socket EOF | 4P | 原夹具，真实 peer EOF/close |
| 基础 IPC matrix | 24P | 原夹具，原五秒截止 |
| expanded v5 | 24P | 原夹具，真实句柄与接收记录 |
| receiver boundary v3 | 16P | 原夹具，真实 native 半帧 EOF / 无与迟到 listener |
| queue ownership atomic-marker | 16P | 独立评审原子发布夹具，原安全断言/期限 |

结论称 qualified84：原68项加16项原子标记修正。不是“原84全部通过”。16例均有4次真实 send call 和4次 return，合计64+64条观测；16次首个 native callback 为 null，随后队列 callback 按原 ERR/FIFO 恰一次完成。每例 close/disconnect各一次、真实 exit1、许可入口 marker不存在，未发送 Socket 的双向 nonce 往返继续成立；keepOpen=false 首个已转交 Socket 的真实 peer end/close 成立，keepOpen=true 的调用方 Socket 保持可用。close 均在原五秒范围内，没有 forcedProcessExitCleanup、伪造 close、ACK 或 EOF。

receiver 半帧组为真实 WriteWrap/native Socket 传输，部分场景主动终止自己捕获的 sender 以触发 EOF；receiver 在资源收口前仍活着。它验证给定边界，不是任意原生失败注入或所有进程都自然退出的证明。

v30 两轮原15P/1F永久保留。新观察失败证实过未完成控制标记导致尚未 send，但旧原失败的具体初读仍未知。原子修正仅完整 write/fsync/close 后同目录 rename 发布，350ms非ACK等待和5000ms期限保留；当前16P不能抹掉旧F或补造旧现场根因。

## 最终测试修正与安全断言

当前三个测试文件与此前 sealed 提案最终字节完全一致：

| 文件 | 当前 SHA256 |
|---|---|
| voice-hf-round-production.test.ts | `7ccb400f73072a44e26d53481d3030eeefeb4c78c4b9247a15b4de3528fd49a7` |
| voice-hf-terminal-lifecycle.test.ts | `add607b0e695cbe8afe9fa77437b3e1927df91729925ec1fc8450d329f59daaf` |
| memory-foundation.test.ts | `a504d49e3f75ce1d0d88d429c0a1fa8d24220cbc53c21ffd4e66f1b23d8af4e3` |

round 原6 it、24项 invariant 行、全部 send 内容顺序和1200ms保持。mode、VAD start/end、同 session/truncatedSentenceId 的 barge 均等真实 Hub 转发 echo，再进行原后续动作，建立 daemon 已消费的被测前置；旧final仍要拒绝恢复新一轮控制。terminal152项原 invariant 行、原3000ms等待和全局15秒保持，身份化 HF 的真实 start echo 先于同轮 barge echo，再发原 end，没有直接注入 Hub 状态或合成事件。

memory 原198条断言保留并追加6条实体 guard；只有 Linux 使用真实 raw254字节普通文件，经实际 Dirent 解码得到256UTF8字节名，实际 FoundationBuilder 拒绝且无 staging/current。Windows/macOS及其他平台保留原有效UTF8物理名写法。Linux 无法创建有效UTF8原生256字节名这一 NAME_MAX 限制没有被改写成通过。4097项和131073字节后续负例继续执行。

显式2c42到4544的完整 diff 只有9个 test 路径，复制的 unified diff 与实际固定 Git diff 字节一致。三文件没有移除原 expect、it、setTimeout/timeout 行；提案引入实际接收 fence 而不是增加 sleep、修改产品、跳过负例或延长截止。其他 POSIX 夹具差异保留真实 spawn 返回 ChildProcess、出生身份、nonce/exe/HOME/父链观测及实际组探针；health PID只核对已捕获成员，不能建立终止权限。BYOA 原 Windows 条件内的两项 synthetic Job断言变为全宿主断言，覆盖加强，未删除断言。

旧 Windows v31全量4097P/1F/46S、Linux v31全量4084P/2F/58S、Linux v33全量4085P/1F/58S及观察副本5P/1F的原日志都保持 FAIL。观察副本显示 gen1 settled/provider2 前未观察到 s2 onBarge，仅是独立复现；旧 full 精确顺序仍 unknown，跨 case peer尾消息限制保留。最终4544的两平台全量新 P 单列，不能说旧失败被覆盖成 P。

## 报告、复现、制品与小附录

固定 REPORT、REPRODUCTION、COMMANDS 和 artifacts 的候选、状态、摘要口径一致。COMMANDS57项及报告57行日志表逐一匹配各自物理 metadata/log 的状态、exit、秒数、字节与 SHA256，所有记录的执行前后源码/声明文件输入相等；precommit、历史沿用、失败观察和最终复测各按自己的 SHA 记录。

CLI `build-metadata.sourceRevision` 为64位 canonical build-input SHA256 `c94049a0857da32d2369e01146f88ca9c9e98d635c2beb4836a098fe3861230c`，由 build.mjs 对声明文件摘要计算，不能称40位 Git commit。附录的原892输入重算记录仍为该值、tgz仍为上述2ce421摘要；docs不在原构建输入。该附录是只读重算记录，本次没有重新运行构建或访问 live 892文件/tgz。

SourceOwner Windows、Linux各两份生成输出的副本摘要与对应 manifest 相符，记录在生成后先复制证据再精确 restore 两个 tracked路径；不得把输出图片替换视为产品源码修正。最终报告共同边界中的 Anyvia、跨仓和 Blob数值在提供的固定记录中相符，Anyvia深度产品判断由另 reviewer 承担。

小附录的44份便携 docs 原隐私谓词结果为 P、0命中，没有规则例外；本次拿到的是每文档摘要和检查结果记录，不是44份文档全文，因此不另宣称已逐字审查所有便携副本。额外 Assistant隐私工具指向整个 Anyvia 的真实 raw FAIL为192条命中/163文件、exit1，日志19,197字节、SHA256 `edb99604fdf3a045f5eb0044169958f99e770a8bc0fb96e6d84a2a015034db5f`；它不在 Anyvia声明门禁中，不能把该外来诊断写成 P，也不授权擅改既有私网负例或用户路径文档。

PS5 签名查询的模块环境失败保留，其失败时状态是 UNKNOWN；后续实际 PS7只读查询记录 NotSigned。未改变策略或信任。精确 ownedTLS清理记录只删除本任务 cert.pem/key.pem 两文件，公开证书摘要保留、私钥字节及摘要未导出；初次mtime前置拒绝并未删除，后续正确两个mtime核验后执行。这里只核固定记录，不重新操作 TLS文件。

## 主要日志绑定

全部57项在本评审 journal 与原 COMMANDS 中；以下列出本次核心终态及保留失败。

| 原日志 | 字节 | SHA256 |
|---|---:|---|
| assistant-full-ci-node-cleanup-v34-admin.log | 305075 | `c8338b1592bd622cfee98a7446d06f5b4dc0d89eb40198cec465fa28920ac54b` |
| assistant-linux-full-ci-node-native-ipc2-v34.log | 119033 | `54440bc33c43bd9faf013d74529ce505a282f72c9d6b1ccd74b845f78974d3a5` |
| assistant-full-tools-cleanup-v34-admin.log | 4855 | `65cea4f302ed9fe3aed96d17c41f98cdfdfabd64dc739b24662ac9ebc37ada1d` |
| assistant-linux-tools-native-ipc2-v34.log | 4823 | `08e9c488dea3b774c4419c0daa60374e448d345a4650bc4c3ef1ccfd93738ed1` |
| assistant-full-release-cleanup-v34-windows.log | 1158 | `df3f0e71a32536482c948b7b148a68555982116e732cc900c0c58048a4942505` |
| assistant-linux-full-release-native-ipc2-v34.log | 11936 | `77a3cfde9929ae0366f15cd0bc623a36d3bf6608aac1925255a2e8c946ddf9f3` |
| assistant-original-cli-distribution-delivery-v34.log | 4132 | `df36144d567263e80804415d1b1c256e90fe7321fe222d4719aff6395481b4f4` |
| assistant-isolated-real-candidate-install-v34.log | 388 | `696bef73b3f09d0d61fda02f3c5cdf4912ee2789317129365509e740879856fd` |
| assistant-installed-ipc-unacked-queue-ownership-qualified-atomic-v34.log | 161 | `abe75a62843269822c75a543c697090f7d13cc371cb1017c0e37abfd6001340b` |
| assistant-linux-original-round-observation-v34.log | 10996 | `8c7851cb03cfa39f993c9e36ebe1e8f9230cda7e3f457dea553204e0946ba946` |
| assistant-installed-ipc-unacked-queue-ownership-v30.log | 144 | `5bc08dc8631c4c584af165006bf56a1c4845c2eb5e0c18412e3a16966b5a558f` |
| assistant-installed-ipc-queue-observation-only-v30.log | 143 | `49830f05692ef80967e5c53bef188dca783637063aec86b21cd802616f3b62fa` |

## 必须保持的后续边界

P1=[]，P2=[]，限于上述固定候选本机范围与报告真实性。没有新的源码修复要求。实际托管 CI仍必须按实际远端候选和 job 结果验收后才能据此推进合并；本机记录不能替代远端 required gate。固定 Assistant `ci.yml` 的 Linux node job仍使用 setup-node major22，没有选择本机自编 IPC2 ELF，故尤其不能把本机 Linux PASS当作该托管job已通过；此处没有执行远端job，不推断其结果。

真人一次未签名安装确认、干净Windows用户或机器、macOS原生、移动/手表实体、真人生物识别、目标Linux发行版桌面/安装/升级/卸载及长时间运行仍未验；真实付费模型、公开Release/npm/官网部署也未执行。没有授权扩大为供应商签名豁免、全局 trust/PATH更改或覆盖旧安装。本评审不执行 GitHub动作，后续应保留其独立固定证据。

封存前后主185输入、附录8输入、21显式源码blobs及2显式emoji工具blobs均零漂移。自身新产物实际运行固定原 emoji门，结果由日志与 closeout绑定；不以人工检查替代门禁。
