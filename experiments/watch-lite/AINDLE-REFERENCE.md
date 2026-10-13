# Aindle 只读参考说明（W0）

本实验适配器**不复制 collector、不运行 Hub、不请求上游、不读用户主目录**。
参考来源是 supervisor 固化的摘取：`docs/plan/octoooo-watch-lite/aindle-reference/`，
清单 `docs/plan/octoooo-watch-lite/aindle-reference-manifest.json`。
Aindle 工作树 HEAD（摘取时）`d86597620fba63e13459e76923cc11bbd76796a5`。本会话用 sha256 复核清单，全部匹配。
该参考副本已从仓库 eslint 扫描中最小排除（`eslint.config.js` ignores：`docs/plan/octoooo-watch-lite/aindle-reference/**`）：eslint 不读 `.gitignore`，而该目录是 gitignore 内的非产品只读副本；本轮未修改参考文件，hash 仍由 `aindle-reference-manifest.json` 锁定。

## MIT 必要版权

摘取中的 `LICENSE`（sha256 `88f7ec7780fa2c4c3df783126917a204d673bb5acdafd8d03fa55bfb45e04bf4`）为 MIT：

```
Copyright (c) 2026 Octo
```

本实验未整份复制 Aindle 源码进入运行路径；只阅读 schema / mock / Hub 鉴权 / 窗口映射 / wait 语义，
自行实现白名单投影。引用该 LICENSE 不推定 Octoooo Q4 已决。

## 本会话实际阅读并用于投影语义的文件

| 文件 | sha256 | 用途 |
| --- | --- | --- |
| LICENSE | 88f7ec7780fa2c4c3df783126917a204d673bb5acdafd8d03fa55bfb45e04bf4 | 版权声明 |
| README.zh-CN.md | edf92fdd698f22e2065b77a1c2a6614ed99b2734f01dfffc217b14623c824a7e | 产品边界：私网看板、限额不跨机加总 |
| packages/core/src/schema.ts | 1e79708c606d21cd33025364e970495dd7c063467854d7ed5bbc11a04472ed98 | `aindle.snapshot.v2` 字段、Run 必填项（id/hostId/tool/title/state/initiator/initiatorConfidence/stateConfidence 与 wait refine）、Confidence、WaitReason、`freshness.oldestHostMs`/`staleHosts` 数组、Host 必填项（含 `status` 为 ok 或 stale）。校验完整性时不把 tool/title/label 写入投影；`staleHosts` 缺失/`null`/非数组不是可信空集；schema 无 `status` 与 `staleHosts` 的一致性 refine |
| packages/core/src/mock.ts | a4c818fe49b704141f313f12737861c4c165e9f443eb6fdcf2da343c144507aa | 合成 snapshot 形状（本实验另写合成 fixture，不调用 mock） |
| packages/core/src/merge.ts | 5647f93c8b1582c955b26e37f3feecaf1a116f6bc94f10dde01e183fe0187fca | generatedAt 是快照生成时间；merge 产出的 `staleHosts` 来自 `host.status==="stale"`；`staleHosts` 的 run 不计入当前 attention。合法 `staleHosts: []` 且 hosts 均为 `ok` 才表示无陈旧 host；矛盾输入（`status=stale` 且 `staleHosts=[]`）按并集保守处理，空列表不能覆盖 host 自身 status |
| packages/hub/src/server.ts | 1cd1cbb3037654f524c5d7c1df46d5e738fdd274856482b2f84afaa93b952440 | token 可不设、读写共用；W1 不得把该 token 发给手表 |
| packages/hub/src/store.ts | 0136f29f1f6f81388494692acfc220d4ed076e0fb02915355b6e6852951e0a62 | 聚合存储，无源采样时间字段 |
| packages/agent/src/collectors/codex.ts | fa090ae876249b69da5b4c65a163e8c38b92cfbb495250e7138c973494f0b0d0 | 分钟窗口被映射成 5h/7d；W0 禁止再做这种强换 |
| packages/agent/src/collectors/claude.ts | 9812cbce817d70356db67078b04d8d1ae80fd72fee129e09853de92190fe8b3f | 含 OAuth 刷新写回；适配器不得复制或启动 |
| packages/agent/src/collectors/wait-scan.ts | 30dfd469c30e0bf9f8c1cd23893eaf9e0cf42cb4d83a70316f5a5617793b6b15 | wait = AskUserQuestion / request_user_input，不是权限批准 |
| packages/agent/src/lib/quota-last.ts | 402f1e659af4f9904876234fde5d85d66a2f9f9cb31831830318535aab74a6b4 | 失败时保留上次窗口并标 stale |

