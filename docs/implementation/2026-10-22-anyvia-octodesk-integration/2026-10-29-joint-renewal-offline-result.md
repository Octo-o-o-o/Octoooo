# 2026-10-29 三端续期整链与 Windows 权限验证

本报告记录Source14/case11的原始交付。其后确认框修复已在新Source15/case12完整复测并通过独立复核，见[最新结果与实际剩余前置](2026-10-29-source15-renewal-ui-offline-result.md)；下文当时的确认框缺口由该新证据闭合，旧包及历史结论保留。

本轮完成隔离公共实例的 Root → Host → Native 连续续期验证，以及 Windows 原87项权限失败的专项复测。成功链为 `PUBLIC-chain-11`，Root 退出码0、`root_closed.cleanupFailures=[]`；不是把不同失败轮次的分段结果拼成通过。

最终独立只读复评已通过：逐项核对两包、67份跨包相同原件、14个Ed25519 proof和旧Host2票据、七表七阶段、两次准备及关闭证据。它确认本轮公共整链范围，不将离线结果提升为原实例或完整UI验收。

状态为 `PUBLIC_RENEWAL_CHAIN_VALIDATED`，`READY_FOR_OWNER_TEST=false`。没有开启真实45分钟窗口、批准真实新Task或模型调用、接触或迁移原资料库，也没有提升正式准备指针。真实旧任务和未知费用仍保持未决；不得重放、自动调度或据此退还预留。本报告不是正式执行许可。

## 连续验证的实际结果

成功轮使用同一冻结候选：Root C5-D4、Native Source14-4 / Runtime14-3，集成合同1.24.0、Native资料库schema 184、GUI版本0.2.16。四个摘要如下：

| 候选 | SHA256 |
| --- | --- |
| Root source manifest | `58525bc9ab640905feeb65990388881beba506260ea2d7d4948d9f47b0a838c0` |
| Root runtime manifest | `249011e908f3484e50d54979e4a1b4f5c96ed09524f6fa280f436f3174a501a0` |
| Native source manifest | `69b37069f8ea6ba3d9a38126a540c06759b70a052df13a417e82dc37b47bb1d5` |
| Native runtime manifest | `9ab9264a6cdbb2bb0c800cf1a55e781121152066de891b222022a03244c850a8` |

| 阶段 | 实际证据和结果 |
| --- | --- |
| 初始公共连接 | 创建独立Root/Host资料库和测试密钥，实际Host证书注册、Native签名批准、Host探针及Root完成激活。初始epoch2快照是明确夹具，不冒充产品首次配对全流程。 |
| 完整旧授权历史 | 独立过期命令仅作否定处置；真实生成未批准邀请并自然到期、Native签名封禁、Host和Root导入；随后Root真实bounded source续期、Native真实授权消费及签名审批、Host探针、Root激活A1。没有SQL伪造续期结果或换授权头。 |
| 旧未决状态 | Root通过原stage/beforeOffer/unknown路径保留Goal和1次/$0.02预留，Host原日志构造器记录同一真实签名票据；普通Native运行时先正常关闭，再制造明确合成的旧Task/Run/Goal历史。原旧授权及审批结果直接复用。 |
| GUI第一次准备 | 实际正常GUI启动，原凭据准备入口及observer返回ready，绑定旧审批、窗口和准确候选。 |
| 实际追加续期 | Root原driver生成续期，Host原successor fence签署邀请，Native原trusted approveRenewal实际写新审批、凭据及授权头；第一次准备实际变为not_prepared。 |
| GUI第二次准备 | 同一PID `74940`、同一进程nonce再次通过原准备入口和observer；使用新challenge并绑定新审批。 |
| 新授权激活 | Host实际accept/configure/probe，Root实际import/resume到`renewal_active`；新setup `43143ab6-8eb1-4fbc-a4e5-ec45c5f94863`，新grant `783a06bd-0a4c-4d69-9cb9-1149c1f28706`。 |
| 停止和保全 | GUI正常exit0，Root正常exit0；Root/Host旧快照在续期前、续期后和停止后相同；Native五类旧记录以及provider attempt、validation reservation两表逐行摘要相同，未清偿未知预留。 |

