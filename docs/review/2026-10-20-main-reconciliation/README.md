# 核对索引与证据

主说明见[核对记录](../2026-10-20-main-reconciliation.md)。`commits.json`／`documents.json` 保留原冻结基点的来源索引，并加入逐项语义对照；`supporting-artifacts.json` 是支持资料清单。计数和摘要不代表逐行或全部平台验收。

推送、云端预算阻塞和已执行清理的回执见[收口记录](CLOSURE.md)。

`reviews/native` 与 `reviews/core` 保存两位独立 reviewer 的原稿、明确的 diff 覆盖范围、反例和复评。旧 RED 原稿、后续有限通过及完整产品 INCOMPLETE 分别保留。原稿中 `artifacts/...` 是当次执行路径；同名原稿及关键证据已便携归档到本目录，完整对应关系和文件 SHA-256 见 `evidence-index.json`。复现脚本按仓库根目录、其固定 Git SHA 和同版依赖执行，输出改用新的任务目录；不能覆盖原证据。

`evidence` 仅包含合成测试的命令、日志、摘要、源码清单与截图，不含临时私有 home、证书私钥、日用数据库、个人签名或构建工具二进制。`tab5-original` 是另一已完成任务的原证据；`tab5-before` 保留头像遮挡反例；`tab5-final` 是本轮修复后的独立源码验证。截图里的业务内容、头像方块和电量均是夹具。

`work-packages.json` 逐项区分原计划、实际局部修复和剩余测量／实机条件；未批量关闭 53 个包。`test-source-equivalence.json` 绑定复用验证结果的 Git tree；`supplemental-commits.json` 另记冻结基点之后的六个代码／构建修复提交。
