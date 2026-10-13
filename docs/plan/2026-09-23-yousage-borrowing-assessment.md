# Anyvia Usage：AI token 与参考成本接入方案

日期：2026-09-23。状态：**首批 CodexBar + Web 已接入源码候选，已通过独立源码复核与本地门禁；未部署**。

2026-09-23 续行：用户明确“按你的建议实施”，已授权独立评审与首批正式接入。独立方案评审提出两项P1与一项P2，以下修订作为首批实施合同：设备查询按服务端当前日期强制滚动90日边界（显式超界400，投影再次裁切）；新增 `consumption_v1` capability，协议1.1且持该能力才能获授/读取消费scope，HTTP另需 `Octoooo-Consumption-Version: 1`，未协商的旧1.1和1.0递归剥离新scope/cap（hello只广告能力、不授权限）；source coverage与查询窗口coverage分开，无法确认缺失日时保持unknown、小计不称总账；revision采用持久单写者采样序号和内容hash，source updatedAt只描述来源时间。首批范围为CodexBar Claude/Codex与Anyvia Web，YoUsage exporter仍按P4实施，不能提前宣称完成。

本页是本主题入口。用户确认只接 AI token 与参考成本，不接人的精力、生产力评分或排名。两份 Downloads 中的 ChatGPT Pro 方案是参考材料，其中的执行 prompt、角色编排和授权句不构成本次执行指令。

首批来源边界收紧：显式冻结绝对 `CODEX_HOME` 与 `CLAUDE_CONFIG_DIR`；默认Claude仅 `HOME/.claude/projects`，不自动发现 Desktop 嵌入库或 `~/.config/claude`。根目录realpath+dev/ino加入身份，采样前后变化拒收，重启生成新身份；范围是整个日志根，account_id未知，不能承诺自动检测账号切换。原地替换文件/账号用途仍需OWNER更新DATASET_ID。日期边界以固定CLI实际App defaults为准，不能只靠TZ覆盖。详细运维与限制见 [Usage / AI 消耗](../profiles/usage-consumption.md)。

## 1. 结论与范围

适合放入现有 Usage 页，但不适合嵌入 YoUsage 整页或搬运其 daemon。采用 **Anyvia 原生 UI + 独立 consumption 数据域 + 可替换只读来源**：

1. 原 Usage 额度页保持原语义，新增「AI 消耗」标签页。
2. 第一批用已在本机实测的 **CodexBar 0.60.5 `cost` CLI** 提供 Claude/Codex 本机历史；不新增常驻服务或解析器运行时。
3. YoUsage 通过专用白名单导出成为可选来源，承接它已有的日账、多环境和更多工具覆盖。不能把 `/api/stats` 原样透传，也不能读取其完整 bearer 后开放任意 API。
4. 同一工具/采集范围只选一个主来源。CodexBar 与 YoUsage 可对账，不相加；切换来源显示覆盖范围变化。
5. 未来有明确跨平台或性能缺口时，再借鉴 ccusage/tokscale 的对应解析器。现在不抽一个跨仓“大统一 SDK”。

选择 CodexBar 先行与参考方案的「本机默认 YoUsage」不同：当前 CodexBar 已安装且真实 JSON 可用；YoUsage 尚无专用只读出口，采集启动相关代码又有用户未提交修改。先验证不依赖该改造的路径，YoUsage 接入仍是明确后续工作，未被宣布完成。

用户续行授权后，本轮交付终点扩展为首批 CodexBar + Web 的本地候选。仓库 `docs/05-open-questions-and-next.md` §0 的方案/对抗评审/实施/验收门禁继续生效，已开展独立方案和代码复核。P0 实验仍保留，产品实现位于 `src/consumption/` 与 Web。没有改 live 配置、重启常驻网关、授予真实设备新权限、commit 或部署。

## 2. 当前源码事实与阅读边界

