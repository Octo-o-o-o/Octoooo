# 飞书本地收尾复核（Astra）

2026-09-22。结论：本轮新增三项保护及升级/迟到回执回归与源码一致，未发现需要追加修复的确定代码缺陷。本轮不改生产代码，不重做既有实现。下一步应进入明确授权下的真实平台验收；完整 C3 仍未完成。

## 核查及验证

完整阅读连续收尾结果和运行手册，对照上轮已审候选核查 channel、transport、AgentInput、Gateway 的新增执行路径，以及新增/修改的飞书测试。复核本地 schema 字段、保存的同版本官方协议源码、隔离探针与准备环境记录。

| 项目 | 本轮结论 |
|---|---|
| 派发额度绑定 | AgentInput 将实际 request.id 传给 restrictedDispatch；canDispatch 同时核对当前 receipt、命令锚点主体、generation 与当前授权指纹。create 前后和 turn/start 前均走同一检查；无额度或其他凭据不能借用。 |
| 平台 message_id | code=0 仍须字符串、非空、无空白/NUL且有界；数字 ID 不再 confirmed，unknown 不重发。 |
| 旧连接 | 每次启动捕获 epoch，停用使 epoch 递增；重新启用不恢复旧 callback 的写权。 |
| 升级 | 测试使用磁盘 SQLite 重启，旧指纹 pending 抑制并清正文，unknown/core 保留；新增表与已消费额度跨第二次重启保留。 |
| 超时迟到 | 15 秒发送超时后保持 unknown，迟到成功不覆盖状态、不触发重发。 |
| 历史完整 gate | runner exit 0、98.337 秒，1347 默认测试和 48 Chromium 分别通过；lint/typecheck/e2e/build 均通过。日志 SHA256 已重算匹配。 |
| 当前候选一致性 | `candidate.json` 的 290 个文件全部与本次读取内容匹配，HEAD 为 `251f7134dd29623b29090979e996958b108d069f`。 |
| 本轮实际运行 | 7 个相关测试文件、84 项通过，exit 0；`git diff --check` exit 0。源码未变，因此未重复完整 gate。 |
| 临时环境 | 历史探针 PID 已不存在；准备端口不接收连接；只读查询准备库确认 enabled/grants/trial/unknown 均为 0。仅指空准备库，不推断生产状态。 |

本轮定向日志：`artifacts/im-entry-closure-review-20260922/focused.log`、`focused-summary.json`。历史完整日志：`artifacts/im-entry-closure-20260922/gate-complete.log`，SHA256 `7de1b413374048a9b135bb05d192c1e0c0ec24c5576d5b2ffa7ffd4488e3f2d8`。测试中的 `grant write failed` 为事务回滚故障注入，不能误读为真实运行报错。

没有 commit/push/deploy、操作真实渠道、调用真实模型、修改共享配置或清理无关 dirty 工作。本次为直接复核及定向验证，不是正式双角色独立 GREEN，也不保证不存在未知缺陷。

## 需要纠正的交接方式

1. C1/C2 真实验证不依赖模型账户/预算；不应因为 D/E 条件缺失阻塞 B/C。先以合成数据跑通配对、授权、查询、订阅、read/dismiss、撤权和停用。
2. 端口、临时 Gateway 凭据、独立目录、合成 Activity ID 属于实施会话可准备的内容，不必要求用户手工设计。默认 loopback 空闲端口、独立私有目录、关闭私人扫描；不变更现网。
3. 用户不知道 tenant/open_id/chat_id 时可以标为“待协助获取”。取得明确应用/账号与读取授权后按平台支持的途径协助定位，再由 owner 核对；不能猜 ID、扩大受众、取消白名单或无界打印入站事件。
4. 一次性新会话额度只是试验门禁，不是日常可用产品能力。即使试验通过，也不能把“每次需重新签发许可”描述成普通用户可以持续使用；日常控制需要另行定义与验收授权和预算生命周期。
5. 原生阻塞应限定为“当前适配器和证据尚不足”。已保存的同版本 `TurnStartParams` 实际支持 `approvalPolicy`、`sandboxPolicy`/`permissions` 等逐轮覆盖；没有 thread/read 策略字段，不等于协议永远无法安全续问。但覆盖参数本身也不证明工具关闭、排他 writer 或实际生效，当前不据此解除关闭。后续如继续 C3，应研究受控自有 runtime + 逐轮策略的最小方案，而非重复寻找只读字段或直接放开现有线程。

## 下一步

继续刚才的实施会话，沿用 GPT-6 Astra / High / 普通速度即可。无需另开会话重建上下文。使用[真实验收 Prompt 与信息表](2026-09-22-im-entry-REAL-ACCEPTANCE-PROMPT-Astra.md)，先完成合成数据范围内 C1/C2；模型验证只在其独立输入和授权齐备后继续。真实验收前仍不得称首版已通过。
