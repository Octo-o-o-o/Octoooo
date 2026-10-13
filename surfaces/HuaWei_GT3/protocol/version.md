# 协议版本规则

应用层协议名：`aimonitor.v1`  
当前 `protocol_version`：`1`

这是电脑服务与手表（以及后续手机）之间的合同，不是 Wear Engine 原生字段，也不是圆盘 USB 整幅图协议。

## 兼容

- 时间一律 UTC，字段为 RFC 3339，例如 `2026-09-09T12:00:00Z`。
- 未知字段：忽略，不失败。
- 未知 `type` 或未知写操作：拒绝，不猜测执行。
- 低版本客户端遇到更高 `protocol_version`：只读已知字段；写操作一律拒绝。
- 信封 UTF-8 硬限制 2048 字节；payload 目标 ≤1800 字节。超出必须分页/分片，禁止截断后当作完整批准。
- M1 只提供读接口。`action.submit` 等写类型一律 `unknown_op`。

## 身份

- 任务主键：`source_id` + `host_id` + 上游稳定 `remote_task_id`。
- 文件夹末段、标题、展示名不能当唯一身份。
- 没有稳定 task ID 的来源只能出 `identity_kind=observation`，不能作为回复目标。

## 新鲜度

- 界面生成时间 / `sent_at` 不能代替 `observed_at`。
- 默认超过 60 秒未成功采集标过期；来源可声明自己的 `sla_ms`。
- 数据源消失 ≠ 任务完成；主机离线 ≠ 任务失败。
