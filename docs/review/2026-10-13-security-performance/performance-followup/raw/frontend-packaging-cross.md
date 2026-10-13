# Frontend / packaging fresh 交叉复核

2026-10-13；独立只读交叉 review。候选 HEAD `578de7478fb8336ff016e688c6efff92e18f1372` 加当前 dirty；读取 workspace 规则、review skill/prompt/V4上下文。只新增本文件，不执行原作者命令，不安装/重连依赖、不构建发布包、不连接真实网关/账户、不读取业务数据。

判定：F1、F2、PK-01、PK-02 的优化方向成立；F2 有一处必须修正的源码事实。F3 已由真实组件源码的合成时钟夹具独立重演，可从未重演候选改为“条件触发已验证”，仍不是现实延迟基准。整体不构成浏览器性能或完整发布验收。

## F1：成立，构建数值保持诊断级

- `scripts/build-architecture-package.ts:110–141` 的 browser/index、r6、owner 是分别 bundle 的 standalone validators，动态 `validators[id]` lookup 阻止简单按调用点剔除其余验证器。独立读取本仓 generated/schema-validators.cjs 与 r6-validators.cjs 的 exports：index 45 个schema、r6 34 个，重叠34个，r6完全包含在index集合内。`packages/client/src/client.ts:2`、Device resources 的 browser/r6 导入及 `owner/responses.ts:1` 的 browser/owner 导入形成实际入口路径。
- `apps/web/src/owner/main.tsx:1–35` 静态导入多个页面，`:80` 附近是条件挂载，不是动态 import。不能误称所有页面同时运行轮询。PDF本来已独立动态加载，不能并入首屏负担。
- 独立核实 root 与 apps/web 下四个 @anyvia/contracts、@anyvia/client junction 均指向 Anyvia-theme-20261011-1630。当前实际 `node` 是 `v24.21.0`，execPath 为用户 fnm 的 v24.21.0 installation/node.exe；profile 横幅却打印22.23.2；`.node-version:1` 指定22.23.2。原报告对环境污染与版本偏差的披露正确。
- `evidence/frontend-build.json` 是作者内存构建结果的汇总记录；本次没有重跑Vite，也没有独立证实精确chunk字节、压缩值或renderedLength。4,883,946 B 原始Owner初始JS、560,336 B gzip只能引用为原诊断值，不能称本次独立重测或正式发布制品。此记录无可执行测量脚本/完整模块清单，需发布优化时以正确workspace安装、固定Node、重生成合同的候选重建基线。
- validator拆包必须保留所有响应验证和非法响应拒绝路径；页面lazy和validator拆分是两项不同工作，单独lazy不能保证移除入口全量registry。

## F2：成立，但必须改正缓存事实

`apps/gateway/src/gateway/protocol-adapter.ts:263–265` 在 handleHttp 入口对全部响应设置 `Cache-Control: no-store`，静态GET分支 `:345–353` 未覆盖此值。因此原文“API no-store位于其他分支，静态没有缓存策略”不成立，应改为“静态资源继承全局no-store，hashed资产也未获可复用的HTTP缓存策略”。`scripts/serve-web.mjs:19` 同样显式no-store。不能把浏览器启发式缓存列作这条默认直连路径的主要反证。

`apps/gateway/src/gateway/static.ts:15` 每次同步readFileSync，GET分支无压缩、ETag/Last-Modified/304处理，固定200整Buffer结束；这些问题独立成立。没有实测HTTP延迟、磁盘等待或事件循环停顿，不可把静态机制推成实测秒数。

缓存优化边界：只允许版本hash的公开构建资产覆盖为长期immutable；HTML、SW与API分开配置，Owner凭据/个人响应继续no-store，不能全局删除`:265`。Device SW在 `vite.config.ts:18–27` 对精确静态白名单network-first并拒绝Authorization请求，不代表普通HTTP已有缓存收益。Owner离线草稿SW (`draft-offline-plugin.ts`) 是另一个限定scope/构建白名单的cache-first机制，不能据此缓存个人API或Owner主HTML。外部代理可以另行改变缓存/编码，但本次没有访问线上。

## F3：条件缺陷独立重演

直接读取并用esbuild在内存转译真实 `apps/web/src/owner/personal-workspace.tsx`；仅模拟React hooks、document、AbortController可取消请求和虚拟定时器，执行组件自身effect/refresh代码。未手工重写refresh算法，未运行真实React浏览器或网络。

模拟已解锁状态和固定fixture空间，设vault每次1秒、spaces8秒，即完整周期10秒；前台可见：

