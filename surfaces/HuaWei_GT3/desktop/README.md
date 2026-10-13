# 电脑端只读服务

```bash
PYTHONPATH=desktop python3 -m aimonitor --port 8791
```

- 预览：`http://127.0.0.1:8791/preview`
- 健康：`http://127.0.0.1:8791/v1/health`
- 切场景：`POST /admin/scenario?name=quota_edges`
- 局域网（仅当手表要 fetch）：`--lan`

默认绑定 `127.0.0.1`。服务是合成数据权威；手表不能批准。后续若接入 Aindle，走 `MonitorService.load_aindle`，不要把快照原样发给手表。
