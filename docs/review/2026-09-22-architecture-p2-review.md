# P2 全量变更复核、修复与下一轮范围

2026-09-22。**P2 的拆分方向成立，本轮发现的三类问题已直接修复，最终本地完整门禁通过。** 允许作为后续本地架构实施的基线；没有因此授权合并、发布、部署或真实 Agent 操作，也不能承诺不存在任何缺陷。下一轮一次连续推进剩余可安全验证的工作，不再按每个 P 编号要求用户反复开会话。

## 1. 基线与审查覆盖

工作树 `/Users/wangyixiao/WorkSpace/Octoooo-architecture-p0-p1`，分支 `codex/architecture-p0-p1`，HEAD `251f7134dd29623b29090979e996958b108d069f`。开始时原 P2 清单 49/49 文件 SHA256 匹配，candidate.patch 的 SHA256 匹配，原门禁和包 runner 退出 0 的记录可核验。

本次完整阅读 P2 新增/修改的端口、Codex 归一化/target、composition、service、dispatcher、repository、records、commands、对应新测试与既有测试变更、实施记录和开发说明；对照拆分前 AgentInput、TTL 补丁和 Gateway 的真实 owner/device 路由，核对运行入口与权限边界。原 P0/P1 文件沿用前轮已审查结果并核 hash，没有把 vendor 全库重新审计或全项目形式证明当作本轮范围。

前序自检的 1308 个 Node 测试通过属实，但未覆盖下述反例。测试数量不构成正确性证明。证据目录为 `artifacts/architecture-p2-review/`；本次没有外派独立 reviewer，本次自行修复后的验证属于自检。

## 2. 发现与直接修复

### R1 / 高优先级：中立会话引用缺少核心一致性校验

原核心在 create/inspect/resume/adopt/reconcile/steer 时仅调用 connector 自己的 `matches`；既有 Codex 检查只比较 native ID/cwd，Ticket 检查只比较 target/ID。新引入的 SessionRef 即使 host/instance/target/id 与当前 connector 不一致，仍可能继续派发。acceptedTurn 的校验发生在副作用后，不能替代派发前验证。

修复：`port.ts` 增加 `matchesSession`，核心统一验证非空 ID、ref.id、host、instance、target 和预期会话 ID，再执行 adapter 特有的目标检查。dispatch、adopt、resume、steer、unknown bind/apply/inspect 使用同一检查；unknown 诊断也拒绝错配的 TurnRef，避免向 owner 展示可被误认成当前会话的证据。

反例：四种 SessionRef 错配在修复前都实际发出了 `first`。修复后无发送、创建结果保持 unknown；补充 inspect/apply 错配验证不释放队列。注意这是可信 adapter 归一化输出的一致性检查，不是插件沙箱或原生实例的密码学身份认证。

### R2 / 高优先级：创建回执可能将两个逻辑队列绑定到同一 native session

原 adopt/manual bind 有重复检查，但 create 成功后的 repository.bind 没有。若来源返回已有 native ID，新的逻辑会话也能开始写入，同一个原生线程形成两条 dispatcher lane。正常 Codex 创建通常返回新 ID，但公共端口不能把这个保证隐含给所有 connector。旧路径也存在此缺口，本次一并收敛。

修复：`InputRepository.bind` 在实际写绑定前，以当前存储模型中的 endpoint/native ID 核对是否已有其他逻辑会话；冲突拒绝，创建结果进入 unknown，不自动发送、重建或改绑。检查与 UPDATE 均为同进程同步 SQLite 操作，无 await；未增加数据库迁移或分布式锁。

反例：修复前第二次 project_new 返回 `delivered` 且写入原会话；修复后为 `delivery_unknown`，只保留第一次发送。没有扫描、改写真实库中可能存在的旧重复绑定；当前保证仍是单网关进程，非多进程并发写入。

### R3 / 中优先级：摘要轮次被提前当成完整结果

Codex thread/read 或 resume 如果带 summary/notLoaded 的 terminal turn，原归一化把它放入 `current.turns`，dispatcher 优先使用该条目，跳过 lookupTurn；消息变成 completed 后退出 pending 扫描，完整回答可能永远不加载。摘要带部分文本时还会把片段作为最终结果。该缺口沿袭旧实现，P2 没有消除。

修复：Codex adapter 的 SessionState 不内联已明确标为非 full 的 turns，使现有 lookupTurn 路径负责完整读取；原生状态/摘要语义留在 adapter 内，核心不重新解析 Codex itemsView。兼容既有未提供 itemsView 的响应。完整加载失败时保持 delivered 并稍后重查，不重发输入。

反例：修复前 summary/notLoaded 两例都未调用 lookup；修复后获得完整结果。新增历史读取暂时失败→下一次成功的恢复测试，确认没有重复发送。

### R4 / 开发文档：干净环境验证顺序不正确

公开命令先执行需要 Chromium 的包测试，之后才安装 Chromium；缺少 Python 3 前置条件。已调整为先准备浏览器再测试，并声明 Python 3。本次未再次清空依赖从零安装；完整包测试仍在仓外新目录安装执行，不将文档修订冒称新机全部实测。