成功轮Root事件从22:24:01至22:31:53（Asia/Shanghai），约7分52秒。受测新Task为0、真实provider调用为0，新provider attempt增量为0；新追加槽未消费。没有写`host-run-ready`，driver停在实际续期完成之后、执行传输之前。Native受测GUI阶段普通恢复调用0、原系统凭据调用0、外部网络尝试0，自有socket等产物无遗留。

Native历史基线包含**1条明确合成的before_dispatch attempt**，并由原预算API建立65792 token永久预留；这不是一次真实provider请求。reservation到attempt/campaign有实际外键，attempt到task/run采用字段绑定，不统称整条外键链。合成历史时间取已签Host2票据的真实issuedAt，同时保留实际夹具写入时间；所有活的审批、签名、GUI和传输使用真实当前时钟。

## 证明边界

- 使用全新公共实例、测试密钥、公共Owner/Recovery与Native系统凭据/确认替身；不代表原账号、原Keychain、真实Owner/M140或模型账单验收。
- Root外部harness显式提供合成的进程入口/模块搜索路径事实；候选树仍完整核验。这不等于正式Root CLI成功启动证明。
- 本轮Root资料库在受测段已解锁，没有补测真实锁库等待和人工解锁流程。
- Native实际GUI完成两次准备和一次产品续期；测段没有通过SQL改审批头。旧Task/Run历史为测前夹具，不把它说成真实执行历史。
- 续期由真实受信IPC调用，不代表完整可视续期表单操作或组件刷新验收。实际准备状态由原observer及审批绑定证明，不以截图背景的状态文字代替。
- Socket旁路摘要只作关联证据，不能以零日志证明没有发送，也不宣称独立重验了缺少完整原文的IPC回包签名。成功探针以实际冻结Host verifier、Root激活及连续记录为依据。

## Windows 87项失败

原87项均为真实NTFS符号链接操作的`EPERM`，使用同一固定Node运行时，通过已有管理员桥执行四套确需该权限的测试：**290 PASS、2项既有macOS专用SKIP、0 FAIL**。87个旧失败按文件和完整用例名逐一映射到本轮唯一PASS，1057项源码固定记录未漂移，独立复核已重算映射。

没有修改UAC、开发者模式、系统权限分配、产品检查或测试断言。普通进程的符号链接权限不变；旧完整门禁退出1的日志保留，本轮专项通过不等于重新运行完整gate。详见[权限验证报告](2026-10-29-windows-permission-validation.md)。

## 保留的失败及修复范围

此前公共case1–10及一次case11启动准备问题均保留，修补发生在隔离验收夹具中，没有放宽冻结产品门禁：

| 问题 | 修正 |
| --- | --- |
| bridge未就绪、Execution嵌套读取、Personal事务遗漏、请求编号含空格 | 实际ready后才开链，采用正确事务边界和合法编号。 |
| Host日志库缺失、验证campaign未建立 | 用原日志构造器及原NativeValidationBudget.bind建立前置。 |
| 审批和通信运行时未共享Wold | 在旧Task/Run尚不存在时，正常dispose并通过原运行时构造流程加载同一授权。 |
| Host2票据超过10秒、issuedAt可能早于A1 | 使用原SDK校验/签名的准确短票据，并核其不早于实际审批。 |
| 夹具固定时钟与实时消费时钟混用 | 活的产品对象统一真实Date.now，不回填或改签旧记录。 |
| 全局日志名冲突、准备阶段路径替换指向旧PUBLIC目录 | 每轮独有输出目录，新建完整只读helper副本；实际info与fresh实例核对后发布ready。旧目录未重开运行时或重放Task。 |

成功轮Native helper为独立冻结的H11-v2，manifest SHA256 `0beed15b838c7e87446015b99d4c56289b318e3e9f0485cd8cd05397132b233b`，16个成员已独立核对。实际连续结果和最终复核索引随本报告的交付证据保存；早先静态报告不能替代运行结论。

## 当前剩余项与后续安排

