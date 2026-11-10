# 2026-10-29 Source15 确认框修复与三端续期复测

Source15 在全新隔离公共实例 `PUBLIC-chain-12` 连续完成 Root → Host → Native 续期链，Root 及 Native GUI 均正常退出0。此次重新实测新候选，没有沿用 Source14 的 PASS；[此前整链及 Windows 结果](2026-10-29-joint-renewal-offline-result.md)和原包保留。

最终独立只读复核已通过本轮限定范围：连续续期、七表与预留保全、正常停止，以及四张实际GUI截图和几何数据。凭据确认框的长摘要裁切缺口已闭合；原实例目录恢复管理路径仍是独立工程前置。

Root 事件从23:00:44至23:08:09（Asia/Shanghai），约7分25秒。同一正常GUI进程 `92122` 完成两次凭据准备，进程nonce相同，两次challenge和approval不同；真实续期使第一次准备失效，第二次准备绑定新审批。Host实际探针、Root激活及停止均通过。没有生成执行传输就绪文件，没有消费追加槽。

`READY_FOR_OWNER_TEST=false`，没有真实执行许可或新的45分钟窗口。0真实新Task、0真实provider请求，旧任务继续未决，不重放、不自动调度。本报告不批准原实例迁移、证书恢复、真实凭据解锁或72小时验收。

## 精确候选与修改范围

| 候选 | SHA256 |
| --- | --- |
| Root C5-D4 source manifest | `58525bc9ab640905feeb65990388881beba506260ea2d7d4948d9f47b0a838c0` |
| Root C5-D4 runtime manifest | `249011e908f3484e50d54979e4a1b4f5c96ed09524f6fa280f436f3174a501a0` |
| Native Source15 source manifest | `5e19699562567229c87b93d7f2fb238c61d04758acc8702b91ec98b5bf176ae6` |
| Native Runtime15 manifest | `8f8c961a9ebb3f97f72f6ceafeef93cbb547c2d1d32446bb1241ef8b8e67a6e7` |

独立静态复评确认 Native 仅修改两个确认框源文件及两个对应测试文件，无源文件增删；后端授权、续期和预算源码未变。三个集成确认类别使用结构化详情，长值换行并可选择文本。Root12 的主helper只改变轮次及引用编号，history helper与11逐字节相同，phase2仅更新Native两个候选摘要。新Native H12的16个成员及manifest固定为 `84d2dcc556d625ecc14b9e8cc690794e319bd79552cf7601084a56f62b3b6e8f`。

## GUI 与旧状态

实际凭据准备确认框分别在1100宽窗口及800×600窄窗口测量两条完整值、换行范围、横向溢出与选中内容。Root已亲看第二次800×600截图；独立复核另亲看四图并重算geometry，实际视口依次为1100×748、800×600、1100×780、800×600。长值全部字符在视口和详情区域内，无横纵溢出；选中字符串与已验签的原指纹、A1/A2审批摘要逐字相同。指纹、摘要、操作说明和确认按钮均完整可见。没有新增复制按钮，也没有宣称OS剪贴板验收通过。

23项/3文件组件回归、相关lint、设计tokens/components/drift和普通构建通过，未放宽体积门禁。首次构建在嵌套pnpm缺少PATH时退出127、未进入编译；修正启动环境后build2退出0，两份原日志均保留。588份主进程编译文件与已审Runtime14-3逐字节相同。

Root/Host的旧快照在续期前、后及停止后相同，Root旧预留保持1次/$0.02、已清偿0。Native旧操作/Task/Run/Goal/campaign以及provider attempt、reservation共七表，在七阶段完整投影中原字段和值保持，Task、Run、provider attempt及云分发计数无增量；测前明确合成的before_dispatch attempt和65792 token永久预留不是真实模型请求。原V8的19个已列普通恢复方法计数均0，原系统凭据调用0，外部网络尝试0，自有socket等产物无遗留。Root、bootstrap、bridge、controller、GUI均有准确退出或进程检查证据，未扫描或停止原实例进程。

测试使用PUBLIC测试密钥、系统凭据与确认替身、合成旧历史和Root进程入口事实；实际Root候选树和Native正常main/preload/renderer仍核验准确清单。续期经真实受信IPC完成，不能据此称完整可视续期表单、真实Keychain/M140、正式Root CLI、原资料库迁移或真实账单通过。详细证明边界沿用前报告，不因修复确认框而扩大。

## Windows 与剩余安排

[Windows专项](2026-10-29-windows-permission-validation.md)保持已核实的290 PASS、2项既有macOS SKIP、0 FAIL，原87项完整名称逐项对应PASS。Root及该测试源码本轮未变，没有因Native两个UI文件变化重跑Windows测试；旧完整gate失败日志继续保留，不能称完整gate已重跑。

