# 外部 Connector host

`server.mjs` 只消费 `@anyvia/connector-api/http`，可复制到仓外 Node 项目。先按根贡献指南构建并 `pnpm pack` connector-api，在新目录 `npm install /path/to/anyvia-connector-api-*.tgz`；再由你自己的入口导入 `startConnectorHost`，传入 provider adapter、固定实例清单和独立 token。不要把 Gateway 的 Owner/Source token 或数据库传入 host。

每个启动实例使用新的随机 `revision`。`target` 固定 host、provider 实例及工作区身份；Gateway 的本地允许列表固定同一值。每项调用绑定实例、revision、目标、requestId，未知结果不自动重发。host 生命周期内相同 requestId+相同输入复用回执；不同输入拒绝，账本满后拒绝新调用。进程崩溃后不复用 revision，旧未确认命令留在 Gateway 的 unknown 账本中核对。

host 只监听 loopback，认证后才读 body，拒绝浏览器 Origin，限定请求/响应大小、并发和时限。HTTP 超时只表示未知，不表示取消原生任务；不得据此重发。provider adapter 的 close 必须结束自有 I/O；无法停机时入口 runner 应结束自己拥有的子进程，不触及用户已有 Agent。

OS 隔离由运行环境实现：独立用户或容器，只读根文件系统，显式挂载本任务工作区，无 Gateway DB/Owner 凭据挂载，出站网络仅 provider 所需；禁止把本模块称为 OS sandbox。示例不自动加载任意用户代码，不启用公网监听，不承诺示例 provider 已通过真实控制验收。

Gateway 用 `OCTO_CONNECTORS_FILE` 读取启动时静态允许列表（普通文件，不允许 group/other 写；最大64KiB）：

```json
[{
  "key": "isolated-agent",
  "provider": "Your agent",
  "endpoint": "http://127.0.0.1:4097/",
  "tokenEnv": "ANYVIA_CONNECTOR_ISOLATED_AGENT_TOKEN",
  "instance": {
    "protocol": "anyvia.connector/1",
    "id": "isolated-agent",
    "revision": "replace-with-this-process-incarnation",
    "target": { "host": "local", "instance": "isolated-agent", "target": "dedicated-workspace" },
    "capabilities": ["create", "inspect", "resume", "lookupTurn", "append"]
  }
}]
```

对应 secret 环境变量至少32字符，与所有 Gateway 凭据分离。Owner project 注册只提交 `name`、`endpoint: "connector:isolated-agent"`、`exclusive_runtime: true`；不能从HTTP添加远端URL或token。配置/实例变更使旧项目失效；先核对未知账本，再重新登记。仍须对设备显式授予项目权限，Connector capability 不代替设备 grant。控制清单不允许 observe/usage 伪装为 append；后两类仍走已有独立采集入口。

### OpenCode control adapter

`opencode.mjs` implements the official OpenCode 1.18.33 server API using only
`@anyvia/connector-api`. Construct it with an explicitly owned server URL,
server password, exact directory, pinned version, instance/revision, target and
explicit `{ providerID, modelID }`; pass it to `startConnectorHost`. Never use an
existing interactive user's server or auto-select a billing route. Rotate the
revision when replacing the provider instance. The owner registration must pin
the same manifest and target.

Sessions carry the instance/revision marker. Foreign directories/sessions are
rejected before input. HTTP 204 means native accepted, not completed. Completion
requires the matching native assistant message. Transport failures remain
unknown and are never automatically retried; history is bounded to 100 messages,
so a missing old turn reports unknown, not absence. `steer`/interrupt is not
advertised. Permission rules deny tools, but the adapter reports OS filesystem,
approval and network policy as unknown. Restricted devices therefore retain the
core's policy rejection. Deploy the provider in a separately restricted process
or container to establish additional guarantees.

The isolated 1.18.33 trial verified create, inspect, append acceptance and lookup
of the actual provider failure. The advertised zero-cost MiMo route rejected the
request with HTTP 403 `FreeTierError`; native completed output remains unverified.
No paid fallback or client-identity workaround is used. Repeat completion testing
with an explicitly authorized usable provider route before claiming acceptance.

绑定已观察到的原生会话时，外部控制清单还须显式包含 `sourceIdentity: {source_id, instance_id, host_id}`。三项必须与来源观测完全一致；`provider` 只是展示名称，不能授予绑定权限。不声明此项仍可走已授权的新会话创建，但不能借用来源观测绑定旧会话。该配置参与 workspace revision，变更须重新登记并保留 unknown 核对流程。
