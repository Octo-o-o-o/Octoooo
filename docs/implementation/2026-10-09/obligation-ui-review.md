# Obligation / 本人关闭 UI 实施与增量审查

本记录覆盖 baseline 09、experience 14 的本节点事项责任、本人验收、完整历史与全页返回接线。它不是最终四角度全产品 review，不代表全部 W04、原生设备或外部执行连接已验收。

## 生产接线

- `apps/web/src/owner/personal-cases.tsx` 增加“责任与本人验收”全页入口，身份边界比较包含 authenticated `ownerId`。空间、锁态、权限代次变化重挂隔离作用域。
- `personal-obligations.tsx` 通过真实 OwnerClient/API 读取分页责任、单项正文、不可变历史全文；完整显示原始转述、责任方、期限、注意状态、最近本人裁决及来源版本。Owner report 明确未核验，不把本人判断当外部完成证据。
- 已读与稍后仅更新注意状态；resolve / defer / abandon / dispute / reopen 均为显式本人操作。延期必须提供未来期限或明确选择不设置新期限；记入已有责任允许原本已经逾期的期限。
- 修改失败保留独立用户裁决文字，要求显式重读当前版本并勾选核对后再手动提交。创建保留同一 clientId 供丢回执重试，不自动提交。
- 关闭先逐项选择延期/放弃例外，再 prepareClose 核验全部责任；核验成功仍未关闭。用户再次勾选确认才能用冻结输入和 witnessId 发起 close。修改验收文字/例外、超时、返回、隐藏、身份/空间变化清理 witness；服务再次验证序列、版本、TTL 与写入边界。重开不会恢复旧授权。
- 系统浏览器 Back 已接线：history 仅存随机 scope 和整数索引，无正文、节点/Owner/事项 ID 或凭据。最多 64 个导航快照仅驻内存；popstate 取消旧请求并清理 witness。旧 scope 不能恢复内容/授权；历史返回仅回到需重新核对的责任详情。未实现冷重启导航恢复，后续依赖独立加密草稿工作。
- 初始 busy=true 消除首次 effect 前可提交窗口；before/after 状态检查、AbortController 实例代次校验防止旧请求污染新页面。

## 实际验证

Web 制品来自根代理统一构建 `20261009T163011253663Z-obligations-ui-integrated-build`。Gateway 测试使用真实服务与 HTTP，不是模拟成功响应。

| 证据目录（test-results/complete-upgrade/） | 结果 | 指纹与使用边界 |
| --- | --- | --- |
| 20261009T163058138248Z-obligations-ui-chromium-first | Chromium 4/4 | sourceChanged=true，仅 personal-obligations-review.test.ts；制品稳定。过程证据。 |
| 20261009T163216457349Z-obligations-ui-three-engines | 三引擎 12/12 | sourceChanged=true，服务 personal-obligations.ts、personal-schema.ts 与独立 review 测试变化；制品稳定。不能替代冻结复验。 |
| 20261009T163713969444Z-cases-after-obligations-three-engines | 三引擎既有 Case 9/9 | sourceChanged=false、artifactChanged=false。 |
| 20261009T163942897532Z-obligations-ui-frozen-three-engines | 三引擎责任 15/15 | sourceChanged=false、artifactChanged=false。最终本次 UI 功能证据。 |

`tests/personal-obligations-ui.test.ts`：

- T03.460：真实新建、原文/未核验来源、read/later 不结责不改期限、五种业务裁决、历史 v1 完整原文、系统 Back、390px 无横向溢出。
- T03.461：未答责任实际 409 拒绝关闭；未逐项接受延期亦拒绝；prepare 后未关闭、未勾选不能确认；双确认关闭与显式重开，外部状态仍 unknown。
- T03.462：第二写者实际改版导致 409，理由保留、显式重读核对；prepare 后真实 read 改变序列，旧 witness 被拒；真实锁库清理正文。
- T03.463：编辑验收立即废弃 witness；真实约 30 秒服务 TTL 与浏览器单调时钟到期，未使用 fake clock；重新准备后系统 Back 清理最终确认。
- T03.464：route.fetch 真正提交成功后丢弃 ACK，用户重试服务仍仅一条责任；真实旧空间 GET 响应延迟至切换空间后释放，旧正文与未提交裁决不跨空间出现。

上述 UI 首次运行没有产生实现失败的红轮；预期 409 拒绝属于通过的反例断言。后端独立审查红/绿由根代理单独归档，不将其冒称 UI 红/绿。

三引擎最终 T03.460 的 390×844 截图均人工检查，日期字段、裁决 textarea、禁用状态与说明能在窄屏排布，无横向溢出。这是桌面浏览器窄视口证据，不是物理手机/读屏器验证。关闭准备 10,000 项的性能、数据库防绕过与完整删除枚举由服务证据覆盖，不从这组小型 UI fixture 推导吞吐指标。

轻量 typecheck 与三文件 ESLint 在首次统一构建前通过；后增 T03.464 待根统一 gate 再核查。当前未单独验证超过 20 条的 UI 历史翻页、1000 例外上限的人机操作、物理移动端系统返回或原生通知路径，不能外推为完成。

## 归档与续接

`evidence/obligation-ui/20261009T163942897532Z-obligation-ui.zip` 共 38 成员，411710 bytes，包含四轮原始输出日志、指纹摘要/变化文件、原 result.json SHA256、最终三引擎五场景截图与正文诊断。原始结果目录仍保留。

ZIP SHA256：`1616d84045526a6714b221b96017920335d747009e86c321005d90009608d408`。

同名 `.manifest.json` 记录逐成员 SHA256 / CRC32 / 字节数；已执行 ZIP 全成员 CRC 检验并逐字节比对原始输入。

加密离线资料草稿仍暂停在 ignored `artifacts/personal-drafts-development/PROGRESS-20261010.md`，未因本轮责任优先级调整而删除或宣称完成。此轮未提交 Git commit。
