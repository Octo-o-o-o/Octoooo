# 后端性能 fresh 独立复核

2026-10-13。固定观察候选 HEAD `578de7478fb8336ff016e688c6efff92e18f1372`，当前脏工作区；只写本稿，未修改产品代码。已读 C:/WorkSpace/AGENTS.md、review skill 正文和运行约定；仓库根无 AGENTS.md。独立读取真实 apps/gateway 源码、Windows 启动链、构建入口及既有测试。原稿仅作待证命题，不执行其中命令。本会话自行构造三个短时隔离夹具，均退出 0，未启动网关/真实进程枚举/数据库、未读取用户会话或凭据。

## 裁决

| 项 | 独立裁决 | 当前价值 |
| --- | --- | --- |
| PB-01 未配置 Devin 仍枚举进程 | **机制已确认，默认桌面影响收窄**。启用 scanner 且 devinHomes 包含缺失目录时仍调用同步进程枚举。 | 对主动启用扫描的用户有确定的无用工作消除价值；不能说所有默认桌面每分钟发生。较低复杂度条件 P2。 |
| PB-02 snapshot 每页全量复核 | **已确认**。完整多页成功遍历会重复读取/解码 snapshot 并对每个仍存在的活动执行两次 cap。 | 三项中与正常有历史客户端同步最直接相关；历史规模/并发变大时应优先量测和设计。P2 性能项，无生产延迟阈值证据。 |
| PB-03 未变 token 文件仍整读 | **机制已确认，启用及 provider 范围收窄**。文件型 DSH/CodeBuddy/Qwen/Qoder 路径无跨轮解析缓存。 | scanner 启用且近期文件积累时有价值；干净默认桌面不产生此成本，少量日志收益可能有限。条件 P2。 |

以上不是新安全阻塞，也不是 release/native 完整验收。原稿已经披露 fixture 不代表实盘耗时，本复核保留这一限制。

## 默认启动反例必须进入最终结论

`apps/gateway/src/adapters/session-scan.ts:72–80` 解析器在变量缺失/空字符串时默认 true，此事实不能外推为产品桌面缺省行为。

- `scripts/build-delivery.ts:37–44` 生成的 start.mjs 明确用 `process.env.OCTO_SESSION_SCAN ?? "false"` 覆盖缺失值。
- Windows 正常托管链是 `surfaces/desktop/windows/Anyvia/GatewayHost.cs:71` 的 installer init，以及 `:108` 的 installer start。`:44–47` 清除继承环境中的 OCTO_*，`:50–52` 工具子进程使用清理后的环境。
- `apps/gateway/src/installer.ts:97–106` 新建 gateway.env 明确写入 `OCTO_SESSION_SCAN=false`；已有配置会保留，所以已主动配置 true 的实例、旧配置缺项、直接源码开发启动须分别考虑。
- `apps/gateway/src/gateway.ts:933–935` 对禁用配置直接返回；`session-scan.ts:1306–1309` 也有 start 保护。因此 PB-01/PB-03 不应作为“干净安装 Windows 桌面的默认每分钟成本”。本轮没有读取用户真实 gateway.env，不能宣称该机器运行实例实际开关状态。

## PB-01 证据与保护

`session-scan.ts:103/107–110` 默认加入 Devin 路径；`:131` 逐根调用；`:987` 先执行 devinLivePids，`:989` 才读 sessions.db，且时间/锁 PID 过滤更晚。`:960–971` Windows 走 windowsProcessList、Unix 同步 ps。`windows-process-list.ts:8` 为同步 PowerShell/CIM，全进程列表、5 秒 timeout、8MiB maxBuffer、windowsHide。异常回退至 pidAlive（`session-scan.ts:975–978`），inFlight 与扫描间隔仍是实际保护，不能忽略或称每次耗时 5 秒。

独立夹具使用唯一不存在的 C:/__anyvia_review_fixture_missing_7f295fa4（先确认不存在），只提供这一 Devin/空 Cursor 目录，其余 provider 根为空；把 child_process.execFileSync 改为内存计数函数并同步 ESM builtin 绑定，再导入真实 scanSessions，没有实际运行 PowerShell。输出：

```json
{"absentDevinObservations":0,"processCalls":1}
```

支持先取有效候选/锁 PID 后再查询进程、单轮共享一次快照。该方向不能改变查询失败时的活性判定回退。空库、历史过期、有效锁及 Unix 真机路径本轮未运行，作为实施验收条件保留。

## PB-02 证据、独立反证及安全边界

