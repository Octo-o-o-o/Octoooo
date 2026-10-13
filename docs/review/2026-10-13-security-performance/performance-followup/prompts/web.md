# web 性能优化实施 prompt

先读 C:/WorkSpace/AGENTS.md、仓库规则、docs/review/2026-10-13-security-performance/performance-followup/README.md、02-standard-optimizations.md、03-measurement-and-guardrails.md，以及对应原稿和cross裁决。原有安全/性能方案仍有效；本prompt是补充，不能把审计发现视为已经修复。

在独立候选中核对dirty状态、HEAD、workspace包realpath及实际process.version。本轮发现contracts/client junction跨checkout、真实Node24与profile横幅22不符；不要擅自重装现有工作区依赖或覆盖别人修改。先固定正确候选再测。仅在执行本prompt获得实施授权后修改对应代码；不部署、不调用真实账户/Agent、不读私有日志。以合成数据建立前后对照，记录操作计数、时间/内存及测试边界。保留授权、幂等、取消、文件完整性及离线安全合同，不用删验证或扩大缓存范围换性能。

先核PF-F1本仓SDK与generated合同来源，建立write:false或独立outDir的构建基线。共享合同validator生成可tree-shake的ESM并按组导出，去掉index/r6重复嵌入；Owner分路由及响应registry，Device只装必要合同组。完整保留错误payload拒绝行为和协议兼容；生产生成合同需重新生成后复测。

与Gateway共同验PF-F2静态缓存/压缩：目前全局no-store，hash公开静态可独立缓存；HTML/SW重验证，授权API不能入公共缓存。测直接网关/代理、冷/热访问、304和编码Vary；比对初始传输/解压JS/解析时间，别把map或PDF异步worker都算首屏。

旧W-01请求取消/期限、W-02尾随sync、W-03增量Set仍优先；写请求不自动新requestId重放。官网先量实际waterfall和部署headers，未引用大图不删，主题防闪小脚本不机械defer。交付chunk图、流量证据与功能回归。
