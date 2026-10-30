# 原连接恢复与一次有界任务准备（2026-10-25）

状态：**IN_PROGRESS；真实任务未执行**。范围仅为恢复原只读链及一次有界任务的必要准备。此增量不覆盖[唯一续做 Prompt](2026-10-25-ONE-BOUNDED-TASK-CONTINUE.md)的全量约束，不封 SDK45、不启用 Source17、不改变 J01–J22/P01–P08 的 30 个 NOT_RUN。

## 候选与原运行时

- Windows `main@5874626b36fc90318f8266a3783ae0a7a8b956f1` 含源码基点 `1b9966cd73145dfe4fa70278cf52ddb4e1a596a5`，开始时工作树干净。本次仅 8 个产品/测试文件，精确字节见本机 `artifacts/bounded-task-20261025/candidate-pins.json`，未把旧候选混入。
- Mac 已接受源码目录的 11059 个文件与 2026-10-25 12:18–12:37 完整门禁输入匹配。原 Gateway 使用该基线正常前台启动，原 home、密钥、证书、配置与 inode 均核对保留；`/health` 与 `/owner` 返回 200。内存解锁未恢复，不把服务可访问等同原身份已解锁。
- 本次改动在独立 Mac clone `Anyvia-bounded-task-20261025` 正常安装同机冻结依赖并构建；11059 个文件与已验证基线加 8 个增量的合成清单一致，sourceDrift=[]。运行中的基线 Gateway 源目录没有被覆盖。
- 本轮预检查时 Mini 原 Recovery 监听仍在，未轮换凭据、改变水位或修改其服务。Native 仅由原授权聊天在其自己仓库操作。

## 修复与独立复核

Host 的旧实现把过期证书同时用于拒绝历史邀请枚举与签名封禁回执导入。新增回归先实际失败 `AUTH_REVOKED`；现在历史验证仍核对原 setup/enrollment/config、CA、私钥、证书签名和 Host 绑定，只把当前证书存活检查留在活准入层。新邀请、批准导入、profile 生成及 Host transport 均继续要求有效证书。负事实仍只收紧权限，采用原 intent→精确 completion 幂等恢复，不生成批准、credential 或 profile。

Owner 控制页增加已有 SDK44 `hardCostCap` 的明确输入，保留原默认值；填写金额本身不宣称硬限制。仅 8 项真正采用新 budget 的动作显示可编辑额度，6 项沿用原 lease 的动作说明原许可继续生效，其他动作不显示额度。`hardBudget` 不支持严格保证时，Original/Execution/Native 的原拒绝不变。

独立只读评审发现一次“旧 lease 动作显示新费用开关却忽略其值”的问题，已修复并复核；全部 24 个动作的预算映射独立动态检查通过，4 文件 15 测试通过，限定范围没有剩余阻断。该评审不代表真实 Native、模型或费用结算验收。

## 真实链路证据矩阵

| 环节 | 本次实际证据 | 当前边界 |
|---|---|---|
| 原 Gateway | 基线普通前台启动，HTTP 200，原 pin/inode 校验通过 | Vault 解锁 NOT_RUN；没有代填口令或重新登记身份 |
| 原 Host 历史恢复 | 新候选真实 `connect-octodesk` 前台向导已列出原父邀请 fenced、原 child awaiting approval | 这不是 Native 当前批准或签名负事实 |
| 原 child / Native pending | 已摄入 Native 原 pending UUID 的 not_accepted 与原 child 本机 fence，摘要与原 Host 邀请一致；尚无共享签名 disposition。原 workspace 在重启后 device 变化，现有产品会拒绝 fresh picker 解析 | 不生成替代 operation，不从已关联 child 的父记录造旁支 |
| Host 活证 | 原证书与原 key/CA/enrollment 对应，但已于 **2026-10-25 10:37:26+08** 到期 | 新邀请/批准/profile/执行全部阻断；未续证、改时钟、重批 Host 或手写 CA/DB |
| 普通 Owner task 控制 | 软件浏览器通过严格费用选项→原 SQLite 预览→scope 失效后同 ID 查询/取消 | 真实 task grant/intent/execute 均 NOT_RUN |
| 最终 provider | Native 与本仓有限源码复核均发现：严格费用仍被拒绝；organization transport 改写外层请求；云代理 final boundary 仍 fail-closed；server 存在 fallback 且 client factory 未显式 maxRetries:0。直连 DeepSeek 校验器仅接受特定直连 URL/model，上界 1,048,576 tokens 超过 1,000,000，不能代表现有 cloud 路线 | 没有以短 prompt、一次 iteration、客户端估计或测试 resolver 代替最终 body/Source/recipient/额度证明 |
| 原 native task/run | NOT_RUN | 没有实际任务 ID，不造产物或成功回执 |
| 终态、实际结果、用量 | NOT_RUN | 本次真实模型调用 0；没有费用/用量结算可宣称 |

