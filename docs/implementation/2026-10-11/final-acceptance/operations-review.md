# 最终独立运行与交付审查 v2

结论：本次只读源码/隔离软件验收未发现实质阻塞缺陷；整体交付仍为 INCOMPLETE。最终完整门禁、同候选最终签名公证 App/DMG、真实桌面 walkthrough 和日用切换尚未取得本审查直接验证的完成证据，不能用当前测试替代。

## 候选与独立性

- 初始 source-4：2907 个文件全部 SHA-256 匹配，清单 SHA-256 `328280ded7dc8ed4a7a251ea3d026c8164bf15e9ebbf1f8c322f74e938568a23`。
- 收到 source-5 后独立复核，仅 `protocol/docs/api/openapi.json` 哈希变化；运行代码无变化。source-5 清单 SHA-256 `85eb6fbb028f2adfe70fef3ee639a6a0e62847ba36c1c2c35f29af195add2492`，2907 文件全部匹配，报告写入前再次匹配。
- reviewer 自行选择读取与验证命令；未修改候选源码、测试、文档或既有证据。新增本报告及独占测试日志到外置 tools。未执行 Swift 全套、真实凭据、Keychain、生产数据库、安装、部署、服务停止。

## 实际核对

1. 备份服务：`apps/gateway/src/backup-cloud/service.ts`、`cloud.ts`、`oauth.ts`、`config.ts`、`journal.ts`、`restriction-witness.ts`。凭据在独立加密控制域，禁止运行根/目标/账户路径重叠；账户 callback/前台操作互斥；OneDrive 每次重新解析当前账户 approot；续传检查账户与节点边界，上传全量回读摘要后发布清单，恢复仅进入新目录。限制日志缺失、身份变化、恢复隔离不会自行认证为最新限制状态。云 HTTP 为 fixture 模拟，未验真实 Google/Microsoft 租户。
2. 快照恢复：`backup.ts:524` 起验证被实际复制的 SQLite/事件/附件、撤销旧设备令牌、隔离未决工作，`adapters/sqlite/restore.ts` 将外部动作保留为 unknown/uncertain。新恢复目录不覆盖日用库。
3. 维护升级：`runtime-writer-lease.ts:11`、`upgrade-migration-worker.ts`、`upgrade-rollback-controller.ts`、`upgrade-maintenance-journal.ts:149`。真实 SQLite 进程租约不锁住业务写入；迁移前校验独立快照与非空 WAL/journal，迁移也运行 PersonalVault schema；未知写入证据转持久只读，不能自动恢复旧二进制。租约不能证明历史不参与协议的 writer 已停，切换时必须实际停止并核验原 writer。
4. 打包入口：`packaged-service.ts:10` 从原 cwd/私有 env 加载身份和数据，静态资源指向包内；`build-delivery.ts:18` 导出 service.mjs；`build-installer.ts:16` 将 gateway 与 web 合并为安装布局，因此入口相对 web 路径与最终包布局一致。真实 esbuild 子进程测试验证原 HMAC 身份、原 SQLite 相对路径、包内网页和 SIGTERM 正常退出。
5. 交付维护：`build-delivery.ts:13` 价格证据过期/剩余不足时拒绝构建，构建基于实际 bundle 输入收集第三方 notice 和 CycloneDX SBOM。`build-installer.ts:18` 携带 notice；SBOM 是 delivery 根旁件，最终交付证据须一并保留。`notarize-desktop.ts` 记录上传对象摘要与 submission ID，恢复时校验摘要，并做 codesign/stapler/spctl 检查、记录 Gatekeeper 执行策略限制。这里只审路径，未执行真实签名公证。

## 自行执行的软件验证

Node 22，直接运行本地 Vitest，无依赖同步；由有界 external-cli-orchestrator 持有。

- `review-final-operations-v2-tests.log`：8 files / 34 tests PASS，0 fail/skip。覆盖云备份封装/恢复、HTTP账户切换、生命周期互斥、SQLite writer crash/release、维护完整性、升级准备与回退、真实打包 service 子进程。
- `review-final-operations-v2-erasure.log`：3 files / 5 tests PASS，0 fail/skip。覆盖授权历史擦除、历史正文备份恢复、密钥轮换后恢复与抑制。
- 总计 11 files / 39 tests PASS；属于按当前审查范围选定的测试，不是完整门禁。原始日志和 runner summaries 均保留。

## 交付前置条件（未通过冒认）

- fullgate18 最终完整结果尚未由本审查取得；历史 gate14/15/16/17 的失败不能抹去，需保留失败与最终修复关系。
- 必须从当前冻结候选重建最终 App/DMG，保存候选/制品哈希映射，完成同一制品签名、公证与原生桌面 walkthrough；历史签名制品不能替代最新 source-5。
- 按 `docs/implementation/2026-10-11/packaged-service-cutover.md`：停止原 writer 后形成可验证备份，保留原 App/LaunchAgent/数据，不复制或输出原凭据；新服务继续引用原配置，核验真实监听地址、原 HMAC 身份、安装包网页、单 writer 与退出/恢复。
- 此审查不证明真实云账号、全部设备传感器/推送、5 人 7 日观察或跨平台交付已经完成；只可陈述当前实际通过的部分。

无本次确证代码缺陷；上述待执行项是交付前置条件，非已通过项目。
