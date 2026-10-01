# Anyvia 模块化与开源工程底座：当前核查与实施方案

执行状态（2026-09-30）：AF00–AF08授权范围内的本地源码/工程/文档及交付候选已实施，最新macOS arm64与Linux arm64容器完整gate、仓外交付/安装通过，macOS arm64与x64/Rosetta两个DMG各31项原生走查通过；冻结性能与干净源码构建证据保留。[唯一执行记录](../review/2026-09-29-modular-foundation-execution.md)保存完整DoD、候选身份、实际制品和外部缺口。真实第二Provider、设备/签名/人工/远端与权利条件未齐，整体完整实施验收未完成。本轮另补 Owner 响应契约、UI 全面刷新及 GitHub 提交候选；GitHub 提交状态以对应分支/PR为准，未公开发行。本文验收标准不变。


日期：2026-09-29。状态：最终实施方案；双账号Pro初评＋一次合并复核共3次，随后按用户要求由1个subagent交叉审查并由宿主裁决定稿。收尾修改未再次Pro复核；方案审查不构成产品代码独立验收。新会话采用[完整实施Prompt](2026-09-29-modular-open-source-foundation-IMPL-PROMPT.md)，范围AF00–AF08。

## 1. 结论与适用范围

上一轮架构不是只写了文档：09-22 的主要候选已合入当前 main，且有09-27本地门禁历史记录；但“全部完成重构、所有设备均可独立发布、已达到成熟开源发行标准”不成立。本次推荐在既有成果上实施第二阶段，而非推倒重写。

主路线是 **单仓、多发布单元、模块化单体 Gateway、契约优先、多语言 SDK 与原生产品家族**。把网关、Device Web、Owner Console、SDK/合同、Connector、各设备产品变成能独立理解、构建、验证和发布的组件。独立维护不要求每个领域单独进程，也不要求拆成多个 Git 仓库。第三方设备可以完全不使用官方 UI，只实现声明的协议能力并通过对应 conformance。

“顶级开源”的完成定义是：陌生贡献者能从干净 clone 跑起来；设备开发者无网关源码即可接入；新 Connector 无需修改核心状态机；变更有机械边界/兼容/安全门；制品可追溯且有真实安装与恢复证据；公开支持承诺与维护资源一致。不能保证生态热度或绝对完美。

本文件作为09-22架构的增量修订，保留原协议、权限和恢复语义；不改写历史验收。技术选择、目录和命令中“拟新增”都是未来工作，不是本次完成的实现。

## 2. 证据基线与旧计划核查

源码基线：`9defe0da9949c5a8b67e0b58d9fffae57a597754` + 09-29现有 dirty 工作树。安装器/桌面、Gateway、Web、设备描述和文档已有未提交工作，必须由后续实施先确认归属并保存；不在本研究覆盖、commit、push。研究材料保存了初始状态与节选哈希。检查覆盖已跟踪及未忽略源码路径清单、核心边界控制流和相关文档；不是914路径逐行审计。

| 旧工作包 | 当前判定 | 证据与尚缺内容 |
|---|---|---|
| P0 基线/可复现入口 | 部分完成 | CONTRIBUTING、开发/发行指南、公共CI存在；独立新人走查、当前多OS干净构建与文档一致性仍需做。旧指南称桌面工程未定位，但当前dirty已存在桌面源码 |
| P1 合同与Test Kit | 本地实现已合入，公开发行未闭合 | protocol/package.json、build-architecture-package、examples/architecture、共享fixtures；包仍private，未核公开registry/兼容承诺 |
| P2 中立Agent端口 | 核心抽取已合入，生产扩展未闭合 | agent-input/{port,service,repository,dispatcher}和Codex adapter；Ticket fixture证明不同原生形状的测试路径，生产组合入口仍只注册Codex |
| P3 Gateway/Web独立交付 | 独立打包已实现，源码职责与完整UI独立维护部分完成 | build-delivery生成gateway/web/client，serveWeb=false；Gateway约4183行、app.js约2990行，Owner与设备仍共享入口，SDK只覆盖部分网络 |
| P4 提醒恢复 | 实现与历史故障测试已合入，本轮未重跑 | AgentAttention、观察/Activity事务、旧pending迁移与uncertain保留；不可另建第二套outbox或让unknown自动重发 |
| P5 Apple/Android共享 | 部分完成 | Swift OctoCore、Android core、多消费者与产品Firebase规则；可独立发行SDK和当前真机/后台行为不由目录或旧模拟器证明 |
| P6 其他设备 | 按端部分完成 | Linux/ArkTS/C/GT3等工程存在；Qt目标、签名、物理设备、持续运行仍有历史未闭合项 |
| P7 第二真实Agent/共享策略 | 观察接入已有，第二真实控制未证明 | source-connectors及用量来源不是多Agent续问；禁止默认共享其他设备提交正文 |
| P8 公开发行与贡献闭环 | 部分完成 | CONTRIBUTING/CI/仓外测试/发行脚本存在；根许可、维护归属、安全披露、正式支持矩阵、可信公开制品尚不齐 |

当前边界脚本实跑 exit 0：`pnpm exec tsx scripts/check-architecture-boundaries.ts`。其作用仅是src/client顶层TS导入/宿主关键词与Android Firebase规则，不能推出整个仓库依赖图无环。未运行当前完整gate、原生构建、真实Agent/设备、安装、签名及远端CI。09-27的1521项Node与62项Chromium记录属于历史候选；不复用成09-29的通过结论。