原只读邀请/grant 的到期和 Native `INVITE_EXPIRED` 失败保持。Host 当前证书过期与只读 grant 到期是不同条件。现有 renew 只处理尚未配对的 expired_unapproved 登记；现有 rotate 需要活 mTLS，且 setup-only 未生成 CSR，不能当作已可用的同 Host 到期恢复入口。在“保留原证书、不重批 Host”的本轮约束下，没有可直接使用的活证恢复步骤。

## Native 实际准备与公开证据摄入

Native UI 修复提交为 `7fa8d6f46ba0f01d46249176800bf80ba11dfba1`，独立候选继承保全头 `96cd4c2b`，未合 Native main。Native 提供的验证记录显示 17 项组件测试、core build、desktop types、renderer 诊断构建、ESLint/tokens/components/drift 与限定独立静态复核通过。Mac 编译使用的全部 tracked 工作字节与该提交一致，Git metadata 仍是保全头；诊断构建不等于生产 build、安装或签名通过。原 production FAIL40 及 design:review 因缺少 5173 服务而失败的记录保留。

本仓逐字节数和 SHA256 摄入 21 文件公开白名单，peer manifest SHA256 `c0166ae70e72bf746d1a06b8159087f45fb4e6b0f99656e52b935a0e8005eb86`；本机目录 `artifacts/bounded-task-20261025/native-public-intake-2/`。严格 8 字段 health 通过本仓生产 decoder，instance 对照原私有映射一致；原 pending 与 fence 的 child 一致，fence 邀请摘要与原 Host 文件相符。首次截图未显示完整 alert；保留该图，后续仅滚动现有页面补图，本仓实际查看确认中文过期解释可见，未重复 fence/approve。

Native 只读公开观察显示原 schema178，批准/connection/accepted pairing operation/owner confirmation 均 0；task/provider attempts 均 0。共享 campaign 仍为 128 次/1,000,000 tokens，reserved calls/tokens、reservations、transfers 均 0，原 principal 与当前 cloud 主体不同，没有迁移。原 UnusedOwner 的 M140 确认/原事务迁移路径已存在，仍应在任务范围真正就绪后由原用户确认，不能改表代替。

原 Native App 已正常恢复，原 instance/指纹/账户及 Agent/model 保留，云模型仍是原 organization/proxy route。该诊断窗口的既定驻留截止为 2026-10-25 15:44:08+08，不承诺长期可用；当前 health/locator 也不是 signed socket probe。两侧都没有新 invite、UV、OS picker、Native approval 或模型调用。

本仓又只读核对了 11 个相关 Native 源文件，将文件 SHA 记入 `native-limited-source-observation.json`，未读取其原 DB/token/key。对端独立 provider 审计 SHA256 `03b2ab4c6cdd6ea1b39e7494b9a83d0b61003875db93dbb7c639f14436eb8c58`。现有 client 的 `maxRetries:0` 与 `maxToolCalls:0` CAS 已存在，但均不能证明 server 最终 body 的单次供应商尝试、Source/recipient 和硬费用上界。

