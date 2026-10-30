# 网关性能实施与验证（2026-10-23）

基线 main a65fa427；用户授权两名subagent交叉review、实施、再次验证；未授权提交、推送或部署。原研究报告与探针结果保持历史值，本次证据另存同名-evidence目录。已有dirty和并行Owner前端改动保留。

## 实施前交叉评审

两名未参与研究的新上下文只读检查源码并独立运行隔离探针。九项性能问题均成立；原失败及后来成功材料一并保留。

- review_gateway_solutions：P2，G3 index-only在50k密集pending下触发临时排序，约0.00676ms变7.232ms；改范围/排序为等价d.id后0.01266ms。采纳索引与查询一起修正，补稀疏/密集计划和结果矩阵。
- review_gateway_evidence：P1条件触发，旧快照在raw SQL删除legacy授权后，当前cap和冻结活动当前cap同时null仍通过，可能返回旧投影；普通HTTP可利用性未证明。采纳创建时capture cap＋revision核对，以及form_factor进入fingerprint；保留删除活动的冻结合同。
- G1/G2先做保守快速路径：revision无变化才省略完整复核，变化走完整检查；cursor membership精确证明、旧cursor兼容、事务和时间刷新不省略。有变化delta暂保留旧全投影。
- G7只给显式opt-in端广告能力；回执绑定实际页、设备、授权与活连接代次；首次投递、幂等、迟到/撤权、有限dirty追赶必须验证。
- G4精确事件时间缓存，身份/时间失效，不缓存失败，不把驱逐变成漏扫。G6先分块扫描与DB迭代，保留精确Set，其O(E)常驻未解决。

## 实施结果

九项均已实施本轮最小方案；G6 保留精确 ID 集合，不能称内存问题完全解决。所有写入和验证均在本地源码、构建目录或隔离合成实例中；正在运行的个人网关未重启、未部署。无 commit/push。

| 项 | 变更 | 保留边界 |
| --- | --- | --- |
| G1 快照 | 按 ordinal 存储/读取页面；创建时捕获活动授权，SQLite trigger 维护授权及全局政策版本，无变化跳过全量复核；旧无证明快照 reset | 政策变化保守 reset，普通活动删除仍保持冻结快照合同；首屏仍 O(N)，并未改为全异步 |
| G2 空增量 | 时间投影刷新和连续性检查之后，依授权版本、watermark、完整 membership 证明复用不可变 cursor | 第一次建立证明及有变化 delta 仍全量投影；不续期旧 token、不跳过撤权与时窗刷新 |
| G3 轮询 | pending 部分索引，native/human 查询统一用 d.id 做范围和排序 | 36 组稀疏/密集/终态、游标及 ANALYZE 前后矩阵保持相同结果且无临时排序；没有调低轮询频率 |
| G4 token | 有界文件事实缓存（1024 项/16 MiB/5 分钟），dev/ino/size/mtime/ctime 失效，按事件时间重新算窗口；失败/预算拒绝/读取中变更不缓存并抑制该 source 新聚合 | 目录枚举吞错及 OpenCode 旧 SQL 读取异常语义尚未治理；不宣称覆盖所有 I/O 故障。缓存驱逐仍扫描 |
| G5 静态 | 构建生成白名单 manifest 和 gzip/br；32 MiB/256 文件内存上限、替换失效、表示级 ETag、条件 GET、Accept-Encoding q 值处理 | 仅经过 manifest 验证的 hash 资源 immutable；HTML/非 hash/私有 API 仍 no-store。未验证发布包旧 hash 跨版本保留 |
| G6 日志 | JSONL 分块 UTF-8 读取、DB iterator 对账，异常或取消释放文件；不丢恢复材料 | ID Set 仍 O(E) 常驻；温对账未加速，不把返回时 heap 差当峰值或泄漏证明 |
| G7 同步 | 仅显式 opt-in 的连接广告 paged_sync_v1；WS 发轻量触发，HTTP 分页收取；签名回执绑定设备/快照页/授权/活连接代次后才记实际投递 | 历史 read 活动不误记新投递；回执幂等，混合伪造批次原子拒绝；旧端无能力走原正文路径，超大旧正文明确升级错误并关闭连接 |
| G8 过期扫描 | DSH 状态扫描先按 history 时窗过滤，再读取标题 | 显式历史标题及 7 日 token 扫描语义保持 |
| G9 配对重试 | 同 socket 保存原挑战事件 ID，重复请求直接复用 | 仍绑定 pending code、设备元组和过期边界，不建立全局可复用缓存 |

