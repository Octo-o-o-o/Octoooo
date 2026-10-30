# Anyvia contracts 本地候选包

仅用于本地 pack/验证；未决定项目公开许可证，没有发布授权。根包和本包均保留 `private: true`。

权威 schema：`protocol/docs/contracts`（历史 1.0.0、当前 1.1.0、增量资源 1.2.0 及 source-delivery B1）；仓根 `docs/contracts` 下对应 schema 为生成镜像。语义权威：`protocol/src/contracts.ts` / `protocol/src/contracts-r6.ts`；仓根 `src` 对应文件为兼容出口。`protocol/generated` 是确定性生成物，不手工编辑。现有 `surfaces/mobile/shared/contracts` 引用保持原样；构建核对全部 schema 字节及共享 fixtures 的 SHA256。`manifest.json` 记录来源与每个包文件的校验和。

- `@anyvia/contracts`：Node 20+ ESM，现有 `validateContract`、normalizer、projection 和语义 API。
- `@anyvia/contracts/r6`：Node 20+ ESM，`validR6Contract`；仅 schema 校验，不代替同步时序或授权。
- `@anyvia/contracts/browser`：现代浏览器 ESM，相同 validator（由权威源生成并嵌入相同 schema），以及 `assetUrl`。无 Node fs、私有源码或网络依赖。bundle 随附依赖版权声明。
- `@anyvia/contracts/schemas/*`、`fixtures/*`：包内资源；浏览器可从同源静态路径 fetch。
- `@anyvia/contracts/source-delivery`：B1 source-delivery 合同的 Node 校验入口（合同权威见上文例外）。

三个协议轴保持独立：HTTP `/v1`/`/v2`；旧 WS 握手仅 1.0.0/1.1.0；增量资源 schema 1.2.0。本地包版本不是 wire 版本。仅验证此候选所携带 schema/fixtures，不承诺未知网关版本兼容。

在仓根运行：

```sh
pnpm install --frozen-lockfile
pnpm build:architecture-package
cd protocol/generated
npm pack --ignore-scripts
```

完整仓外重复验证在仓根运行 `pnpm test:architecture-package`。开发/构建需 Node 22.13+、声明的 pnpm、npm、C11 compiler 和可用 Chromium；无已设 `PLAYWRIGHT_BROWSERS_PATH` 时自动将 Chromium 安装到本次临时目录。测试使用临时 HOME，不读取真实配置；仓外 npm ci 使用样例锁定的依赖 integrity，本地 tgz 的 integrity 在打包后填入。每次保存 `artifacts/architecture-package-*/` 下的包清单、包/文件 SHA256、各进程退出码、实际浏览器交互与 C 执行日志；结束清理自己的临时消费者和进程。

手动仓外运行：将 tgz 复制到空目录，`npm init -y` 后 `npm install --ignore-scripts ./anyvia-contracts-0.1.0-local.1.tgz playwright@1.62.1`。从安装包 `examples/` 复制 `node-check.mjs` / `consumer.mjs` 至该目录，运行 `node node-check.mjs`、`node consumer.mjs`。后者自行建立仅 loopback 的合成 fixture server，运行 Chromium 操作并关闭；普通页面没有 owner/admin 配置或凭据。`consumer-package-lock.json` 在每次证据目录中保留，可复制为 package-lock.json 后配同名 tgz 使用 `npm ci --ignore-scripts` 重放依赖。

C 样例位于包 `c/`：`octo_page.c/h` 与固件同源逐字节导出；cJSON 1.7.19（MIT）原文件、LICENSE、官方获取 URL 与 SHA256 在 `c/vendor/`。无需 ESP-IDF。编译：

```sh
cc -std=c11 -Wall -Wextra -Werror -I node_modules/@anyvia/contracts/c -I node_modules/@anyvia/contracts/c/vendor node_modules/@anyvia/contracts/c/octo_page.c node_modules/@anyvia/contracts/c/consumer.c node_modules/@anyvia/contracts/c/vendor/cJSON.c -lm -o page-consumer
./page-consumer node_modules/@anyvia/contracts/fixtures/architecture/page-only.json
```

能力与边界：浏览器示例是只读完整副本（终页原子可见、增量/失效），projection 向量由 fixture 服务预先裁剪，不能充当真实授权服务器。C 示例是 page-only 元数据/代际/容量与租约，最多保留当前 16 条标题、拒绝并清理失效呈现，不存 terminal delta cursor；host lease wrapper 仅收网关 canonical UTC 毫秒时间。它不做通用 JSON Schema 验证，不是设备 SDK，也不代表原生设备通过。schema/语义负例另由 Node/浏览器验证器执行。授权边界真实实现仍由根 HTTP/WS 测试验证，不由 manifest 授予权限。

