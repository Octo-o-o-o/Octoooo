# 核心契约红队自检

> 范围：`docs/contracts/` 三份 v1 JSON Schema。本文是 P1 实施期自检，不替代零上下文对抗评审。

## 结论

三份契约把版本、未知字段拒绝、Provider 显式 allowlist、事件安全元数据和 Activity / delivery
状态分离写成了可执行校验。弱认证 Surface 只能声明 L0/L1 且不能声明副作用；不可信来源也不能
声明副作用。契约只约束消息形状，运行时仍须在鉴权、scope、大小限制和 adapter 出站处再次强制。

## 攻击面与滥用场景

1. **伪造 Provider 自动接入**：攻击者提交未登记设备。契约要求 `allowlisted` 显式存在；运行时必须
   只接受值为 `true` 的条目，不能把字段缺失当默认允许。
2. **弱认证 Surface 越权**：配对设备把输入包装成高风险动作。事件契约对 `source.kind=surface`
   强制 `action_risk` 为 L0/L1、`side_effect_allowed=false`；配对不提升为用户强认证。
3. **不可信 source 谎报副作用权限**：契约对 `source_trust=untrusted` 强制禁止副作用；运行时根据
   服务端认证结果覆盖安全字段，不信任客户端自报值。
4. **receiver-only 回调伪装成已读**：Activity 与 delivery 分开；推送回调只把 delivery 记为
   `acknowledged`，不得修改 Activity 的 `status` 或 `read_at`。
5. **事件关联断裂或重放混淆**：信封强制 UUID `event_id` 与 `correlation_id`。幂等、重放和排序不由
   schema 自动提供；网关必须为每次处理落 append-only 日志并对入口做去重决策。
6. **载荷引用读取本机文件**：reference URI 只允许 HTTPS 或 URN，不接受 `file:`。核心不自动抓取
   引用；未来增加抓取 adapter 时仍需单独做 SSRF allowlist。
7. **超大或恶意 inline payload**：JSON Schema 未表达传输字节上限，网关入口必须限制请求体与文本
   长度；渲染端必须使用文本节点，不把消息作为 HTML 执行。
8. **未知字段走私**：三份 schema 的对象层均使用 `additionalProperties: false`；演进必须发布新版本，
   禁止实现悄悄绕过契约。

## 对照安全红线

- R5：契约层禁止弱认证输入声明副作用；回程只定义 `reply.received` 事件，不定义 agent、shell、文件
  或网络执行类型。运行时的无工具测试端仍需独立测试。
- 硬红线：Provider 默认拒绝、显式 allowlist。契约不包含具名边界信息，也不授予网络或部署权限。

## 已知边界

- Schema 校验不能代替认证，`source` 与 `security` 必须由网关根据真实凭据重建。
- Activity 的 `acknowledged` 生命周期值供强认证 owner 操作预留；receiver-only 回调只能更新 delivery。
- Durable delivery、重放、排序与去重仍按 canonical backlog 后置，v1 不虚构已实现保证。
