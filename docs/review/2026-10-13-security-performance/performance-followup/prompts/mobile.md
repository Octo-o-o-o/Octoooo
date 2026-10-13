# mobile 性能优化实施 prompt

先读 C:/WorkSpace/AGENTS.md、仓库规则、docs/review/2026-10-13-security-performance/performance-followup/README.md、02-standard-optimizations.md、03-measurement-and-guardrails.md，以及对应原稿和cross裁决。原有安全/性能方案仍有效；本prompt是补充，不能把审计发现视为已经修复。

在独立候选中核对dirty状态、HEAD、workspace包realpath及实际process.version。本轮发现contracts/client junction跨checkout、真实Node24与profile横幅22不符；不要擅自重装现有工作区依赖或覆盖别人修改。先固定正确候选再测。仅在执行本prompt获得实施授权后修改对应代码；不部署、不调用真实账户/Agent、不读私有日志。以合成数据建立前后对照，记录操作计数、时间/内存及测试边界。保留授权、幂等、取消、文件完整性及离线安全合同，不用删验证或扩大缓存范围换性能。

优先N-01三端形象资源复用：每轮保留授权/版本轻量检查，同endpoint+device/authorization epoch+id+version复用已验证资产，singleflight合并；换版本/撤权/断线/换用户清理，Harmony控制缓存文件保留与写入。60秒固定形象合成测试首次之后asset请求/解码/写盘为0；延迟asset超过10秒不重复加载，旧图不回填。Android/Apple循环完成后睡10秒，不能误改为固定并发timer。

修N-02 Android DisplayMedia：当前同步异常startTrack→advance能绕一圈重入，AudioCoordinator重复MUSIC不会阻止。每轮有限尝试、局部MediaPlayer创建失败也release、全失败暂停可重试，避免同步递归。单坏曲/全坏/坏+好、录音抢占、正常连续播放分别验。目标Android平台验证资源与响应，mock不冒写真机。

旧M-01输入存储命名、M-02录音取消竞态、M-03Harmony生命周期、M-04多端Set、M-05有界预览仍分项执行。Harmony FD归属与天气生命周期尚待实测，不直接宣称泄漏；智慧屏常驻语义须保留。交付三端请求/解码/磁盘计数和原生平台矩阵。