## 3. 验证与原始失败

[修复前反例日志](../../artifacts/architecture-p2-review/regressions-before.log)：2 文件，7 failed、35 passed，进程退出 1。包含 R1 四例、R2 一例、R3 两例。随后相关四文件 50 项通过；再补两例恢复/错配路径，最终纳入全集，不叠加统计。

最终命令由 [final-checks.sh](../../artifacts/architecture-p2-review/final-checks.sh) 执行，`set -eu` 保留每一步失败信号；[runner 终态](../../artifacts/architecture-p2-review/final-checks.json)退出 0，[完整日志](../../artifacts/architecture-p2-review/final-checks.log)。实际调用：

```sh
python3 scripts/r6-isolated.py sh artifacts/architecture-p2-review/final-checks.sh
# 脚本内容：pnpm gate；pnpm test:architecture-package；git diff --check，逐行执行
```

| 检查 | 本次最终结果 |
|---|---|
| pnpm gate | 退出 0；当前默认 test 明确为 vitest run --maxWorkers=2 |
| lint / typecheck | 全部通过；新代码及测试均纳入 |
| Node | 70 文件，1317 项通过，0 failed、0 skipped |
| Chromium | 2 文件，47 项通过；与 Node 集合存在重叠，不加总冒充独立用例 |
| e2e / build | 均通过；合成 source→gateway→双 WS→test-inbox，非真实 Agent |
| 仓外合同包 | 14 步全部退出 0；22 浏览器场景/49 步、C host 15 场景；临时消费者实际删除 |
| diff | git diff --check 退出 0 |

包与前序 byte-identical，SHA256 `59f846491a17e0d1fe45458071688d32f9216f0c33ca7a5436de674e1a922fcb`；[本次 tgz](../../artifacts/architecture-package-XmRVoF/anyvia-contracts-0.1.0-local.1.tgz)、[消费者结果](../../artifacts/architecture-package-XmRVoF/result.json)。本次没有改浏览器 UI，未重复把截图浏览当成必要的新 UI 验收。

S1 将 worker 固定为 2 是明确的资源策略，保留测试发现、断言和原 10 秒 hook timeout；本次验证的是这个新默认命令。旧默认并发失败仍属历史证据，不能删除，也不能宣称已证明其浏览器内部根因。

## 4. 保留的架构与限制

- 中立能力接口、独立结果/接纳事实、Codex 私有字段归一化、命令/存储/派发职责分离保留。核心目录没有 Codex wire 字段解析；旧构造器和导入出口保留。
- TTL/授权的 await 后和 effect 前复核、幂等、provisional、设备私有正文、unknown 不自动重放、唯一会话 writer 保留，现有回归通过。
- 当前 production composition 仍只有 Codex，ControlProject/SQLite 仍有历史 cwd/endpoint。无 cwd 的端口验证成立，但测试投影空 cwd 不代表通用远端项目注册已经产品化。未来真实 connector 应由其本身注册/target 映射解决，不能把所有云 target 填成同一个 endpoint/cwd。
- 原生 SessionRef.instance 现在对应配置 endpoint，不是重启世代的可信认证；新实例复用地址的验真需要真实来源能力，不能凭本轮字段检查宣称已解决。
- 真实第二 Agent、原生/真机、远端 CI、公开许可、签名、部署、持续使用未验证。任一缺项不阻止无依赖的本地架构工作，但阻止对应完成声明。
- 主仓已记录的 1386 文件 hash 无变化；本轮候选代码改动仅上述 adapter/core/test 与文档。最新 [保护及变更核对](../../artifacts/architecture-p2-review/protection.json)、[完整候选 patch](../../artifacts/architecture-p2-review/candidate-reviewed.patch)、[文件清单与指纹](../../artifacts/architecture-p2-review/candidate-reviewed.json)。未 commit/push/发布。

## 5. 一次连续完成的下一轮

建议新会话，继续使用同一候选 worktree，并停止其他会话对此目录写入。原因是下一轮从单一 AgentInput 拆分扩展到网关、Web、平台与发行边界，需要明确的新授权范围；不是原实现需要推倒重来，也不用再开一轮只修 P2。

下一轮按依赖顺序连续执行：P4 提醒可靠性 → P3 网关/Web 解耦 → P5/P6 已有平台的实际共享与适配 → P7 可离线验证的来源边界及 P8 贡献/构建发行闭环。已有正确实现不重复抽象；无消费者不建空包。P7 真实账号写入、可选跨设备正文共享、许可证选择、签名/安装/发布仍依赖明确条件，不为“全做完”而猜测或越界。

完整零上下文交接在 [下一轮实施 Prompt](2026-09-22-architecture-p2-review-IMPL-PROMPT.md)。阶段间做必要自检，发现真正依赖阻塞只冻结该部分，继续其他已授权工作；结束一次汇报完成、部分完成及真实阻塞，不把每个 P 编号变成一次用户接力。
