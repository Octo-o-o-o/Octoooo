# W00 源码与测试基线盘点

记录：2026-10-09；只读盘点，不读取 `.env` 正文、数据库记录或秘密，不变更日用服务。实际测试执行环境 Windows x64 / Node 22.23.2 / pnpm 11.20.0 / OpenSSL 3.5.7。

## 证据边界

- 起始 HEAD：`706e01b3c61cfb5fc6c380b6ff7c6ce88b9e7827`。起始 tracked diff 为空；未跟踪目录为 `design-demos/` 和 `docs/plan/2026-10-09-complete-implementation/`，必须保留。
- 本次共享工作区允许其他工作包随后写入；HEAD 不是完整工作区指纹。基线命令起始没有单独固化 diff 文件，不将这些结果当最终候选精确 SHA 验收。后续应在每次测试开始保存 tracked diff hash、未跟踪源码清单及制品 hash。
- 只读查询端口 8787、4173、4174、5173、5177 未发现监听；这不证明其他端口不存在服务。没有停止任何进程。
- 阅读 START-HERE、baseline/05、09、WINDOWS-TESTING.local.md、package.json；上游版本维护状态由独立研究台账负责，本报告只记录仓库实际声明。

## 生产入口和既有领域

| 范围 | 实际位置 | 盘点结论 |
|---|---|---|
| 源码入口 | `src/index.ts` → `apps/gateway/src/index.ts` | 根 src 是兼容 facade；服务实现应修改 apps/gateway，不能仅新增根 src 孤立类 |
| 组合根 | `apps/gateway/src/gateway.ts`、`gateway/composition.ts` | Gateway 生命周期、HTTP/WS、领域服务和 worker 在此装配 |
| 网络入口 | `gateway/transport.ts`、`gateway/protocol-adapter.ts`、`device-ingress.ts`、`device-relay.ts` | Owner、source 与 device 路径需继续保持授权差异；设备 TLS/远程入口白名单不自动包含新增 API |
| 领域 | `apps/gateway/src/modules/` | activity、agent-input、assistant、attention、authorization、avatar、channel、consumption、identity、presentation、push、routing、shared、source-delivery、sources、sync、usage、voice 已有 |
| 后台 worker | `apps/gateway/src/gateway.ts`、`gateway/workers.ts` | source-delivery、quota、consumption、scanner、voice、audio-sweep、external-sources、presentation、feishu、attention、agent-input、native-push 已装配 |
| 前端 | `apps/web/src/device/`、`apps/web/src/owner/` | React device/owner 双构建；device 现有 dashboard/inbox/tasks/resources/usage/assistant，不是完整新个人节点体验 |
| 公共边界 | `protocol/`（@anyvia/contracts）、`packages/client/`、`packages/connector-api/` | Connector API 现有 HTTP/source 协议，需扩展完整授权、生命周期、原生请求与 conformance |
| Agent | `apps/gateway/src/agent-input.ts`、`adapters/codex-connector.ts`、`codex-control.ts`、`codex-target.ts` | Codex 与 external connector 路径实际接入；观察来源不能当双向任务控制。其他 provider 要逐项查证与实测 |

### 需要补齐的完整升级能力

盘点时领域目录没有 Vault/memory、Case/mandate、持久统一 onboarding、完整连接中心生命周期和消费产品 dot/Grok Bot/Muse profile。已有 presentation、authorization、agent-input 不能作为新合同全部完成的证据。需要在实际组合根绑定所有新服务、路由、迁移、worker、同步与客户端，并验证恢复后的旧权隔离。

## 数据、迁移、备份

- `apps/gateway/src/store.ts` 的 `migrate()` 创建现有表并执行 1.0→1.1 兼容迁移；启动处理 SQLite WAL、失败回滚与私有权限。各领域表还分散于 `adapters/sqlite/*.ts`。
- `apps/gateway/src/adapters/sqlite/unit-of-work.ts` 是事务集成点；新增状态、审计与 outbox 必须使用同一事务并禁止事务内网络调用。
- `apps/gateway/src/backup.ts` 和 `scripts/backup.mjs` 提供现有本地 create/verify/prepare-restore；备份清单含 SQLite、events.jsonl、合同与 devices.yaml。当前实现不等于合同要求的加密对象一致快照、限制日志独立复制、OneDrive/Google Drive 真实往返。
- `adapters/sqlite/restore.ts` 手写隔离 agent_messages、agent_sessions、attention、presentation、feishu 等表，清旧 grants。09§H 要求持久对象登记/CI 完整性替代依赖不断追加手写表名；所有新增表必须纳入恢复策略。
- `tests/fixtures/migrations/` 有 legacy 1.0 schema 和 captured-1.0 fixtures；这不能替代实际日用版、上一发行、新版已写、在途 unknown、最终停写快照与四支回退演练。
- 本次未打开生产 SQLite 或创建数据恢复包，源/dirty 恢复与配置安全引用由主线 W00 台账负责。

## 原生和设备库存

历史状态来源：`surfaces/README.md`、`docs/profiles/r6-surfaces.md`；均不是本次验收结果。

