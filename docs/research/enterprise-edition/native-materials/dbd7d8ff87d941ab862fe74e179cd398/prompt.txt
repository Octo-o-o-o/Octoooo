# 增补竞品对定位的影响：只复核发生变化的部分

首轮已收到并保存。请继续同一研究，只做一次有边界的增量判断，约 1200–1800 中文字即可，不重写全篇、不创建新附件。今天仍是 2026-10-26。

宿主独立核实了两项首轮未充分展开的直接竞争：

1. 阿里云 AgentCore 的官方「本地纳管 Agent 使用指南」（更新 Sep 24, 2026）：https://www.alibabacloud.com/help/zh/agentcore/guidelines-for-the-use-of-local-nanoagent 。其 LoongSuite Pilot 管理本机/自有服务器上的 Claude Code、Codex、OpenClaw、Qoder CLI，作为 Team Worker 参与团队协作；每实例一个 Team，非 Leader；可配平台或本地模型来源、Skill/MCP，支持会话控制，并将 Trace 上报其云监控。这是阿里 AgentCore，不是 AWS Bedrock AgentCore，也不等同百炼。
2. Coder 官方 AI 产品结构 https://coder.com/docs/ai-coder 及定价 https://coder.com/pricing ：Coder Agents、Agent Relay（Claude/Cursor 等外部 Agent）、IDE 模板是不同路径；可使用客户环境，企业身份/权限/审计、商业支持在其采购范围。不能统一说所有第三方 Agent 都有完全一致控制能力。

另已核实 GitHub 当日第三方 Claude/Codex 是 public preview、适用于付费计划且需组织政策启用：https://docs.github.com/en/copilot/concepts/agent-capabilities/about-agents/about-third-party-coding-agents 。Port 官方说明不能完整 self-host，但可客户侧集成/Agent、特定企业单租户：https://docs.port.io/troubleshooting/general/ 。我们的最终文档会保留这些边界。

宿主目前仍倾向仅做一轮可退出的验证：研发团队跨两类 Agent 的待人工、责任交接、unknown 恢复；一个客户单租户部署、两个认证来源、一条 IM；不卖全面治理、通用算力，也不声称现有底座企业验收已完成。跨人原生审批必须通过来源委托与归因验证，Anyvia 项目权限本身不够。

请批判性复核三件事：

1. 新增 AgentCore/Coder 后，推荐切口是否已经过窄或被覆盖到不值得做？哪些条件下应直接停止，哪些条件才值得试点？不要为了维护首轮结论而硬找差异。
2. “客户自有完整控制面＋保留原生会话＋精确审批/unknown 恢复”中，哪些是可验证差异，哪些只是我们没有验证过的竞品缺口？请避免以未发现文档证明竞品没有能力。
3. 对 90 天验证，只提出最多三项必要修改，包括公平竞品对照与商业退出门槛；不追加功能大全。

不需要再搜全行业；仅核对上面新增官方来源和相关主张。该增补仍只授权研究，未授权产品施工、客户联系、部署或报价。
