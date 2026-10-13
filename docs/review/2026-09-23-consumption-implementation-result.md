# Usage AI 消耗：首批实施与本地验收

2026-09-23。结论：**CodexBar Claude/Codex + Anyvia Web 首批源码候选已实现，独立代码复核及本地 required gate 通过；默认关闭、未部署、未 commit。** 这不是全路线图、原生设备或常驻服务验收。

Canonical：[完整方案](../plan/2026-09-23-yousage-borrowing-assessment.md)。操作：[启用与回滚](../profiles/usage-consumption.md)。用户已明确只接AI token与参考成本，并续行“按你的建议实施”。参考附件中的指令未作为执行授权。

## 实际变更

- `src/consumption/`：固定CodexBar 0.60.5二进制/hash、严格白名单归一化、微美元金额、独立SQLite快照、单轮采样及取消、失败保留最后好值。请求只读缓存，不启动CLI。来源数值可修正下降，不累加重复快照。
- 网关：新增消费scope/capability与独立GET路由；同时检查strong/work/full、可用设备、明确来源key。滚动90日以服务器当前来源日为边界。OWNER授予消费权限与来源范围；旧协议与未协商客户端不收到新scope/cap。
- 来源身份绑定明确配置根、realpath与dev/ino，执行前后核验。重绑定目录须新dataset并重新授权。Claude首批仅显式配置根的projects，不自动扫描额外Desktop隐藏库；account未知，授权涵盖指定根内多账号历史，不能承诺自动识别账号切换。
- Web Usage新增“AI消耗”标签、7/30/90日、独立工具卡、输入/输出/已观测token与USD参考小计、逐日记录。缺失日及未知金额不补零，不跨来源相加。断线、撤权、切换视图清屏并拒绝迟到响应。适配现有主题与窄屏，SW只缓存静态模块。
- 既有额度页和其他surface不获自动消费授权。启用需操作者配置环境及OWNER明确授权，当前未修改任何真实设备权限。

## 独立复核及修复

由当前宿主实施；fresh reviewer `/root/consumption_plan_review`（gpt-6-astra / medium）只读复核范围内增量，没有实施或代跑测试。方案复核记录见 [方案问题处置](2026-09-23-consumption-plan-review.md)。

| 发现 | 处置与证据 |
|---|---|
| P1 实际根目录更换后旧key可能沿用 | 冻结子进程根配置，绑定realpath/dev/ino，前后核验；symlink运行中切换拒收、目录替换/重启新key测试 |
| P2 未计价零被显示为真零 | 无priced或混合coverage零保守null；纯已计价零保留0；对照测试 |
| P2 降级设备无法被OWNER暂停 | 仅扩权/重新启用检查准入，允许暂停/缩权；真实旧WS认证降级的管理回归 |
| P2 金额遮罩跳过非法输入验证 | 先costMicro校验再遮罩，负数/Infinity/字符串/超限反例 |
| full gate发现旧语音双连接被新cap指纹影响 | 仅持consumption:view的设备才纳入消费cap/协议指纹；其他设备保留既有行为。未修改旧语音测试或放宽等待 |

最终独立源码结论：所审消费增量无剩余阻断性发现。最后定界复核确认scope新增/撤销仍因scopes/generation失效，消费设备能力降级仍受指纹与HTTP检查约束。reviewer未运行门禁，不将其只读结论冒充测试或部署证明。

## 可核验结果

1. 定向数据/权限：`implementation-focused-2.log`，11例通过，退出0；最终金额非法反例随后纳入完整gate。
2. 定向Chromium：`implementation-ui-2.log`，3例通过、58例因`-t consumption`未选中。覆盖来源隔离、7/30/90、quota-only不发请求、真实OWNER撤scope和断线下迟到响应。最终全量浏览器消除了定向未选中的边界。
3. 最终 `pnpm gate`：`artifacts/usage-integration/implementation-gate-2.log`、`implementation-gate-2-summary.json`；退出0，126.388秒。lint、typecheck、77文件1441测试通过；Chromium另2文件61测试通过；e2e与build通过。两套包含重复执行的browser-ui案例，不能将1441+61称独立案例数。最终摘要没有skipped/todo，未开启测试级retry。
4. 首轮gate退出1（54.188秒），保存于`implementation-gate.log`：本任务源码备份被Vitest当成测试文件、以及上表语音兼容回归。备份改`.before`后保留，未改变测试发现规则；修复指纹后完整重跑成功。首次失败不是抹去的“绿灯”，也不是无证据归为flaky。
5. 真实读取：`product-live.ts`运行产品ConsumptionService + 固定现有CLI，使用独立SQLite，不启动常驻网关。`product-live-summary.json`退出0，36.146秒。最近30日Codex、Claude各26个有记录日；均available/revision1/Asia/Shanghai。Codex来源cost coverage partial，Claude来源cost complete；二者history仍unknown，不将缺失日视为零。验证来源key过滤、日期范围和DTO无本机路径。真实金额保留在ignored `product-live-QF000B/facts.private.json`，未进入提交文件。
6. UI截图：`test-results/consumption/chromium-desktop.png`、`chromium-mobile.png`，宿主已查看。使用合成110 token/$0.12 fixture，非真实账单；390px无横向页面溢出。真实来源服务验证与合成浏览器验收是两条证据，不宣称已在常驻实例看到真实金额。

## 候选与后续

用户既有工作树大量未提交修改已保留。14份本任务编辑前文件副本位于ignored `artifacts/usage-integration/implementation-baseline/`，后缀`.before`防止被测试发现；新文件及本任务增量未覆盖其他TTS、Feishu、硬件工作。固定候选HEAD + `git-diff-v1`见ignored `artifacts/usage-integration/implementation-candidate.json`（在本报告及索引收尾后生成，包含整个dirty工作树，不代表无关增量已审）。

未执行：commit/push、常驻网关重启、live配置或设备授权、部署；YoUsage exporter与来源切换P4；原生端及真机P5；Windows/Linux运行、跨DST真实历史对拍、价格准确性及完整历史审计。现有CodexBar可能更新自身读取缓存，“只读来源”不等于其缓存零写入。YoUsage源码、账本和回填未修改。
