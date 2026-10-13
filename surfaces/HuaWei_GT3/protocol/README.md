# 协议与合成数据

本目录是应用层合同。手表只请求当前页需要的小报文，不接收完整历史或日志。

| 路径 | 用途 |
| --- | --- |
| `schema/envelope.schema.json` | 信封 |
| `version.md` | 兼容与拒绝规则 |
| `fixtures/` | 合成场景，供测试和预览 |

权威实现在 `desktop/aimonitor/`。改合同先改 schema / 版本说明和测试，再改服务与手表。

M1 只读消息类型：`home.summary`、`inbox.page`、`inbox.item`、`tasks.page`、`tasks.item`、`quotas.page`、`quotas.item`、`history.page`、`history.item`、`health.status`、`error`。
