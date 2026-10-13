# desktop 性能优化实施 prompt

先读 C:/WorkSpace/AGENTS.md、仓库规则、docs/review/2026-10-13-security-performance/performance-followup/README.md、02-standard-optimizations.md、03-measurement-and-guardrails.md，以及对应原稿和cross裁决。原有安全/性能方案仍有效；本prompt是补充，不能把审计发现视为已经修复。

在独立候选中核对dirty状态、HEAD、workspace包realpath及实际process.version。本轮发现contracts/client junction跨checkout、真实Node24与profile横幅22不符；不要擅自重装现有工作区依赖或覆盖别人修改。先固定正确候选再测。仅在执行本prompt获得实施授权后修改对应代码；不部署、不调用真实账户/Agent、不读私有日志。以合成数据建立前后对照，记录操作计数、时间/内存及测试边界。保留授权、幂等、取消、文件完整性及离线安全合同，不用删验证或扩大缓存范围换性能。

处理Windows旧D-02持久化写放大：同key合并/防抖、有界待写队列、导航和退出flush；用30次快速输入验证工具进程调用减少且最终值准确。保留宿主身份验证/意外退出安全处置，不能关掉probe节约CPU。

同批处理PK-01：生产包排除map并保存单独按版本/hash定位的诊断制品；Windows/Mac最终manifest和静态页面引用都验。PK-02只先制定固定平台/ABI运行文件allowlist；保留JS/package metadata/native/许可，验新装、升级、SQLite读写、备份恢复后才裁剪源码/安装工具。旧D-03固定staging污染一并解决。macOS每秒菜单重建收益较小，单独测后再决定；不要改变后台网关常驻产品行为。

交付变更、最终展开/压缩包体积、输入持久化进程次数、启动/升级结果；没有Mac环境则明确未验，不能用Windows代替。
