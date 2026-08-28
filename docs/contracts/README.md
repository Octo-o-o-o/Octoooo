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
