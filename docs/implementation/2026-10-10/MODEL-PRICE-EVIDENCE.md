# 受控模型价格证据维护

OpenCode 与 OpenClaw 的受控模型出口仍固定使用 `claude-haiku-4-5-20251001`，不使用浮动别名。当前官方模型页确认 200K 输入、64K 输出、输入 $1/MTok、输出 $5/MTok、1h cache write $2/MTok。保守单次税前 API 上限继续按 200K × $2/MTok + 输出上限 × $5/MTok 计算；不代表账户总账单或订阅权益。

官方来源：https://platform.claude.com/docs/en/models/haiku-4-5/overview

`apps/gateway/src/modules/shared/anthropic-price-evidence.json` 记录官方文本 SHA-256、核对时刻及 30 天有效窗。`pnpm refresh:model-prices` 只向固定官方 HTTPS Markdown 地址取文，拒绝重定向；只有固定模型、上下文和三项价格仍匹配时才更新证据。来源格式或价格改变会阻断，须人工复核实现，不能修改响应伪造成功。代理环境可用 `node --use-env-proxy --import tsx scripts/model-price-evidence.ts --refresh`。

`pnpm check:model-prices`、完整 gate 和交付包构建要求证据至少覆盖后续 8 天。有效期是风险控制窗口，不是供应商保证价格不变。运行时到期仍拒绝出站，已有冻结目标不因更新文件自动续期。发布维护者须在到期前重新核对、重建、签名、验证新制品后升级；不能在运行包内改 JSON 冒用旧签名或旧验证结果。

本轮续期工具已实际获取官方页面并通过验证；七天模拟时钟与到期/价格变化拒绝行为另由回归验证。它不代替真实付费模型端到端验收。
