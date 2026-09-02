# 核心契约与 Validator Profile

三份 schema 使用 JSON Schema Draft 2020-12，当前内部预发布版本均为 `1.0.0`。它们在首次公开 release
前仍可修订；公开发布后，同一版本只允许勘误，不兼容变更必须提升版本。

## 合规校验要求

契约合规不是“任意 JSON Schema validator 返回 true”，而是同时满足：

1. 支持 Draft 2020-12；
2. 启用 `uuid`、`date-time`、`uri` 的 format assertion；schema 同时对 UUID 和时间添加 pattern，
   避免未启用 format 时把明显非法值误收；
3. Provider inventory 的 `providers[].id` 必须唯一；Activity 的 `deliveries[].surface_id` 必须唯一；
4. inline event 的 `subject.id` 必须与其 payload 中的资源 id 一致；
5. 运行 `src/contracts.ts` 的 reference validator，或实现与它等价的语义检查。

项目门禁命令：

```sh
pnpm test:contracts
```

## 安全边界

- Surface 永远按弱认证输入处理：`source_trust=untrusted`、只允许 L0/L1、禁止副作用，并受事件类型
  allowlist 限制。配对只识别设备，不把当前操作者提升为 owner。
- `side_effect_allowed=true` 只允许强认证 owner 事件。
- reference payload 只接受带 SHA-256 的不透明 `urn:`；核心不会自动解引用。HTTPS/file URI 与通用
  resolver 均不在 v1 范围内。
- `source` 与 `security` 必须由网关根据认证上下文构造，客户端自报字段没有授权效力。
- 运行时还必须把 source id 对应到唯一、显式 allowlisted 的 Provider。当前 webhook source 是网关代码
  中唯一固定的 `webhook` id；P5 的 `devices.yaml` 将成为完整机读 allowlist。

## 实现现状注记（2026-09-02）

以下为当前实现与契约之间的已知差距，只作诚实记录，不改变任何 `.json` schema；正式收窄或补
producer 的裁决归 [docs/05](../05-open-questions-and-next.md) §3.1-2 维度契约立项，届时在同一次
契约评审中裁决，不允许 schema 两次演进。

1. `activity.status="acknowledged"` 与事件 `activity.acknowledged` 在 schema 与类型枚举中存在，
   但当前实现**不产生**它们：`src/activity-service.ts` 的状态转换只有 unread → read / dismissed；
   acknowledged 语义只存在于 delivery 层（`upsertDelivery` 写入 `deliveries[].status`），来源是
   receiver-only 通道的显式点击/回调（docs/03 R7）。
2. delivery 状态机（unknown / pending / delivered / acknowledged / failed）没有与 Activity `read`
   对应的终态：Activity 被标为 read 后，其 `deliveries[]` 仍停留在 delivered / acknowledged。
3. 消费方（Surface、固件、测试）在契约裁决前应继续按 schema 接受上述值，不得因“当前不产生”而
   提前收窄解析逻辑。

## WebSocket 认证错误（兼容式可选字段，协议仍为 1.0.0）

网关在设备认证失败时于既有 `{type:"error", error}` 上增加可选 `code`，三份 schema JSON 未改：

| 场景 | `error.code` | WebSocket close code | close reason / 既有 `error` 文案 |
|---|---|---:|---|
| device 不存在、token 不匹配、轮换后旧 token | `auth_failed` | `4401` | `设备认证失败` |
| device 已撤销、在线 session 被撤销 | `device_revoked` | `4403` | `设备认证已失效` |

其它 WS 业务错误不带 `code`、不因此关闭连接。固件继续读取既有 `error` 字段并忽略额外 `code`。