## 3. 目标组件与依赖

```text
apps/
  gateway/                 # 唯一业务/SQLite写权威，启动/CLI/HTTP/WS
    src/modules/           # domain/application/ports，按业务模块归属
    src/adapters/          # sqlite/connectors/channels/media/http/ws
    src/bootstrap/         # 唯一组合与生命周期入口（实际落点：组合根在 apps/gateway/src/gateway/composition.ts + workers.ts）
  web/                     # 一个workspace包，两个独立构建/发行目标
    device/                # 设备静态应用
    owner/                 # 管理应用、独立凭据/Origin/SW策略
    features/              # 确有共享消费者的无权限提升状态/组件
protocol/                  # @anyvia/contracts，schemas/semantics/testkit
packages/
  client/                  # @anyvia/client，无DOM/Owner/平台持久凭据
  connector-api/           # observe/usage/control中立类型、错误、实例合同
surfaces/                  # 原生产品保留既有路径与各自工具链
firmware/                  # 各BSP/产品独立，共享C组件逐端验证
examples/                  # 只安装发布包的设备/connector/产品例子
tooling/                   # 构建/发布/边界检查，不进入运行时依赖
docs/                      # 架构/ADR/API/贡献/支持/发布
```

首批5个workspace单元是contracts、client、connector-api、Gateway、Web；testkit先随contracts发行。领域、storage和内置connectors先在Gateway内部强制分层，只有出现独立消费/部署需求再拆物理包。Web的Device/Owner是独立构建与发布目标，包数量不是安全隔离。各自build可只构建自己的入口，产物不能反向要求另一入口可用；共享组件修改触发两者验证。原生目录暂不搬迁，避免工程/资源/签名与架构同时变化。公共包候选为contracts、client、connector-api；内部模块不承诺外部ABI。

| 从 | 允许依赖 | 禁止 |
|---|---|---|
| contracts纯核心/browser | 选定校验依赖，纯schema/types | Node文件加载、Gateway、UI、SQLite |
| contracts Node专用出口 | 纯核心、受控包内资源加载 | Gateway业务、SQLite、平台凭据；不得进入browser依赖图 |
| connector-api | 中立契约值对象、独立错误类型 | Gateway ClientError/Store、具体品牌、Device SDK |
| Gateway domain | contracts中的领域值对象、内部domain | HTTP/WS框架、具体Connector、better-sqlite3、进程/DOM |
| Gateway application/内部ports | domain、contracts、connector-api中立接口/错误/回执 | HTTP状态、具体Connector、SQLite驱动、宿主ClientError |
| Gateway SQLite adapter | core端口、SQLite驱动 | HTTP路由、UI、具体Agent |
| 内置Connector | connector-api、原生SDK/受控宿主IO | 直接改核心表/队列、绕授权发起控制 |
| HTTP/WS/CLI/IM adapter | 认证、契约解码、应用用例 | 直接写表、绕用例派发、自行认定操作成功 |
| Gateway bootstrap | 上述具体实现的装配和启停 | 新业务规则、路由内SQL；整个Gateway包不得作为豁免区 |
| client | contracts与注入式fetch/WS/clock | owner凭据、SQLite、Gateway内部路径、DOM |
| Web/native产品 | 对应SDK、平台端口、自己的UI | 直接读网关DB、服务端源码、原生Agent私有状态 |
| testkit | 公开契约/发布接口 | 要求使用者checkout本项目或提供个人凭据 |

connector-api错误不继承宿主ClientError；HTTP状态由transport adapter映射，不复制第二套控制接口来绕过禁边。

用包exports、workspace显式依赖、独立tsconfig和依赖图规则共同强制；AST/解析器覆盖动态import、别名、re-export和test例外，不靠一条正则。禁止跨包src深导入，循环图与禁用边必须有会失败的负例。TypeScript类型检查不能替代打包后的仓外消费测试。

## 4. Gateway内部：业务权威不随接口拆散

按能力组织identity/pairing/grants、observations/source-health、activities/attention、agent-input、usage/consumption、sync/projection、speech/presentation、channels。每个模块拥有自己的写入用例与repository端口；横向通用utils不接收业务状态，避免形成第二个大杂烩。

HTTP/WS/CLI/IM都执行同一用例：适配层解析→构造ActorContext→用例校验对象授权/版本/TTL→同一事务持久化→事务后调度→回执。ActorContext由可信认证层生成，包含主体、设备/安装、grant revision，连接代际仅在实际有该语义的传输上携带；CLI/HTTP不伪造WS epoch。它是调用上下文而非永久授权证明，异步准备/读取body后与原生副作用前继续复核当前授权。客户端自己上传这些字段不能获得权限。拒绝、错误码、Origin/CORS、请求体限制、WS升级前后的授权、取消和停机语义均列进迁移对照表。

Gateway组合根只装配和启停，后台worker统一start/stop/drain注册，具有幂等启停和失败清理。网络不在SQLite事务里等待。UnitOfWork禁止异步事务回调；嵌套事务的after-commit只在真正外层提交后触发。当前Gateway为Presentation直接查询agent_messages，应抽已授权的SpeakableResultQuery；源码还存在presentation.recover/pump早于commitInitialization的顺序线索，AF00追踪是否产生外部副作用，未复现前不登记为已确认缺陷。观测写入、提醒判定、去重标记和事件若需原子性，由UnitOfWork明确承载；跨模块本地事务不应为“解耦”改成最终一致网络调用。

