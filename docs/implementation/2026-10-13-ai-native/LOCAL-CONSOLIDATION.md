# 2026-10-13 本地整合记录

本次按用户要求将 Windows 与本机 WSL 的 Octoooo/Anyvia 本地开发成果收敛到 main，并推送 GitHub。整合基础为远端 main `fca2ac36ac4fa24bfe5470045d3cb8e1e069654f`，纳入 AI Native 分支 `f8ccbd39624d9c8b59c40c8b831de205e1e197d1`；旧 Windows Build Tools 修复 `706e01b` 已包含在历史中。

主目录原有未提交工作逐文件对照：已被后续修复取代的旧网站、Windows 和早期首页实现没有覆盖新版本。D/E/F 完整公开设计交付按原 manifest 校验后补入，249 份包内文件全部通过 SHA-256 校验，另保留原始静态设计源文件。私有会话捕获、账号定位和重复中间产物留在本机恢复包，不公开。

本轮在 Windows、Node 24.21.0、pnpm 11.20.0 实际验证：

- frozen-lockfile 安装、全项目 build、lint、typecheck 通过。
- workspace boundaries、生成 Web client 一致性检查通过。
- personal input/artifact client、device ingress、LAN TLS 4 个测试文件，10 项通过。
- Chromium personal focus 和 encrypted drafts 2 个文件、2 项通过。
- 公开设计 ZIP 完整性、manifest 文件哈希及私有会话/凭据模式扫描通过。

初次 lint 受到旧演示 dist 生成目录影响；归档该目录后通过。初次 TLS 测试缺 PATH 中的 OpenSSL；加入本机已有工具路径后通过。初次浏览器运行使用旧项目缓存；指定已安装的匹配浏览器缓存后通过。没有放宽断言或新增 skip。

本次为代码与设计成果的整合，不代表整个 P1–P6 或实体设备验收完成；原 AI Native DELIVERY 和 hardware-installed 中的未完成项仍有效。未重跑全量 gate:full、所有原生平台或实体设备验收。GitHub Actions 状态另以本次推送的真实运行结果为准。
