# 后端性能补充审计（只读）

2026-10-13；候选沿用当前工作区，收束时 git rev-parse HEAD 实测 `578de7478fb8336ff016e688c6efff92e18f1372`。已读工作区 AGENTS、review skill 与完整 prompt/运行约定、README、CONTRIBUTING、前轮 backend 原稿及 02 合并裁决。仓库内 rg 未找到额外 AGENTS.md。既有网站/Windows 修改保留。本稿没有业务修复、真实 Agent/服务调用、真实会话或凭据读取。

## 结论与建议顺序

| 编号 | 新补充内容 | 证据与建议优先级 |
| --- | --- | --- |
| PB-01 | 未安装 Devin 仍每轮同步枚举全系统进程 | 实际 scanSessions 隔离调用已确认；低成本先修，P2 优化项 |
| PB-02 | 完整 snapshot 每一页读取并复核全部活动；10,000 条、50/页产生 200 万次 getActivity | 实际 ConsistentSync 计数确认；P2，长历史/首次多设备同步优先 |
| PB-03 | 最近七天的未变 token 日志每分钟仍整读、整解析，无文件增量缓存 | 实际 scanSessionTokens+session-local 内存 FS 计数确认；条件 P2，使用相关 provider 且历史变大时优先 |

以上为本作者源码及隔离运行确认，尚未另一 fresh reviewer 独立确认。无真实磁盘基准、平台功耗、P95 请求延迟或 OOM 证据。不得把 fixture 调用数冒充生产延迟。前轮 B-02 空 delta 游标、B-03 JSONL 热路径、A-02 在线备份同步 I/O 仍有效，本稿不重复立项。

## PB-01：不存在的 Devin 来源仍启动进程枚举

调用链：`gateway.ts:253` before-ready scanner → `gateway.ts:933` startSessionScanner → `session-scan.ts:1306–1338` start/perform → `scanSessions:131` 遍历 devinHomes → `scanDevin:986` 先调用 devinLivePids，再在 `:988` 读取 sessions.db。

`parseSessionScanConfig:73–79` 缺省 enabled=true、interval=60,000ms（下限30,000ms）；`defaultSessionRoots:104` 总添加 Devin 默认目录，`devinDataHomes:108–111` 通常去重为一个目录，XDG 与 fallback 不同则可能两个。这里没有 provider 安装、DB 存在、近期候选或锁文件检查。

`devinLivePids:960–963` Windows 调 `windowsProcessList`；`windows-process-list.ts:8` 使用 execFileSync 启动 Windows PowerShell、Get-CimInstance Win32_Process、序列化所有进程 PID/CommandLine。Unix 则同步 `ps -axo pid=,args=`。即使无 Devin、无任何会话，仍发生一次无用枚举；两个不同根可能重复两次。此路径在主事件循环，周期性占用及启动时耗时会阻塞同进程 HTTP/WS。上限5秒是异常等待界限，绝不是每次实际耗时；未量测实际 PowerShell/CIM速度。

反证与保护：全局 OCTO_SESSION_SCAN=false 能关闭；inFlight 合并避免同一个 scanner 重叠；windowsHide=true；timeout=5000、maxBuffer=8MiB；异常 catch 并退回 PID 探测。有界与错误恢复不能消除正常无数据时的进程启动。注释中的 opt-in 不匹配当前 parse 默认 true，不能据注释认定缺省无成本。

隔离实测：通过 `node --import tsx --input-type=module` 导入真实 scanSessions；child_process.execFileSync 替换为只记录 argv/返回 `[]` 的内存函数，通过 syncBuiltinESMExports 更新绑定；其他 provider roots 为空，cursor/Devin 指向不存在的 `Z:/nonexistent-anyvia-fixture` 路径。没有执行真正 PowerShell/CIM，也没有读取用户 home。结果退出0：

```json
{"fixture":"missing-Devin","observations":0,"processCalls":1,"commands":[{"exe":"C:\\WINDOWS\\System32\\WindowsPowerShell\\v1.0\\powershell.exe","args":["-NoProfile","-NonInteractive","-Command","Get-CimInstance Win32_Process | Select-Object ProcessId,CommandLine | ConvertTo-Json -Compress"],"timeout":5000}]}
```

低风险修复：先取得最近有效 session rows；无候选直接返回；有候选但没有可解析锁 PID 也不必全表枚举。确有需要时在一次 scanSessions 内共享一份进程快照，之后再考虑异步进程适配/worker。只做 existsSync 是最小改善，但空库仍有冗余枚举。

验收：不存在 DB、空 DB、全部历史过期、无锁四种情形 processCalls=0；存在有效锁时每一轮至多一份共享快照；进程查询失败时仍正确使用 pidAlive；禁用扫描时零调用。Windows/Unix 真机分别测枚举时间和事件循环延迟。