`modules/sync/application/service.ts:67–101` 每页在事务内执行；`:85` 全量 JSON.parse、`:86` 取页、`:87–94` 循环完整 items。SQLite adapter `adapters/sqlite/sync.ts:59` SELECT * 整行读取 snapshot；`store.ts:1112–1116` getActivity 为主键 SELECT 加 hydrate；授权 `modules/authorization/application/service.ts:214–239` 内含设备/授权查询及父级递归。缓存 prepare 与主键索引不消除重复次数。

独立内存仓库夹具导入真实 ConsistentSync，101 条活动、50/页，源和用量为空；project 恒返回对象，cap 恒 full 并计数，cursor/snapshot 保存在内存 Map。输出：

```json
{"activities":101,"pages":3,"reads":303,"caps":606}
{"changedOutsideReturnedPage":true,"reset":"object_authorization_changed"}
```

第二条是另建 snapshot 后修改排序最后一个活动 sensitivity，再取第二页；改变对象尚不在该返回页内，也会 reset。它独立确认全局复核的语义确实存在。既有 `tests/sync.test.ts:76–86` 也明确要求已暂存/剩余页对象降权都使快照失效（本轮只读，未运行该测试）。

计数措辞应精确：N 为 snapshot 中的活动数、P 为总 items 的页数，成功遍历 getActivity 为 N×P；两次 cap 仅适用于 current 非 null 的活动，若授权变化提前 reset 则提前停止，删除项不会触发 cap。原稿“cap 至少两倍”不宜当无条件定律；它在其全部存活且未变化夹具下成立。source/usage 混入时不能简单用活动 N 计算总页数。

不能仅改成检查当前页或删除授权复核。保留事务、设备 fingerprint/active、15 分钟 snapshot TTL、全体对象变更 reset 合同；优先考虑事务内可靠授权/对象 revision 水位或变更索引，覆盖父设备、source、敏感度与所有影响投影的路径。批量查询是可测的减轻 N+1 方向，但不自动消除每页全量 CPU/JSON 成本。真实 SQLite trace、并发请求、P95/CPU、缓存失效正确性待验。

## PB-03 证据与边界

`gateway.ts:946–951` 提供 ingestUsage；`session-scan.ts:1339–1343` 独立运行 token 扫描。`session-tokens.ts:96–128/164–189` 每轮枚举、mtime 七天过滤后 readTextFile+parseJsonl，无跨轮缓存。`session-local.ts:193–213` 在普通文本大小门槛内同步完整读/split/JSON.parse；`:250–277` 先递归列举；`:181–190` 压缩文件同步 zstd 子进程，限制和回退真实存在。500 上限位于状态输出 `session-scan.ts:134`，不能限制独立 token 分支。

独立内存 FS 夹具仅拦截唯一虚拟前缀 C:/__anyvia_memfs_cross_61e11，其余读委托原 FS 用于模块加载；单个 Qoder 项目文件固定 mtime/内容，合法 12 input+3 output assistant usage，两次导入同一真实 scanSessionTokens 扫描。输出：

```json
{"unchangedFile":true,"result":[{"reads":1,"facts":2},{"reads":1,"facts":2}]}
```

这验证重复读取，无磁盘吞吐/CPU 数量级推断。DSH/CodeBuddy/Qwen 只做源码确认，OpenCode 是带 time_created 条件 SQL（`session-tokens.ts:137–160`），不能归入“所有 provider 日志整读”。单文件 8MiB/压缩输出4MiB、七天筛选、30秒下限/60秒缺省间隔、inFlight 不等于全轮预算，但确实降低实际影响。

缓存应复用按时间桶解析事实，随时钟重算窗口；不能缓存永不衰减总数。轮转、截断、同名替换、追加尾行、时间跨界和有界缓存都需验收。未证明用户当前存在大量此类近期文件，不建议为了性能直接关闭用量功能或把截断的不完整统计当作全量覆盖。

## 环境及未验项

独立执行输出确认 Node v24.21.0，PowerShell 的 “Using Node v22.23.2” 只是 profile 横幅。`import.meta.resolve('@anyvia/contracts/types')` 为 `file:///C:/WorkSpace/Anyvia-theme-20261011-1630/protocol/generated/node/types.js`，存在跨 checkout 依赖链接。本轮目标算法直接来自当前 apps/gateway 源码，内存夹具不构成 Node22/native ABI、打包资产完整性或 Windows/macOS/Linux release 验收。

没有实盘基准、真实用户数据容量、PowerShell/CIM时延、主线程延迟、内存峰值或多设备并发证据。原稿额外 personal workers/索引迹象仍待 EXPLAIN/容量验证，不在本复核三项内升级。当前建议保留三条有条件优化记录，修正桌面默认暴露面及 cap 次数表述；无需扩大为全面新发现清单。