## 实施后独立复评与修正

另两名未参与实施的 subagent 只读复评，合计确认 3 个待修问题，作者修复后由原评审者重新验证关闭：

1. **P1，快照 source/usage 撤权**：仅活动逐项复核不足。新增原子保存 `sync_snapshot_authorities`；分页及回执都比较 policy revision。raw SQL 不递增 generation 的撤权反例、旧快照缺证明、派生表删除均验证；活动删除的原冻结语义仍通过。
2. **P2，现代→旧端回退**：数据库中的历史分页能力不能当作本连接显式请求。未 opt-in 且省略 capabilities 时过滤分页能力，顶层与嵌套 auth.ok 同步反映；显式请求未提供的能力仍拒绝。真实 Gateway/WS 回退收到完整活动。
3. **P2，失败 token 读取的部分值**：读失败不能仅“不缓存”；跨根目录按 source 原子汇总，失败跳过该 source 新 UsageFact 并报告 source 级不完整，保持旧值和时间。独立 EIO 注入验证 300→不发布→恢复300，其他 source 可继续发布。

复评证据：resources 首轮独立 10 文件210项通过；sync 首轮2文件18项通过并用额外隔离探针发现边界。修后 sync 独立2文件20项通过，resources 定向测试及跨目录故障实验通过。主会话修后3文件24项通过（`review-fixes-2.log`）。这些是定向复核，不等同全仓或部署验收。

## 性能复测

同机 Node v22.23.2，真实源码/SQLite/临时文件与隔离 Gateway；数值为单次合成测量，不能外推生产容量或延迟承诺。研究基线保留在 [原证据](../plan/2026-10-23-gateway-performance-evidence/README.md)，本轮结果见 [final-probe-results.json](2026-10-23-gateway-performance-evidence/final-probe-results.json)、[final-ws-client-results.json](2026-10-23-gateway-performance-evidence/final-ws-client-results.json)、[journal-results.json](2026-10-23-gateway-performance-evidence/journal-results.json)、[followup-results.json](2026-10-23-gateway-performance-evidence/followup-results.json)。末轮修正、构建与33项针对性测试完成后，重新跑了 sync/token/static 与真实 Gateway+DeviceSession 探针；日志和过期扫描/配对数值沿用本轮前段复测，对应模块此后未改。原结果文件不覆盖。

| 场景 | 研究基线 | 本轮探针 |
| --- | --- | --- |
| 3000活动、60页快照 | 3397.66 ms；180000次getActivity；363000次cap | 86.57 ms；0次getActivity；6000次cap；首次全投影一次 |
| 同规模10次空delta | 412.70 ms；30000次project | 43.67 ms；3000次project（首次证明一次，后续复用） |
| 100份不变token文件第二扫描 | 100次读取、13,119,300 bytes、16.23 ms | 0次读取、0 bytes、0.92 ms |
| 10次2MiB静态请求 | 10次读、20MiB | 1次读、2MiB |
| 2200活动现代客户端首次同步 | WS 10,036,471 bytes＋HTTP约10.2MB；3299.79 ms | WS 72 bytes＋HTTP约10.2MB；516.16 ms；缓存2200条 |
| 100份过期DSH文件 | 100次读、13,113,900 bytes | 0次读、0 bytes |
| 10000历史事件下同连接配对重试 | 水化10001事件、60.36 ms | 不查询历史事件、0.51 ms；相同挑战/event ID |
| 100000事件日志 | 冷179.59ms、温27.28ms；GC前heap净增102.21MB | 冷175.10ms、温42.08ms；GC前heap净增26.13MB；GC后仍约7.33MB |

日志 heap 是调用返回时的差值，未测真正峰值；温路径变慢明确保留，不宣称全面加速。SQLite 索引消除终态历史扫描的计划与36组等价性见 `pending-matrix.json`，不拿亚微秒数字作生产 SLA。

