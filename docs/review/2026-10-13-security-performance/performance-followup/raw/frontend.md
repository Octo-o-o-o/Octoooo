# Web / Owner / 官网性能补查（只读原稿）

2026-10-13，当前 checkout 加 dirty 文件；沿用首轮 review 范围。已读 workspace AGENTS、README、CONTRIBUTING、review skill/prompt/V4运行约定。未运行真实账户/模型/网关、未读私有数据、未更改官网和生成业务制品。这里只增加审计证据。没有重复 W01–W03、A01–A02；下述候选尚待独立复核，不称全面验收。

## PF-F1 / P2：初始 JS 携带大块重复合同验证器，路由拆包不足

路径：`packages/client/src/client.ts:2` 导入 browser 入口；`apps/web/src/device/resources.tsx:3` 又导入 browser/r6；`apps/web/src/owner/client.ts:1` → `responses.ts:1` → browser/owner。`scripts/build-architecture-package.ts:110–141` 分别产生并 bundle 三套 standalone 验证器；index 与 r6 的生成 schema 范围有重叠。通用运行时通过 `validators[id]` 动态索引，整块 CJS namespace 被保留。`apps/web/src/owner/main.tsx:1–35` 静态导入各管理页面，条件渲染不会让入口免于下载/解析这些代码。

安全测量：用 Vite build API，write:false、sourcemap:false，过滤唯一写 `dist/*inputs.json` 的 runtime-notice-inputs 插件。所有输出仅在内存，未覆盖旧 dist。证据见 ../evidence/frontend-build.json。本仓合同和 SDK 明确 alias 后：Device 入口 **1,780,885 B**，Owner 入口 **4,634,370 B** 加初始共享 **249,576 B**，即 **4,883,946 B** 初始 JS（不含 CSS）。Node gzip 对应 Device236,214 B，Owner合计560,336 B；Brotli分别133,674 B、322,884 B。模块图的 pre-minify renderedLength 显示 index验证器1,452,608、r6验证器1,103,193、owner验证器4,726,677，显著高于单个业务页面；不能将这些 pre-minify 数字当最终传输字节。

关键反证/边界：PDF已通过 `personal-artifacts.tsx` 动态 import，独立431,204 B chunk及约1.26 MB worker，不应归为首屏PDF负担。没有测真实主线程长任务/LCP，不宣称多少秒卡顿。压缩比很高，不代表解析执行成本也按比例下降。旧dist不是最新Owner源码制品。构建使用现有本仓generated合同，未重生成，故是“当前源码+本仓现有合同”的诊断而非完整release门禁。

环境偏差：root 与 apps/web/node_modules 下 @anyvia/contracts、@anyvia/client junction 均指向 **C:/WorkSpace/Anyvia-theme-20261011-1630**。未经alias的默认内存构建device1,958,267、owner6,271,316 B混入另一checkout，只作环境证据，不当当前仓产品大小。修正测量按package exports default逐项alias本仓protocol/generated，最长key优先，SDK alias本仓src；第三方仍经现有node_modules（观察到react/pdfjs在本仓.pnpm），没有审计所有第三方junction。实际Node为24.21.0而profile横幅22.23.2，未冒充规定22.23.2验收。

建议：先在单一候选正确安装workspace依赖后固定基线；把共享validator编成可共享的ESM模块，按合同组拆入口，避免index与r6独立内嵌同一族；Owner按页面lazy加载，同时拆分响应验证registry，否则仅页面lazy不能消除全量owner validator。保留全部运行时契约校验，不能以禁用验证换体积。验收初始与交互chunk预算、同schema是否重复、错误响应仍拒绝、所有路由冷加载/离线行为。

## PF-F2 / P2：内嵌网关静态服务未压缩/条件缓存，且每次同步读大 JS

`apps/gateway/src/gateway/static.ts:15` 对允许静态文件执行readFileSync；`protocol-adapter.ts:345–353` GET仅设置Content-Type/CSP、固定200并end整Buffer。这条分支无ETag/Last-Modified/If-None-Match处理、无Content-Encoding、无版本化静态资源Cache-Control。API no-store位于其他分支，不能当静态资源已有缓存策略的证明。现有Vite输出文件名含hash，本可长期immutable缓存。