SQLite继续单机本地权威。记录实际运行引擎的sqlite_version()、journal_mode与synchronous，不能由npm驱动版本推断SQLite安全修复已包含。各repository拥有表写入；跨表只读投影可以由受控query adapter实现，不为了完全禁止JOIN造多份事实副本。migration注册顺序、校验和、前置schema版本与备份/恢复绑定。先做expand再迁移，再在兼容窗口结束后contract。未知投递、原生session绑定、idempotency和未完成attention不得因降级/恢复被删除或自动重派。

**程序回退不等于账本回退**：新版运行后已有外部副作用时，直接恢复升级前DB可能把已发送命令还原成pending并再次派发。必须先停worker、保全新版账本并核对原生结果，优先向前修复；确需恢复备份，先隔离/只读恢复和reconcile，证明不重放后才能恢复写入。旧备份还可能复活已撤销设备、旧grant/凭据及同步水位；保全较新撤销记录，在隔离恢复中核对，不能证明延续安全时重新认证/配对并让旧cursor失效、重建快照。优先复用现有代际机制，不凭研究直接新增wire字段。旧二进制不兼容新schema时明确拒绝启动。

进程隔离按风险和资源做：外部第三方Connector、解码器或重CPU工作可走子进程/受限worker；进程内内置Connector只对可信代码开放。声明manifest/TypeScript接口不是安全沙箱。第三方host需要实例认证、限定能力/文件范围、超时取消、消息大小、崩溃恢复和升级协议；在这些具备之前不做任意npm插件一键加载。

## 5. 契约、SDK与扩展体验

先以当前docs/contracts + TS语义校验为现行权威，新增机器可查的schema→validator→fixture→consumer映射。迁到protocol/只做一次原子维护点迁移，原路径提供生成副本并检查哈希，禁止两边手改。

为现有HTTP补OpenAPI、WS补AsyncAPI索引；复用同一JSON Schema引用。路径版本v1/v2、握手1.0/1.1、资源1.2、消费扩展Octoooo-Consumption-Version及npm包版本分别管理；品牌改名不自动改协议头。语义授权、幂等、turn绑定和sync代际不是OpenAPI codegen能生成的，必须保留手写逻辑及共同向量。SDK不应从contracts带入服务端文件IO或Owner接口。

SDK的request<T>类型断言不证明运行时wire合法；为每个声明响应补schema解码和语义向量。保留现有generation/cache epoch，而不是换UI时重造状态机。

Device SDK覆盖配对、连接、版本/能力协商、query/command、receipt、sync、消费/语音呈现的声明子集。Owner client留在apps/web/owner内部，不由Device SDK导出，也不预建额外公共Owner SDK；只在管理信任域提供。部署优先分Origin；单纯/与/owner路径不同并不形成XSS隔离。

Owner/device不得共享sessionStorage键、service worker scope或凭据自动注入器；旧/owner入口可作为过渡路由，但迁移不把Owner token落到普通设备应用。验证旧根scope SW是否仍控制Owner、缓存是否残留管理内容，不能仅用unregister调用成功证明旧客户端已卸载。原生WebView仅对精确信任页面和已核验实例开放bridge，保留challenge/HMAC与非持久存储，不拓宽为任意远程Owner页面。远程管理默认不开启，启用需要明确TLS/认证策略。

三种同步客户端继续区分：完整副本原子提交全部页；逐页浏览不假装持有完整增量游标；受限投影由服务端先裁剪，弱端不先下载敏感全集。授权修订/设备撤销/重配对清staging与可见敏感缓存，迟到响应不能复活内容。

产品体验profile（workspace/companion/glance/ambient）与同步模型（full/page/projection）分别登记；capability也不授予grant，不新增未经批准的wire字段。离线设备不能承诺即时接收撤权，敏感呈现靠有界租约失效。

新设备成功路径：安装发布版testkit→选full/page/projection同步模型→实现身份/连接/呈现→声明实际capabilities→跑同一向量→独立仓库发布。新增设备品牌不改Gateway条件分支。新增Connector可改组合注册和依赖；“不改核心”指不改通用授权/队列/既有语义，不承诺新业务永远无需改契约或UI。

新Agent成功路径：observe/usage/control分别声明→由adapter归一化原生对象→核心只识别Target/Session/Turn/Receipt→失效及unknown可定位→真实第二来源验收。native API不支持控制就声明observer/handoff，不以终端按键模拟替代可靠接受回执。

## 6. 技术选型与升级裁决

