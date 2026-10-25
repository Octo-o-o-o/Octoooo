# Source9 原命令验证与迁移（2026-10-23）

当前仍为 `IN_PROGRESS`，J01–J22/P01–P08 全部 `NOT_RUN`。下列是 Windows 作者组件证据及有限独立静态复核，不是安装、物理认证器、真实 OctoDesk 或联合验收。冻结 SDK30/1.18 制品保持原字节；Source9 后续工作树不冒充该冻结制品。

## 已实现边界

敏感 14 操作使用原 Personal WebAuthn 认证器、原 Owner 决定会话及原 Execution actor/device 链接。服务端持久挑战绑定原 scope/revision、实例指纹、connection/epoch、设备代次、原生对象/revision、operationId、完整命令输入摘要和到期时间。挑战只保存元数据与摘要，不保存 Memory、patch 或命令正文。

`prepare → 原 WebAuthn UV → confirm → 原 Personal staging` 沿同一命令服务。一次消费与原 grant/intent、saga/outbox 在同一个 Personal 事务提交。失败回滚消费；消费后的独立 Recovery 水位确认发生在首次外部尝试前。ACK 未知保留原 operation 的 `staged`，不能换 ID 重跑。最终 Dispatch 仍重验原许可、当前执行成员/设备、链接和认证器撤销状态。观察浏览器退出不会单独撤销已授予的独立工作。

普通 Gateway 现在从已配置的精确实际来源初始化同一个原 WebAuthn 服务；不从请求 Host、转发头或用户输入生成信任。原同源 execution BFF 增加 `integration.auth.prepare/auth.confirm/command.submit/operation.get`，Owner、执行 cookie/CSRF、原身份和敏感命令证明分别校验。最后一次异步调用返回后，在同步响应写出前再检查当前身份。连接页新增原认证器登记/撤销入口，恢复短语只用于当次原登记确认。界面与 BFF 源码已接线，物理 UV 和完整端到端产品旅程仍未验。

任意非空 `strongAuthRef`、缺失或异步的同步授权保证均不能授予敏感操作。原生端的签名逐命令 assurance 合同尚未完成，OctoDesk 的敏感 14 操作仍保持拒绝；本地 WebAuthn 组件存在不能替代该必需工程。

## 迁移、恢复与回退

Source8/Use5 的六个真实旧迁移器共 12 个文件已在改动前归档到 `tests/fixtures/migrations/original-memory-source8-use5/`，manifest SHA256 为 `dc1af6c36c5e002be38648211247f96ac624f40299a3cda2eab4503c94b26e9c`。

Source9/Use5 在同一事务增加原挑战技术索引及版本。加密挑战和认证器伴随摘要进入现有 immutable metadata/Recovery 事件；它们不能独立授予业务权限。迁移拒绝半套、未知或未锚定状态，保留已有数据。旧登记保持原用途，不能自动升级为本次集成的敏感命令认证器；新登记可从连接页完成。旧凭据的显式就地升级产品流程仍待补齐。

升级前保留原业务备份、pending/unknown 记录和独立 Recovery 最新水位。升级后先验证当前 authority 与 Source9 头，再恢复敏感执行。Source8 reader 必须拒绝 Source9；不能将新版本号改回 8，也不能删除挑战、认证器撤销伴随对象或 unknown 边界来启动旧版。需要回退时先 drain，核对已接受操作，保留最小收据和 journal，使用支持新数据的候选；Source9 与实际 Mini Recovery 服务的恢复/旧备份测试仍为 `NOT_RUN`。

已消费但尚无外部尝试的挑战到期后，安全的同 operation 显式重新验证流程尚待实现。当前拒绝继续；不得用新 operationId 隐式重放。

## 可核对证据

基线目录为 `artifacts/anyvia-octodesk-integration/baseline/2026-10-22T05-50-19.916Z/`。

| 证据 | 实际结果与限制 |
|---|---|
| `identity-effect-10-source9-first-migration.log` / `11-source9-migration-fixed.log` | 首次 11 FAIL/22 PASS：旧夹具残留未来空表、未知版本号与新版本冲突；只修正明确旧夹具构造，未删除断言或业务数据，9 文件 33 PASS |
| `identity-effect-13-uv-fence-regression.log` | 原 WebAuthn 密码学与原操作/迁移 3 文件 19 PASS；软件认证器，非物理 UV |
| `identity-effect-17-final-device-repro.log` | 原 Execution 设备在 offer 后撤销仍能最终交付的有效 1 FAIL；实际原两库，Native/恢复端口为夹具 |
| `identity-effect-18/20/21-*` / `23-original-uv-consistent-clock.log` | 保留缓存外层事务时间导致 UV 过期判断错误的有效失败，以及另一处夹具混用时钟的无效归因；修复实际当前时间复查并统一整个原夹具时钟后，5 文件 42 PASS |
| `identity-effect-31-current-mutation-role-repro.log` / `32-current-mutation-role-valid-repro.log` | 首次作者用例查错表，无效；修正后实际成员降为 viewer 仍新增 scope，保留有效 1 FAIL |
| `identity-effect-33-source9-owner-mutation-regression.log` | 9 文件 48 PASS，包含最终 mutation 模式拒绝降权、只读模式保留及普通 Gateway 自动来源/BFF 拒绝 Owner 冒充执行凭据 |
| `identity-effect-26/28/29-*` | 首次 Owner schema CRLF 违反规范生成失败；修正源文件为 LF 后 API 索引及合同受控生成 PASS，230 schema/640 输出；未改生成器门禁 |
| `identity-effect-30/34/35-*` | 原呈现 operation 类型过宽的作者类型错误保留，修复后根类型及独立 Web 类型 PASS |

初次独立 Source9 静态审查 `review/source9-original-uv-e4db40ae` 覆盖 61 项，首末 0 漂移，发现最终 mutation 模式遗漏的 P2。后续 `review/source9-role-fix-553d941d` 覆盖 23 项、首末 0 漂移，将其记为 `CLOSED_STATIC`，summary SHA256 `aadd64025f18e573499ef24809066ed033303565dc1dbaec799c6fabd8980fe7`。独立动态均 `NOT_RUN`，不覆盖新的普通 Runtime/BFF/UI、物理认证、Native 或联合。

公开 peer 包 `native-sdk30-namespace-v1` 的 75 项及原 manifest 已逐字节接收，8,872,399 字节，intake SHA256 `98ce89c121f66c1b2f765b818625bd6f230ae2fcf7105427379afbf242afd29a`。其中真实 Electron/Namespace 准备、作者组件和正常 build FAIL 各自保留；没有复制 peer 数据库、密钥、依赖或原生输出。Namespace-only 真实载体和 nullable wire 仍在实施，不将 synthetic workspace 变为产品对象。

本聊天 OctoDesk/DeepSeek 模型调用 0、联合调用 0、soak `NOT_STARTED`。其他已授权 provider 聊天的实际 Grok/dot 结果单列在其产品记录，不能替代本次联合门禁。共同 128 次模型尝试、100 万总 token 的保留上限不变。
