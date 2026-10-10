# SayDo 正式集成及后续工作检查点（2026-10-10 15:00）

本页是可续接实施记录，不是完整验收。根仓库 HEAD 为 4bae779，SayDo Owner/DPAPI/连接诊断和界面已落正式工作树，尚未代码提交；OpenClaw 合并候选尚未应用。W00—W17 未完成，无 RC、上线或新日用实例切换。

## 已落实与证据

- SayDo 公开身份准备、Owner 对端登记、严格 schema、连接诊断、暂停后删除本地配对，以及按连接版本失效的界面均已生产接线。资料/任务权力不会由诊断自动授予；未知源端撤销明确保留未知。
- `20261010T064354147044Z-saydo-owner-browser-accessible-labels` 三浏览器 3/3 通过，输入稳定。此前真实发现公共 schemaDigest 使用带前缀线缆格式、文本框可访问名称歧义，分别修复；初次失败记录保留。此后长工程说明折叠尚需重跑界面验证。
- `20261010T065626013708Z-saydo-formal-native-diagnostic` 两项正式 adapter + 独立 SayDo Windows 进程测试通过，862 个输入前后相同。使用实际 DPAPI/Vault 和管道、PID/boot/AEAD，源端为隔离的临时诊断身份；不构成产品账户、任务或商业能力验收。
- SayDo 源端 C 事件交付已提交代码 `7f7082a253ccbec641330429d40e5c1574acc465`、证据 `8c0e067b3458369ce33a234c3879e309e5fee1fa`，工作树由 local_unlock_ui 负责。Anyvia 接收端仍在 ignored candidate 中：真实跨进程读取、同事务加密接收/回执、原 ACK 对账、暂停/恢复隔离/Case 删除已有分批测试；尚未统一集成或持久监听体验验收。

## 本轮全量检查失败与处理

`20261010T064747164883Z-saydo-owner-production-fixed-gate`：构建、lint、types、边界和追踪检查通过；Node 2240 通过、9 失败、3 跳过，4 文件失败/288 通过/1 跳过。源码稳定，构建制品按构建发生变化。

8 项 TLS 失败为根 agent 使用裸 gate，漏用已有 `scripts/run-upgrade-source-check.py` 的 Git OpenSSL PATH，均为 `spawnSync openssl ENOENT`。应使用现有固定运行入口，不需安装工具或修改系统 PATH。剩余 private-fs 缺 env 启动测试 10 秒超时且无输出，仍未关闭；不可用重跑绿替代根因修复。只读 CPU 采样表明源码导入 5.2 秒，随后热缓存约 2 秒，主要在 tsx 同步读取/转换，尚未证明完整启动根因。不提升测试超时。

## 并行工作与文件归属

- baseline_inventory：媒体双授权/唯一 Dispatch、原生图片选择与加密 outbox、原上下文和 Owner UI；候选 `artifacts/w13-native-authorized-media-development`。T411/T413 三引擎 6/6 为软件 OpenCode peer 旅程，不能等同官方付费推理或真机闭环。
- local_unlock_ui：`artifacts/w10-anyvia-event-receiver-development`，接收事件和 Case 映射/历史 UI；共用连接 lease/schema/组合根只交 overlay，不写正式树。当前源监听一次连接仍需 Owner 同身份 CAS 更新，持续同步体验未完成。
- provider_research：`artifacts/w11-w12-development`；W11/W12 均实施中。注意力规则/严格 DTO、真实 SQLite/HTTP 与重启测试已开始；实际 push、代表沟通和辅助 AI 全生命周期仍有待交付范围。
- root：SayDo 正式 B 集成回归、启动失败、OpenClaw 61 路径候选及最终合并；不覆盖其他 agent 的候选。

## OpenClaw 待合入事项

候选 `artifacts/w09-openclaw-root-integration/candidate` 基于原 59 路径冻结与 8 路径修复层，合计 61。手工合并后 `merge-report.json` hash 尚需刷新，应用前必须与正式树最新改动重新核对。源复制增加增长上限：Linux 实际文件在读取中追加，原版写出 524288 字节而声明 262144；修复版只写 262144 并失败关闭。字节上限 oracle 的红/绿见 growing-original-red.json、growing-result.json；需提升为正式回归并独立 review。

同步授权 callback 为可信组合根契约：返回 Promise 被拒绝和观察，并不撤回 callback 在返回前已经发送的字节。不得声称任意 async callback 都零发送；已有发送按 unknown/预算不退、不盲重试处理。后续集成时补明文合同及边界测试。

## 后续顺序

固定运行环境复核失败 → 精确定位冷启动 → 正式 B 界面/类型/集成验证并分开提交代码和证据 → OpenClaw 重基、正式测试提升和生产集成 → 接收/media/W11/W12 分批独立 review 后集成 → 剩余完整原生/恢复/交付/四角度终审。外部账号、设备、签名、7 天/5 人观察仍不得伪造。此前 Keychain 测试误触及自动审批拒绝后的错误重试事件保留原台账，不因新测试通过而删除。