未运行任何 collector（含 dry-run）、Hub、OAuth 或真实来源请求。
snapshot.v2 **没有**限额方向、实际窗口长度、源采样时间；W0 的 fresh 场景使用显式标记的合成证据，
那不是当前 Hub 已有字段。
时间字段只接受与 Aindle schema `datetime({ offset: true })` 等价的严格 ISO-8601，其余为 null；不经 `Date.parse` 宽松解析。

### 集合身份唯一化规则

适配器消费的每个集合边界按身份键唯一化，结果与数组顺序无关：完全相同的重复记录去重为一条；
同身份但字段冲突则保守降级（该身份或该集合不可信），不按数组首项取值、不把同一身份计两次。

- `snapshot.subscriptions`（`id`）：完全相同重复（窗口集合与每个窗口的 key/pct/resetsAt、confidence 一致）去重后正常显示；任一字段冲突则该身份当前样本未知。同订阅同 `windows[].key` 的完全相同重复可去重绑定，pct/resetsAt 冲突则该窗口未知。
- `snapshot.runs`（`id`）：逐条 parseRun 通过后，完全相同重复（id、hostId、tool、title、state、initiator、initiatorConfidence、stateConfidence、waitReason、lastActivityAt 一致）去重为一条且集合仍可信；任一上述字段冲突则整个 runs 集合不可信（计数 unknown、任务列表空）。
- `previous.tasks`（`opaqueId`）：sanitize 白名单字段后，完全相同重复去重为一条且缓存任务集合仍可信；同 opaqueId 但任一保留字段冲突则该缓存任务集合不可信——回退投影 tasks 为空、`countsAre=unknown`、active/waitingInput 为 null，不把冲突缓存伪装成 0 或历史计数。B4 白名单/别名/字段剔除仍先于唯一化。
- tasks 输出顺序规范化：唯一化后按 lastActivityAt 降序、opaqueId 升序，与输入顺序无关。
- `request.evidence`：quota 以 source+绑定窗口+方向+sampledAt 去重，冲突则当前额度未知；task-source 以 sampledAt 去重，不同时间则任务计数未知。不同 source 互不串用；合法单条与完全相同重复保留。
- `snapshot.hosts`（`id`）：逐条校验通过后按 id 唯一化。完全相同重复（label、os、seenAt、status 一致）去重为一条且集合仍可信；同 id 任一上述字段冲突则整个 hosts 集合不可信（`hostsTrusted=false` → `countsAre=unknown`、计数 null），与数组顺序无关。去重后任一记录 `status!==ok` 仍并入 stale；`knownHostIds` 来自唯一化后的集合。`hostSeenAt` 只在集合可信且非空时取唯一化后各 host 的最新 `seenAt`（max），不可信或空集为 null。`hostSeenAt` 是已知主机最近一次被看到的时间，不是源采样时间；`hostSeenIsNotSourceFresh` 恒为 true，不参与 freshness.kind 或计数。
- `freshness.staleHosts`：解析后经 Set 使用，重复 id 不双计。
- `request.publicAliases`：对象键天然唯一。`previous.quota` 为单对象，无数组首项/双计路径。

## 2026-09-13 窗口绑定补充

上游通用窗口标签与独立证据的实际时长须分开：证据显式提供 `windowKey` 时，不能匹配另一个已标明的窗口 key；未提供 key 的唯一窗口才可沿用独立时长证据，以保留上游曾压成 5h 标签的真实 90m 语义。该兼容推断不适用于多窗口。回归见 `tests/watch-lite.test.ts` 的单窗口错配与分钟窗口用例。
