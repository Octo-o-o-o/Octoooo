# 个人 Gateway 与 Host 注册实施记录

当前为开发中的 Anyvia 候选，整体 `IN_PROGRESS`。下述流程已接通源码与隔离组件检查，尚未交付安装器、原生文件关联或完成真实 OctoDesk 配对。J01–J22 / P01–P08 保留原状态。

普通 Gateway 的原 Owner 页面使用同源 BFF、原 Passkey 会话及显式 execution actor/device 链接。启动或恢复监听器在最终原数据库提交中重验 Owner、主体、authority ID/epoch 和原链接 revision；拒绝首次启用时不留下可自动恢复的监听配置。观察页面退出不取消独立授权工作。

Owner 导出 `*.anyvia-host` 公共安装文件，包含 HTTPS 地址、安装/主体身份、公共 CA 与 ticket 签名公钥、nonce、十分钟期限和 CA 签名。用户从原 Owner 页面独立核对 CA 指纹。文件不包含 Host 私钥、模型密钥或执行许可。

Agent Host 的前台 `connect <文件>` 向导验证公共文件与独立指纹，在用户私有目录生成自身密钥；`connect-home <目录>` 恢复原注册。原 operationId、签名输入、code 与截止时间先持久化，再开始 TLS 请求。超时/断线/重启继续原操作，不新建批准或延长有效期。已有目录、符号链接、硬链接和其他候选的文件不会被接管或覆盖。Windows 使用原生 DACL/路径检查，POSIX 检查 owner/权限。

Gateway 的普通 Host 监听口仅承载 Host 协议、健康与受限注册，不暴露另一套人类任务/许可/预算管理入口。Owner 在原页面核对公开指纹和 code 后批准；客户端核对 CA、自己的 Host 公钥、clientAuth、tenant/node SAN 和证书期限。只完成注册时，配置明确为 `setup_only`，不能宣布 Native 能力可用。原显式 standalone Execution API 保留其原配置行为。

已保留的有效反例 `host-enrollment-8-host-only-repro.log` 在隔离真实 TLS 与已验证的合成会话下，复现修复前普通 Host 口预算 API 可读。更早 `host-enrollment-7-host-only-repro.log` 使用了无效 cookie，属于 fixture 失败，不作漏洞证明。修复后定向检查 `host-enrollment-10-tests.log` 为 13 文件 43 项通过；上一轮唯一失败是断言将实际 403 写成 401，原日志保留。共享 Web 客户端已受控重新生成，类型检查通过；完整 gate 与独立静态复核另记结果。

版本化数据与回滚约束见[迁移说明](2026-10-23-history-and-saga-migration.md)。当前仍需完成安装入口、Native 双签配对与目标配置、凭据轮换、依赖撤权后的持久停止/对账、卸载孤儿处理及真实设备旅程；源码组件成功不能代替这些工程与联合验收。

后续私有落盘修复改用唯一私有暂存文件：完整写入并刷盘后，当前平台原生模块才原子发布正式文件名，禁止替换已有候选。孤立暂存文件保留原私有权限，不被当成 intent/receipt，也不用于产生网络请求或新许可。Windows按句柄重验父目录、DACL、volume和file ID；POSIX源码使用打开的目录及no-replace rename，仍需各自平台编译验证。旧版本已损坏的正式文件不会被自动覆盖或更换operation，仍须保留原件并按原操作对账。

Windows独立发布模块位于 `artifacts/host-native/private-publish-1/`，binary SHA256 `17c63384d6b883d7c6e0b101a9518a78494980b7f72a7b2713178d4f869ec969`，manifest SHA256 `946c7e02f90ebd4ab82c7dd3438ffd2ba6f83c6b5729f429b42622cb845b7fb9`；原 `windows-native/anyvia-private-fs.node` 没有被重建或覆盖。构建只用稳定 Node-API v8和平台API，现有22.23.2公开headers与目标22.23.4-anyvia-ipc2分别记录，不冒称相同版本，不升级项目运行时。Host构建会校验或首次编译当前平台发布模块并纳入包；C++编译器和本地兼容headers是新增的首次构建前置条件，无自动下载或安装。

`host-enrollment-20-process-crash.log` 两项作者测试通过：在Gateway已接受注册与已提交证书后，子进程分别只写13字节暂存内容即退出77；正式名均尚不存在。Gateway重启后返回原operation和原证书，原intent字节及单一配对记录保留，无执行effect；另验证file-ID变化、硬链接、跨父目录与已有目标拒绝。`host-enrollment-19-atomic-tests.log` 原2文件4项及 `host-enrollment-21-types.log` 类型检查通过。静态复核范围和摘要见[review记录](review-closure.md)；真实物理断电和各产品平台尚未验收。

完整daily gate第11轮保留原87项Windows symlink/pipe权限FAIL和30项skip。管理员桥第26轮使用同一固定项目Node、精确pnpm11.20.0和显式子测试CLI入口，4原文件290 PASS/2 skip，逐一覆盖全部原87失败case；这是权限前置满足后的定向复验，完整新候选gate仍需另跑。第14轮PS5.1将负例stderr误作中断、第22轮路径分隔符使既有shim校验拒绝、第15/23轮缺子测试pnpm入口导致5项CLI失败，原始日志和审计回执均保留；第25轮诊断明确入口缺失，第26轮未改产品逻辑或测试分母。
