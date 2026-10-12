# 最终验收报告真实性独立评审

评审日期：2026-10-12。本 reviewer 只读报告、已有 JSON/日志和 Git 状态；未修改两仓源码或原报告，未运行产品测试、启动服务、操作进程、提交或推送。

结论：纠正 IPC 最小矩阵计数后，当前报告的已核对计数、候选绑定、沿用范围和失败结论与原始证据一致。本轮报告内容评审 PASS，当前无必须纠正的开放项。该结论只评价报告真实性；整体产品验收仍为 FAIL，required gate 尚未满足，不能据此推送、合并 main 或宣称完整交付。

## 最终固定输入

- 原报告：[REPORT.md](C:/WorkSpace/AV12-integration/REPORT.md)，17803 字节，SHA-256 `b967b3711bf89f37f4620647ffd9962677fee99adacc35639d699c7d8dafd780`。
- 最终 Anyvia 代码：`2bb8dccb7326f742b62f37a4f26b1be20178c006`。
- 最终 Assistant 代码：`3284d6ccaf95f9d6412adad9e7a4db6320154311`。
- 两仓评审前后均为上述 HEAD，Git porcelain 为空。
- 原 `06c5d0d57fa161f19301851d39aeec6d7ee2c1bb` / `77e3a71dce8e17861e13754541a31cfe7d273901` 配对证据保留为旧输入；报告明说沿用不等于最终 SHA 重跑。

第一版报告为 17753 字节，SHA-256 `8941bcaca69954b39ac5438166c684aed6168add15d842eedda52f49ec897ca6`。发现 IPC 段把每版本数量写成整矩阵数量后，作者仅纠正这一句。本 reviewer 将最终文本该句反向替换为原句，其完整字节哈希恰好回到上述初版哈希，证明没有其他报告内容改动。当前结论固定新哈希，不沿用旧版本的冻结结论。

## 必须纠正项的处理

已关闭 P2：原句“各自 9 个 case 均为 6 PASS / 3 FAIL”把三版本合计数量误写成每版本数量。三份原始 `ipc-minimal-node22/24/26.json` 分别只有 3 个 case，每版本 2 PASS / 1 FAIL；三版本合计 9 个 case、6 PASS / 3 FAIL。当前 REPORT.md:60 已准确改正，真实 parent disconnect 失败、5 秒期限及两个控制组的含义保持不变。

未发现其他必须纠正的开放项。最终原 IPC 单例仍 FAIL；本报告不将其归入 SKIP，也不以 Node exit、原生 HANDLE/Job 退出或控制组 PASS 代替真实 ChildProcess.close。

## 数量与证据核对

| 范围 | 原始结果 | 报告核对 |
| --- | --- | --- |
| Assistant 最终 `ci:node` | exit 1；contracts 162 PASS；platform 149 PASS；CLI 74 PASS/1 SKIP；Console 658 PASS；daemon 3001 PASS/1 FAIL/45 SKIP，189 文件中 186 PASS/1 FAIL/2 SKIP | 一致；唯一 Failed Tests 条目为 IPC close，无 Vitest Unhandled 汇总或旧 cleanup hook 失败 |
| Anyvia 完整 Node 阶段 | 2483 PASS/3 FAIL/23 SKIP，共 2509；原命令 exit 1 | 一致；TLS 缺前置和两项 closure 失败保留；补测与平台 BLOCKED 不重写原命令结果 |
| Anyvia 完整三引擎浏览器 | 460 PASS/5 FAIL/17 SKIP，共 482 | 一致，仍为 FAIL |
| Anyvia 三个原失败文件补测 | 9 个项目文件运行实例；17 PASS/1 SKIP，exit 0 | 一致，三个源码文件是原筛选范围，未把 1 SKIP 算 PASS |
| 原 WebKit 两音频用例补测 | 2 FAIL；37 个筛选未选用例，exit 1 | 一致；37 不冒充新增平台 skip 或通过 |
| 公开媒体探针 | HTTP 对照真实 playing/ended、0.5 秒；三个 Blob 路径失败 | 一致，1 PASS/3 FAIL；原因属于有证据支持的推断，不声称浏览器已修复 |
| 最终 Python | Windows Ruff exit 0，管理员 Pytest 159 PASS；WSL Ruff/Pytest exit 0，159 PASS | 一致，绑定 3284，未误用旧 77 WSL JSON；Windows 普通权限最终测试仍 NOT_RUN |
| Anyvia tooling/native/cross | tooling 311 PASS；native 7 文件/9 PASS；cross 6 文件/11 PASS | 与对应原日志尾部一致；不相加为独立无重叠覆盖数量 |
| 安装生命周期 | 原 installation-results.json 8 个 results，8 个 passed=true | 一致，明确程序化本机验收而非干净机器或真人点击 |
| Windows walkthrough | 原 windows-walkthrough.json 18 个 results，18 个 passed=true，exitCode=0 | 一致，合成消息/审批不扩充为真人生物识别 |
| 命令表终态 | COMMANDS.json 72 条，52 PASS/20 FAIL，无运行中条目 | 历史失败保留；仓外 WSL/安装/诊断 JSON 单独引用，不混算为这 72 条 |

安装制品记录绑定 Packaging clone 的 06c5，NotSigned、368544711 字节、SHA-256 `64223b9e601b8407f0b6ec39a361305f716ca7c9f2cfe232ec89036305a1d506`；报告没有称在 2bb8 重建或正式发布。最终增量清单只涉及 Anyvia site/design 52 个路径及 Assistant 单个 Python 测试文件；报告明确网关、产品 Web、原生/安装输入、生产 Node/Python 和 lockfile 的沿用边界。