| 项目 | 处理要求 |
| --- | --- |
| 原任务与费用未决 | 可与单独追加许可分开，但记录、已用Goal和预留永久保留；不能通过重放核实。 |
| 确认弹窗长摘要显示 | **正式本人操作前须修复/验证**。实际公共截图显示fingerprint和approval单行被裁；数据原文完整，但该弹窗没有专用复制或展开入口，不能以测试可读innerText代替用户可核验。Native会话已按本人新指令另行推进Source15修复与真实公共截图验证。当前通过仍准确对应14系冻结候选，不自动转移到Source15，也不称全量视觉验收通过。 |
| 原Host证书、原实例schema与正常系统凭据 | 尚未操作。后续集中管理准备，只处理当时实际缺项，不机械重复已完成身份链接。 |
| 正式单次追加许可 | 未授权真实新Task/provider或额外预算。须固定最终候选与原连接，另行明确最多1个新Task、1次provider尝试、该任务上限$0.02和本人新的开始。 |
| 最终模型全文与真实账单 | 本人确认实际全文卡片一次；最多256输出、零工具/Source/Memory、无思考/重试/fallback。卡片缺失或过期则停止。 |
| 原实例与72小时稳定性 | 尚未启动。另行明确客户端、工作负载、权限、预算与失败停止方案；不能把一次45分钟/1Task/$0.02许可延长为72小时或推导自动续期。Native新一轮UI候选和准备工作与本轮14系证据分列。 |

暂不开真实45分钟窗口，目前无需本人操作。后续管理与执行窗口仍分开，T+40正常停止、T+45硬截止；未知结果只核同一操作，不自动重试或延窗。此前未激活操作包保留，新的公共整链证据是补充验证，不是启动原实例的许可。

## 证据入口

- [汇总离线验证补充包](../../../artifacts/connection-renewal-20261026/offline-joint-renewal-20261029/offline-validation-supplement-2.zip)：汇总本报告、双端原证据包、Windows专项原件和独立复评；状态仍为未授权真实执行，不替换原操作包或准备指针。
- [Root整链与失败轮次证据包](../../../artifacts/connection-renewal-20261026/offline-joint-renewal-20261029/PUBLIC-chain-evidence-1.zip)：392个索引成员、6,100,821字节，SHA256 `43c4e127235d7fb00cc87c33858f677ce318de6222e26868bcfe3218c37caba7`，已逐成员核对。
- [Native完整阶段证据包](../../../artifacts/connection-renewal-20261026/offline-joint-renewal-20261029/native-public-joint-renewal-case11-v2.zip)：195个payload和INDEX、12,835,753字节，SHA256 `e586cbee3912ae7154e2a19ff8d812184cceb290b04cdba78f8b3ebb10fc9cc0`；INDEX SHA256 `00f47e95e81b7b206b68bfc2cf9b8313aecf37d592c61d498e589cac2bcf69fa`，Windows逐成员核对通过。包含完整七表投影、19个普通恢复方法的原V8计数、确认截图及精确PID清理台账。成功轮正常退出；历史准备期另有三个bridge显式SIGTERM及未保存退出码的早期尝试，不把历史都称exit0。
- [成功轮实际结果](../../../artifacts/connection-renewal-20261026/offline-joint-renewal-20261029/PUBLIC-chain-evidence-1/PUBLIC-chain-11/root-joint-chain-result.json)与[事件和关闭结果](../../../artifacts/connection-renewal-20261026/offline-joint-renewal-20261029/PUBLIC-chain-evidence-1/PUBLIC-chain-11/root-events.jsonl)。
- [冻结helper限定静态复评](../../../artifacts/connection-renewal-20261026/offline-joint-renewal-20261029/independent-review/joint-renewal-harness-static-review-4.md)：SHA256 `adadaa2818d7158b5df0de73b17fb884d5911071a636fc8442fa9de480a0e115`。
- [Windows独立复核](../../../artifacts/connection-renewal-20261026/offline-joint-renewal-20261029/independent-review/windows-permission-87-review-1.md)。
- [最终联合限定复评](../../../artifacts/connection-renewal-20261026/offline-joint-renewal-20261029/independent-review/joint-renewal-final-review-1.md)：9,302字节，SHA256 `5ee6cd978ffd2d08697b5402e2c2c84c3f5d95eda796b65feb8d59d99a08aad6`。Root系统退出码依据实际执行工具回执，另存明确标注为作者采录的[回执](../../../artifacts/connection-renewal-20261026/offline-joint-renewal-20261029/root-case11-tool-exit-receipt.json)，不是独立重跑。

正式准备指针仍为原HOLD；SHA256 `c0e49ec3a22e1324fada1bf45f5c58cfbe93624c59e917f9abecc5577dbf06ef`，本轮没有提升或覆盖。
