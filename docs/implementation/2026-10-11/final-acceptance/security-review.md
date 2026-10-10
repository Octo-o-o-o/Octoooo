# 最终候选安全/原生边界独立只读验收 v2

结论：本报告实际覆盖范围内，未确认新增实质安全缺陷或需要阻止已验收部分日用的安全问题。旧报告 L1「通用 ACP 诊断只有 private HOME、没有 OS 文件/网络隔离」已在当前候选修复，并通过独立原生公共夹具实证复核。针对性测试 20 文件 / 137 项通过，0 失败、0 跳过。本报告不是完整产品 GREEN，也不代替主会话 required full gate 或另一路 SayDo v2 协议验收。

Reviewer 为 fresh、非作者，只读。应用 review accept 与 external-cli-orchestrator；自行选取检查和测试，未执行作者提供的命令。未修改产品源码或既有测试，未 commit/push，未访问真实账户、凭据或 Keychain；没有运行 Swift 全套测试。新增夹具、配置、日志和本报告仅写入本报告所在外置唯一目录。

## 冻结及过程变化

- 起始 review-candidate-final-source.json：SHA256 `1fb462a33cd658c8c25f0e845e6a518ba9bd26888b0e50d6f3372f2dc919cc4a`，2905/2905 字节核对一致，证据 hash-start.json。
- 主会话在 fullgate14 lint 失败后修正5项 lint，生成 source-2。独立 hash-source2.json 记录这5项变化，并发现 web/client.js、apps/web/legacy/client.js 两项额外漂移，没有忽略它们。
- 主会话说明两项 JS 为 fullgate15 发现派生产物过期后重新生成，并报告设备成果依赖环；随后抽出 schema/erasure 叶模块。本 reviewer 重新阅读设备成果服务、两个新叶模块、删除调用与恢复隔离接线；另跑生命周期组。
- 最终 review-candidate-final-source-3.json：SHA256 `d8dd77d127b9d49a032f6401523fc917fbc00040b02c8f32ae2b8619622bdc8c`，2907/2907 一致，证据 hash-end.json。source-2 到 source-3 的7个文件变更逐项列于该证据。未声称全过程源码不变；本结论锚定 source-3。
- fullgate14/15 的失败事实保留。本 reviewer 未运行全量门禁，主会话正在启动 fullgate16；本报告不推定其通过。

## 真实覆盖与替代路径核查

1. **ACP 通用诊断**：personal-acp-runtime.ts 在 instance 分配前拒绝非 darwin；acp-control.ts 要求 ownedChild；acp-macos-control.ts 通过 MacControlledProcess 复制精确 pin、核 SHA、重写精确 sidecar 参数并使用显式环境。macos-controlled-process.ts 以 deny-default 限制执行、文件、写入和网络。诊断没有 relayPort，因此不能接任意 loopback；默认禁止 fork。缺失动态依赖会启动失败，不回退直启。SDK toolsDisabled 仍为 null，executionBinding 仍拒绝把诊断升级成执行授权，未将文件/网络隔离冒充内置工具验证。

   reviewer 自编 peer.c，通过 OwnedAcpConnections.diagnose 的实际 native 进程尝试读取根外公共 canary、写根外文件、经 HOME 内符号链接读取根外 canary、连接 reviewer loopback server、fork；另外核对 HOME 可写。真实回执：`read=0;write=0;alias=0;network=0;fork=0;home=1`，服务端连接数0，禁止输出文件未出现，诊断结束后 owned root 为空。independent.ts 对上述条件作断言；independent.log 是原始回执。并非仅仅检查 sandbox 字符串。

   既有 acp-diagnostic-boundary 测试另外覆盖 authenticate、并发占用、abort、stop during allocation、非 Mac 提前拒绝及 pinned/unpinned sidecar。未使用真实 Gemini/Cursor/Hermes/Grok 账户；也未声称这些供应商诊断均能在此最小闭包成功启动。

2. **managed 原生隔离及清理**：阅读 Grok/Claude/OpenCode scopes、Grok relay、OpenClaw process 与 managed binding/stop 路径。实际运行官方 Claude SDK 安装二进制的离线初始化、固定 OpenCode 原生 server 的 deny-policy 初始化；测试使用受控 HOME，无账号。OpenClaw 测试在真实 Mac sandbox 内用公共 Node fixture 生成不同 PGID detached 子进程，验证 executable inode inventory 清理及 inode 变化时保留资源；不将该项称官方 OpenClaw 模型账号旅程。Grok relay 使用固定 endpoint、随机 local token、同步 final writer、输入重编译、单次消费；真实账户 key 保留在 parent，受控进程仅见 dummy relay token。未运行真实 Grok 模型调用。