## PB-02：snapshot 分页没有把授权复核成本限制到变更或当前页

定位：`modules/sync/application/service.ts:65–101`；`adapters/sqlite/sync.ts:61–62`；`store.ts:1112–1125`；`modules/authorization/application/service.ts:214–246`。

首次 snapshot 全部构建/JSON.stringify 是保持一致性的一种合理实现，但后续每页仍：从 SQLite 取得整份 items_json；JSON.parse 全部；slice 当前页；`for (const item of items)` 遍历全部活动；每活动 getActivity 加两次 cap。getActivity 是实际 SELECT BY id + hydrate；cap 又读取设备、授权状态/legacy grant、可能递归父设备。准备语句缓存和主键索引减少单次查询成本，不能消除调用次数和反复 JSON 解码。

已配对、有可见历史的客户端首次连接/重置/过期恢复即可触发；N 可见活动、页长 L 时，getActivity 总数为 N×ceil(N/L)，cap 至少两倍（不计初始 project、父级递归和其他来源）。默认 L=50，最大200并不构成总量上限；JSON也每页全量重建，返回的只有一页。与前轮 B-02 的空 delta 持久化不同，这项发生在 snapshot 读路径；与 W-03/M-04 客户端 Set 重建不同，是网关独立放大，宜同批协调但独立验收。

实际 ConsistentSync 内存 repository，活动 sensitivity/source 保持不变；getActivity 返回相同 fixture 对象，cap恒返回full并计数。没有替换分页/复核算法。无数据库/网络服务，退出0：

```json
{"fixture":"snapshot","activities":100,"pages":2,"lists":1,"getActivityCalls":200,"capCalls":400}
{"fixture":"snapshot","activities":1000,"pages":20,"lists":1,"getActivityCalls":20000,"capCalls":40000}
{"fixture":"snapshot","activities":10000,"pages":200,"lists":1,"getActivityCalls":2000000,"capCalls":4000000}
```

保护/不得删掉的行为：snapshot 15分钟TTL、cursor设备fingerprint/active核验、每页全体对象权限变化reset，是实在的保密边界。简单只检查本页会改变“其他对象变更导致整个snapshot reset”的合同，不能为加速直接删检查。建议先建立对象授权 revision/变更水位：事务中无相关变化则复用验证结论，有变化才核对相关对象或保守reset。下一步将快照分为有界页记录/可定位对象行，避免每页解析全JSON。短期批量读取复核字段可降低 N+1，但仍是 O(N×页数)，不是完整复杂度修复。

验收：100/1000/10000活动计数与实际 SQLite query trace；总复核接近 O(N+变更量)，每页解码接近页长；对象敏感级别/source改变、任一页撤权、父设备撤销、TTL、重放、删除、事务内并发授权变化都保持既有 reset/不可泄露合同。另测多设备并发首次同步的事件循环P95，未测前不承诺具体倍数。

## PB-03：最近七天 token 日志缺少未变文件缓存，500会话上限不限制此工作

调用链：`SessionScanner.perform:1338–1350` 在状态扫描后独立 scanSessionTokens；gateway `:946–951` 总提供 ingestUsage/forgetSubscriptionTokens，因此扫描启用时就执行 token 扫描。`session-tokens.ts:51–55` 遍历 DSH、CodeBuddy、OpenCode、Qwen、Qoder；文件分支 `:96–128/:164–189` 只跳过 mtime早于七天的文件，每次 `parseJsonl(readTextFile(file))`。

`session-local.ts:193–210` 普通文本同步整读（单文件8MiB上限）并split/JSON.parse；`:251–278` listProjectJsonl/walkFiles先同步递归列完整树，只有之后检查mtime，不缓存mtime/size/文件身份或解析结果。`scanSessions:134` 的 MAX_SESSIONS=500只限制状态观测的最终返回，不限制之前目录枚举，更不限制后面的token扫描。DSH压缩文件还可能经`:180–190` 每轮同步zstd解压（4MiB输出上限、每个候选4秒timeout）。OpenCode分支是SQL查询，应单独分析，不能把文件夹具结论外推为整库扫描。

场景：使用上述文件型provider、过去七天有较多会话，之后文件不变。每轮仍读并解析所有近期文件，页面未打开/无订阅设备也不省略。这些usage服务可以是后台所需，不能仅以无UI认定无价值；缺失的是标准的未变文件复用和有界增量工作，而非应该停掉用量功能。

实测真实 scanSessionTokens + session-local，通过内存fs适配模拟一个项目100个文件，mtime固定为now，内容为一条合法assistant usage及空白填充，每文件131,106字节；连续两次扫描同一now，无内容变化，无真实目录/用户日志。退出0：

