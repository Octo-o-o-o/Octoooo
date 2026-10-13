# admin 性能优化实施 prompt

先读 C:/WorkSpace/AGENTS.md、仓库规则、docs/review/2026-10-13-security-performance/performance-followup/README.md、02-standard-optimizations.md、03-measurement-and-guardrails.md，以及对应原稿和cross裁决。原有安全/性能方案仍有效；本prompt是补充，不能把审计发现视为已经修复。

在独立候选中核对dirty状态、HEAD、workspace包realpath及实际process.version。本轮发现contracts/client junction跨checkout、真实Node24与profile横幅22不符；不要擅自重装现有工作区依赖或覆盖别人修改。先固定正确候选再测。仅在执行本prompt获得实施授权后修改对应代码；不部署、不调用真实账户/Agent、不读私有日志。以合成数据建立前后对照，记录操作计数、时间/内存及测试边界。保留授权、幂等、取消、文件完整性及离线安全合同，不用删验证或扩大缓存范围换性能。

优先PF-F3：PersonalWorkspaceProvider定时刷新不取消尚未超过总期限的本轮请求；合并/完成后再调度。身份改变、hidden、unmount、权限失效仍立即abort；保留vault→spaces→vault绑定校验和15秒总deadline。虚拟时钟验证10秒周期成功、20秒挂起按期退出、hidden无poll、旧响应不回填。统计快速前台空闲请求，不能靠删安全校验达标。

与Web共同处理PF-F1：Owner页面lazy且响应validator registry按合同族拆分；仅页面lazy不等于移除了全量owner validator。PDF已经动态加载，保留现状，避免重复“优化”。旧A-01文档膨胀输出预算和A-02在线备份同步校验仍为单独优先事项，不能用UI转圈掩盖事件循环阻塞。

交付初始/按需chunk字节、前台/隐藏请求计数、慢请求完成率、权限/空间切换回归。