| 技术 | 推荐裁决 | 证据/前置与回退 |
|---|---|---|
| Node | 以24 LTS作为升级目标，22留过渡兼容；26 Current不作为默认生产底座 | 官方发布页核实24/22 LTS、26 Current；包ABI、子进程、FS权限、TLS和三OS安装必须实测，失败锁回22制品 |
| TypeScript | 从5.9.3迁向已发布7.0.2，先移除构建对旧Compiler API的硬耦合 | 官方已发布7.0.2；两个打包脚本调用createProgram，先改成受支持的声明构建CLI/独立生成工具，先验证官方TS6兼容包/别名迁移桥接与typescript-eslint，再切TS7 CLI，输出.d.ts/包exports仓外验证；不能直接大版本替换即宣称兼容 |
| pnpm | 保留并启用真实workspace，锁定packageManager/frozen lock | 现workspace文件没有packages；workspace:*和exports共同约束内部包；无证据不换包管理器 |
| 构建编排 | 先pnpm filter/recursive + TS references，测得瓶颈后选Turbo/Nx之一 | 原生工具链继续自己的runner；有真实缓存键/跨语言依赖需求才加编排系统，不同时引入两套 |
| SQLite/better-sqlite3 | 保留SQLite和当前驱动作迁移基线，抽内部数据库端口 | node:sqlite是值得验证的去addon路线，但查到Current及固定24.21.0文档均标RC；不得推广到所有LTS patch。先跑事务/备份/锁/整数/损坏恢复/ABI安装对照，再决定是否替换；不同驱动不等于异步DB |
| Postgres/Redis/队列服务 | 当前不引入 | 只有远程多人共享的独立产品目标、并发实测或多实例需求成立才开ADR；多人开发不是多租户运行需求 |
| HTTP | 推荐Fastify为替换手写大路由的候选，经真实切片通过后落定 | schema/encapsulation有维护价值；先抽用例再换transport。显式关闭未经裁决的字段coercion/default注入/额外字段删除，避免非法请求从拒绝变接受；必须对比body限制、错误码、CORS、WS认证、取消、静态托管；Hono作为轻量候选，现Node本地复杂生命周期无Edge收益证明；不为框架改wire |
| Web | 推荐React + TypeScript + Vite构建两个SPA | 基于现有页面/状态规模及多人贡献的设计判断，不是官方性能保证。先任务与配对完整切片；若团队偏Vue且同样通过可替代，不维护双框架；保留旧Web制品回滚。无需Next/SSR或增加常驻Web服务 |
| Web状态 | SDK掌握协议缓存/epoch，UI掌握交互状态 | 不让查询库、Redux和SDK各自复制权威队列；需要查询库时只做读取投影，不自动重试有副作用命令 |
| schema/校验 | 保留JSON Schema/Ajv，补HTTP/WS说明与生成漂移检查 | 不因流行重写为Zod并形成双源；新schema方言/codegen要先证明Swift/Kotlin/C消费能力；官方Fastify提示动态schema相当于代码，禁止不可信用户schema进入编译器 |
| 测试 | 保留Vitest/Playwright、共同golden及C sanitizer；增加边界/兼容/仓外门 | 不以mock取代真机/签名/真实控制；测试计数不作为覆盖率代理 |
| Apple/Android | 保留SwiftUI/Compose，抽纯协议/feature和平台端口 | 保留Keychain/Keystore、后台/通知/录音许可；不全端换Flutter/React Native；共享层有两个真实消费者再发布SDK |
| Harmony/GT3 | 各自独立toolchain及支持tier | 不能把完整Harmony wearable等同GT3 Lite；缺官方SDK/签名时保留experimental |
| Qt/Linux | Qt6升级作为独立硬件spike，目标受维护版本；短期保留可工作的Qt5路径 | 先核GM800 CPU/libc、framebuffer、触控/音频/内存和许可分发方式；Qt6仍有嵌入式Linux支持不代表本板已可运行；失败保留固定旧设备支持分支 |
| ESP-IDF/LVGL/BSP | 逐产品固定依赖并做升级矩阵 | Tab5 P4/C6和Passport不强行同版；网络/录音/播放/内存/长稳验收后更新；字体/模型资源设预算 |
| 桌面外壳 | 优先完成当前native host + 同一Gateway制品 | 先核Windows回传候选与Mac dirty实现，再评Tauri/Electron；重写外壳不能代替Node/SQLite打包、ACL、单实例、升级与签名问题 |
| 语音/模型 | 保留AgentInput、BoundVoiceSession、PresentationService边界 | Provider、STT/TTS、音频设备可替换；完整实时provider/UI尚未由内部类证明。连接/目标切换取消、barge-in、确认与重复请求要同链路；不默认引入大语音框架 |

技术spike每项限定输入、成功门、失败回退，独立小PR；不得同时更换数据库、HTTP框架、协议及UI后再找回归来源。预算充足优先投入真实验证、接口文档和迁移工具。

必须删除的旧机制：build-delivery对local-env和Ajv导入的文本正则改写，改为无顶层副作用模块、显式CLI与资源加载适配；不继续增加replace规则。第三方notice当前仅扫描esbuild依赖输入，外置后复制的native包和字体等资源要另纳入最终制品闭包核查。工具链清单区分开发Node、运行范围、JS编译target和native ABI，不能把target: node20当成承诺支持Node20。

包版本/changelog建议用Changesets，依赖图检查建议先验证dependency-cruiser，均须锁版本并跑违规反例。Ajv standalone可作为浏览器构建期生成候选，以CSP/体积/一致性实测取舍；OpenAPI采用工具链已验证的3.1系列，不声称其为最新版。

## 7. 产品与维护矩阵

以下是建议目标，现状不是全部supported。产品发行目录另建受控catalogue；现devices.yaml参与运行时ProviderRegistry，不直接改成万能产品表，必要时由catalogue生成不带权限的投影。每个产品登记maintainer、源码、SDK范围、协议、OS/CPU、工具链、构建、安装、签名、真机、后台/断网/撤权、最后验证日期和制品链接。

