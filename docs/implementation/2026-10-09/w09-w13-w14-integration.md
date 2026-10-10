# W09、W13、W14 正式集成检查点

2026-10-10，基线 `4da517834f5edcc5da69f031566acd5913edc1ea`。这是进行中的源码集成，不是统一候选验收、签名 RC 或上线。

## 合并与恢复证据

`evidence/w09-w13-w14-integration/latest.json` 指向六个不可变原始/修复 ZIP 及 root 合并归档，分别记录 SHA-256。正式应用前核对全部120路径原内容；逐路径写入日志、三方合并记录、修复接入和正式文件哈希均在归档内。原始输入保持不变。现有用户 `design-demos/`、计划输入、日用环境和数据未纳入本批修改。

正式集成保留了 OpenCode sole Dispatch、原生本人请求身份与历史、Codex Linux 独占进程/配对隧道/固定试运行、运行写者租约及冷恢复监督器。独立审查修复了 OpenCode 旧实例重入和已删除行中的 Case 密文、Linux 关闭等待与有界安全清理、异步关闭拒绝未观察、Store 初始化失败时租约释放。各自原始红例、修复测试与局限保留。

root 额外修正：10份 schema 镜像只统一 LF（JSON内容不变）；W13 原始修复包中的开发相对 import 映射回正式路径；旧 Codex 测试改为正向协议收窄；状态查询界面按原生身份类型匹配，明确 OpenCode 暂不支持该查询；子进程 CommonJS 测试配置限定到确切文件。MCP 浏览器测试按真实新版导航进入。

## 当前验证

- 正式服务 `20261010T014907654326Z-w09-w13-w14-formal-services`：25文件68项通过，源码/制品稳定。
- API 首次因 CRLF 规范失败，LF修正后 `20261010T014631487741Z-w09-w13-w14-formal-api-lf` 通过；API生成文件变化属于预期。
- 正式 build `20261010T014719333874Z-w09-w13-w14-formal-build` 通过；Owner体积警告仍保留，未通过完整性能验收。
- lint 第二次通过；types 先后发现旧测试、旧状态查询页面遗漏新增协议，已修并重验中。所有失败均保留，不能挪用候选虚拟目录的通过替代全仓检查。
- 浏览器 `20261010T015505682826Z-w09-w13-formal-browser`：7通过、4失败、4跳过。三项MCP失败为旧导航路径；Firefox OpenCode预览按钮点击稳定性超时未定位。该检查期间 root 修改状态查询源码，sourceChanged=true，不能作为精确最终候选证据。跳过包含仅Chromium支持的软件WebAuthn旅程，非实体认证器证明。

## 未关闭边界

OpenCode 默认缺 OS 隔离时拒绝任务；Linux隔离、精确模型/接收方/费用约束为后续独立候选。Codex Linux只覆盖公开空工作区及严格固定网络方向，资源限制不等于整个进程树cgroup预算。尚无真实账号推理往返；不据本地协议测试标可用。Windows、Mac恢复进程测试不代表图形界面验收；Windows截图黑屏/激活失败、原始20秒验证超时仍未关闭。W14完整升级、云备份、签名发行及真机验收继续。

W10 新冻结 `evidence/w10-saydo/checkpoint-20261010T015736Z.zip`，SHA-256 `772c472ead5b70b404e858f457b4b94b620ea740ebf47162842fd9a8e486a477`。20项新测试与273项Focus回归通过，但尚无生产peer注册/受保护传输/当前外部授权/双产品装配。两路实施审查进行中；已复现原生事件捕获观察过期时间却未独立持久高水位，时间回拨可复活mapping的缺陷。此包仅供修复和审查，不是接通证据。

下一步：修复独立审查发现、完成正式整仓gate与相邻浏览器回归、更新唯一追踪矩阵，再形成可继续的源码提交；继续所有剩余工作包，不以检查点结项。

## 10:35 验证增量与后续

正式类型 `20261010T020058475759Z` 通过；相邻浏览器 `20261010T020233330796Z-w09-w13-formal-browser-navigation-fixed` 为18文件14通过/4跳过、21测试15通过/6跳过，源码/制品均稳定。首次Firefox点击超时原因未证实，后续通过不自动关闭原问题。