## 软件验证与保留失败

| 检查 | 结果 | 范围 |
|---|---|---|
| Windows focused | 6 文件 26 项 PASS | Host 登记/配对/负事实、Owner 原控制与模型 |
| 独立 focused | 4 文件 15 项 PASS | 另核 24 个动作预算映射；不接真实服务 |
| Windows Chromium | 1 文件 11 项 PASS | 普通移动页面实际 strict budget 预览，权限失效后的原操作查询/取消；虚拟认证器 |
| Mac frozen install/build/focused | PASS，6 文件 26 项 | 独立 clone、同机依赖；8 文件与 Windows 一致 |
| Windows 日常 gate | exit0；文件 557 passed / 15 skipped (572)；用例 3568 passed / 30 skipped (3598) | sourceDrift=[]，8 文件与独立复核及 Mac 字节一致 |

正式 `gate-3` 时间为 2026-10-25 13:42:54+08 至 2026-10-25 14:25:20+08；管理员审计 `2c5666fe439e47b5a26d6aebf8e9716f`，TimedOut=false。日志 SHA256 `ffe6bae29dad653290c854d5ed5084f63af6ce6916ad20475251f7dcec04a0c4`；候选清单 SHA256 `2447093d700c5f92cd20085dceed590c08061686f314f552f9610b7d27abbb94`。本机证据索引 `artifacts/bounded-task-20261025/evidence-index.json` SHA256 `7853e9b03f7eb71e8d497af1a7272b5a6e2b9a64b9f189d37b87d7043f8ae909`，绑定门禁、定向测试、独立复核、Mac 摄入、Native 公开包及原运行时观察。源码改动尚未提交，不能把基线 commit 当作本轮增量已合入。

原 `gate-1` 普通 shell 遇符号链接权限问题；独立最小复现返回 `EPERM`，保留失败日志并按 PID/启动身份仅终止该测试树，整轮为 FAILED_AND_INTERRUPTED。`gate-2` 管理员桥环境缺 pnpm，exit1；采用先前已验证的 pnpm11.20.0 shim 后重新运行。没有修改断言、条件库存、阈值或认证规则。Mac 首次 build 因子进程 PATH 无 pnpm 失败；只为该检查目录增加固定运行时 shim 后 build-2 通过，原失败保留。

本次没有改协议、公共包或 SDK 导出面，没有另跑整套 `gate:full`、其他浏览器、原生平台、安装、签名、发布或 72 小时长稳。过去完整门禁的通过不替代本次增量检查；软件夹具不等于真实联合链。

## 后续恢复边界

先解决三个具体硬条件：同一 Host 到期证书的正式恢复方式；同一 Native workspace 在 OS 重启后的正式绑定恢复方式；同一云端 Agent/model 最终 provider 请求的 durable 预算、Source/recipient、重试/回退接线。前两项目前没有在保留原锚点约束内可直接使用的产品恢复入口；不手改证书或 workspace DB，不用新身份/新目标绕过。共享签名封禁文件出具前，Host/Owner 不能把本机 fence 当完成。仅重新选择目录或刷新 UV 不能解除当前阻断。另一次针对该断点的独立只读复核确认：SDK44 没有消费可信旧 manifest 的签名负事实产品入口，当前持久 context/fence 也未保存可由此入口重用的完整 manifest；直接调用共享 signer 不构成合规恢复路径。

不能在上述硬条件未满足时安排 10 分钟新邀请或 5 分钟 UV。文件、Host TTY、Native 原窗口和最终请求预算就绪后，再集中由本人完成原解锁、必要的原主体确认和新范围批准。模型尝试仍默认最多 1 次、无自动重试/回退；共享 128 次/1,000,000 tokens 上限不提高，unknown 不退款重放。

所有原 FAIL、unknown、NOT_RUN 保留；整体仅 IN_PROGRESS，30 项联合验收未关闭，72h NOT_STARTED。
