# iPad 2 legacy monitor（临时实验）

独立小服务，**不**接 Octoooo / Codex / Claude，也**不**进 `pnpm gate`。

目标只证明：

`Mac HTTP → iPad 2 ES5 页面 → 15s snapshot polling → DOM 更新 → 前台常亮`

把 iPad 2 / iOS 9.3.x 当成弱且可能随时断线的显示终端。第一版只有完整快照轮询，没有 SSE。Safari 因 512 MB 被杀掉时，页面不能把自己拉起来，所以不宣称无人值守一年。先做 24h / 72h / 7d soak。

## 启动

在仓库根目录：

```sh
pnpm monitor:ipad2
```

或：

```sh
node experiments/ipad2-monitor/server.mjs
```

默认 `0.0.0.0:8788`。终端会印局域网地址。iPad Safari 打开其中一个，例如：

`http://192.168.x.x:8788/`

页面和 `/api/status` 必须同一 origin。不要走公网 HTTPS / Tailscale，避免旧证书和 CORS。

环境变量：

- `IPAD2_MONITOR_PORT`（默认 8788，避开本仓网关 8787）
- `IPAD2_MONITOR_HOST`（默认 `0.0.0.0`）

## iPad 上建议

1. 自动锁定 → 永不
2. 插电，亮度调低
3. Safari 打开上述 HTTP 地址
4. 可选：分享 → 添加到主屏幕；Guided Access 锁在这一页
5. 看顶栏：`OK` / `STALE`（75s 无成功快照）/ `OFFLINE`（90s 或 `navigator.onLine === false`）
6. 底栏 diagnostics：UA、viewport、失败次数、revision、uptime、JS error

假数据每 15 秒会变 `revision` 和 agent 文案。若 revision 在走、顶栏是 OK，链路是活的。

## 明确不做

- 不把任何 token 下发给 iPad
- 第一版不做 SSE、不做增量 patch、不接真实 Agent
- 不把现代 bundle / Babel / polyfill 打进这页