3. **取消、撤权与副作用**：PersonalDispatch.withConsumedDelivery 在 authoritative immediate transaction 下复核原 permit、binding、期限和 domain grant。PersonalMaintenanceManaged 在实际 write 前再次核对 context、recipient、payload digest、confirmed record revisions、fresh session 和 consumed delivery。测试验证消费后撤权不写出、旧绑定不能再用、取消后不接受晚到输出、unknown 不重试/不退款。连接 revision/epoch、owner boundary、runtime instance、policy TTL 一起参与管理层验证，未发现仅凭 UI 状态放行的替代通路。

4. **资料、成果、附件**：读取 personal-artifacts-provider 的 inline 数据解析与每次 bytes release guard，拒绝 host path/remote URL 冒充内联成果。设备成果权限与配对分离，grant 固定版本/hash/附件版本/设备 fingerprint+generation/owner boundary；watch 不取得该字节权。下载每个 chunk 都重新验证；测试覆盖流中撤权、重绑、锁定、quarantine、一次性 writer ticket、损坏索引、删除 orphan ciphertext。新 erasure 叶模块扫描 encrypted identity 而不只依赖 mutable index，在事务内删除残留，schema 恢复策略维持 quarantine。未将设备服务夹具称手机真机验收。

5. **维护生命周期**：prepare/explicit start 固定范围和费用单位；维护只产出候选，不自动确认为事实或产生额外工具动作。来源删除、takeover、锁定、超时与重启分别保持取消/unknown/隔离，不自动 replay。现有测试包含审计失败回滚。没有把本次测试描述为长周期实际调度观察。

6. **备份与凭据作用域**：配置是 operator 明确选择的私有文件，检查 control/destination/runtime/credential 目录重叠。OAuth 请求 Google appdata 或 OneDrive AppFolder；state/PKCE/owner binding/credentialDigest 与取消状态参与回调校验。OneDrive 每次操作用当前凭据解析 app folder；公开 A→B→A fixture 已通过。生产传输检查固定官方主机、DNS public 地址、限时限量；OneDrive signed transfer 不带 OAuth Bearer，避免随下载/上传 URL转发令牌。恢复使用独立 restriction witness，缺失/漂移不能隐式标记最新；恢复行为保持隔离。本次仅 software/public HTTP fixture，未验证真实 OAuth consent、真实云存储或计费账户。

7. **公开 Owner 边界**：追踪 protocol-adapter requireStaticToken、origin 检查及 personal/device 路由接线。真实临时 Gateway 测试覆盖 Node/Fastify 慢 body 中 owner boundary 变代、原附件 upload session 与新 header 不可混用、缺失/损坏/旧边界拒绝、CORS allowlist。相关 r6 fixture 显式 personalLocalUnlock=false，未调用真实 Keychain。SayDo v2 的协议语义留给另一独立 reviewer。

## 原始运行证据

- independent.log：reviewer 自建原生夹具，exit 0；peer.c、independent.ts 和编译后的 peer 均保留以复核，仅含公共输入。
- tests.log / tests.json：16 files、111 tests PASS；56.369s，runner exit 0。
- lifecycle.log / lifecycle.json：4 files、26 tests PASS；7.041s，runner exit 0。
- 自选测试配置 vitest.config.mjs / lifecycle.config.mjs 精确列出测试范围；两组没有失败或跳过。配置 cacheDir 位于本外置目录。测试产出的临时 fixture 由其 finally 清理。
- 本次没有独立重跑官方 Claude/OpenCode/OpenClaw 的模型 TLS roundtrip；旧报告有此证据，但不并入本次137项或作为新账号验收。

## 交付解释

本安全范围可认定为针对冻结 source-3 的局部验收通过，阻塞项：无已确认安全缺陷。完整产品仍是 INCOMPLETE，须合并当前全量 required gate、另一路独立验收及实际部署结果。源码/局部软件测试与真实 Mac 进程边界已有本报告证据；发布制品、真机跨设备、真实供应商账户、持续使用观察未由本报告验收。缺少5人7日观察本身不构成本次用户明确授权的已验收部分日用切换阻塞，但也不能删去完整产品验收尚未结束的事实。
