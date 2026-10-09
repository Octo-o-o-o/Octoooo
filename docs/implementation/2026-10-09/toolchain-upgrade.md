# W00/W02 工具链升级核验与隔离实测

2026-10-09，结果：Node24.21.0 + better-sqlite3 13.0.3 在 Windows x64 的本次生命周期与现有定向测试通过；**不能据此把生产组合切换为已验收升级**。根依赖、锁文件、runtime、系统 PATH 和日用数据均未修改。

## 官方事实和精确版本

[Node 官方发布表](https://nodejs.org/en/about/previous-releases)要求生产使用受支持 LTS；[官方下载索引](https://nodejs.org/dist/index.json)本次返回 Node24 最新 LTS `24.21.0`，Node22 最新 patch `22.23.3`。本机已有 `24.21.0` 和 `22.23.2`，没有安装新 runtime。两者 node.exe 均与各自官方 SHASUMS256.txt 的 `win-x64/node.exe` 一致，证据 `artifacts/complete-upgrade-toolchain/node-official-verification.json`。

维护版驱动经 [npm 官方 registry](https://registry.npmjs.org/better-sqlite3/13.0.3)确认 `13.0.3`。本次从该 registry 安装到独立 artifact 目录，使用固定版本、独立 npm cache、`--ignore-scripts`，未运行安装脚本或重新编译根 SQLite。包内 Windows x64 预编译绑定实测 SQLite `3.53.4`，`binding.gyp` 声明 `NAPI_VERSION=10`。

[Node-API 官方版本表](https://nodejs.org/api/n-api.html#node-api-version-matrix)将 NAPI10 支持起点列为 Node22.14.0。现有源码/npm 消费承诺 `>=22.13`，所以 registry 的宽泛 `engines>=22` 不能作为兼容原下限的证明。此次没有提高 engines 或最低系统版本。

| 组合 | Node/ABI/NAPI | SQLite binding / 引擎 | 用途与状态 |
|---|---|---|---|
| source | 22.23.2 / 127 / 10 | 12.11.1 / 3.53.2，根现有 ABI127 binding | 当前保留；本次隔离回归通过 |
| target candidate | 24.21.0 / 137 / 10 | 13.0.3 / 3.53.4，包内 NAPI10 win32-x64 prebuild | 局部通过，整套未验 |
| additional compatibility | 22.23.2 / 127 / 10 | 同一 13.0.3 NAPI10 prebuild | 局部通过，不覆盖 Node22.13 |
| rollback | 22.23.2 / 127 / 10 | 原 12.11.1 ABI127 binding | 必须整套回退，不混搭 ABI |

`runtime-lock.json` 固化以上二进制 SHA256、source/target/rollback、编译 ES2022/NodeNext、TS7 CLI/TS6 Compiler API 双入口、源与目标 npm 精确版本及 integrity。当前 registry 目标观察值：pnpm12.10.1、TS7.0.2、TS6 alias6.0.2、React19.3.0、Vite8.3.4、Fastify5.12.5、Vitest5.0.3、Playwright1.64.0、tsx4.23.15。除 SQLite13 外，这些目标升级未在本次隔离安装或作为整套门禁运行，状态保持未验证。

## 历史问题与本次真实测试

`docs/review/2026-09-29-modular-foundation-execution.md` 记录 Node24.21.0/SQLite12.11.1 的 worker cleanup 原生断言崩溃。历史 SQLite13 重试通过116项但留下旧 Node floor 与 Linux ARM glibc 缺口。本次不将旧日志当新证据。

`artifacts/complete-upgrade-toolchain/cleanup-probe.cjs` 分别在上表前三套组合执行：

- 10 个进程各100次显式关闭，另10个进程保留未关闭数据库直到退出；包含嵌套事务回滚和 JS callback。
- 12 次已关闭 worker、12次未关闭 worker自然退出、12次含未关闭数据库的强制 worker terminate。
- SQLite WAL/FULL 在已提交写入后开启未提交事务并 process.exit，重开验证已提交保留、未提交回滚及 integrity_check。
- SQLite 一致 backup 后只读重开验证。

每套58项均通过，详细起止、runtime版本、每次子进程结果保存在 `node24-sqlite13/result.json`、`node22-sqlite13/result.json`、`node22-sqlite12/result.json`。这是历史故障类别的新增回归探针，**不声称精确复跑历史116项或完整产品恢复安全**。

另外使用 artifact 内 Vitest config 对现有 `tests/core.test.ts`、`unit-of-work.test.ts`、`sqlite-statements.test.ts`、`gateway-workers.test.ts` 执行实际源码测试。只对 better-sqlite3 设置指向隔离包的 alias，setup 断言 Node24.21.0 和 SQLite3.53.4；根 node_modules 不变，临时数据限定 artifact/tmp。四文件60项通过，日志 `existing-sqlite-tests.log` 及 `existing-sqlite-tests-result.json`。测试运行器仍是现有 Vitest4.1.11，不是候选 Vitest5。

负例：让 Node24 加载根现有 SQLite12 的 ABI127 绑定，确实拒绝并指出要求 ABI137，见 `node24-source-binding-rejection.log`。这是预期 ABI 拒绝，不是再次重现历史 cleanup 崩溃。未为重现旧崩溃擅自重新编译根绑定。

## 升级裁决与剩余条件

当前保留 source 成套运行组合，target 标 `implemented_unverified`。Node24+SQLite13 候选具备继续完整集成验证的证据，缺少下列条件前不能切日用或宣布 W02 全通过：

1. 明确旧 `>=22.13` 外部消费者兼容策略，不能悄悄升最低版本。自包含 Node24 制品与源码/npm 消费者的支持合同必须分开，旧依赖组合保留独立可复现回退。
2. target 的 pnpm/TS/Vite/Vitest/Playwright 等整套锁定安装、完整 gate、三引擎浏览器、仓外合同消费与安装升级退出。
3. Windows 私有 ACL 原生模块、macOS arm64/x64、Linux x64/arm64 与 glibc 下限逐一实测；本机通过不推广到其他 OS/CPU。
4. 精确签名制品和真实旧库迁移、最终停写快照、unknown不重放、09§I四支回退均未由底层 SQLite probe 覆盖。

回退规则：恢复 Node22.23.2 与 SQLite12.11.1/ABI127 整套，禁止只改 Node 而继续加载另一组合的绑定。有新版业务写入时，未验证逆迁移/兼容读取就保持新数据、停自动行动、只读导出并前向修复。