影响：直连内嵌网关时JS响应为未压缩完整字节；重复访问到服务器仍同步读文件，阻塞同一Node事件循环的时间随文件/并发而变。F1本仓诊断Owner入口+shared共4.88MB，gzip潜力约0.56MB，字节下降约88.5%。这里只测压缩字节，没有实际HTTP延迟或磁盘时延结论。

反证：反向代理/CDN可外部压缩缓存；loopback桌面网络快，所以不一律判远程慢网严重。Device SW `apps/web/vite.config.ts:22–27` 网络优先，离线才取cache；不能当正常在线访问的immutable cache策略。浏览器启发式缓存不受应用明确保证；不要绝对说每次必传全量。敏感API/Owner动态HTML不应长期公共缓存；源码静态白名单拒绝map，map不算浏览器首屏下载。

建议：给hash JS/CSS添加immutable缓存、ETag/304，构建期生成gzip/br并正确协商Vary；HTML和SW明确revalidate；避免请求热路径同步磁盘I/O（限量缓存或异步文件流）。验收直接网关和代理两条路径、首访/复访实际传输字节、并发请求下事件循环延迟。与root的发布包map体积发现分开：此处是真实浏览器静态HTTP路径。

## PF-F3 / P2候选：全局8秒刷新抢占自身慢请求

`apps/web/src/owner/personal-workspace.tsx:20–24` 每次refresh先abort上一请求，超时15秒；`:26–36` 正常解锁时串行vault→spaces→vault；`:49` 每8秒无in-flight检查调用refresh。外层由`main.tsx:76`附近的PersonalWorkspaceProvider包住所有解锁页面。

可推导触发：vault较快但后续spaces/再查vault使单次周期持续超过8秒，下一tick会abort本可在15秒内成功的旧周期，然后重复。稳定10秒响应周期可一直无法完成空间列表，反复启动已取消的工作；这是自身轮询抢占，不重复W01“没有HTTP期限”。快速稳定前台空闲仍是每8秒3次请求，**1350请求/小时/标签**（忽略初始额外请求）；不是CPU基准，也未宣称服务端每次都做重I/O。

反证：页面hidden时明确clear/abort并跳过poll，不属于后台标签仍全速轮询。生命周期变更、手动刷新和权限收紧确实需要失效旧请求，不能为减少请求删除前后vault绑定。快于8秒时无此饥饿。尚未在真实React浏览器或虚拟时钟夹具重演，保留为源码确定控制流候选。

建议：周期刷新在in-flight时合并/跳过，完成后再安排下一次；保留15秒总截止、身份/权限失效立即abort和返回代次检查。共享只读观察可减少多个页面重复vault查询，但mutation expected仍须新鲜且保留服务端检查。验收合成10秒周期能完成、20秒挂起按期限退出、隐藏立即取消、权限改变不能复用旧响应；统计前台空闲请求数。

## 官网与其他排除/后续测量

- 当前dirty官网已用SVG/WebP小图；index+三份CSS中src/url静态引用去重为136,018 B（包含被CSS后续覆盖的引用，所以不是network waterfall）。目录中的06-privacy.png约1.08MB、05-reach.png约0.74MB等不能直接认作首屏请求；当前入口并未引用它们。memory图20,290 B且loading=lazy/decoding=async。未据目录总大小制造“大图拖慢官网”发现。
- index25,121 B、styles38,856 B、refinements9,994 B、site6,744 B；guide168,266 B。可以建立gzip和首屏预算、合并最终样式，收益尚未浏览器实测，不升级P2。appearance仅491 B，head同步执行有防主题闪烁价值，不能机械要求defer。
- 官网JS未检到setInterval/fetch；没有后台轮询证据。_headers仅nosniff/referrer不证明部署端缺gzip/CDN缓存，线上响应头没有访问，因此明确未验。
- Device active=false只隐藏渲染、保留session以支持Owner通知/历史动作；其60秒source/desk/usage刷新未看active、只看document.hidden（device.tsx:53–60）。有轻量多余请求可能，但保活具功能理由，未上升问题。Owner大多数子页只有当前路由mount，不存在“所有静态import页面同时轮询”。
- 建议补实际浏览器冷/暖访问trace、CPU throttling、网络Waterfall、隐藏标签请求计数。此轮源码+内存构建覆盖不足以给真实LCP/INP、电池、长期内存或线上CDN评级。
