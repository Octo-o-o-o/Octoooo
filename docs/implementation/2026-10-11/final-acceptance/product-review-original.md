# 固定候选独立产品验收原稿 v2

结论：**RED（产品历史闭环存在 1 项 P2；不是全部门禁完成声明）**。

## 候选与只读边界

- 候选 `<HOME>/WorkSpace/Anyvia-mac-continuation-20261010`，HEAD `f27613b8215eea28f63de6e77b60a712ac08afc9`。
- 起始 source-4 manifest SHA256 `328280ded7dc8ed4a7a251ea3d026c8164bf15e9ebbf1f8c322f74e938568a23`；2907文件逐项校验，0差异。
- 主持通知 API 派生文档补充，改用 source-5，独立比较仅 `protocol/docs/api/openapi.json` 变更；结束 source-5 SHA256 `85eb6fbb028f2adfe70fef3ee639a6a0e62847ba36c1c2c35f29af195add2492`；2907文件逐项校验，0差异。
- 没有修改产品/原测试/原证据，没有读取真实凭据或 Keychain，没有运行整个 Swift suite。自建测试、配置、日志、截图、冻结制品及所审源码副本仅放 `reviewer-product-v2/`。临时 Gateway 使用公开虚构 fixture 和临时数据库。
- 使用 review accept 和 external-cli-orchestrator 技能。有界 runner 关闭 stdin、保留真实退出码；未运行全仓门禁，不假设 fullgate18 成功。

## P2：暂停 ACP 连接后，未预先收藏的已保存回复失去 Owner 读取入口

**触发**：在 ACP 连接中发送一次请求、读取已保存原生回复，然后暂停该连接并刷新连接；或者后续重新打开页面再查询旧回复。此前没有将回复额外收藏为成果。

**实际行为与后果**：`AcpInvocation` 的请求 ID、preview 和 detail 只保存在组件 state；连接 revision 变化时父组件按新 key 重挂载，原状态被清空。读取按钮只在 preview 存在时渲染，又共享暂停/隔离的 disabled。用户已保存的本地原话/回复没有可发现的持久历史列表入口，暂停一个外部连接会切断旧回复的日常查阅路径。这使暂停/恢复隔离下只读历史的产品验收未闭合；不代表密文被删除，也不要求恢复任何外发、执行或原生文件读取授权。

**位置**：
- `apps/web/src/owner/personal-acp-invocation.tsx:7`：preview/detail 仅组件 state。
- `apps/web/src/owner/personal-acp-invocation.tsx:13`：`preview &&` 决定详情读取入口；fieldset 使用整体 disabled。
- `apps/web/src/owner/personal-connections.tsx:31`：ACP key 包含连接 revision，暂停/移除/恢复隔离使其 disabled。
- `apps/web/src/owner/personal-connections.tsx:40`：History 仅渲染连接版本、状态、名称和时间，不显示调用或正文。

**独立实测**：外置 `reviewer-product-v2/acp-history-repro.test.ts` 从生产 Owner bundle 和真实临时 Gateway 启动，公开 HTTP response fixture 仅模拟 ACP 供应方；实际点选完成唯一 consent→submit→observe/detail，再将连接响应切为 paused/revision 2并点击刷新。要求旧回复读取入口仍存在，实际按钮数0，断言1失败。`history.log`、`history-summary.json`保留退出1；截图为 `evidence-rerun/personal-onboarding-ui/chromium/*/paused-no-history.png`。这是 UI 生命周期实测，不冒称真实供应商调用。

**替代路径证伪**：
- 普通“读取连接历史”只展示连接配置版本，不能读取原问题与原回复。
- 成果页可读取尚可核验的回复文本快照，但 `apps/gateway/src/adapters/sqlite/personal-acp-artifacts.ts:11` 拒绝 paused/removed及 revision变化；`:16` 吞403/404/409，将该来源从列表去除。未提前收藏时没有该成果可读。独立运行 `tests/acp-artifact-expiry.test.ts` 的 T06.919 通过，其中明确验证 pause后来源列表为空；不能把执行/收藏门禁本身放宽来补历史入口。
- `PersonalAcpInvocations.get` 已存在按已知 ID 的读取能力，但当前页面没有持久列表/重选历史 ID 接线。要求用户自行请求API或事先保存ID不能代替实际 Owner 入口。
- 已提前收藏的成果仍可读，这是有限替代，不覆盖未收藏的历史回复。

修复验收应区分本地历史读取与新调用/原生读取/成果重新导入权限；本报告不执行任何修改。

## 实际执行与证据