| 家族/产品 | 独立开发边界 | 目标支持策略 |
|---|---|---|
| Gateway macOS/Linux/Windows | 一个core，多OShost与发行包 | 具备各OS干净安装/升级/恢复证据后stable；Windows当前不能由Mac代验 |
| Device Web/PWA | 静态发行物+client；与Gateway版本解耦 | 首批stable目标，浏览器/弱网/a11y门 |
| Owner Console | 独立管理信任域、静态制品 | 首批stable目标，设备UI无Owner权限 |
| macOS/Windows desktop | native host、内置Gateway/管理UI、升级器 | 按OS分别验收，现有公证记录不等于全系统覆盖 |
| iOS/iPad/watchOS | Swift协议core、features、App/Watch产品端口 | iPhone/iPad先stable目标，watch独立后台预算 |
| Android手机/平板/display/Wear | Kotlin core，companion/display/wear独立依赖与能力 | display无GMS可构建；Wear不继承录音等权限 |
| Harmony手机/平板/完整wearable | ArkTS协议/状态与ArkUI/SDK分开 | 按具体OS/设备验证；未知wearable experimental |
| GT3 Lite | Lite产品+受限bridge | 社区/experimental目标，官方SDK与真机齐备才升级 |
| GM800 Linux display | C++ session/sync和Qt产品、硬件端口 | 板型支持独立，不冒充通用Linux桌面 |
| Tab5 | C协议子集、page-only、LVGL、P4/C6 BSP | 指定固件/硬件组合，真机长稳后supported |
| AI Passport | C协议/assistant组件、glance、独立BSP/UI | 保留真实旧协议能力，不从Tab5复制全量缓存 |
| ESP32圆屏/外仓bridge | 公共契约/受控回程 | 由外仓维护者登记，保留已有问答回程 |
| Mosaico | 已归档 artifacts/mosaico-firmware（设备2026-09-29退货） | 暂不列支持目标；源码归档未删，恢复见 ARCHIVE.md |
| P240/Q10/Kindle/BOOX/旧iPad等 | 公共协议或投影profile | 仅在可查实现和维护者时列社区支持，未知就写未验证 |

维护责任与发布成熟度分列：T1官方核心、T2有明确维护人的能力子集、T3实验/参考、U未确认，是建议责任范围；release maturity以及build/sign/install/device/soak另列，社区维护不等于实验质量。当前表均是目标，不是已生效承诺。

补登记：Intel Mac制品为U，不能由arm64代验；旧mac-surface是T2可信宿主工具，共享callback secret迁移前不能作普通设备App发行；Aindle usage是已见来源，Aindle设备客户端为U。P240等列名本轮未查设备，保持U。

“社区支持”不等于删除用户已有功能。停止维护需公布兼容截止、替代路径和安全策略，旧包仍可恢复。

## 8. 开源工程与发行规则

建立LICENSE/NOTICE、SECURITY、CODE_OF_CONDUCT、GOVERNANCE、MAINTAINERS/CODEOWNERS、PR/Issue模板、架构ADR、支持矩阵、贡献入门和changelog。许可最终由owner决定：推荐Apache-2.0作为广泛扩展/商业复用的候选，MPL-2.0作为文件级开放修改的备选；准备宽松许可主路线及双许可等取舍，不在研究中擅自赋予再分发权。需清查字体、图标、头像、固件/BSP、vendored代码、SDK和打包Node原生模块；根LICENSE不自动覆盖第三方。未决时将许可候选放在docs内，不把根LICENSE写成已批准授权；MAINTAINERS/CODEOWNERS只登记可核实且实际承担职责的人或团队。公开前扫描全部将发布的Git历史/资产，发现私密材料先保存私有恢复副本并另行决定历史处理，不能直接删历史。

版本：wire协议按兼容规则；contracts/client/connector-api使用公开SemVer；内部core跟随Gateway；每个app/firmware独立版本。发布兼容清单列SDK、协议、Gateway范围、OS/CPU/ABI和支持能力。建议弃用通知至少两个稳定发行周期且不少于180天，取较晚者；待owner批准才成为承诺，硬件窗口单列，安全例外说明影响。没有稳定发行历史时不虚构N/N-1已经存在。至少测试当前及上一受支持Gateway/SDK组合，已承诺仍支持的旧设备不能只因不属N-1而移出矩阵。添加式字段也要测旧解析器未知枚举行为。

独立静态托管Web可单独发布而不重发Gateway；内嵌已签名桌面App的Web资源变化则必须重新构建、验证和签名桌面制品，即使Gateway代码没变。manifest分别记录host/Web/Gateway/SDK/bridge/ABI。保留现行“Windows制品回传后统一发布官网与GitHub Release”的产品约定，独立构建不撤销该约定。

CI分层：PR快速lint/type/边界/单元/合同；变更影响图触发产品构建；共享协议/SDK/权限/DB迁移变更运行所有相关消费者；release从干净HEAD执行全部required gates。原生矩阵资源不足时设受控任务但不得把pending当pass。不可信fork PR无发布密钥、真实Agent凭据或生产设备访问。Actions固定提交、最小权限、依赖更新审查、包校验；release附SBOM、哈希、来源证明与签名/公证，来源证明不等于安全审计。