```json
{"fixture":"unchanged-token-files","files":100,"fileBytes":131106,"runs":[{"run":1,"facts":2,"reads":100},{"run":2,"facts":2,"reads":100}],"totalBytes":26221200,"statCalls":600}
```

证明每轮重复13110600字节读取/解析，不代表实盘吞吐。单文件8MiB上限、七天mtime过滤、inFlight及60秒缺省间隔都有效；它们未限制近期文件数量/每轮总字节，也没复用上次解析。缺省三天状态history并未收窄独立七天token窗口。

低风险方案：先缓存(file identity,mtime,size)对应解析后的按时间桶token摘要；重新聚合24h/7d窗口使时间自然推进，不缓存永远不变的总数。轮转、截断、同名替换、格式变化、时钟回退必须失效；缓存条数/字节/TTL有上限。对追加型JSONL可进一步按偏移增量解析，保留未完成尾行；目录扫描总预算/worker隔离作为随后步骤，不能简单截断后把不完整结果写成完整总数。

验收：第二次未变扫描文本读取为0（可以保留stat）；追加只解析新增完整记录；七天文件变旧、24h跨界不读文件也会正确移出窗口；改写/重命名/截断/压缩损坏回退正确；记录每轮目录项、读字节、解析条数、CPU、事件循环延迟。关闭来源是否应停止读取属于产品行为选择，需与“暂停摄入但仍保留本地观察”语义核对，不擅自改。

## 其他检查与暂不升级项

- 已有基础优化/一致性保护：Store 在 `store.ts:240–253` 强制并校验 WAL，迁移通过事务执行（`:258–264`）；活动读取通过 prepareStatement 缓存路径；sync的snapshot/delta都在runInTransaction内；scanner和QuotaSampler有inFlight，两个personal worker用running阻止重叠。不能为了减少锁或后台耗时取消事务/外键、删除outbox、降低授权核验，或把异步任务无限并发化。WAL改善读写并发，不会把同步JavaScript/SQL计算移出主线程。
- 默认空闲后台：`gateway.ts:530` 总启动 personalHuman；`gateway/personal-human-runtime.ts:37` 启动 HumanResponseWorker 与 nativeStatus；两者500ms tick（`human-response-worker.ts:11–12`、`personal-native-status.ts:57–58`），空队列仍执行查询。schema的 personal_dispatches 只有id主键，未找到state索引（`personal-schema.ts:239–244`）；native attempts现有case索引不直接对应tick条件。长期terminal记录可能使扫描变贵。**未做真实schema EXPLAIN/容量夹具，暂作测量候选，不宣称已证明全表扫描**。可考虑事务提交唤醒+低频兜底、复用prepared statement，并通过实际计划决定partial pending索引。不能移除持久outbox恢复或在锁定时遗失待处理意图。
- QuotaSampler 已有“未配置不启动”、inFlight、abort、timeout链（quota-sampler.ts:41–67），不能笼统说所有采样器均无按需启停/并发保护。
- 状态扫描普通日志已有有界head/tail读取、history过滤，不能写成“所有会话日志每分钟无限整读”。本稿PB-03严格指token文件路径及目录枚举；Codex session_index全读另有迹象（session-scan.ts:450–460），没有量测其规模，未独立立项。
- 没有检测或建议删除未使用业务功能、真实数据、模型资源或依赖；“存在模块”本身不能证明运行时成本。优先处理已证实的无条件进程启动、重复解析及重复查询。

## 覆盖与验证边界

本轮深读scan配置/主入口/Devin分支/生命周期、session-local完整文件读取与枚举、session-tokens完整路径、sync service与SQLite repository、授权cap/活动读取；抽看网关workers、两个personal后台队列及schema、QuotaSampler。未全面审计595个后端文件、数据库全部索引、原生provider、外部网络、真实平台。三段fixture均在短时Node进程内执行并退出0；只替换进程/文件/仓储边界，运行真实目标算法，未写夹具到仓库。唯一新增文件为本稿。

运行环境补注：真实 `process.version` 为 v24.21.0，不能采信 PowerShell profile 的 “Using Node v22.23.2” 横幅。`import.meta.resolve('@anyvia/contracts/types')` 指向 `C:/WorkSpace/Anyvia-theme-20261011-1630/protocol/generated/node/types.js`，workspace依赖存在跨checkout链接。fixture 的核心算法直接来自本工作区源码，但导入的合同/依赖不构成当前release制品完整性或规定Node22/native ABI兼容验收；Devin无数据夹具未产生Observation，token夹具是type-only合同依赖，snapshot夹具同样仅测计数。后续正式验收应先固定依赖来源及项目要求的runtime。
