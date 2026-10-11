# Windows 双仓拉取与测试 prompt

以下全文可交给 Windows 机器上的编码助手。它是测试任务，不授权生产部署、真实付费调用或再次发布。

---

请在这台 Windows 机器上拉取并验证 Anyvia 与 Anyvia Assistant，完成源码、浏览器、跨仓和可执行的 Windows 原生测试，交付可追溯报告。不要只给计划；授权内连续执行，遇到缺少必要条件时仅暂停受影响的测试，继续其他测试。

## 仓库和目标

- Anyvia：https://github.com/Octo-o-o-o/Octoooo.git，main。
- Anyvia Assistant：https://github.com/Octo-o-o-o/Anyvia-Assistant.git，main，私有仓库，使用本机已有 GitHub 身份。
- 不拉取旧 SayDo/SayDo-archive 代替 Assistant。历史测试中的 Source/SayDo 指当前 Assistant；CLI、包名和环境变量仍沿用兼容名称。
- 阅读两仓 AGENTS.md（若有）、README 与 Anyvia `docs/project-relationship.md`。本机的 cwd、账号、工具、网络、凭据都是本机自己的；不要沿用 Mac 的路径或环境。
- 对照生产代码基线：Anyvia bfd168423f81ac2a41713d7dc846904135e601b1；Assistant fd16ca8d772d0d7653267bd0d62b4daa33534998。拉取当时 main，立即记录两个实际完整 SHA、分支、dirty 状态和相对基线 diff。后续测试固定这两个 SHA；若出现新的生产代码变更，明确列出，不能套用旧验收结果。

## 保护与准备

1. 先检查已有目录、worktree、运行服务、安装记录和工具版本。已有目录脏或有独有提交时另建唯一目录；禁止 reset --hard、clean、覆盖用户文件或把旧 SayDo checkout 改成新项目。缺私有仓库权限时报告具体阻塞，不输出 token。
2. 建立本次专用测试根目录，两个 repo 放在其下的 Anyvia 和 Anyvia-Assistant，记录绝对路径。可用 `git clone --branch main <上述URL> <新目录>`；已有干净且同源的目录先 fetch，再评估是否能快进。Anyvia 若有 LFS 文件，运行 Git LFS 拉取与校验，不能把指针文件当完整制品。
3. 检查 Node、pnpm、Python、uv、PowerShell、Git/OpenSSL、C/C++ 编译器与浏览器依赖。两仓 packageManager 不同：本交接时 Anyvia 为 pnpm 11.20.0，Assistant 为 pnpm 10.33.1；分别遵循实际 package.json 和 lockfile，不能重写 lockfile 迁就机器。已有 Windows 证据使用 Node 22.23.2，但本次以实际源码和依赖要求核对。缺工具优先本次目录内安装；全局安装或系统策略变更需用户授权。
4. 各仓 `pnpm install --frozen-lockfile`。检查 SQLite、koffi 等原生依赖确实能加载；遇到安装脚本未获准或 ABI 不符，查明仓库策略并在隔离目录修复，不要全局允许所有脚本。浏览器由各仓自身 Playwright 版本安装，不能假定两个版本共享同一浏览器 revision。
5. 测试使用临时数据库、随机端口、公开夹具和专用凭据命名空间。不要加载生产 .env、已有数据库或真实账号，不要触发模型计费、真实消息/推送。只在子进程内清除或覆盖运行配置，不能永久修改用户环境。日志保留在测试根，不输出秘密或把原始日志提交 Git。

## 测试顺序

每条原生命令都检查退出码；PowerShell 的 `$ErrorActionPreference='Stop'` 不会自动处理所有外部程序非零退出码。长任务用有超时和日志的 runner，终态未知先恢复查询，不重复启动。

A. Anyvia：先按当前 package.json 执行 `pnpm build`；再通过 `python scripts/r6-isolated.py pnpm gate:full` 执行完整门禁，另跑 `python scripts/r6-isolated.py pnpm test:browser:all`。记录各子项，包括 tooling、smoke、native、Chromium、Firefox、WebKit、e2e；平台专用 skip 必须列出，不能算通过。若全门禁在前半段停止，保留失败并独立执行不受其影响的后续项。构建包的 dist 是跨仓 HTTP 测试前提，不能漏掉 workspace 包构建。

