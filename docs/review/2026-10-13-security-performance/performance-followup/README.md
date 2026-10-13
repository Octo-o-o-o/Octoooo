# 性能、资源占用与访问速度专项补充

后续已扩展为 [全量改进方案与逐项 Prompt](../full-program/README.md)，覆盖本页全部记录及此前只列观察/待测的有价值方向。此页保留性能审计结论与原始证据。

2026-10-13，接续[上一轮五端安全/性能审计](../README.md)。三路初审（后端、Web/管理后台、桌面/移动端），再由三位 fresh subagent 交叉复核；主审另查发布体积并合并。审计与方案文档已落地，**没有实施业务优化**。

结论：确有现在值得做的重复工作和常规优化缺口，集中在同步数据放大、未变资源重复处理、首屏验证器与静态传输、失败重试、发布包裁剪。不是所有问题都在默认配置下触发，也没有证据支持全面删除模块或重构技术栈。

## 先处理哪些

| 顺序 | 对象与方案 | 当前价值与证据 |
| --- | --- | --- |
| 1 | Owner轮询 PF-F3；Android坏音频 N-02 | 修复会阻断正常完成的控制流：8秒刷新取消10秒请求；全坏播放队列无界同步跳曲。前者有真实组件转译的虚拟时钟复现，后者源码独立复核，原生平台仍待验 |
| 1 | 移动端形象 N-01 | 已启用且授权时，稳定版本仍约10秒一轮manifest/asset请求，Android解码、Harmony重写文件；加有授权边界的版本复用和singleflight |
| 1（启用扫描时） | PB-01、PB-03 | 无Devin候选也枚举系统进程；未变近期token日志重复整读。候选门槛/共享快照/有界摘要缓存收益直接；**干净桌面安装缺省关闭session scan** |
| 2 | Web/Owner初始JS PF-F1、静态HTTP PF-F2 | 合同validator重复/全量初始加载；静态响应继承no-store且无压缩/304，每次请求同步读文件。拆分共享验证器和页面，给公开hash资产独立传输策略 |
| 2（长历史优先） | 后端snapshot PB-02 + 旧B-02/B-03、W-03/M-04 | 每页全历史鉴权查询与JSON解析、空delta持久化放大、日志追加全读、客户端Set重建；收益随历史和设备数增长，必须保留授权reset与一致性 |
| 下次打包 | PK-01；PK-02后续 | map独立诊断制品；Windows native源码/安装工具按运行allowlist裁剪，后者需新装/升级验证。主要减少包体与磁盘，不等于减少RSS |

顺序按可验证收益与风险排序，不表示所有条目都属于安全漏洞。旧D-02 Windows每键工具进程、A-01文档膨胀、A-02备份同步I/O等仍保留在原计划；这里增加性能视角，没有覆盖掉原来的优先事项。

## 量化证据及其边界

- **首屏JS诊断**：以本仓现有generated合同和SDK源码明确alias的内存构建，Device 1,780,885 B；Owner初始入口加共享chunk 4,883,946 B。gzip字节分别236,214 B、560,336 B。这不是实测首屏耗时，也不是按项目规定runtime重建的release验收；PDF/worker已按需加载，不计入这些初始JS。
- **快照放大**：实际ConsistentSync配内存仓储，10,000活动、50条/页，200页产生2,000,000次getActivity与4,000,000次cap。计数不等于实际SQL时间；单次cap可能还有额外查询。直接删除权限复核不合法。
- **未变文件**：100个合成token日志，每个131,106 B，两轮读取200次、26,221,200 B；是内存文件适配计数，不是实盘带宽。
- **前台轮询**：快速解锁状态按代码频率约1,350次请求/小时/标签；hidden明确停轮询。独立虚拟时钟中10秒完成周期被8秒轮询持续抢占，28秒内3次取消且0空间提交；停止抢占后可成功。
- **形象资源**：N个非rgb565资产、总B字节，每次刷新仍为2+N请求、B字节资产；约360轮/小时仅是请求耗时相对10秒很小时的估算。不是已测某用户的流量或电量。
- **发布map**：既有dist中map合计20,490,994 B，约占Device/Owner目录75.6%；逐文件hash已记录/复核，但dist未证明来自当前源码。正常静态服务不提供map，所以不能把20.5 MB写成首屏下载或内存节省。

## 交叉复核后收窄的结论

1. **静态响应已有明确no-store**：`protocol-adapter.ts:263–265`全局设置后由静态分支继承。初稿PF-F2“只在API分支设置”的说法不成立；最终优化针对公开hash资产选择性覆盖，不是给所有响应加缓存。
2. **扫描不是所有桌面的默认成本**：parse默认true存在，但新installer配置和delivery start默认false，Windows启动还清理继承OCTO变量。PB-01/PB-03只针对显式/已有配置开启扫描的运行方式。
3. **性能测量环境存在偏差**：本机contracts/client junction指向另一checkout；实际`process.version`为v24.21.0，profile横幅22.23.2不可采信。构建量化已使用本仓alias收窄；正式基线必须在隔离候选固定依赖来源和runtime。本轮没有重装/重连现有依赖。
4. **发布源码/调试文件不等于常驻内存**；官方/系统HTTP缓存不能抵消当前形象资源no-store与客户端禁用缓存，但应用内版本复用仍须绑定授权失效。

## 文档与可执行 prompt

- [常规优化检查表、明确冗余与暂缓项](02-standard-optimizations.md)
- [测量与验收、必须保留的边界](03-measurement-and-guardrails.md)
- 实施 prompts：[桌面](prompts/desktop.md)、[后端](prompts/backend.md)、[管理后台](prompts/admin.md)、[Web](prompts/web.md)、[移动端](prompts/mobile.md)
- 初审原稿：[后端](raw/backend.md)、[Web/Owner](raw/frontend.md)、[原生端](raw/native.md)、[发布体积](raw/packaging.md)
- 独立复核：[后端](raw/backend-cross.md)、[Web/发布体积](raw/frontend-packaging-cross.md)、[原生端](raw/native-cross.md)
- [构建诊断数据](evidence/frontend-build.json)、[既有包目录清单](evidence/package-inventory.json)、[本轮完整性验证](evidence/validation.json)

没有真实用户数据负载、线上CDN检查、全仓gate、Mac/Android/Harmony真机性能或电池测量；不声称全面穷尽全部性能热点，也不承诺百分比提速。仅已证工作量和控制流支持本轮立项，真实时延/资源收益按验收文档补齐。
