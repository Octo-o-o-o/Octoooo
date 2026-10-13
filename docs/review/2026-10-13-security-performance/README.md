# Anyvia 五端安全与性能审计、方案与 Prompt

2026-10-13。对象：当前工作区，HEAD `578de7478fb8336ff016e688c6efff92e18f1372` 加既有未提交改动。

最新入口：[全量改进方案与逐项 Prompt](full-program/README.md)。已扩展至全部正式记录和有价值的低优先级/条件调查包，不再只提供最高优先项方案；第一、二轮原始审计证据继续保留。

后续已补做 [性能、资源占用与访问速度专项](performance-followup/README.md)：3路初审 + 3路独立复核，补充重复下载/解析/查询、首屏与静态传输、失败重试和发布裁剪方案，并附五端补充prompt。下方仍保留第一轮结论与原始证据。

已完成项目结构梳理、**5个subagent初审 + 5个fresh subagent独立交叉复核**，由主审回查并合并。原始17个编号中包含安全、隐私、性能、构建完整性和可用性，不能统称17个安全漏洞。W-03/M-04合并为跨端同类优化；M-05/M-06保留条件批次。业务代码未修改。

优先看配对token交付、Windows网关失效后的面板信任、Android草稿恢复和Harmony录音取消；随后处理文档输出预算、Web请求与同步、日志/游标/备份性能。每项前提、反证、证据与优先级均已写入最终清单。

## 阅读顺序

1. [项目地图与覆盖边界](01-project-map.md)：实际实现权威、数据流、基线及未深读范围。
2. [合并发现与最终裁决](02-findings-and-decisions.md)：17个编号、重要收窄、实际验证及现在价值。
3. [实施分组与验收](03-execution-and-validation.md)：顺序、共享文件归属、平台证据与退出条件。

## 各端方案与可直接派发的 Prompt

| 端 | 方案 | Prompt |
| --- | --- | --- |
| 桌面端 | [桌面方案](plans/desktop.md) | [桌面实施 prompt](prompts/desktop.md) |
| 后端 | [后端方案](plans/backend.md) | [后端实施 prompt](prompts/backend.md) |
| 管理后台 | [后台方案](plans/admin.md) | [后台实施 prompt](prompts/admin.md) |
| Web 端 | [Web方案](plans/web.md) | [Web实施 prompt](prompts/web.md) |
| 移动端 | [移动方案](plans/mobile.md) | [移动实施 prompt](prompts/mobile.md) |

Prompt是下一轮明确派发时使用的实施指令，本轮没有据此自动施工。后端独占共享配对/sync/日志/backup实现，其他端不要重复修改；跨端合同先确定兼容方案。各端prompt都要求保留当前在途工作、旧数据及未知命令回执，按实际范围验证并明确未验项。

## 原始证据与完成边界

- [十份原稿/复核索引](02-findings-and-decisions.md#十个subagent及原始材料)，保留初审与复核差异。
- [源码盘点及SHA-256](source-inventory.json)：2,400项，含源码/测试/配置等；不是逐文件审计完成清单。
- [文档与基线核验结果](validation.json)：文件、内部链接、源文件变化和文档格式检查。

本轮完成全项目结构盘点和关键链路深读，**未逐行穷尽全部文件，也未做全端真机、签名安装、生产负载或依赖CVE审计**。静态证据、内存夹具、真实SQL语义和平台实测分别标注；不把旧门禁或合成结果称为当前产品验收通过。未读取真实秘密、运行生产服务、调用真实Agent、远程部署、提交或推送。
