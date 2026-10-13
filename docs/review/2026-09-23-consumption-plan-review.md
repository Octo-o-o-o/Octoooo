# Usage 独立方案评审处置

用户已接受方案并授权评审后实施。reviewer：fresh 原生子会话 `/root/consumption_plan_review`，gpt-6-astra / medium；只读源码与方案，未运行真实来源或测试。实施由当前宿主执行。此记录不是产品验收GREEN。

| 发现 | 处置合同 | 验收 |
|---|---|---|
| P1 最近90日授权仅限range长度，旧缓存可能越权 | server now滚动90日限制；超范围400；投影再次裁切 | 停采/跨日/重启旧缓存测试 |
| P1 旧1.1不能识别新scope | consumption_v1能力+HTTP显式资源版本；旧客户端scope/cap投影过滤；每次读取再检查 | auth/pair/device/event、1.0/旧1.1、新HTTP正反例 |
| P2 来源coverage被误当查询窗口coverage | source与requested分开；缺逐日依据为unknown；缺日不补零 | 7/30/90切换、越缓存窗、部分计价 |
| revision不能以source时间充当 | 本地事务采样序号+内容hash，source时间与采样成功独立 | 重复、回退、同timestamp修订、重启 |

reviewer结论为补齐明确约束后可进入首批CodexBar + Web实施。上述约束已回填canonical方案；正式产品代码仍须测试及独立复核。未派发YoUsage或原生端施工。

首批已完成实施、独立代码复核及required本地门禁，详见 [实施验收记录](2026-09-23-consumption-implementation-result.md)。本页保留方案阶段发现，不与后续状态混淆。