B. Assistant：按当前 package.json/justfile 执行 `pnpm ci:node`、`pnpm test:tools`、`pnpm test:release`。Python 基线按 justfile 执行 `uv --directory pipeline sync --quiet`、`uv --directory pipeline run python -m ruff check .`、`uv --directory pipeline run python -m pytest -q`。读取 Console 的 Playwright 配置与 global setup，再构建所需包并执行 `pnpm exec playwright test`；核对 Source respond 专项是否被默认配置收录，未收录则找到实际专项配置独立执行。不要因默认 suite 未包含某项就声称覆盖。

C. 双仓：在 Anyvia 测试子进程设置 `ANYVIA_SAYDO_SOURCE` 为本次 Assistant 源码的绝对路径。读取并执行当前 `tests/saydo-business-cross.test.ts`、`saydo-business-v2-suggestion.test.ts`、`saydo-business-http.test.ts`、`saydo-business-owner-contract.test.ts`、`saydo-business-wiring.test.ts` 及相关 Source personal-context business/respond 测试。需要时从 Assistant `packages/daemon` 的 cwd 启动其 Vitest，避免已有相对路径假设出错。至少验证真实双方 SQLite、合同摘要拒绝、来源建议准备/提交、原审批仍 pending、撤权/过期/重放拒绝，以及双方实际浏览器界面的导出/接入/查看结果。不得只跑 mock 然后称为真实跨仓互通。

D. Windows 原生：阅读 Anyvia `docs/implementation/2026-10-11/saydo-windows-native/RESULT.md`、`tests/saydo-business-native.test.ts`、`scripts/build-windows-native.ps1` 和 Windows 平台文档。按当前脚本在隔离目录编译 addon，验证真实命名管道、CredMan/DPAPI 与 B1 联动。此测试还需要 `ANYVIA_PUBLIC_TLS_FIXTURE_DIR`，必须新建唯一临时目录并生成仅用于 localhost 的测试证书（CN=localhost），不能覆盖任何通用 cert.pem/key.pem；按源码验证用途，结束时仅删除本次创建的文件。SSH 非交互会话可能导致 CredReadW 1312；不能把它当产品通过，应转到本机用户已有交互会话执行或明确阻塞，不能降低认证。

E. Windows 安装包：检查 `scripts/build-windows.ps1`、`scripts/test-windows.ps1`，具备依赖时构建并在隔离测试用户/目录中测试。安装测试使用固定 HKCU 产品卸载标识；已有 Anyvia 安装时禁止覆盖，使用独立测试用户或报告该项阻塞。区分源码运行、安装包构建、真实安装、升级/重装数据保持、卸载数据保持、无开发 PATH 启动、单实例及父进程退出后的子进程清理。无签名证书时如实标为未签名测试包，不声称正式发布。Assistant 没有新品牌已发布安装包，不能拿旧 SayDo release 代替当前源码。

## 结果与权限边界

- 这是测试验收任务。允许下载仓库依赖、生成隔离制品、运行上述临时测试；不授权修改生产服务、导入真实密钥、全局安装、真实付费调用、提交/push、删除旧仓库或公开 Release。
- 如果发现代码问题，保留最小复现、实际日志和影响，提出修复建议；不要为追求绿色而改断言、跳过测试或改变协议。环境修复可以继续，生产代码修复另报。
- 只清理本次创建且确认归属的进程、任务、端口和夹具凭据；保留源码、报告与必要恢复材料。不要清空整个 Credential Manager 或结束不属于本次任务的 Node 进程。
- 最终中文报告包含：两仓 SHA 与版本、每项命令/退出码/测试数量、PASS/FAIL/SKIP/NOT_RUN/BLOCKED、日志路径及 SHA-256、制品哈希与签名状态、浏览器/原生实际证据、问题及复现、仍需真人/设备/账号验证的内容。报告同时注明：Mac 历史通过不代表本轮 Windows 通过；合成审批字段不代表真人生物识别；源码 main 不等于正式发布。