整仓 `20261010T020647238294Z-w09-w13-w14-complete-source-gate`：build/lint/types/client/boundaries/traceability通过，263文件260通过/2失败/1跳过，2128测试2122通过/3失败/3跳过。两条gateway目录精确断言遗漏新增持久租约文件；修复保留原业务库内容/身份/schema/WAL断言，仅明确允许该空私有租约库，并检验重复获取/释放及持锁拒绝第二写者。第三条private-fs启动10秒超时，原样单测 `20261010T022344634748Z-w09-w13-w14-startup-timeout-isolated` 通过；仍未确认根因，未延长超时。新gateway/private-fs联合回归进行中。不可把整仓门禁记为通过。

W10上述旧候选所发现的持久时间和绑定缺陷已修复。新冻结021613Z SHA `055290bf92222a22cf7271460ec5336b5c4da46f43cd30417f1aa1987abf3679`，两路独立4+5项复验通过；26不同新测试、307项原生联合回归通过。Saydo代码 `ffd913797a773dd80fc5bed593d7c8a10a9e95ac`，证据 `df0a5121d6c42639b8cc6e18b48daac6d981f305`。`evidence/w10-saydo/committed-foundation.json` 保存依赖基线的Git bundle及hash。注册、受保护传输、当前独立授权、双产品装配等仍未完成，继续实施。

## 10:57 增量

第二轮整仓 `20261010T023115181658Z-w09-w13-w14-complete-source-gate-lease-fixed`：261文件通过/1失败/1跳过，2124测试通过/1失败/3跳过。原租约两项通过，唯一private-fs缺env启动仍10秒超时，source稳定；build导致artifact变化需按日志分别解释，不是冻结发行制品验收。没有把此次gate标绿。

原样两文件 `20261010T022852016397Z-w14-gateway-persistent-lease-regression` 226通过/1跳过。`024558474740Z-w14-startup-exact-ci-two-workers` 225通过/1失败/1跳过，`024831872995Z-w14-startup-ci-one-worker-control` 226通过/1跳过。runner始终CI=true，不是CI开关实验。`024959664524Z-w14-startup-ci-two-worker-preload` 226通过/1跳过，但NODE_OPTIONS被既有runner擦除，实际没有preload；只能作为原样再次运行。`025123974589Z-w14-startup-observed-two-workers`显式固定hash诊断包装器实际注入只读阶段记录，226通过/1跳过，缺env子进程3552ms发出gateway.started；该诊断未复现超时，不证明其根因已修。所有10秒期限/安全检查保持不变。

W10下一增量的Owner管理面已装入Saydo daemon，peer业务传输仍未装配；新冻结registry-20261010T025559Z.zip SHA c5052f88ea0fc77aff70d76a87c2a3104db520dcd970ed0c39ea2cfa6e8e320a。Owner本机认证、暂停/独立许可/重启与持久时间等8项新回归，合并源事件/journal/迁移37项通过；不等于端到端接通。原始registry候选中认证另外采样时钟导致过期观察不持久，经两路独立反例确认后统一最外层clock，原红保留并独立复验中。

## 11:10 源码检查点

原正式接线保存为 `f58d5bb251d85bf9cdf94d6b025dacbad3240626`，126修改路径，精确清单见 evidence/w09-w13-w14-integration/source-commit.json。完整门禁仍失败，不是验收提交或发布。未纳入后续Linux26、移动原生新输入和新组合选择增量。

W10登记代码 `207e7305ac9bd40253eda7521488a563ab96e37e`、证据 `9382dd80c88060a4dbe8450c8bd3af926aaa70e2` 已提交，两路P-REG01/S02原反例1+1复验通过。bundle与SHA见 evidence/w10-saydo/committed-registry.json，依赖原Saydo e0bd7bf；保护传输及当前Anyvia权威尚未完成。

Linux26冻结候选独立审查发现LIFE-01：准备中的acquire未完成时dispose提前返回、清理未知失败未传给dispose。原红保留；取消测试的普通Error与AbortError分类需明确，不以错误文本推导清理已完成，主等待屏障oracle保持。独立修复增量尚待验证；不修改原冻结ZIP。