下一阶段仍需准备原实例schema、同Host证书和正常系统凭据的准确管理操作，再按用户届时明确授权执行。Native另一会话的原实例只读预检报告还指出：schema为183，原目录path/inode不变但设备号发生变化，原范围检查会拒绝；当前受限运行时的目录恢复管理入口仍待核实或补齐。该私有预检与本轮PUBLIC证据分列，未迁移原库。不能直接叫本人重复选择目录、通过SQL回填设备号，或启动普通桌面去触发旧任务恢复。

因此本轮只固定Source15候选更新说明，旧未激活操作包及正式HOLD保持。受限目录恢复入口明确后才换版最终原实例操作包；不把Source15公共PASS当作原实例启动许可。真实追加Task/provider及预算、最终模型请求全文须另行明确确认；72小时稳定性需独立的工作负载、预算、观察和停止方案。本轮不启动这些动作，目前无需本人操作。

72小时另有已只读核实的工程项：`scripts/integration-soak.ts:238`的CLI没有给`RealSoakRunner`注入`SoakNativeCatalogue`，现有第176行会正确阻止缺少认证路由收集器的运行。此项不属于原单次Task必经链，本轮记录待后续接线，不删除检查、不用JSON布尔值伪造通过，不修改已冻结Root候选。

## 证据

- [Root新原件包](../../../artifacts/connection-renewal-20261026/offline-joint-renewal-20261029/PUBLIC-chain-evidence-2.zip)：490 payload＋INDEX，8,066,491字节，SHA256 `145c3aaee493cd06982b17d4f67d34be6b81951712339c8a26249883a97e1dc6`，Windows逐成员核对通过；包含历史轮次，当前PASS只取连续case12。
- [case12实际结果](../../../artifacts/connection-renewal-20261026/offline-joint-renewal-20261029/PUBLIC-chain-evidence-2/PUBLIC-chain-12/root-joint-chain-result.json)及[事件](../../../artifacts/connection-renewal-20261026/offline-joint-renewal-20261029/PUBLIC-chain-evidence-2/PUBLIC-chain-12/root-events.jsonl)。
- [Root实际执行工具回执采录](../../../artifacts/connection-renewal-20261026/offline-joint-renewal-20261029/root-case12-tool-exit-receipt.json)：session82474、PID91598、chunk0133c3、exit0，`cleanupFailures=[]`；作者记录实际工具输出，不是独立OS重跑。
- [退出后准确进程检查](../../../artifacts/connection-renewal-20261026/offline-joint-renewal-20261029/root-case12-post-close-process-check.json)：Root封包后新增的独立补件。
- [新候选限定静态复评](../../../artifacts/connection-renewal-20261026/offline-joint-renewal-20261029/independent-review/case12-source15-static-review-1.md)：SHA256 `262aaf3ea79809dbe7e531e57de24162fac90be427e43298e780f6d32fb6e662`。
- [Native Source15完整原件包](../../../artifacts/connection-renewal-20261026/offline-joint-renewal-20261029/native-source15-confirmation-and-chain-1.zip)：194 payload＋INDEX，13,354,487字节，SHA256 `36bf7f12beecc0f433da943056dc14bc6e910d2938b01b68de1a42abef0c62a9`；INDEX SHA256 `cec06f390d501bc44ed3853d922dd7ba09ec2b84bca64ea5b2a3262697ed89db`。Windows逐成员核对通过，独立核对68份Root12交叉原件、四源、两清单、16 helper、七阶段七表及四图；不含原实例私有预检/管理计划、数据库或私钥。
- [未激活候选更新说明](../../../artifacts/connection-renewal-20261026/offline-joint-renewal-20261029/source15-candidate-update-not-activated.json)：不替换旧操作包，不改变原HOLD，不生成真实window或permit。
- [最终独立限定复评](../../../artifacts/connection-renewal-20261026/offline-joint-renewal-20261029/independent-review/case12-source15-final-review-1.md)：SHA256 `fb5b2a58620757d1d9a00f4096d9843d40b48097821149b692392a46c8616ab9`。分项摘要、验签与七表/四图证据均在同目录；独立验证保存证据，不冒称独立重新运行产品。
- [Source15离线验证补充包](../../../artifacts/connection-renewal-20261026/offline-joint-renewal-20261029/source15-offline-validation-supplement-1.zip)：汇集两端原件包、限定复评、准确候选与本报告，不是原实例操作包或真实执行许可。

正式准备指针SHA256仍为 `c0e49ec3a22e1324fada1bf45f5c58cfbe93624c59e917f9abecc5577dbf06ef`，本轮未提升或覆盖。