| 场景 | 虚拟28秒时请求数 | abort数 | 空间提交次数 | loading |
| --- | ---: | ---: | ---: | --- |
| 10秒完整周期、原8秒轮询 | 8 | 3 | 0 | true |
| 每请求10毫秒对照、原8秒轮询 | 12 | 0 | 4 | false |

28秒后仅停掉interval，让正在进行的一轮继续，到40秒慢场景累计9请求、3取消、1次空间提交、loading=false。证明延迟响应原本能在15秒内完成，但被8秒周期抢占；15秒watchdog随旧周期finally清除，持续慢网可一直loading而没有超时提示。

源码锚点：`:21–23` 无条件取消前一轮、`:24` 15秒期限、`:26–36` 三次串行读取及前后权限lifetime检查、`:49` 8秒固定轮询。`owner/client.ts:21–23` 使用传入signal（只有缺失时才新建15秒超时），没有更短期限否定夹具。`shared/endpoint.ts:3–7` 允许HTTPS网关；慢网络响应可触发该路径，不要求服务端存在固定10秒任务。`gateway/personal-http.ts:195–196` 的vault/spaces目前同步返回，故不能将10秒当正常本地服务实测，也不能声称abort一定中止服务端工作。

建议保留P2、明确“单轮持续超过8秒时”。快速稳态3×450=1350请求/小时前台标签是静态推算，不含初始额外请求/其他页面，不是测得CPU或电池开销。hidden路径会clear/abort，enabled=false也停止；不是后台无休轮询。

权限边界：不要为省请求删前后vault比对、generation检查或client.onInvalidated清空；不能复用UI观察缓存作为已开始mutation的expected权限凭据。优化成in-flight合并/完成后安排下次时，身份/权限失效、隐藏、退出和主动刷新仍须正确失效；保留总期限。此夹具验证轮询饥饿，不是这些安全边界的完整回归。

## PK-01：成立，严格限于发布目录占用

独立追踪：Vite sourcemap:true → build-delivery.ts:48 整个dist复制 → build-windows.ts:10 整个web复制 → Windows installer.iss:28 递归打包（仅排除pdb，没有map排除）。Mac/Linux build-installer.ts:17,35同样复制web并列入files。正常发布链包含map的源码证据成立。

独立读取 package-inventory.json 对已记录dist逐文件重算字节与SHA256，结果全部一致：

| 目录 | 文件数 | 总字节 | map字节 | hash/尺寸不符 |
| --- | ---: | ---: | ---: | ---: |
| apps/web/dist/device | 14 | 7,614,602 | 5,775,848 | 0 |
| apps/web/dist/owner | 14 | 19,503,322 | 14,715,146 | 0 |
| apps/web/legacy | 18 | 2,127,841 | 0 | 0 |

仅验证证据对应现存文件，没有证明dist新鲜度或当前完整发布包内容。合计20,490,994 map字节（约75.6%）不能视作未来安装包下载节省，不能视作浏览器首屏/常驻内存成本。静态服务白名单拒绝map；独立诊断map保留版本关联是正确方向。

## PK-02：成立，Windows裁剪候选而非直接删除许可

`native-runtime.ts:12–22` 递归全部dependencies；`build-delivery.ts:36` 对完整包目录cpSync，无运行文件过滤。better-sqlite3 `lib/database.js:48–55` 运行时加载已编译binding，不动态编译sqlite C源码。

本次独立遍历实际本仓 `.pnpm/better-sqlite3@12.11.1/node_modules/better-sqlite3`：总12,312,482 B，sqlite3.c=9,507,980 B，sqlite3.h=690,725 B，build/Release/better_sqlite3.node=1,918,976 B，和原稿吻合。未load native、未打开数据库。安装依赖树的每个包尺寸没有全量重测；runtime inventory不是签名Windows安装包manifest。

Windows固定平台/ABI与已有native条件下可做allowlist减体积；必须验证安装/升级/修复及运行解析，保留许可。Mac/Linux npm files规则不同，不能照搬Windows目录节省数字。本项仅存储/分发优化，没有CPU/启动速度实测结论。

## 主报告需采用的修正

1. F2改为“全局no-store涵盖静态”，删除“no-store只在其他分支”和默认直连启发式缓存反证；优化只特例公开hash资源。
2. F3补“真实组件合成时钟重演已通过，真实浏览器/网络未测”；准确描述旧周期被取消且watchdog清除，不声称10秒服务端任务或服务端工作一定中断。
3. F1的精确数字标原诊断记录、当前本仓generated+alias+Node24；不能称正确Node22发布结果。重复schema与静态入口缺拆包已独立源码核实。
4. PK字节标现存旧dist/本机依赖，避免与F1内存构建或正式发布包混算。旧dist hash一致不等于最新源码构建已验。