## 首轮实施验证与原始失败（后续完整门禁见下文）

- 保留 `initial-status.txt`、`initial-diff.patch`，保护本轮开始时的 dirty 与并行 Owner 前端工作。
- 初次测试与 packages build 同时运行导致5个 suite 缺生成包；日志保留，后续串行完成构建。随后324项中1项暴露新legacy授权触发全局reset导致多余快照；修为对象授权变化进入change log，保留原断言并通过复测。
- 原研究的 Node ABI/签名运行时失败和非法事件fixture失败材料均保留在研究证据中；本轮使用现有 Homebrew Node22，没有安装、重建原生依赖或改签名。
- `gate-1.log`：构建通过，lint 失败；修正产品类型导入。遵循仓库已有归档证据规则，仅将本次两个精确诊断证据目录加入 lint 忽略，原始探针字节不改；产品代码和产品测试仍检查。
- `gate-2.log`：再次构建通过；全仓 lint 剩并行 `docs/implementation/2026-10-23-ux-performance-evidence/browser-probe.ts:25` 的空 catch。此文件不属于本轮，不修改，不将 gate 标成 PASS。
- `gate-remaining.log`：类型检查通过；legacy `web/client.js` 陈旧导致 check:web-client 失败。按标准 build:web-client 重新生成，原失败保留，后续状态见 `gate-remaining-2.log`。
- 全量 Node 首轮（`gate-remaining-2.log`）：**410文件通过、7失败、13跳过；2703测试通过、16失败、61跳过**，355.37秒。绝不改写成整轮通过。
- 其中11个失败由宿主 `NODE_USE_ENV_PROXY=1` 引入的实验警告或网络代理行为触发。仅对测试子进程移除该选项，preflight/ops/legacy入口及网络钉扎定向复跑通过；未改系统代理或测试断言。`failures-recheck-1.log` 六文件158通过、1失败，唯一保留项是头像导入缺少受限解码环境（macOS Docker decoder），未擅自安装或降低隔离要求。
- 门禁另暴露本轮4个失败断言，已修复：API schema ID 改为仓库标准 URN；回执入口先鉴权，并在异步读完body后重新检查凭证/活连接；静态路由与压缩 manifest 支持真实构建worker的点分隔名称及.mjs（Node/Fastify各1项）。独立复评确认连接代次复核及worker规则；地图文件、压缩旁文件、隐藏/连续点/穿越路径仍拒绝。
- `final-build.log` **最终构建通过**；`final-checks.log` 类型/API index通过，但schema变更后legacy browser bundle需重新生成，原失败保留；`final-checks-2.log` 标准重新生成及校验通过，最终**6文件33项PASS**，涵盖API index/sync/回执/transport parity/真实worker交付/资源缓存。新增真实HTTP分块体测试，在首次鉴权后关闭WS再结束body，回执409且不记投递。
- `final-scoped-lint.log` **32个相关源码/测试文件 lint PASS**；全仓 lint 仍是上述并行证据文件阻塞。`check:boundaries`、`check:upgrade-traceability`、API index及`git diff --check`通过。未为拼出全绿反复运行全量，修复后只复跑受影响测试；仍不称完整gate通过。
- `final-source-manifest.json` 记录最终候选的源码/测试字节；包含已存在的共享路径改动，不代表所有这些文件的差异都归属本轮。

## 交付与回滚边界

未部署到当前个人网关；后续本机完整 gate:full 已通过（见下文），未运行远端 CI、Windows/Linux、真实慢客户端容量或72小时长稳；历史 PG/HA/多设备 SLO FAIL 不因此关闭。新增 SQLite 附表/索引为可重建派生结构，不删除业务记录；部署前仍需真实发布包、数据备份/迁移演练及目标平台验证。回退产品代码时保留新增派生表与恢复材料，不以清库方式回滚；老端/旧游标行为由显式 reset/重新同步收敛。


## 后续门禁修复与完整验证（2026-10-23 22:08）

用户追加授权解决剩余门禁、安装所需解码环境并重跑完整验证。**最终标准 `pnpm gate:full` 退出码 0；3,348 项通过、0 失败、65 项按既有条件跳过，E2E 通过。** 本结论限本机 macOS arm64 / Node v22.23.2，包含并行 Owner 契约拆分后的同一份候选，不等同跨平台、远端 CI 或部署验收。

