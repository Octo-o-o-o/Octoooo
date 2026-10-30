# Anyvia 企业版研究记录

日期：2026-10-26，Asia/Taipei。用户明确要求完整研究当前项目的企业化方向、价值和竞品，并调用 pro-research。

正式产物：[企业版定位、价值与竞争策略](../../plan/2026-10-26-enterprise-edition-strategy.md)。本文只记录研究过程，不是产品实施记录。

- 本地基线：`a65fa427a30db2ee1cbe73aeccf8351178062de1` 加既有未提交改动；关键文件哈希见 `local-source-baseline.json`。没有运行产品门禁、部署、commit 或 push。
- 通道：本机 Chrome，当前个人工作区；只使用一个研究会话。账号本地别名 `primary-personal-chrome-yixiao`，不保存凭据。
- 外发：`brief.md` 的脱敏项目能力摘要与问题，纯文本，无附件、原始业务数据、日志或凭据。
- 第一次提交：`57a72328cfe6472eab9ba5b5aaafce55`；真实用户消息 `0ac866b2-dc82-457e-a889-0c268b5fdfd0`；[原会话](https://chatgpt.com/c/6adf2836-9a6c-83ea-8efe-d40cfd3801b1)。上限 5 次；实际次数及终态以 `pro_native.py status` 为准。
- UI 观察：发送时模型选择器显示 Pro。该记录不证明服务端具体型号，也不代表第三方事实已被核实。
- 宿主另行核查官方页面与本地源码；Pro 意见需经事实核对后纳入文档。

首轮已观察到“回答已完成”、可复制的终态答复和模型选择器 Pro，并完成原始 Markdown 附件下载及哈希校验：

- [首轮页面答复](pro-response-01.md)
- [首轮原始研究附件](pro-report-01-original.md)（原文保留；不是宿主裁决后的正本）
- [终态观察](pro-ui-evidence-01.json)及[截图](pro-complete-01.png)

新增阿里 AgentCore/Coder 直接竞争证据后，2026-10-26 在同一账号、同一会话提交一次增量复核，只问这些证据是否推翻定位与改变试点门槛，不重跑全行业研究：`dbd7d8ff87d941ab862fe74e179cd398`，真实用户消息 `cec5cabc-edc1-4801-b231-b7677624730a`。[冻结问题](followup-02.md)、[提交观察](submission-evidence-02.json)。

第二轮已完成并收录：[增量答复](pro-response-02.md)、[终态观察](pro-ui-evidence-02.json)、[截图](pro-complete-02.png)。实际使用 **2/5 次提交，两次均 complete，没有未知或运行中提交**。本轮研究结束，不自动继续剩余额度。

## 事实核对中的重要更正

1. 旧品牌文档对“个人尺度”的判断属于历史定位，本次企业版研究经用户明确授权；10 月已有 execution/Host/租户等源码。将这些全部写为待从零开发不准确。
2. 仓库根目录未发现项目 LICENSE；`docs/license-candidate.md` 明确许可方案尚待 owner 决定。不能将“开源定位”写成整仓已有统一开源许可。
3. `gate:full` 3348 PASS/65 skipped 是 10-23 的本机历史候选证据。本研究未重跑；多设备完整 SLO FAIL、真实服务和发行验收缺口保留。
4. Cursor 搜索摘要仍显示旧 Teams 40/120 美元月价；直接打开官方 Team Pricing 后显示新订阅 Premium/Super/Ultra 30/100/200 美元，以及旧团队 40/120 继续保留。不能混用两代套餐。
5. Omnara 官网已同时呈现托管 Agent 平台、企业部署/权限/审计支持；`remote.omnara.com` 另有多端遥控产品介绍。Happy 当前也有远程 harness 和团队模式。不能继续将两者概括成“只有手机端”。
6. GitHub Agent HQ 的早期发布中含未来计划；现行 Copilot 文档可证实当前 agents panel、remote control、automations 等能力，不能仅凭发布稿把所有第三方集成写成已对所有企业可用。
7. Dify Human Input、n8n human review、Port approvals 已覆盖人工介入。Anyvia 的差异只能作为针对具体跨系统工作流的待验证假设，不能宣称发现无人涉足的市场。
8. 宿主补核扣子本地 Agent、阿里 AgentCore 本地纳管、Coder AI 三种路径；它们比“多模型平台”更接近当前项目。扣子本地目录项目限制与普通项目团队能力分开记录，阿里 AgentCore 与百炼、AWS AgentCore 分开。
9. Pro 首轮指出跨人原生审批必须获得来源认可的授权与归因，不能仅凭 Anyvia 项目权限。宿主采纳，并将其放入 §8.1 与试点技术门槛；如果不成立，只能回原负责人或独立业务复核。
10. 宿主直接打开 GitHub 第三方 Agent 现行文档，确认 Claude/Codex 为付费计划可用的 public preview，需账号/组织政策启用。最终文档已由“发布稿未来计划”更新为这个更准确的当前边界。
11. Port 完整自托管的限制已从官方 FAQ 复核；基础套餐当前页面有公开起价，但页面未找到年付条件，最终稿不采纳 Pro 的年付断言，也不采用同页相互不一致的运行量。

## 首轮意见裁决

| 重要意见 | 宿主裁决与依据 |
|---|---|
| 切入研发团队跨来源人工介入/交接/恢复 | 有条件采纳为待验证假设；匹配现有 Activity、授权、审批与 journal，未证明客户价值 |
| 已有租户/身份/执行基础，不应从零重写 | 采纳；已逐项读取本地装配、schema、identity、management、collaboration 与 transactions |
| 用真实付款和可复制交付决定是否继续 | 采纳；没有客户需求、WTP、ARR 或支持成本的真实数据 |
| 首期客户 VPC/自有环境 | 采纳为一个受支持单租户部署假设；仍需测安装、维护与采购偏好，不能据此绕过 SLO/安全缺口 |
| 首轮画像、价格和工时区间 | 仅保留为假设；最终稿使用 20–100 技术使用者招募口径，采用保守负收益算例，不当作市场事实或实施估价 |
| 多设备/开源天然构成差异 | 不采用这种推论；官方竞品已有覆盖，且本仓许可未最终确定 |
| 竞品没写某项能力即不存在 | 不采用；最终稿明确未核实不等于缺失，需要真实对照 |

## 增量复核裁决

- **收紧推荐，采纳。** 阿里 AgentCore 和 Coder 的直接覆盖由宿主打开官方文档确认。最终 §1 改为“现有证据只足以支持需求/竞品替代验证，尚不足以独立企业版立项”，§7.4 区分可检验差异和未证明优势。自托管不能独占，原生连续性有不同路径，unknown 恢复须双方实测。
- **前置竞品对照，采纳。** D1–15 就用客户真实任务测试现成替代、接入/迁移/已有许可和维护成本。允许客户接受不同工作方式，不能人为规定架构制造缺口；预览无资格标未测。
- **Coder 路径边界，宿主已复核。** 官方 Agents 是自托管的自有 loop；Relay 当前 early access/closed preview，支持 Cursor/Claude Code 的云会话执行转接，编排/推理仍在供应商侧。不能把这两者和 IDE 模板合算成所有第三方 Agent 的全部能力。
- **先一家试点，采纳；弱化扩大门槛，不采纳。** 第二轮建议第一家续费＋第二家预算即可继续有限验证，适合控制投入；但不能作为可复制商业化通过。最终稿明确先一家、后复制，并保留扩大企业线需要两家真实付费的更高门槛。用户本次没有授权部署任何一家。
- **不追加自动复核。** 两轮完成且重要事实已核；没有必要把裁决再交回同一模型循环确认。未关闭客户需求、付费、许可证、真实来源和 SLO 等产品未决项。

## 后续恢复

如本轮中断，先运行 `python3 /Users/wangyixiao/.octoworkflow/pro_native.py status /Users/wangyixiao/WorkSpace/Octoooo/docs/research/enterprise-edition`，在原 Chrome 会话读取状态，保留次数与未知结果。不重发首轮，不另建目录重置预算。