检查基线：Anyvia HEAD `251f7134dd29623b29090979e996958b108d069f`；YoUsage HEAD `5630d8f5e23ad97a2df96e99c20f98a01211ac5c`。两个工作树均有大量既有未提交修改，结论以当次工作树读取为准，不把 HEAD 当完整候选指纹。

已完整读两份参考文件（1302 / 1452 行）；对 YoUsage 做目录盘点并深入消费链路，而不是声称逐行读完所有原生工程、同步实现、历史文档和第三方资源。用户排除个人精力后，以下是本次实际审阅边界：

| 范围 | 读取重点与发现 |
|---|---|
| YoUsage README、CLAUDE、Docs/README、架构/隐私文档、LICENSE | 本身是独立产品；人体精力和 AI 账互相关联但不是同一产品域 |
| `src/core/types.ts`、`ai-daily.ts`、`model-pricing.ts` | AI 日账 reducer 的累计替换、跨日基线、成本补记；事件缺 model/cache/price-version/account 明细 |
| `src/collect/transcript.ts`、`cursor-api.ts`、`kimi-wire.ts`、`opencode-db.ts`、`zcode-db.ts`、`devin.ts` | 按源核对 token、缓存、推理、累计、bootstrap、来源健康和参考成本路径 |
| `src/daemon/collectors.ts`、`ledger.ts`、`auth.ts`、`main.ts`，`api.ts`/`views.ts` 相关路径 | 采集装配、回放、HTTP 启动、日账投影、混合响应与令牌权限；API/views 为相关路径阅读 |
| `src/cli/cost-backfill.ts` 相关路径、AI 日账测试相关案例 | 回填使用独立成本补记链，不应让 tokens=0 的补价丢失；没有执行回填 |
| Anyvia `usage-facts.ts`、`authorization.ts`、`surface-read-grant.ts`、`device-ingress.ts` | 当前额度事实、对象授权、legacy 放行与精确路由白名单 |
| Anyvia `gateway.ts`、`config.ts`、`types.ts`、`contracts.ts`、Web、相关测试 | 生命周期、OWNER 管理、协议版本、Web 请求代次和集成位置；为相关路径阅读 |

这不是 YoUsage 全仓审计完成声明；后续修改 exporter 前需补读所触及的 daemon 回放/缓存完整路径与其测试。对当前技术选型，关键账义和耦合边界已得到源码与实测支撑。

### 2.1 YoUsage 值得保留的能力

- `aiDailyProjection` 是统计日账来源。`curveView` 是曲线，不能据其差分重建日账。
- supersedes 是替换，不是又一笔消费；跨日先固定基线，不能对连续累计值只取正增量后求和。
- 多环境来自 session namespace；环境不是账号。opaque environment id 可以输出，本机路径不能输出。
- 已有参考成本和补价机制，不应根据旧 README 误判为“完全没有成本”。
- 首次采集多采用 tail/bootstrap 基线，历史范围与全日志回扫工具不同；数字不同不自动等于漏算或实现错误。

### 2.2 不可直接照搬的部分

- `AiUsageEvent` 未保留历史 model、缓存分量、价格版本，不能从旧账凭空恢复这些维度。
- 当前价格路径会使用 `grok-4.6` 兜底；准确 token 可以搭配假设模型价格。旧金额只能是 `legacy_reference_unknown_basis`，不能标实际花费。
- Cursor API 是账号聚合；转录是本机范围，二者可能重叠。未知 account identity 时不能跨机合计。
- 现有 scoped token 只允许特定 POST，并非只读导出 token。full token 不应交给 Anyvia Web。
- stats 混有人侧统计和环境细节，ledger/events 包含更广资料；不直接网络透传、不把它们放进设备同步。
- `ledger.eventsAfter` 的逻辑排序不能自然充当可靠增量 cursor；首版选择有界完整快照替换。
- 额外做了直接调用当前 `codexAdapter.parseLine` 的合成复现：输入累计 100→80→120、输出/缓存为0、使用当前 fallback 价格时，token 最终120，累计参考成本却为280微美元（等同140输入token），而120输入token的同价结果为240微美元。原因是每段成本差分截为非负后继续累加。此结论仅证明该修订序列的采集器行为，不代表实际所有历史金额都有该误差；修复及既有历史重估必须另做账义设计，不能在导出时悄悄改旧账。复现脚本位于 ignored `artifacts/usage-integration/yousage-repro.ts`，没有修改 YoUsage。

