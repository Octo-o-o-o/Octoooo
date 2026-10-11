# Anyvia 与 Anyvia Assistant：仓库及发布边界

更新：2026-10-11。

| 项目 | 当前开发仓库 | 职责 |
| --- | --- | --- |
| Anyvia | https://github.com/Octo-o-o-o/Octoooo | Gateway、Owner 管理面及多设备 Surface，连接用户已有的 Agent 与来源 |
| Anyvia Assistant | https://github.com/Octo-o-o-o/Anyvia-Assistant | 基于 SayDo 延续的独立助手，持有自己的任务、上下文、审批与执行状态，通过协议接入 Anyvia |

两者独立开发、安装与持有数据。Assistant 是可选接入端，安装 Anyvia 不要求先安装 Assistant。联合测试需要两份源码和各自依赖；单产品测试不能代替跨仓验证。

## 名称与历史

协议、测试及历史材料中的 Source 表示来源端角色；本轮联调具体使用 Anyvia Assistant。源码中的 SayDo、`@saydo/*`、`saydo` CLI、`SAYDO_*`、`ANYVIA_SAYDO_SOURCE` 和 `saydo-*.test.ts` 是现存兼容标识，不代表还有一个必须额外安装的第三组件。Anyvia 仍以 Octoooo 为 GitHub 仓库名，`octo`、`OCTO_*` 等兼容标识也保持不变。

旧 https://github.com/Octo-o-o-o/SayDo 与 https://github.com/Octo-o-o-o/SayDo-archive 保留；本轮没有改动这两个仓库的 main。旧 archive 中已存在的本轮候选分支保留为历史。后续 Assistant 开发和测试使用新仓库，不再把旧 SayDo/main 当成本轮来源端。

新 Assistant main 从既有 SayDo 公开快照血缘延续，保留当前候选祖先和许可声明；没有将 archive/main 的无关历史强行合并。新仓库未镜像所有旧分支、标签或 Release。其当前私有可见性不改变既有代码的许可。

## 联动与权限

Assistant 导出来源建议与交接信息，Anyvia 负责接入、展示及显式提交。来源原审批仍由 Assistant 的原生权限与强认证流程决定；建议、传输 ACK、提交成功不能当作原审批通过。锁定、撤权、重放与旧合同摘要必须按现有协议拒绝。本文解释项目归属，不修改两边的合同和权限。

## 当前交付和正式发布

当前已完成源码入 main；这不等于新品牌安装包或正式 Release 已发布。旧 SayDo README 的安装命令和 v0.1.0-rc 链接指向旧产品发布，不能用它们验证当前 Assistant main。当前双项目测试使用源码方式。

后续正式版本应分别记录：不可变版本标签与 commit、配套的另一仓 commit/合同版本、实际构建的制品及 SHA-256、依赖许可和 SBOM、平台测试报告、签名状态与安装/升级/回退步骤。发布说明必须分开列出源码门禁、安装包、实际设备/账户和未验项。源码分仓适合当前两个独立运行组件，不存在必须采用双仓的唯一标准。

截至本次交付，Anyvia 历史 Mac 全量门禁和指定 Windows 增量证据可追溯；不等于当前两个 GitHub main 在 Windows 的全量验收。新仓库不自动继承旧仓的 CI secrets、发布权限、分支保护或 Release。它们需在正式发布前逐项核对，不能仅凭推送成功宣称已配置。

## 联调身份

本轮生产源码基线：Anyvia `bfd168423f81ac2a41713d7dc846904135e601b1`，Assistant `fd16ca8d772d0d7653267bd0d62b4daa33534998`。之后的仓库身份/关联文档提交不表示重跑产品测试。Windows 应记录实际拉取的两个完整 SHA，核对相对基线的变化，再按实际候选测试。

Windows 交接入口：[拉取与测试 prompt](https://github.com/Octo-o-o-o/Octoooo/blob/main/docs/windows-two-repositories-test-prompt.md)。
