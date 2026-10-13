# CORE 日用修复 · Deferred P2 ledger（唯一）

任务 `octoooo-core-daily-20260908`。本文件是本 CORE 任务唯一 P2 记录。不吸收 W0 ledger，不开第二次历史 sweep。

实施会话自记（非正式独立评审增量；supervisor / reviewer 决定是否纳入）：

| ID | 摘要 | 状态 |
| --- | --- | --- |
| CORE-P2-001 | owner 列表当前返回完整 Activity（含 body）。方案允许列表只给摘要、详情再取全文；现实现为降低往返，明文驻留略多。 | deferred |
| CORE-P2-002 | Mac Surface `notify()` 默认 `summary`，即使 WS 已按设备档投递。CORE 未改该消费端协议升版。 | deferred（合同允许固件/Mac 保留兼容路径） |
| CORE-P2-003 | owner-only 详情复制 `correlation_id` 无效：`web/app.js` 从普通 `state.activities` 查找，owner 找回且不在设备未读列表的项复制不到。review-1 记录。 | deferred |

W0 的 P2-002 / P2-003 仍在 [watch-lite P2](2026-09-05-watch-lite-deferred-p2-Astra.md)，不迁入本账本。

后置（不是本 ledger 的修复项）：G15 可靠回发、G20 Tab5 容量、G21 系统通知重连、S3、W1、T0–T3、E1。


## 2026-09-13 主线核对增量

CORE-P2-003 已修：详情复制按照当前 inboxScope 从已解锁 owner 缓存取对应 correlation_id，新增无路由 owner 事项的真实浏览器交互回归。CORE-P2-001 保留既有 owner 全文列表语义，不擅自改接口；CORE-P2-002 的系统通知 summary 上限为当前隐私边界，不提升为全文。上述是本次新授权内的主线修复，不改写旧 CORE 评审/门禁结果。
