# 管理后台实施 Prompt

请在当前 Anyvia/Octoooo checkout 实施 `docs/review/2026-10-13-security-performance/plans/admin.md` 的 A-01。先读适用 AGENTS.md、CONTRIBUTING、`02-findings-and-decisions.md`、`raw/admin-cross-review.md`，再读实际 Office 解析/worker/客户端/成果预览调用链。

审计基线是 HEAD `578de7478fb8336ff016e688c6efff92e18f1372` 加当时 dirty 工作区；以当前源码复核，不覆盖现有 Windows/官网或其他人的改动。若问题已修复，提供当前证据而非重复修改。此 prompt 被用户派发后授权局部实施，不授权真实账号、私有文件或部署操作。

具体目标：在 worker 内的每次文本展开/拼接之前实施累计输出预算，尤其 XLSX 共享字符串短引用放大；预算覆盖所有 sheet、标题、分隔符以及 Word/PPT 输出，明确字符/字节单位。超限在巨大字符串分配及 postMessage 前拒绝，保留主线程二次检查、超时、取消、CRC、XML/宏拒绝与被动文本渲染。不要通过截断已构造的大字符串伪装为限制，也不要引入可执行 Office/HTML 预览。

自己设计合成 CRC 正确的 ZIP 测试，复现小输入大输出、正常小表、多 sheet 累计、Unicode、取消/锁定后迟到回执。现有公式缓存值不计算、实体/宏/路径/损坏拒绝必须不退化。先跑定向测试，再按真实受影响范围运行类型/构建/浏览器检查。

A-02 同步备份校验由后端任务独占修复；不要同时修改 Gateway backup/private-fs。该任务完成后后台补验进度、取消、锁定与撤权显示，不以 UI 提示代替服务端终态。

交付范围清单、实际测试命令/退出码、超限前拒绝的证据、正常预览回归、未验浏览器/平台及回退办法。保留 Owner token 内存模型、响应合同、vault/本人确认，不扩成后台重写。不得读真实附件/数据库/秘密，不启动真实 Agent/云操作，不自动 commit/push、签名、安装、部署或发布。需独立验收时交给 fresh 只读 reviewer，作者不自审。