证据目录：[full-verify-20261023](2026-10-23-gateway-performance-evidence/full-verify-20261023/summary.json)。该目录保存本轮开始时 dirty 快照、三次完整门禁日志、改动前脚本、环境和源码哈希。未提交、推送或部署。

### 修复与环境

- 为原 UX `browser-probe.ts` 的空 catch 添加解释注释；为后加入的 contract-split 三个探针清理未使用绑定、显式导入 `node:process` / `node:console`。原文件副本均保留；没有新增 lint 豁免。
- 使用已有 Docker Desktop，按仓库 `scripts/docker/build.py avatar-decoder` 构建独立标签 `anyvia-avatar-decoder:gateway-perf-20261023`；镜像 ID `sha256:01d47840a2bc09fc50468ff1404975b9c8548c503f08b3f80ca3cbb85ab26021`，镜像内 Node v22.23.4。没有覆盖已有镜像标签。受限容器解码与并发限制等定向验证 35 项通过；保留无网络、只读文件系统及资源限制。
- `personal-device-input-owner-ui.test.ts` 原来用按钮 disabled 判断撤销完成，但 busy 期间已 disabled，此时新提交可能仍返回额度耗尽 409。改为先监听精确撤销请求，再等待 200、对应 permission 的 revoked 回执及页面“已撤销”，之后保持原 403 和仅一次上游调用断言。定向复跑及最终全量 Chromium 均通过，未放宽状态码或增加固定 sleep。
- 只在验证子进程移除宿主的 `NODE_OPTIONS` / `NODE_USE_ENV_PROXY`，防止宿主实验代理影响 stderr 和网络钉扎测试；系统代理与产品逻辑未改。

复现完整验证：

```sh
env -u NODE_OPTIONS -u NODE_USE_ENV_PROXY \
  PATH=/opt/homebrew/opt/node@22/bin:$PATH \
  ANYVIA_AVATAR_DECODER_IMAGE=anyvia-avatar-decoder:gateway-perf-20261023 \
  pnpm gate:full
```

### 保留的失败

1. `gate-full-1.log`：Node 2,719 通过 / 61 跳过，tooling 311、smoke 1、native 10 通过；Chromium 177 通过 / 1 失败 / 4 跳过，唯一失败为上述撤销竞态；E2E 未执行。同时检测到并行前端源码变化，故该轮不是最终候选证据。
2. `gate-full-2.log`：前端最终构建通过，新增 contract-split 探针的 5 个 lint 错误阻断后续阶段；日志完整保留。修复后全仓 lint 通过，再从头跑标准门禁。
3. `gate-full-3.log`：最终整轮成功，未拼接前两轮的分段结果。以下均来自该日志。

| 阶段 | 通过 | 失败 | 跳过 |
| --- | ---: | ---: | ---: |
| Node | 2,846 | 0 | 61 |
| Tooling | 311 | 0 | 0 |
| Smoke | 1 | 0 | 0 |
| Native | 10 | 0 | 0 |
| Chromium | 180 | 0 | 4 |
| Vitest 合计 | **3,348** | **0** | **65** |

构建、全仓 lint、类型、legacy bundle 一致性、架构边界、升级溯源、模型价格证据均通过；另外 API index 和 `git diff --check` 通过。E2E 的 source → gateway → 两个 WebSocket surface → test-inbox 链路通过，离线重连收敛为 true；本轮观察可见 8ms、已读收敛 5ms、dismiss 收敛 1ms，仅为隔离测试结果。

`gate-source-before-3.json` 与 `gate-source-after-3.json` 覆盖 2,205 个源码、测试、配置及诊断代码文件：HEAD 相同，新增、删除、内容变化均为 0；见 `source-comparison.json`。通过测试中未发现回归，65 项既有跳过不计为通过。默认 `gate:full` 浏览器阶段仅 Chromium，未扩称 Firefox/WebKit 或 Windows/Linux 通过；历史多设备 SLO/HA、72 小时长稳、真实慢客户端容量和 G6 的 O(E) 集合边界仍未关闭。