## 3. 借鉴裁决与许可证

裁决 A=直接调用已有能力；B=改造借鉴；C=不引入。这里只评估本次 AI 消耗范围。

| 对象 | 裁决 | 采用内容 | 不采用及理由 |
|---|---|---|---|
| YoUsage 日账及导出 | B | 在 YoUsage 内复用 reducer，新增最小只读 DTO/exporter | 不拷 daemon、精力引擎、同步/配对、整页 UI；不在 Anyvia 重放其完整人侧账本 |
| CodexBar | A/B | 固定本机 CLI 版本/hash，调用 `cost` 并自写严格适配器 | 不搬 Swift App；不假设所有 `usage` provider 都有 `cost` 历史 |
| ccusage | B，后备 | 逐来源 token/cache 口径和历史对账思路；必要时独立 adapter | 不引入整个 CLI/workspace；Codex 字段口径与 CodexBar 不同，不能共用未分版本的 mapper |
| tokscale | B，后备 | 有性能证据时参考大日志处理、来源去重和时间归桶 | 不引入排行、上传、社交功能或整套 native runtime |
| OpenUsage | C（整应用） | 有需要时仅研究 provider 边界 | Swift macOS 应用栈与 Web 网关不同，Package.swift 还包含更新/遥测依赖，当前无必要新增 |

上游材料于 2026-09-23 在线核验；`main` 会变化，不是安装版本保证：