向量索引：`fixtures/architecture/validation.json` 编目全部既有合同 fixtures（包括 normalizer 前后）；`scenarios.json` 复用 Apple/Android 的 `fixtures/shared`，记录行为 ID、协议、消费模式、操作及预期可见状态；`page-only-catalogue.json` 描述同一 wire fixtures 的 16 项分页派生与反例；构建将它展开成 C 直接消费的 `page-only.json`，不手工维护重复 payload。浏览器还验证提交后重复快照的忽略，以及场景切换后旧请求成功/失败（含切回同一场景）的隔离。本 contracts 包的示例不提供写 Agent 能力；独立 Device SDK、真实隔离配对和 Connector 仓外示例见仓根贡献指南，均不代表真实 provider 控制验收。


HTTP and WebSocket operation indices are exported as `@anyvia/contracts/openapi.json`, `@anyvia/contracts/asyncapi.json`, and `@anyvia/contracts/contract-index.json`. Their canonical source is the checked runtime route/entry ledger; regenerate with `pnpm build:api-index` and verify with `pnpm check:api-index`. Packaging rejects drift. Payload schemas reuse the canonical contract files; an indexed operation without a schema is not represented as having complete wire validation. AsyncAPI payload references explicitly use the custom JSON Schema 2020-12 format, so readers need support for that dialect. Format references: [OpenAPI 3.1.1](https://spec.openapis.org/oas/v3.1.1.html), [AsyncAPI 3.0.0](https://www.asyncapi.com/docs/reference/specification/v3.0.0).

跨 SourceAuthority 的合同编制见 [私有分区、实际 parent 与 status transport](docs/integration-source-authority-next.md)，独立 Native Memory 的 namespace/原操作日志分支见 [1.17 补充](docs/integration-native-memory-scope-next.md)。源码与冻结制品分别记录；SDK26/1.16 的实际严格归档保留，不接纳 1.17 新分支，产品激活与真实联调尚未完成。

`validDeviceHttpContract` validates the nine additive HTTP envelope/receipt schemas from both Node `./r6` and browser `./browser/r6`. Portable positive and forbidden-property vectors ship as `fixtures/architecture/http-responses.json`. Activity/Event semantic checks and request/receipt identity binding remain additional SDK checks. The generated contract index links all canonical schemas to consumer, fixture and scenario sources; those links are not execution results.

Owner Console 成功回执使用 `@anyvia/contracts/owner`（Node）和 `@anyvia/contracts/browser/owner`（浏览器）的专用校验入口；Device 的根入口及 `./browser/r6` 不导出或打包这些 Owner 校验器。所有 schema 以仓根 `protocol/docs/contracts` 为权威，仓根 `docs/contracts` 为逐字节生成镜像。

`@anyvia/contracts/browser/owner-lazy` 提供 `loadOwnerHttpValidator(kind)`，返回对应的 `(value: unknown) => boolean` 校验函数。默认首屏契约随入口加载，其余按功能加载同源 ESM 模块；使用相同 Ajv 配置与 schema。调用方应在发送请求前等待校验器，并在等待结束后重新核对取消与身份代次；加载失败不能作为成功回执，也不能自动重发写操作。函数只校验 schema，路径、请求参数关联与授权仍由调用方检查。原 `./browser/owner` 同步接口保留。

Node 的 `@anyvia/contracts/integration-history` 提供独立的历史 command/receipt 读取及 schema-2 minimal receipt 摘要。原归档位于 `compatibility/integration`，保留固定版本和实际来源摘要，构建使用分离校验器；旧值不会转换为当前准入命令。当前严格入口仍为 `./integration`。历史读取不授予执行、Memory 披露或重放资格；未知版本拒绝，Native 兼容仍须实测。

Node 的 `@anyvia/contracts/integration-memory-lifecycle` 定义实际 receiver、原生 compilation attestation、仅摘要 preflight 和按实际主体/用途绑定的 source-use proof。外来来源提案通过 resolve→compile→prepare→submit→get 原命令链，先核源授权再传元数据，正文交原服务的短期一次性写闸。`authorizeIntegrationMemorySourceUse` 和 submit 验证 helper 自己生成 nonce、记录本地双时钟；客户端转发的 status 不能替代接收方的新鲜检查。这些 helpers 不创建原许可、云端 proposal、body permit 或执行权威；产品装配与真实引擎仍须单独验证。
