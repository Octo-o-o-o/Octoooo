# 网关性能研究证据

源代码基线与摘要：source-manifest.json。报告为上一级的2026-10-23-gateway-performance.md。

- runtime-sample.json：现有本机服务低频60秒采样，非压力/长稳。
- live-static.json：实际公开静态响应元数据；gzip为离线估计。
- live-file-metadata.json：宿主补充的现有进程打开文件元数据快照，20个数字fd，主SQLite逻辑长度594,165,760 bytes、WAL 4,173,592 bytes。未打开数据库，非全目录大小或增长斜率；不构成膨胀/泄漏结论，也未用于Pro复核的九项缺陷裁决。
- probe.ts / probe-results.json：真实SQLite同步、worker原SQL、临时token/静态文件实验。
- index-check.ts / index-check.json：混合状态+ANALYZE后返回集合核对。
- journal-probe.ts / journal-results.json：当前schema合法合成事件的冷恢复/内存实验。
- ws-probe.ts / ws-results.json：实际隔离Gateway+WebSocket单帧。
- ws-client-probe.ts / ws-client-results.json：实际Gateway+当前DeviceClient/DeviceSession完整同步链。
- followup-probe.ts / followup-results.json：R1建议的过期DSH与配对重试复现。
- pro-review.json / review-disposition.md：3轮同会话Pro完成回执、答复摘要哈希与宿主逐轮裁决，研究定稿不等于产品验收。
- regression.log：4个现有测试文件，30项通过。
- environment.md：ABI/签名/材料预检与初始fixture失败；*.initial-fixture为原始失败或不合格基线，不计入最终PASS。

复现以项目根为cwd，使用兼容当前better-sqlite3 ABI的既有Node 22：

```sh
env -u NODE_OPTIONS /opt/homebrew/opt/node@22/bin/node --import tsx docs/plan/2026-10-23-gateway-performance-evidence/probe.ts
env -u NODE_OPTIONS /opt/homebrew/opt/node@22/bin/node --expose-gc --import tsx docs/plan/2026-10-23-gateway-performance-evidence/journal-probe.ts
```

其他探针同样用node --import tsx。新一轮复现应先复制本目录保存原结果或调整输出目录，不覆盖历史失败/数值；运行时和平台改变必须另建基线。脚本仅写本目录结果和自身临时合成数据；真实现网采样只有只读请求，未读取业务表或私有会话。

所有耗时是本机单轮诊断，不等于p95或生产SLO；SQL计数、字节和返回集合可复核。部分索引仅在内存数据库实验，未添加到产品迁移或用户数据库。