| 对象 | 实际工程 / 声明 | 新候选证据 |
|---|---|---|
| Windows 桌面 | `surfaces/desktop/windows/Anyvia/Anyvia.csproj`，net10.0-windows / win-x64 / WebView2 1.0.4191.47 | not_run |
| macOS 桌面 | `surfaces/desktop/macos/` | not_run |
| iPhone/iPad/Apple Watch | `surfaces/mobile/apple/`；Swift tools 6.0，Package macOS13/iOS17/watchOS10 | not_run；真机签名/通知分别验 |
| Android 手机/平板/BOOX | `surfaces/mobile/android/app` companion；minSdk26/target37，AGP9.3.2，Compose BOM2026.08.00 | not_run |
| Android GM800 | 同 app 的 display flavor，弱端权限 | not_run |
| Wear OS | `surfaces/mobile/android/wear`；minSdk30/target37 | not_run |
| HarmonyOS | `surfaces/mobile/harmonyos/` | not_run；历史文档对签名状态存在不同日期说法，操作前实际核验但不输出秘密 |
| GM800 Ubuntu | `surfaces/linux/display/` C++/LinuxFB/ALSA | not_run；既往 LinuxFB 出图不代表本次完整 UI |
| Tab5 | `firmware/tab5/`，ESP32-P4/C6 | not_run；保留 flash/NVS/音频/SD |
| AI Passport | 既有设备/协议在 r6-surfaces 记载，需登记精确源码和实际固件 | not_run |
| Kindle Oasis/Scribe、Aindle | r6-surfaces 所记外部输出工程 | not_run；无本次外部仓库盘点 |
| Q10、微雪1.75C | r6-surfaces 所记外部 ai-terminal/mini 工程 | not_run；无本次外部仓库盘点 |
| GT3 | `surfaces/HuaWei_GT3/` | 历史暂缓，不提升为本次已实现 |
| Mosaico | 冻结合同历史暂缓/退役对象 | 不复活为新必交；需主线库存锁定原状态 |

## 测试基线

证据目录 `test-results/complete-upgrade-baseline/`；命令均经 `scripts/r6-isolated.py` 清除个人 runtime 覆盖，使用明确 Node22 可执行路径和 Corepack pnpm.js。没有安装、升级依赖或改生产代码。

| 命令 | 状态 | 结果 |
|---|---|---|
| gate | fail | 10:47:45Z—10:48:29Z，exit 1；build 成功，lint 报 670 errors，均参考原型 design-demos 被 ESLint 扫描；后续 && 阶段未运行 |
| typecheck | pass | 独立执行 exit 0；完整时间见 typecheck-result.json |
| check:web-client | pass | 独立执行 exit 0 |
| check:boundaries | pass | 独立执行 exit 0 |
| test | pass（含 skip） | 10:49:10Z—10:51:36Z，exit 0；102 test files passed，1323 passed / 2 skipped。skip 不算通过，不能用于真实 provider 验收 |
| test:browser:all / e2e / native / tooling / smoke / installers | not_run | 本次初始门禁不覆盖，不继承历史结果 |

既有 `gate:full` 只有 Chromium；必须另跑三引擎 `test:browser:all`，并单独执行真 Safari/手机/Watch。新 conformance/migration/security/fault-injection/memory-eval/journey/backup-provider/platform-smoke 尚需由实现登记入口，不能引用不存在的命令。

## 已知生产接线风险与建议

1. `eslint.config.js` 未排除仅参考 `design-demos/`，导致现有 gate 失败。建议精确排除已声明为原型输入的目录，保留生产 lint，不能把生产新文件一并排除。
2. `scripts/build-legacy-entrypoints.mjs` 直接复制 apps/gateway/dist 到根 dist。Fastify 只声明在 gateway 包，根入口复制后在 pnpm 严格依赖解析下可能找不到 fastify。建议根 compatibility facade 导向 gateway 编译入口，并按 isEntrypoint 规则验证 start/cli/mac surface 和独立安装布局；不以增加偶然 hoist 掩盖边界。
3. `WINDOWS-TESTING.local.md` 记录 owner 页面注销设备 ServiceWorker/清缓存导致同源离线失败，尚需新复现与修复。Owner/设备分开 browser context 仅为测试避让，不能据此关闭产品缺陷。
4. API、AppIntents、推送、weak surface 权限、离线缓存、恢复表清单必须随新增领域同步升级；单独 SDK 或静态页面不构成接线。

补充：10:50:29Z 测试运行中捕获 tracked diff SHA256 `0d452cfd20ed51cb81b6d7f5efaaa6ac749a7a656942b1f667f2e4d2cef8dea3`，见 workspace-observation.json。该值仅是当时工作区观察，不是测试启动前指纹；并行修改期间的本次成功只作现有套件诊断基线，最终 RC 必须在冻结制品重新执行。

两个 skip 对应 `tests/private-fs.test.ts:569` 与 `tests/ops.test.ts:833` 的 macOS 专用 runIf（后者是 launchd/plutil）。Windows 跳过符合平台条件，但 macOS 仍需实际验证。日志 SHA256 清单见 `test-results/complete-upgrade-baseline/logs.sha256`。
