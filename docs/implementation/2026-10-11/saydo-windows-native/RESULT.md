# Windows 双产品原生 v2 验收

## 最终追加结果（新 v2 source_suggestion 合同）

新 v2 digest：`sha256:a70250f8658c7d31cca3ba9b3b6a4278d83ffca9c23e92d282c46d1d6b589f9c`。

- Source 固定899文件快照：business3 + respond6 = **9 PASS**，真实 Windows Node 22.23.2，runner exit0 6956ms。Source清单SHA256 `94baff851df73f4892ef1f1787004a1aa87715b3aba78d674630479f54c93f9c`。这是软件fixture、实际SQLite协议验收，不代表用户实际原生批准旅程。
- Anyvia source-2/phase4固定2010文件快照：cross3 + node/fastify HTTP2 + 真实Windows B1 native1 + v2 suggestion1 = **7 PASS**；Mac/Linux专用packaged-service明确 **1平台SKIP**。runner exit0 20416ms。清单SHA256 `9fff4b1bef4c4d408eb35fb7d3ef5cba7e635420c1c2b5de9f863498a14e04d3`，含protocol/generated、packages/*/dist以及主线程5个lint修正。
- Anyvia source-3/phase5追加最后7文件（两份webclient和设备成果迁移/擦除叶模块拆分）后固定2014文件快照：**HTTP2 + device-artifacts6 = 8 PASS**，runner exit0 15008ms。清单SHA256 `20bd01656e6b1c41d0f0b37959a831e40191da36798706d82518146008caeb2e`。本轮只重跑受影响的Windows接线/SQLite测试，没有把source-2全部7项虚称为source-3重跑。两份webclient被精确复制但此处未做Windows浏览器验收。

以上结果分别见 `final-source-source.*`、`final-source2-anyvia.*`、`final-source3-http-device.*`。每组保留真实子进程result、stdout、stderr；phase4/phase5完整文件SHA清单也随报告保存。

新增失败与恢复：`windows-final-v2.*`第一轮新合同原生B1与suggestion通过，但HTTP加载缺少其他workspace包dist，cross找不到openssl。恢复只补齐主线程已构建的包产物、任务子进程PATH加入现有Git的OpenSSL 3.5.7，无全局安装或配置变更；第二轮7项全部通过。使用的现有WindowsOpenSSL为 `C:/Users/satan/AppData/Local/Programs/Git/mingw64/bin/openssl.exe`，可执行文件SHA256 `822034da8a01558c17cbe53f42f33985a6eaf7c89e21273779f9c6560d8c4d78`。公共TLS cross fixture自行生成并在finally删除新临时证书。首轮失败保留，不用最终PASS覆盖旧失败事实。

最后一次cleanup检查：4个本次专用计划任务均不存在，匹配本次隔离目录/runner的Node进程为0；原生Source fixture精确删除本次新建test命名空间凭据，测试成功包含其close完成。专用TLS与generic路径状态见本文事故记录与 `windows-final-cleanup.log`。最后增量的任务/进程结果见 `final-source3-cleanup.log`。隔离源码树、依赖、源码快照、非秘密测试日志仍保留供复核，不删除用户原目录。

以下为更早旧合同验收与失败的完整记录（不代替上方最终新合同结果）。

2026-10-11，隔离目录 `C:/WorkSpace/Anyvia-acceptance-20261011` 与 `C:/WorkSpace/SayDo-acceptance-20261011`，实际 Node 22.23.2。

## 实际通过

`native-result.json`：exitCode 0、status passed、3355ms；`native-stdout.log`：1 test passed。测试：真实独立 Source Node 进程、Source Credential Manager 新建 test UUID 密钥、Anyvia DPAPI 私钥保护、原生命名管道 v2 握手/会话、真实 SQLite 双目标 disclosure、HTTPS localhost TLS 证书校验、B1请求与结果回传，原端 result applied，重复run拒绝且请求计数保持1。测试不使用真实模型账户；网络目标是新建 localhost 合成 TLS fixture。测试 finally 执行 Source supervisor stop、仅本次凭据精确摘要匹配删除、Anyvia dispose、内存DB关闭和TLS server关闭；exit0包含这些清理成功。

Anyvia Windows addon 使用本轮源码和只读复制 Node22 SDK 编译，build exit0，addon SHA256 `ee1c34092784ef34ce179c7294f3a1899aee4f986ad6b20e1e490e6a454c1977`。新建一次性 InteractiveToken 限权任务 `AnyviaAcceptance20261011Native1` 在现有 satan console 会话运行；任务finally已删除，随后查询本次runner进程无残留。未改变系统执行策略。

## 保留的失败与局限

1. v2-1：未构建原生addon导致 `saydo_key_protection_unavailable`。
2. v2-2：SSH登录会话 Source CredReadW 对全新随机 test 引用返回1312（无登录会话），未到写凭据；这是原生环境失败，之后使用现有交互会话恢复。附加HTTP测试因隔离打包未包含 contracts/source-delivery 包而加载失败，不能声称该Windows HTTP suite通过。
3. interactive-1 外层监视错误寻找 `.result.json`，runner实际写 `.json`，因此外层报告180秒timeout。没有重复启动；恢复读取原始 `.json` 与stdout证明同一次子进程真实exit0。外层失败摘要保留；不得当作全部runner流程通过。
4. 此证据仅B1核心原生链路；不证明Source request/respond Owner UI、实际批准或真实供应商账单，也不证明完整Windows产品打包/发布。

## TLS临时路径事故（已向用户披露）

新生成localhost 1天合成证书第一次上传错误使用通用 `C:/Users/satan/AppData/Local/Temp/cert.pem` 与 `key.pem`，上传前未证明不存在，因此无法证明没有覆盖未知旧临时文件，也不能声称已恢复旧内容。之后仅在SHA256与本次新生成文件完全相等时，将两者移入预先确认不存在的新专用目录 `C:/WorkSpace/Anyvia-acceptance-20261011/.acceptance-tls-20261011/`；通用路径已通过该精确匹配move移除。没有读取或上传实际账户私钥/令牌。

本次合成TLS文件SHA256（不保存私钥内容于仓库）：
- cert.pem: `36501e6d196eebed2fa0aa09fb1b740a109b71fad0cd28e0f327c18f47b4e712`
- key.pem: `2f9627b7033402bda4e53a4b7491bf9aed9fdca79beb3ad404808a24e3bd6fed`

2026-10-11 03:18：本次TLS证书/私钥已在Windows和本地分别精确SHA校验后删除，任务专用TLS目录也已清理；本地generate.log清理后目录为空。Windows查询证实generic cert/key路径不存在。不能据此恢复或否认第一次上传前可能存在的未知旧文件。