可观测性：request/command/turn关联ID，结构化脱敏日志、health/readiness、队列深度/age、unknown数量、sync reset、授权拒绝、worker故障；禁止默认采集正文/语音/token。诊断包由用户显式导出并预览脱敏。备份包含schema/版本/完整性校验与受保护配置引用，不把秘密写进通用SBOM或日志。

OTA另验签名、分区、首次启动确认及anti-rollback；启用反回滚后保留旧bin不意味着能刷回。普通桌面host必须管理自有进程，不杀占端口的未知实例，卸载默认保留用户数据。

性能以迁移前固定负载采样：冷启动、RSS、event loop、HTTP p95、sync首屏/重连、指令排队、音频首包/中断与弱端heap；实施前冻结用户体验目标和允许回归阈值，不在RED后调松。Web组件门含键盘、读屏、焦点恢复、缩放/大字、对比度、错误/离线态，中文权威文档及英文快速入门保持同步。界面另以稳定消息键实现声明支持的语言；错误码不翻译，日期显示与统计日界/金额口径分离，不能只做文档翻译就称i18n完成。

新人演练：另一位开发者（或无私人路径的干净环境）分别完成新屏、新observer、新Web feature三条路线；记录缺文档点。模拟环境可证明可运行，不能冒充人工可理解性/可用性评价。核心模块至少有明确owner与备份reviewer；无人备份时公开注明bus factor，不编造维护组织。

## 9. 实施路线与可判定验收

每个工作包可以拆多个PR，均先描述具体行为、差异和门禁。旧导入临时facade逐项退役，不以永久兼容层掩盖双实现。以下阶段编号AF与旧P0-P8区分。