## 推送条件与公开内容

报告首段和剩余验收段都明确整体 FAIL、尚未推送/远程合并，全部必需验收满足后才允许推送及合并。Windows IPC、WebKit Blob 音频原真实失败仍阻止验收；POSIX/Mac、目标设备、签名/干净机器及 GitHub 托管 CI 的未验项没有伪记为通过。没有把管理员 bridge 编排 ExitCode=0 当成各 job PASS。

静态阅读及只输出标签的文本模式核对未发现真实 GitHub/API/Bearer 凭据、私钥正文或敏感配置值。报告只引用 `.log` 路径、摘要、长度/哈希和复现命令，没有复制 `.log` 正文、完整异常堆栈或原日志行块。源码 SHA、制品哈希、审计 Id 和本地路径是证据标识，不是凭据。本结论只覆盖 REPORT.md 文本，不代表包含私有数据库/密钥的整个证据目录可全部公开或提交。

三个 final 检查原记录均为 exit 0，并绑定最终代码配对：Assistant privacy 为 scanned=2466、binary=114、excluded=0、hits=0；Assistant 全仓 emoji PASS；报告及指定评审文件 emoji PASS。privacy 范围是记录中的 Assistant 公共树，不虚称扫描全部仓外安装私有数据。报告后来仅修改无 emoji 的矩阵数字句，本 reviewer 对当前报告及新评审产物再次运行原门禁。

`closeout.json` 09:33:56 的既有记录包含本轮两 TLS 文件按哈希删除、固定 HKCU 卸载键不存在、本 ROOT 相关存活进程及服务均为空。报告没有宣称历史未证明归属的进程已清除，未按裸 PID 杀进程。reviewer 只读取该时间点记录，没有重新扫描或终止进程。

## 固定证据与复核方式

以下路径相对 `C:\WorkSpace\AV12-integration`。12 份核心运行 JSON 与实际日志逐字节核对，日志字节数/哈希全部匹配记录。完整前后核对保存在 `evidence/review-final-report-integrity-before.json` 和 `-after.json`；helper 只使用 fs/crypto 和只读 Git，没有导入产品。

| 证据 | 字节数 | SHA-256 |
| --- | ---: | --- |
| `logs/assistant-final-ci-node-admin-isolated-git.json` | 1377 | `28c1652127a0c6dbe4aba183e68f188e113893cbd868751e9f57a75e12921f2e` |
| `logs/assistant-final-ci-node-admin-isolated-git.log` | 300721 | `97411f3d8a4510d811f07e1637290915bc08d6af57b56c465842da3275594c97` |
| `logs/anyvia-browser-original-failed-files-retest.log` | 243 | `7671883fcd69e05d805eb6b3054d1a856e7f040e8aaf9d8c71ba890cb24b2820` |
| `logs/anyvia-webkit-original-audio-retest.log` | 2551 | `0fb293f37e24d7a62bd5fae0141e476407c3e2da90807603d7a3542c9e240e31` |
| `logs/assistant-final-privacy.log` | 67 | `a748c4b990285a1156d376bcb9bb788c66c7a26b32d957a6c00001b9c7c14ede` |
| `logs/assistant-final-emoji.log` | 23 | `e97ffbbcc1ec2da64acb2b45cd94178bfa0703a13878c9345ab3f93ff96d7da3` |
| `logs/final-report-emoji.log` | 23 | `e97ffbbcc1ec2da64acb2b45cd94178bfa0703a13878c9345ab3f93ff96d7da3` |
| `evidence/final-candidates.json` | 5362 | `bf789fdf41179c8e086c1942e9dd6f32f9873a4ddb71ff2169a323739f613a6e` |
| `evidence/installed-cdfc318356d44ddb81c7b66c2b80b01a/installation-results.json` | 1642 | `619aa808881ef33ee802066c26e99df20a3619573e2f04d51e906c746ad36b0c` |
| `evidence/installed-cdfc318356d44ddb81c7b66c2b80b01a/windows-walkthrough.json` | 1698 | `4a3f9f0ff8b07cb9117463806b7f13a6d3bda3b088ec85dcb92e81eac1c762e0` |
| `evidence/review-final-report-integrity-before.json` | 18175 | `dfc2fe0d2539dd51a4264133720751019d69cb7080e4a9a189bd29ef81e2e5f6` |
| `evidence/review-final-report-integrity-after.json` | 18174 | `d514aaf2706c4f7980639d9522a107181e64648f85e8d08a9e49d63e966d1dfc` |

原始 Python 完成记录及其日志哈希已在 [Python owner fixture 评审](C:/WorkSpace/AV12-integration/evidence/review-python-owner-fixture.md) 单列，本次再次核对其 3284 绑定和实际日志哈希一致。旧 owner FAIL 和 mutex BLOCKED 尝试保持其原结果。

复核使用显式 Node 22.23.2 执行 `evidence/review-final-report-integrity.mjs before/after`，两个阶段均 exit 0；输出使用独占创建，不覆盖既有文件。二次阶段报告仍为上述新固定哈希、12 份日志摘要吻合、两仓 clean。已存在证据复核时读取 JSON 和文件哈希即可，不直接重用独占输出名。

本新评审报告、只读 helper 与当前 REPORT.md 的原 `scripts/check-emoji.sh` 显式文件门禁 exit 0；日志 `evidence/review-final-report-emoji.log` 为 23 字节，SHA-256 `e97ffbbcc1ec2da64acb2b45cd94178bfa0703a13878c9345ab3f93ff96d7da3`。该门禁不改变源码、运行测试或推送条件。
