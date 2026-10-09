# Case 增量交叉检查、修复与真实浏览器证据

本次为 W04 已合入基础 Case 服务、dispatch 关联和 Owner 页面的一次独立增量检查，不是最终四角度全产品 review。检查与测试发生于 2026-10-09 UTC（最后复验在本地 2026-10-10 凌晨）。未提交代码。

## 最终结果与可复核证据

`20261009T155819491926Z-case-ui-review-verified-three-engines`：Chromium / Firefox / WebKit 各运行 T03.422、423、424，共 **3 files、9/9 通过**。exitCode=0，sourceChangedDuringCheck=false，artifactChangedDuringCheck=false。最终生产 Web 构建来自 `155230139235Z-case-ui-review-confirmation-web-build`，构建成功、源码稳定，构建产物变化符合预期。两项拥有文件 ESLint exit 0。

归档后整合 gate 的 TypeScript 检查发现诊断采集器 `evaluateAll` 元素推断过宽；已仅增加真实 `instanceof HTMLTextAreaElement` 类型收窄，再读取 value/labels。没有修改产品、断言或测试流程，但测试文件指纹因此不同；上述 9/9 对应收窄前版本，收窄后的整合 gate 由主线另行记录，不能混称为同一冻结源码。

- [压缩证据](evidence/case-ui/20261009T155819491926Z-case-ui-review.zip)
- [逐成员校验清单](evidence/case-ui/20261009T155819491926Z-case-ui-review.manifest.json)

压缩包为 303581 bytes、43 个成员；ZIP CRC 全部通过，每个成员从压缩包重新读取并与原文件 SHA-256 比较通过。压缩包 SHA-256：`d265eaf08989db157a53296d8a40acd8a6f70490b0c7ebeed4c70bf1db385095`。包含运行日志、全局源码/产物指纹摘要与变化路径、Case 相关文件前后指纹、原 result.json 路径与哈希、三引擎 390px 截图、最终 DOM/网络诊断、保留的关键红诊断。完整原始结果仍保留在 `test-results/complete-upgrade/`，没有覆盖失败记录。

三引擎截图均已人工查看。当前服务器规则、本地保留修改、重新读取按钮和本人确认控件可以区分，没有横向溢出。WebKit 最终核对截图的编辑区位于视口下方；包内 T03.423/page.png 补充展示保留规则及禁用的提交/控制按钮。这是实际桌面浏览器的 390×844 视口，不代表真实手机或原生平台验收。

## 产品缺陷与修复

1. **旧轮询失败清除新编辑会话。** 原 `PersonalCasesPage.refresh` 的成功路径有 ticket 检查，catch 却没有。真实 8 秒轮询重叠时，旧请求网络失败仍 clear，卸载新 CaseScope 并清空草稿。修复将 catch 同样绑定 ticket。T03.424 挂起真实旧 GET、让下一次真实轮询完成、填写新草稿，再令旧请求失败，验证内容保留。
2. **修订失败直接擦除用户修改。** 原 mutation catch 清 selected、说明、期待、规则和控制理由。真实 413 后编辑器消失。现在这些字段保留，标记需要核对；须显式重读当前 Case，再本人勾选核对，才能手动重交或控制。重读只更新权威详情，不用他人规则覆盖本地草稿，也不自动重发。T03.423 验证 413、另一 Owner 提交导致的真实 409，以及真实 Gateway 已提交但 ACK 丢失：保留完整修改、后台只发生一次该提交、仍要求重新核对。
3. **跨锁定周期的旧写请求缺少服务端权限边界。** 只读检查发现 HTTP 在等待完整请求体后只用当前 unlocked 与 Case revision，无法拒绝已跨越 lock→unlock 的旧请求。已交由 root 修复服务/HTTP 并开展真实慢 body 红绿；本组件现在从固定 `expectedStatus` 发送 nodeId / authorityEpoch / vaultGeneration / restrictionSequence，不能现读新代次替换旧预期。nodeId 非空才挂载，原 before/after 检查保留。本报告的 9 个浏览器测试不替代 root 的慢 body 服务证据。
4. **错误恢复区域插入后的控件名称失真。** 隐式 label 包裹 textarea，表单重新挂载后默认正文进入 label.textContent；诊断实测为“修订说明 + 8192 个 s”，而 textarea.value 与三条规则均完整保留。改用 useId、显式 htmlFor/id、标签与输入兄弟结构，保持精确可访问名称。测试继续使用 exact label，没有降级为模糊定位。
5. **勾选核对立即卸载控件。** 第一版核对 checkbox 勾选即消失，导致焦点丢失且浏览器 check 无法观察最终状态。改为可见、可取消的 confirmed 状态；提交仍需单独点击。未改变服务授权或自动发送边界。

身份、节点、空间、锁态和页面隐藏变化仍通过原边界失效/卸载清除敏感内存。修复保留的是同一有效编辑会话中的失败修改，没有屏蔽 Owner 身份失效，也没有持久化明文草稿。

## 真实红绿过程与测试自身修正

| UTC 运行标识前缀 | 实际结果与解释 |
|---|---|
| 153552356508Z | 原生产代码 Chromium 423/424：2 fail，源码/产物稳定。真实 413 后编辑器消失；旧轮询失败后新草稿为空。 |
| 154546270138Z | 3 引擎 5 pass / 4 fail；产物稳定，全局源码变化来自并行附件测试改动，不能作为冻结验收。423 后续证实为标签问题；WebKit 424 是初始请求拦截错误。 |
| 154908086983Z | Chromium 424 pass、423 fail；全局源码变化如实保留。真实完整 413 JSON 与最终页面证明 Owner 没被清除、修改未丢失，排除了最初“上游身份清理”的假设。 |
| 155017905031Z | 稳定标签诊断红：精确记录 textarea.value 长度与 label.textContent，支持显式标签修复。 |
| 155125476852Z | 稳定窄测：标签问题已通过，推进到核对 checkbox 卸载失败；424 pass。 |
| 155251684917Z | Chromium 423/424 稳定 2/2 pass，包含 423 的 413、409、真实提交丢 ACK 全流程。 |
| 155325981617Z | 三引擎稳定 8 pass / 1 fail，仅 WebKit 424 启动 barrier 有误；423 三引擎均通过。 |
| 155618446966Z | 稳定 WebKit 424 时序红。fixture-ready 发生在首次 cases 请求前 10ms；实际被 hold 的是首次 cases 响应后的 vault 校验，表单因此 busy。8s/16s 父轮询成功，未出现新 CaseScope 重挂证据。 |
| 155714850887Z | 用真实首次 cases 200、其后 vault 200、表单可用作为 barrier，WebKit 424 稳定通过。没有加任意 sleep、假时钟或假响应。 |
| 155819491926Z | 最终冻结三引擎 9/9 pass；源码/产物稳定。 |

## 仍未覆盖的完整产品范围

当前 Case 基础实现保留原话、候选解释、完整期待/硬规则与加密修订历史；dispatch 收紧保持 pending→cancelled、admitted→unknown，保留预算 reservation，未编译硬规则拒绝授权。未把 unknown 外部状态或占位页面当作执行成功。

完整 owner/source identity、未答问题/承诺/下一责任方关联、active/waiting/closed/abandoned 的业务流、结清/延期/放弃规则、外部工作中断与原生往返仍需后续实施。当前入口未启用 React StrictMode；本轮检查了 lifetime controller 换代逻辑，但没有单独运行 StrictMode effect replay 证明。离线加密草稿和真正杀进程恢复也不属于这次 Case 9/9 的通过范围。