| 包 | 范围/迁移 | 验收（新增命令须先实现） | 回滚/停止条件 |
|---|---|---|---|
| AF00 事实冻结 | 核dirty候选、全路由/表/依赖/产品矩阵、文档入口和支持承诺 | 每HTTP/WS/CLI/IM入口映射Actor/用例/写表/副作用；保存基线负载；现有全部required本地门禁 | 未知写入权威或基线失败先解决；不改功能 |
| AF01 Workspace/工具链 | A：当前锁定工具链上5单元实包（含connector-api内部类型清理）；B：Node24/TS7独立升级PR，A不等待B | 干净clone/frozen lock/各包独立build；仓外tarball消费，禁边负例失败；旧Compiler API替换后声明产物可用 | 锁回工具链和包路径；禁止靠类型any或删门禁通过 |
| AF02 契约与Test Kit | 原schema权威映射，HTTP/WS索引，三种sync、版本矩阵 | golden/负例/SDK仓外Node/browser/C与无cwd Connector，生成零漂移；旧设备固定向量 | 保留旧wire与exports（含./r6、./browser、./schemas/*、./fixtures/*）；错误码/授权改变需单独协议变更 |
| AF03 core/storage | Gateway业务/生命周期/事务/存储分层，含voice绑定、SpeakableResultQuery、媒体端口，每次完整用例切片 | 同一路径HTTP/WS权限正反例；重启/崩溃/取消/事务一致性；旧数据库迁移恢复；边界无驱动import | 同DB向前兼容迁移；不做未经验证的down migration |
| AF04 transport | Fastify切片试验后逐路由替换，保留稳定handler接口 | 路由对照100%登记；body/Origin/TLS/WS/错误码/停机一致；负载对比 | 同端口只一条生效写路径；失败恢复旧transport |
| AF05 两Web产品 | React/TS/Vite，任务/配对→其余功能；SDK网络单源 | 双Origin仓外浏览器、撤权/迟到/unknown、录音/确认/播放/取消、a11y；SW与bridge迁移无越权，Owner无泄露；单独UI发版接旧Gateway | 旧静态制品可切回；SW/cache迁移有版本策略，不能残留Owner内容 |
| AF06 Connector | AF06-A中立注册/生命周期及第三方host；AF06-B真实第二control adapter | 不改核心队列的外部connector；真实目标绑定/重复/超时/恢复；observer不能控制 | 功能开关关闭新adapter；保留命令记录不重放；缺原生能力可只发布observer，但AF06-B保持未完成 |
| AF07 平台家族 | Swift/Kotlin优先，ArkTS/C++/C与BSP逐端 | 适用共享模块的两个真实消费者共用实现（单产品BSP不强造消费者）、各产品build/conformance、签名/设备/后台/录音权限与资源释放、长稳分列 | 独立锁回SDK/固件；未具备设备门保留experimental |
| AF08 公开工程/发行 | 从AF00并行补文档/治理/许可盘点；末尾签名制品与维护演练 | 干净机器安装/升级/卸载/恢复，SBOM/hash/provenance，真实required CI、三条贡献路径 | 未决许可/签名/密钥/平台支持不发布对应制品；保留上一版本 |

依赖：AF00→AF01-A→AF02；AF01-B工具链升级独立推进，不阻塞AF02。AF03基于已固定现行合同即可推进，AF04在其稳定切片后；AF05可在AF02后独立推进；AF06复用AF03端口；AF07依赖AF02并可逐家族并行；AF08的文档治理从一开始做，最终release等待对应门关闭。数据库驱动替换与Qt6升级均是单独spike，不阻塞已可做的模块化，也不预设一定成功。

当前已存在的根验收命令：`python3 scripts/r6-isolated.py pnpm gate`、`pnpm test:architecture-package`、`pnpm test:delivery`（后两者亦在隔离runner中）、`pnpm exec tsx scripts/check-architecture-boundaries.ts`、`git diff --check`。安装/桌面涉及其变更时追加`test:installer`/`test:desktop`；原生按开发指南各工具链。迁移期保留这些入口并映射到新workspace，新增affected检查不能删掉原required覆盖。

AF00遇到候选身份/写入权威不清或安全/一致性基线失败，阻塞相关修改；缺单项设备/签名只阻塞对应验收，不阻止公共登记/不受影响工作。所有required gate仍保留，不靠skip冒充通过。

媒体命名子交付：AF03验证可信确认（VAD/ASR不替代）、绑定/epoch/revision、barge-in只停媒体不自动中断Agent、迟到/撤权链；AF05验证Web全状态与旧SW/bridge；AF07验证原生权限/后台。avatar覆盖路径穿越、条目/解压尺寸/像素帧数/CPU预算/取消，decoder无Owner/DB权限。

新会话实施范围为AF00–AF08全程；AF00–AF02是先完成的依赖底座，不是授权终点。按配套Prompt连续推进，不逐阶段请示；独立验收如需启用仍按生效规则与通道授权执行。估算仅供排期：有现有项目经验的1名全职维护者，核心、Web、首批Apple/Android与发行底座约70–125工程人日，其他平台每家族先做2–5人日spike后重估；签名、真实设备和上游接口风险可能延长。两人并行不会线性减半，契约/迁移是共享串行瓶颈。AF00后以实测工作量重估，不作为承诺。

技术试验统一在AF00登记输入、成功门、退出范围和回退。每项默认先完成一个代表性真实切片，至多进行两次有根因依据的修复验证；仍失败则按既定回退继续其余工作，结论为ADOPTED、RETAINED_WITH_EVIDENCE或BLOCKED_EXTERNAL。此上限约束探索，不允许跳过原有功能修复或把必须交付的模块化当可选spike。Fastify、Node/TS、SQLite、Qt分别记录，不互相抵扣。

性能在首个候选前冻结环境/版本、workload、warmup、样本数、重复次数、统计方法和阈值。已有预算原样继承；没有预算时由执行者用重复基线测量确定噪声范围及体验目标，记录理由并冻结，不需用户逐项批准。测量不稳定先改测量方法；RED后不调松阈值，不统一套100ms/250KiB或跨端同一比例。

## 10. 最终完成定义与待决策项

三个完成面分别计数：①源码/工程实施与本地候选（AF00–AF08适用代码、工具、文档、许可候选、CI配置）；②设备/真实服务/独立门验收；③正式发行（许可权利、发布授权、干净release HEAD、签名和远端门）。工程候选完成不等于后两者完成，整体全部完成必须三面证据齐备。当前配套Prompt只授权第一面及已授权隔离环境中的验证，不授权commit/push或公开发布。缺某端硬件不伪装通过，也不阻止不依赖该端的工作。以下条目须有具体证据，缺一项标对应范围未完成：

1. Gateway-only、Device Web、Owner Console与公开SDK可分别构建/版本化；独立托管Web的UI-only更新不重发Gateway。
2. 核心没有具体HTTP/UI/SQLite/Agent实现依赖，禁边与循环可机械失败；每个领域有明确写入者。
3. 发布包在仓库外由至少一独立设备样例与一独立Connector消费；不能靠src深导入/本机路径。
4. 旧协议、三种同步模式、不同grant、撤权/连接代际、TTL、重复/unknown、迁移/备份/恢复均有负例。
5. AF06-A扩展接口及host、AF06-B第二真实Agent控制分别有证据。只支持单控制源是诚实的发行范围限制，不能替代AF06-B验收；缺原生接口/登录时保持BLOCKED_EXTERNAL/NOT_RUN，整体不能称全部完成。
6. 每个stable设备/OS有真实构建、签名、安装、后台/断网、恢复证据；未完成的标明发布成熟度和缺失证据，维护责任另列。
7. 公开许可/第三方资产权利、贡献/安全/治理/版本支持/变更记录、required CI和release制品可追溯。
8. 三条新人贡献路径可运行；维护人能解释扩展入口、回滚和失败诊断，不依赖本聊天。

owner后续需要决定：公开许可证与资产/历史发布范围；官方长期支持的OS/设备集合；正式发行授权。主路线的完整施工入口已提供；待决事项不阻塞工程实施及交接，不要求中途逐项确认。没有采用微服务、统一跨平台UI、全系统event sourcing、分布式队列或任意插件市场；将来出现具体需求再用ADR重新判断。

## 11. 来源及本次研究边界

现行实现入口：docs/architecture-development.md、docs/architecture-delivery.md、09-22终稿及09-27整合记录；当前源码证据见研究目录source-context.md/host-findings.md/baseline.json。最终以当前真实源码为准，历史记录只说明当时状态。

官方资料（2026-09-29访问，用于核能力与升级风险，不代表本项目已迁移）：

- Node发行与LTS：[官方文档](https://nodejs.org/en/about/previous-releases)
- TypeScript发行：[官方文档](https://github.com/microsoft/TypeScript/releases) ，7.0公告：[官方文档](https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/)
- TS项目引用：[官方文档](https://www.typescriptlang.org/docs/handbook/project-references.html)
- pnpm workspace：[官方文档](https://pnpm.io/workspaces)
- Node SQLite：[官方文档](https://nodejs.org/api/sqlite.html) ；另核固定24.21.0源码文档：[官方文档](https://github.com/nodejs/node/blob/v24.21.0/doc/api/sqlite.md)
- SQLite WAL：[官方文档](https://sqlite.org/wal.html)
- Fastify校验：[官方文档](https://fastify.dev/docs/latest/Reference/Validation-and-Serialization/)
- Vite：[官方文档](https://vite.dev/guide/) ，React：[官方文档](https://react.dev/learn/build-a-react-app-from-scratch)
- OpenAPI：[官方文档](https://spec.openapis.org/oas/v3.1.1.html) ，AsyncAPI：[官方文档](https://www.asyncapi.com/docs/reference/specification/v3.0.0)
- Qt嵌入式Linux：[官方文档](https://doc.qt.io/qt-6/embedded-linux.html)
- GitHub来源证明：[官方文档](https://docs.github.com/en/actions/concepts/security/artifact-attestations)

本轮未安装新框架/工具链、未修改产品代码、未commit/push/部署；研究顾问意见与宿主源码审计不是产品独立验收。

补充官方依据：[Apache-2.0](https://www.apache.org/licenses/LICENSE-2.0)、[MPL-2.0](https://www.mozilla.org/en-US/MPL/2.0/)、[Ajv standalone](https://ajv.js.org/standalone.html)、[ESP-IDF OTA](https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-reference/system/ota.html)。

## 12. 三轮意见的宿主裁决与收尾

双账号初评和第三次合并复核的附件/模型/Pro档/回答终态均通过fetch。首轮runner超时主要包含账号槽位排队，原worker后来完成；原runner timeout不改成成功，完整worker日志及恢复来源另存。第三次runner exit0。共3次实际提交，无重发。实际发出为7个唯一附件打成1个bundle：材料整理时两个README同名合并为protocol/README，docs/README仅宿主本地查阅；不称两份README都外发。

| 裁决 | 处理与依据 |
|---|---|
| 采纳两路主干 | 已有模块化/SDK/仓外交付有价值，推进5单元workspace与独立发布，非重写；源码依据见§2 |
| 部分采纳物理拆包 | core/storage内部分层不先独立发包；Owner是独立制品而非第6个SDK |
| 条件采纳Android拆分 | 已核companion/display不同applicationId且Firebase只在companion；独立module须有发布/生命周期收益 |
| 升级裁决 | Node24、TS7是目标；TS旧API先解耦，pnpm12不强制，SQLite驱动不立即替换 |
| 保留可靠性 | 队列、设备私有正文、unknown、microusd/partial、attention迁移均不得退化 |
| 未证实风险 | 直接SQL与pump顺序只列AF00调查入口，不称复现漏洞 |
| 性能假设 | 不采用顾问给出的100ms/250KiB为既定SLA；AF00冻结真实基线及改进目标 |
| C01–C02 | 路径统一protocol，Node专用出口与browser分图；补connector-api、transport、bootstrap矩阵 |
| C03–C04 | ActorContext不缓存永久授权；Owner内部client、旧SW和原生bridge逐行为验 |
| C05–C06 | 恢复核命令/撤权/同步三类账本；同步模型与体验profile分离 |
| C07–C08 | 媒体分配AF03/05/07；维护责任与发布成熟度分开，补旧Mac/Intel/Aindle/U状态 |
| C09–C10 | 工具链升级不串行阻塞workspace；补弃用/消费版本/架构与发行DoD及联合发布约定 |
| “链接破损”提示 | 宿主未复现原稿Markdown语法破损；仍统一来源为可点击链接并做本地链接检查，不将此提示当产品缺陷 |

上述C01–C10为第三轮方案澄清，已吸收并做宿主静态核对；达到3次上限，收尾修改未再次Pro复核。研究完成不代表施工/真实产品/发布门禁通过。

源码定位（以本轮快照为准）：[Gateway](../../src/gateway.ts)、[组合](../../src/gateway/composition.ts)、[控制端口](../../src/agent-input/port.ts)、[生产Codex组合](../../src/agent-input.ts)、[SDK](../../src/client/client.ts)、[Web](../../web/app.js)、[打包](../../scripts/build-delivery.ts)、[边界检查](../../scripts/check-architecture-boundaries.ts)、[Android产品](../../surfaces/mobile/android/app/build.gradle.kts)。历史依据：[09-22终稿](../review/2026-09-22-architecture-consolidated-final.md)、[09-27整合](../review/2026-09-27-main-reconciliation.md)、[开发指南](../architecture-development.md)、[发行指南](../architecture-delivery.md)。


## 13. 单个subagent交叉审查后的最终裁决

按用户要求仅调用1个subagent审查本方案及当前源码，并补核完整实施Prompt；未新增Pro调用。详见[交叉审查记录](../review/2026-09-29-modular-foundation-cross-review.md)。F1第二控制源降级出口、F2工程/验收/发行混合终点、F3connector-api合法依赖、F4试验与性能冻结规则均采纳修正；共享消费者适用性、已有exports兼容及全程实施授权也已补齐。独立审查覆盖方案与交接文字，产品实现尚未开始，不能报产品独立GREEN。

唯一新会话入口：[AF00–AF08完整实施Prompt](2026-09-29-modular-open-source-foundation-IMPL-PROMPT.md)。该Prompt在用户作为新消息提交时生效；不因存放在仓库中自动启动施工。