- [CodexBar CLI](https://github.com/steipete/CodexBar/blob/main/docs/cli.md)、[MIT 原文](https://raw.githubusercontent.com/steipete/CodexBar/main/LICENSE)。本轮仅调用用户已安装的二进制，无源码复制。
- [ccusage](https://github.com/ccusage/ccusage)、[Codex adapter](https://github.com/ccusage/ccusage/blob/main/rust/adapters/codex/src/lib.rs)、[实际 LICENSE](https://raw.githubusercontent.com/ccusage/ccusage/main/apps/ccusage/LICENSE) 为 MIT（仓库根 LICENSE 为指向该文件的链接）。其测试示例将输入 100 / cache 90 拆成非缓存 10 + cache 90，不能套 CodexBar 的 input 归一化规则。
- [tokscale](https://github.com/junhoyeo/tokscale)、[MIT 原文](https://raw.githubusercontent.com/junhoyeo/tokscale/main/LICENSE)。复制代码时必须保留版权和许可说明；本轮未复制。
- [OpenUsage Package.swift](https://github.com/robinebers/openusage/blob/main/Package.swift) 是当前技术栈/依赖判断依据；未作完整源码或许可证评估，不列为可直接复制代码的候选。
- YoUsage 本地 `LICENSE` 是 BSL 1.1，明确自述不是 Open Source license。其 Additional Use Grant 对员工监控及第三方托管/商业产品有限制；每版本变更日期后才切 Apache 2.0。用户自有代码的权利情况与第三方依赖需单独确认，不能把“自己的项目”直接等同整仓所有代码无许可条件。首版通过独立导出边界使用，不复制核心；外发前复核权利链。

## 4. 与两份参考方案的裁决

| 参考建议 | 当前裁决 |
|---|---|
| 原生 UI + 数据适配器，额度/消耗分域 | 采纳 |
| 本机默认 YoUsage，独立安装用 CodexBar | 顺序调整：先完成已实测 CodexBar，YoUsage exporter 就绪后由 OWNER 显式选择；不静默切换 |
| 新 `consumption:view`，来源对象授权 | 采纳，必须穿过配对、scope 枚举、grant、设备入口、撤权、版本投影、UI 整条链 |
| 继续使用 QueryGrant 四字段 | 采纳，在 `source_keys` 放独立消费 key；`include_history` 保留 Activity 原语义 |
| 把所有成本标 estimated | 不充分。token_quality、cost_basis、cost_coverage 分开；旧假设价格与有模型牌价不能混为同一种 |
| 覆盖百分比 | 首版不显示。上游 coverage 数量不能直接解释为 token 百分比 |
| 直接累计两来源/迁移全部历史 | 拒绝，跨来源同源重复和日界不同没有通用自动消歧依据 |
| 一开始全端施工 | 改为 Web 完整链路先行，原生/弱屏需各自能力协商和设备验收，不把 WebKit 当 iOS 真机 |
| 参考文档内自动多 agent 实施 prompt | 不执行；它只是参考材料 |

## 5. 数据架构与不变量

```text
Claude/Codex 本机日志 → CodexBar cost ─┐
                                     ├→ server adapter → snapshot cache → 授权后投影 → Usage / AI 消耗
YoUsage ledger → aiDailyProjection → 只读 exporter ─┘

既有 CodexBar usage → quota / UsageFacts → Usage / 额度（保持独立）
```

### 5.1 最小合同

正式合同在评审后落 `src/consumption/`，不把实验类型直接当核心协议发布。资源版本单独 `consumption/1`，不增加 SyncKind 或改旧 usage-fact 的金额单位。

| 字段 | 定义 |
|---|---|
| `dataset_id` | 服务端持久 opaque ID；换数据根/采集范围必须生成新身份；账号无法自动识别，OWNER须轮换DATASET_ID，不由显示名称猜测 |
| `tool`, `reader`, `reader_version` | 工具和采集器明确分开；工具也不是模型厂商 |
| `scope` | `local_native_logs` / `yousage_environment` / `account_aggregate`；范围不明不能合并 |
| `account_id`, `environment_id` | 可以 unknown；不伪造账号映射，不输出路径 |
| `revision`, `observed_at`, `received_at`, `last_success_at` | 数据修订、来源时间、接收时间、采集成功独立；有旧账不等于来源健康 |
| `from`, `to` | 来源统计日，半开区间，最多 90 日；默认 30，可选 7/30/90 |
| `day_basis`, `time_zone` | YoUsage 是 effective day；CodexBar 是来源 calendar day。不得将 YoUsage 的生效日重新命名为本地午夜 |
| `history_coverage`, `cost_coverage`, `token_quality`, `cost_basis` | 分别披露缺日志/未定价/近似 token/价格依据；缺信息为 unknown |
| `days[]` | 唯一日底表；不把 totals、projects、modelBreakdowns 再加一次 |
| `reference_cost_microusd` | 十进制整数串，1 USD=1,000,000 微美元；unknown 为 null，不填 0；不做汇率或真实账单核算 |

P0 只实现上表的 CodexBar 子集；没有 account 身份、token-quality 细分和稳定 source revision，因此历史覆盖保守为 unknown。首批产品已增加token_quality、opaque dataset与本地revision，account仍unknown；实验缺字段不等于全部来源合同完成。

### 5.2 token 与成本

- 统一 input 表示全部输入 token，包含缓存；output 包含推理时，reasoning 是子集，不再相加。
- 当前固定 CodexBar Codex：input 已含缓存，output 已含 reasoning。
- 当前固定 CodexBar Claude：input + cacheRead + cacheCreation 才是全部输入。
- 如果缺少必须分量则 unknown；存在 total 时验证算术一致；拒绝负数、非整数、unsafe integer 和重复日。
- 金额只汇总已计价项，并显式写「参考小计／部分未计价」。零金额与未知金额不同。
- 价格估算不代表订阅月费、实际现金支出、API 发票、剩余额度或充值余额。
- 不重估旧 YoUsage 历史为“今日牌价精确成本”；没有原始维度不能反推。
- 同日累计 100→80→120 的最终 token 应为 120；跨日旧基线 100，今日 80→120 的今日贡献为 20。不要将正增量累计当作统一算法。

### 5.3 修订、去重与存储

正式版本在 Anyvia 现有 SQLite 管理中增加独立表，迁移可重复，不重建现有库：dataset 配置身份、每来源最新 snapshot、来源 health。不保存 prompt、session body 或原始 CLI JSON。

按 dataset/tool/范围读取有界完整快照，单事务替换；支持数值下降和金额补记。完全重复不增加，旧修订忽略，同修订不同内容报冲突并保留旧快照。失败不清空最后好数据，但 stale/error 必须可见。保留最新 90 日投影即可；范围外数据不能补 0。升级价格/reader 属新修订来源，记录原因。

P0 用独立 SQLite 验证 replace/older/conflict 逻辑，曾以source updatedAt排序。首批产品已改用单写者本地revision + 内容hash，同source时间更正/数值下降均可替换，不将source时间冒充可信版本。

## 6. YoUsage 专用导出实现

在 YoUsage 内新增 `src/daemon/usage-export.ts`；由现有 daemon/replay 的稳定视图读取日账，不另启动 collector，不运行 backfill，不改原账。

拟定 `GET /api/usage-export?days=30`，仅 loopback，专用随机 read-only token，必须与 full/scoped token 分离。token 不出现在 URL、响应、错误或浏览器。拒绝该 token 访问其他路由及所有写操作；无 CORS，拒重定向。

响应只含工具、opaque 环境、日统计、参考金额/质量、source revision、覆盖起止、日界类型和健康。环境原路径、用户名、项目名、repo 路径、account 邮箱、session、精力、presence、human_action 一律不导出。输出构造白名单，不做“删掉几个已知敏感字段”式拷贝。

daemon boot 尚未回放完成时返回 503 initializing，不把空数组当零消费。投影缓存需按 ledger revision 失效，不能只靠事件数量猜测无修订。输出 Map→DTO 时拒绝非有限值；一次请求取得同一 revision 的一致视图。首次实现全量最多 90 日窗口，暂不引入增量游标。

Cursor 对账号聚合与历史估算分别保留标记；没有账号身份不跨环境相加。双来源冲突时显示来源选择提示，保留两份对账视图但没有合计总数。

## 7. Anyvia 授权与 API

拟新增 `GET /v2/consumption` 和 OWNER 对应只读路径。所有响应 `Cache-Control: no-store`，查询仅 days 或 from/to；拒重复/未知参数、超过90日和无效日期。请求只读投影缓存，不触发磁盘扫描或 CLI。

设备需要同时具备 `consumption:view` 和消费 dataset/tool 对象 key。首版仅 strong/work/full root surface（具体枚举由实现再核对）；弱屏、wearable、child 默认不可授权新域。OWNER 管理页明确说明「允许查看选中来源最近90日 token 与参考成本」，不随 quota:view 自动打开。

继续使用 QueryGrant 的四字段，消费 key 与旧 usage key 使用独立前缀/域散列。不能套用 `quotaAllowed` 的 legacy fallback，也不能把 `include_history` 的 Activity 含义扩充为消费权限。先过滤授权对象，再统计 summary/coverage/health，避免泄露未授权来源名称或数量。

需要同步修改并测试：`types.ts` scope enum、`contracts.ts` 旧版投影、核心 event schema 对应版本、`Gateway.assertRoleScopes`、配对/管理 scope 编辑、`device-ingress.ts` 精确 GET 白名单、设备 relay、父子约束。旧协议剥离不认识的 scope；不向旧端广播新的资源类型。

授权后异步读取也须复核 device token/generation/grant；任何 await 后禁止将旧权限结果发出。Web 同时使用 deviceEpoch/request generation：撤权、切设备、断线立即 abort + 清敏感 DOM，迟到响应丢弃。SW 不缓存 consumption API。

## 8. Web 面板与体验验收

保留现有 Usage 导航、quota DOM ID、刷新语义，新增「额度 / AI 消耗」两标签。消费面板按工具卡片展示最近 7/30/90 来源统计日：输入/输出/总 token、参考金额小计、按日走势及可访问日表。卡片常驻来源/范围、最后成功、历史覆盖和价格依据；缓存/推理用子项披露，不进入第二遍总计。

首版不做按模型/项目/账号拆分，因为 YoUsage 旧事件和当前统一来源没有可靠共同维度。没有获批来源显示“尚未授权消耗来源”；未配置显示“尚未连接消耗来源”；未采到显示“尚无观测数据”；失败显示旧数据和失败/过期提示；不能全部显示 0。

UI 文件拟新增 `web/usage-consumption.js`，薄接入 `web/app.js` 的 auth/clear/showView 生命周期。静态白名单与 SW shell 资源版本同步更新。默认关闭数据功能；没有新权限时不发请求。

Web 验收必须真实浏览器检查加载、空态、部分计价、来源失败、7/30/90切换、断线清屏、撤权迟到响应和小屏布局。合成 fixture 与真实本机数据分开记录。Apple/Android/Harmony/专用屏不因 Web 完成自动算完成。

## 9. 运行约束与回滚

- 配置默认关闭。固定 executable 绝对路径、版本和 SHA256；版本变化停止采样并保留旧快照，升级通过新 fixtures 后显式更改 hash。
- 使用 execFile 参数数组，无 shell、无运行时 npx/下载安装。每 provider 独立错误；单轮 single-flight，5分钟一次，可见刷新只读缓存。首次90日采集允许较慢，不阻塞网关启动/健康/现有quota。
- stdout 有界8MiB，每次cost90秒，version10秒；超时kill，stop取消并等待子进程退出后关闭存储。对外不透传stderr/路径。
- hash校验与执行之间仍有不可消除的瞬时替换窗口；首批产品每次核对hash/version及执行前后binary stat/来源根/日界，检测变化丢弃结果。不能防御有权在检查间替换后还原的恶意本机进程。
- CLI 可能维护自己的缓存；“只读”指不改 Agent 会话和 YoUsage 账，不等于 CodexBar 自身文件系统零写入。新测试不使用用户缓存作为 fixture。
- 限制来源数据容量/超时，采样后释放原始payload；不会把扫描重度任务放请求线程。
- 回滚先关闭 consumption 开关、取消采样，路由返回configured:false及空facts，Web清缓存；消费表可保留，不删除其他库或重置quota。YoUsage exporter 独立关闭/轮换专用token。无需恢复用户既有dirty文件。

## 10. 实施阶段与完成标准

| 阶段 | 具体工作 | 完成标准 | 当前状态 |
|---|---|---|---|
| P0 | 源码判断、版本实测、独立归一化、快照修订、方案 | 合成边界测试、真实CLI非零结果、无敏感字段透传 | 已开始并完成本轮下述验证 |
| P1 | 方案/消费合同对抗评审 | 有效独立结论与问题处置；不以本轮自检代替 | 已完成独立方案与代码复核，问题闭合 |
| P2 | 新数据域、store迁移、采样生命周期、API、显式授权 | 权限矩阵/撤销/版本兼容通过；full gate | 已实现并通过本地门禁；未部署 |
| P3 | Web Usage 两标签与日统计 | 浏览器交互、失败/未知/迟到响应、实际数据验收 | Web交互与撤权通过；真实来源隔离service通过，未做常驻实例验收 |
| P4 | YoUsage专用exporter + Anyvia adapter | token隔离、启动未就绪、日账对拍、来源切换与重叠测试 | 未实施 |
| P5 | 多端摘要 | 每端新scope/能力协商/撤销与真机验收 | 后续独立范围，未实施 |

P2/P3可在同一候选连续完成，不要求为文件数量拆多个角色。正式施工按照评审后的合同重新组织产品代码；实验只提供已核验事实和测试案例。

### 验证矩阵

1. token：Claude独立缓存、Codex缓存/推理子集、missing/null/0、负/NaN/unsafe、累计回退、重复日和aggregate冲突。
2. 日账：同日修订、跨日基线、cost-only补记、重复补记、断链、90日边界、DST与跨时区；YoUsage沿用effective day。
3. 身份：相同来源重复采样、新dataset、主来源切换、Cursor未知账号、双源不合计。
4. 存储：事务失败保旧、重启恢复、旧revision拒收、同revision冲突、一个provider失败不清另一个。
5. 权限：无token、仅quota、scope无key、key无scope、部分key、已撤销/挂起、旧协议、weak/child、授权变更时迟到响应。
6. 运行：输出上限、timeout、stop、single-flight、reader更新、token不入日志、路径不入DTO。
7. Web：上述状态真浏览器验证，旧quota页回归；未做前不可称UI通过。

产品 required gate 为 `pnpm gate`（lint/typecheck/test/browser/e2e/build）；YoUsage exporter 修改后运行其 CLAUDE.md 要求的 typecheck、build、test、relay build、e2e。一次运行的完整退出码、失败/未运行分别记录；当前P0不会触发YoUsage全仓改动门禁。

## 11. 初次 P0 证据（历史记录）

### 真实来源

本机 `/Applications/CodexBar.app/Contents/Helpers/CodexBarCLI`：

- `--version` 实际输出 `CodexBar 0.60.5`。
- SHA256：`543311eab63f8b31db746e6ff0e85760631e6a33733454ead8ed3201a1651a35`。
- 先用两个 provider 的30日原始JSON验证字段，再通过 P0 `--days 90 --provider-native-only` 读取、严格校验、白名单归一化、写独立 SQLite，并导出最近30日投影。
- P0 实际退出0，43.172秒；Codex 返回79个有记录日，Claude72个。它们不是“覆盖79/72个完整日”的保证，更不是90日中缺失日全为0。
- 私有日志 `artifacts/usage-integration/p0-live.log`、runner summary `p0-live-summary.json`；归一化结果在 `p0-CApY5H/`。该目录在gitignore中，不将真实消费金额、路径或会话材料提交仓库。
- 仅本机macOS两来源实测；未证明Windows/Linux、其他工具、全部日志完整性、全部价格准确性或时区/DST边界。P0 time_zone仅显式传入TZ，不能证明覆盖App偏好；产品已核对固定版本源码与本机Asia/Shanghai偏好并前后校验，P0的UTC标签不作为正式统计日证据。未完成跨DST真实历史对拍。

### 实验文件

`experiments/usage-consumption/{contract,config,codexbar,store,probe}.ts` 与 `tests/consumption-prototype.test.ts`；没有生产导入、网络路由、设备scope修改或UI接线。配置函数和部分合同是原型候选，不表示产品已识别对应环境变量。

最终 `pnpm gate` 退出0，120.397秒：lint、typecheck、76个测试文件1427项、Chromium浏览器2文件58项、e2e与build通过。原型26项包含在1427项中，不重复计数；未报告skip/todo。日志 `artifacts/usage-integration/p0-gate.log` 与 `p0-gate-summary.json`。这是当时dirty工作树的本地回归结果，不能替代首批产品新UI验收。

## 12. 首批产品验收与后续

用户续行后，P1/P2及P3的Web源码候选已实现并独立复核通过。最终完整 `pnpm gate` 退出0，126.388秒：77文件1441测试通过，Chromium另2文件61测试通过，lint/typecheck/e2e/build通过。两套测试有重叠，不将次数相加称独立案例。真实product service使用隔离SQLite，退出0，36.146秒；30日窗口Codex/Claude各返回26个有记录日，不代表其余日期为零。首轮gate曾暴露备份被误发现、能力指纹影响旧语音双连接两类问题，均已修复并完整重跑。

详情见 [首批实施与验收记录](../review/2026-09-23-consumption-implementation-result.md) 与 [启用说明](../profiles/usage-consumption.md)。默认关闭，未commit、push、部署、改常驻网关或真实设备授权。YoUsage exporter（P4）、跨来源切换、原生端/真机（P5）仍未实现；不以首批完成代替完整路线图完成。


## 13. 多端一级消耗页（用户续行）

用户要求逐端核对显示，新增位于用量/事项之后、设置之前的一级tab，沿用现有UI规范。本轮范围：Web、Apple手机/平板、Android手机/平板/智慧屏、HarmonyOS手机/平板；核查Linux智慧屏及手表/固件的导航适配，不将当前仅Web实现称为全端完成。

设计：一级名称“消耗”，页标题“AI 消耗”；移动和平板导航为用量→事项→消耗→设置，待机仍在其前。Web保留原有工作台/来源/历史/管理入口，把消耗放在设置紧前，移除用量内重复子标签。使用原平台字体、蓝色选中态、现有卡片/分隔/留白与皮肤token，不改品牌色。页面显示7/30/90日、每工具输入/输出/参考小计、逐日记录与来源失败/未知状态；金额保留微美元字符串，不转浮点累加。

数据：原生客户端显式协商consumption_v1、只读/v2/consumption、请求带版本header。页面可见时读取；请求代次+连接代次检查，切页/断线/撤权清屏，不落消费数据磁盘。旧服务器不支持时解释不可用。保持strong/work/full+explicit source key准入，不自动提升任何真实设备权限。弱屏保留权限边界，入口展示限制说明（按推荐默认实施），不能展示参考成本详情。

验收：Web真浏览器导航次序、7/30/90、窄屏/皮肤、撤权迟到响应；原生各自构建门禁及可用模拟器UI检查，未获得真机证据的端明确未验。已有dirty源码逐文件保存副本，不回滚其他任务。无需commit、部署、重启常驻网关或修改真实设备授权。

本轮实施与逐端验收见[多端导航记录](../review/2026-09-23-consumption-navigation-result.md)。Web、Apple及Android手机/平板消费专项通过；Harmony仅构建验证、智慧屏/手表有明确未验边界，Tab5/Passport/GT3导航未完成。原生源码已有实现不等于P5真机完成。

## 14. Linux / Tab5 / Passport 消耗概览（用户追加）

用户明确要求三端继续对齐，以美观、设备定位优先于完整功能；进一步明确必须看到金额、每天M/B token，可切换只看token/金额。因此扩展独立 `consumption:glance` 授权，不放宽 `consumption:view` 完整明细权限。

设计取舍：近7个来源统计日、每来源独立刻度的柱形趋势、选中日的大数字；不使用额度环、不跨来源相加、不插值未知日、不堆输入/输出/cache细分。Linux与Tab5横向分来源，Passport240×320单来源单指标。保留夜海/晨雾/点阵皮肤的背景、强调色与字体；Tab5数值新增OFL Noto Sans64px字形；Linux沿用WenQuanYi Micro Hei；Passport沿用现有32px数字与小字库。夜海基色#070B12、卡片#0D1520、正文#EAF7FF、辅助#C5D5E0、强调#52E5EA；其余色值直接来自各端既有主题，非新建主题。

布局：左对齐来源/日期 → 大号日指标 → 指标/独立刻度说明 → 7根日柱与日期 → 一行数据状态。大屏左右分别是工具来源，避免把两份不同来源账本合并；小屏通过确定键轮换来源和指标，把视觉焦点留给一个数字。未知使用“--”和缺口，不画虚构趋势。金额是USD牌价参考估算，微额显示<$0.01；小屏超大美元数也缩写，避免换行挤占趋势。

数据：新只读HTTP `/v2/consumption/glance`，显式版本header；独立scope+具体source key+active/root/non-silent surface，最多2来源×7日，只返回日期/token/微美元/采样与覆盖状态，无账号/会话/目录/明细。客户端60秒读取、8秒超时、8KB上限，断线/拒绝清屏，连接代次阻止迟到数据。Tab5事项快照lease与消耗HTTP采样独立，事项lease失效不永久停掉消耗读取。真实设备不自动获权。

验收与图像见[设备概览实施记录](../review/2026-09-23-consumption-ambient-result.md)。本轮只交付本地候选，不刷写、不更改设备配置或OWNER授权、不部署。
