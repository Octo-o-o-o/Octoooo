# Asynchronous source Connector / 异步来源接入

This host is read-only. It cannot create or control an Agent session. Implement `sample(signal)` using provider read credentials, and return `{ observations, usage }` with canonical contract records. Preserve the provider observation time and stable observation IDs across repeated snapshots. Empty or missing data does not mean zero usage. A successful sample is evidence of observation, never task completion unless the provider explicitly reports it.

```js
import { startSourceHost } from './server.mjs';
import { SOURCE_PROTOCOL } from '@anyvia/connector-api/source-http';
const instance = {
  protocol: SOURCE_PROTOCOL, id: 'my-observer', revision: crypto.randomUUID(),
  identity: { source_id: 'my-tool', instance_id: 'dedicated-instance', host_id: 'my-host' },
  capabilities: ['observe'], usage: [],
};
const host = await startSourceHost(instance, async signal => {
  signal.throwIfAborted();
  return { observations: [], usage: [] }; // Replace with your provider's real read adapter.
}, { token: process.env.ANYVIA_SOURCE_MY_TOOL_TOKEN, port: 19281 });
process.once('SIGTERM', () => { void host.close().catch(() => { process.exitCode = 1; }); });
```

Copy this directory into a project with the locally packed `@anyvia/connector-api` and `@anyvia/contracts` installed. The empty example verifies transport only; it is not a working provider integration. `pnpm test:workspace-packages` performs an outside-repository tarball installation with `--prefer-offline` and actual host/client call.

在 Gateway 启动允许列表（普通用户拥有、group/other 不可写的 JSON 文件）登记以下数组，并设置 `OCTO_SOURCE_CONNECTORS_FILE` 为该文件路径。`instance` 必须与上面进程本次启动的完整描述一致；`revision` 每次重启必须更新。秘密只放各进程自己的环境，不能使用 Gateway Owner/Source token。

```json
[{
  "instance": {
    "protocol": "anyvia.sources/1", "id": "my-observer", "revision": "REPLACE_WITH_HOST_REVISION",
    "identity": { "source_id": "my-tool", "instance_id": "dedicated-instance", "host_id": "my-host" },
    "capabilities": ["observe"], "usage": []
  },
  "endpoint": "http://127.0.0.1:19281/",
  "tokenEnv": "ANYVIA_SOURCE_MY_TOOL_TOKEN", "intervalMs": 30000
}]
```

声明 `usage` 时，capabilities 加上 `usage`，usage 列表逐项固定 `{ provider, account, observer }`；observer 使用已有合同支持且实际相符的来源类型，不能为了优先级冒充 provider-api。单批最多200条 observation 和200条 usage，1MiB，默认15s超时；Gateway 只接受固定source身份/usage范围，统一验证后以同一个事务写入，保留原用量冲突和订阅口径规则。禁用来源后的采样、跨禁用/重新启用代际的采样、停机迟到结果全部丢弃。换代/崩溃仅更新健康状态，不制造完成事实。

Host 示例只监听loopback；远程host需TLS与独立网络策略。应以无Gateway数据库/Owner凭据权限的专用OS账号或容器运行。示例不提供OS沙箱。provider必须响应AbortSignal；忽略取消将占住最多32个活采样槽，停机超时明确报错，此时由拥有该进程的runner终止。不要给容器挂载整个个人目录。