1. 首轮三浏览器：9文件21项中20 PASS、1 FAIL。WebKit cold onboarding在读取Owner文件时Gateway记录ENOENT，Owner Token定位超时；当时主会话在重建Owner制品。仅记录为构建并发竞争，未认定产品缺陷。
2. 将当前 `apps/web/dist` 完整复制为独占冻结制品，记录35个文件哈希，再运行同一组：Chromium全部通过；Firefox/WebKit各T07.856的标题位置断言失败，y=463.2/463，要求<400。总计19 PASS、2 FAIL。其余ACP完整/截断回复与停止状态、跨页面CAS、目标选择持久化、成果多版本/下载/Office/PDF、备份三入口/目录真实加密上传/隔离恢复/27条归档分页均通过。日志 `browser-rerun.log` 与摘要保留。
3. 上述标题断言失败截图人工查看：390px页面无明显遮挡、裁切或横向溢出，三节点入口位于首次设置前；这是未通过的布局门禁，未据此新增实质缺陷。不得把19/21写成三浏览器全通过。后续门禁是否同样失败由主持单独核对。
4. ACP暂停历史独立反例：1 FAIL，4个非目标测试按名称过滤未运行。失败为预期存在的读取按钮实际0，非环境错误。
5. 最小服务检查：9文件65/65 PASS，0 skipped。包括 `personal-maintenance.test.ts`、`personal-maintenance-managed.test.ts`、`attention/personal-attention.test.ts`、`attention/personal-attention-http.test.ts`、`attention/attention-policy.test.ts`、`personal-mandates-review.test.ts`、`personal-mandate-activation.test.ts`、`acp-artifact-expiry.test.ts`、`personal-device-artifacts.test.ts`。真实摘要见 `node.log`/`node-summary.json`。

## 源码和既有证据核对

- 首次设置数据保管确认、选择Agent、真实往返与可选设置分开；选择产品不自动创建连接或发送请求；历史账户观察与当前受控进程状态文案分开。
- 成果读取按精确版本/hash；保存、下载、修改草案及用量确认分开；修订携带原artifact/version/hash与会话身份。Office只读文字/表格缓存预览与完整排版区分。实际三引擎成果测试通过。
- W11辅助维护UI展示模型/接收方/来源版本/单次订阅或金额上限，并明确只生成待确认候选；未知预算不退、不自动重发。Source有限候选权限明确独立来源或已领取精确资料包，候选不等于本人批准。服务测试通过。
- W12规则/责任追踪/回归与通知权限检查由上述服务HTTP测试覆盖；本lane未另跑attention浏览器或真实push。没有发现可报告的新实质缺陷，不宣称全量通知旅程通过。
- 备份UI把目录标记与认证后水位、隔离副本与当前运行库切换分开；口令提交后清空、未建立独立限制日志不能创建新备份，恢复可准备隔离副本。三引擎该项独立通过；真实Google/Microsoft账户未验。
- 已阅读2026-10-11实网Grok ACP原会话修改、W11真实维护、云备份与native-journeys证据。原会话修改中旧403/未知派发未被新成功抹除；原生回复文本快照未被包装成原生附件。此lane没有重新调用真实模型。
- iOS相机入口检查availability、相机授权、前台及原draft匹配后导入；Info.plist有camera/microphone/speech描述。Android Camera2与CAMERA permission、前台关闭/草稿核对接线；只在companion加入camera permission，display不暴露个人输入入口。iOS/Android成果按精确授权版本读取并校验hash，反馈另存本机草稿；Watch使用系统TextField听写、加密草稿及显式配对手机接续，没有隐式批准。已读模拟器构建、Android core52项及Swift纯值4项成功摘要，未把这些当成真机验收。

## 明确未验/不能由此报告声称完成

- 主全仓门禁、push、日用切换、已安装软件的实际运行状态，不在本lane执行范围。
- 真人5人7天，真机相机/麦克风/系统听写、Watch实际配对/后台/重启、真推送、VoiceOver/TalkBack、真实Office系统查看器。
- 真实Google/Microsoft OAuth账户、配额/撤权；供应商全账号/平台组合与整个首次设置→真实模型→文件→原生设备→原会话修改单一端到端旅程。
- 构建/源码/领域服务/浏览器公共夹具/既有实网证据分别陈述，互不替代。任何后续源码改动需对新候选复核，本原稿不覆盖未来版本。

## 追加：完整回复路径的最小反例

为排除既有浏览器脚本中“随后切成truncated”对复现的影响，进一步删去该分支，直接在完整回复→停止状态仍可见→暂停/revision2后检查历史入口。`history-complete.log`再次得到按钮数0（期望1），退出1；旧`history.log`保留。当前外置`acp-history-repro.test.ts`对应这一更小反例。
