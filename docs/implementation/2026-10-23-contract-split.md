# Owner 首屏契约拆包：量测、交叉评审与实施

日期：2026-10-23。结论：六组拆包具有明确首屏收益，已完成本地实施和专项验证。没有 commit、push、安装、部署或发布；工作区并行进行的网关/SDK 修改保留，不归入本报告。

## 收益与代价

对同一工作区中拆包前的 Owner 制品做固定快照，与最终制品分别运行三次本机 Chromium，取中位数。真实 Gateway 提供静态压缩文件，使用临时数据库和合成数据。弱网条件为 CDP 延迟 80ms、上下行 200,000 bytes/s、CPU 4 倍降速；该合成条件不是用户现场 SLA。

| 指标 | 拆包前 | 六组拆包后 | 变化 |
| --- | ---: | ---: | --- |
| 初始静态资源压缩正文 | 347,764 B | 209,875 B | −39.6% |
| 初始静态资源解压体积 | 6,134,378 B | 2,508,704 B | −59.1% |
| 弱网：导航至登录表单可用 | 2,213.72 ms | 1,434.53 ms | −35.2% |
| 弱网：点击解锁至记录页可用 | 827.38 ms | 839.37 ms | +11.99 ms |
| 弱网：首次备份页可用 | 858.30 ms | 857.96 ms | 基本持平 |
| 普通本机：登录表单可用 | 101.67 ms | 63.89 ms | −37.2% |
| 访问备份后累计压缩正文 | 351,140 B | 227,109 B | −35.3% |

资源数据来自 `PerformanceResourceTiming.encodedBodySize`，本次为 Brotli 正文，包含入口、静态依赖、CSS 与图标，不包含 HTML/API/响应头，不能解读成所有网络字节。两边返回登录页时静态资源 `transferSize` 均为 0，缓存仍有效。

另做弱网连续流程：登录 → 记录 → 备份 → 资料 → 事项 → 本人回应，各三次。资料页 848 → 841ms，事项页 838 → 920ms（首次增加约 82ms），本人回应页 823 → 815ms，事项首次保存 335 → 320ms。走完该流程累计静态压缩正文由 423,573 降至 371,125 B（−12.4%）。事项页的一次加载代价没有抵消约 0.8 秒首屏收益。

拆分会损失部分跨组压缩效率：所有 Owner JavaScript 文件的 Brotli 合计由 596,828 增至 640,113 B（+7.3%，+43,285 B）；gzip 合计由 833,042 增至 861,369 B（+3.4%）。这是逐文件全量相加，不是每次访问都会下载的数量。完整浏览所有功能时不能承诺总流量更少。

原始量测与汇总：[browser-final.json](./2026-10-23-contract-split-evidence/browser-final.json)、[session-final.json](./2026-10-23-contract-split-evidence/session-final.json)、[summary.json](./2026-10-23-contract-split-evidence/summary.json)。最终制品文件名、解压大小和 Brotli 大小与实际量测记录一致。

## 方案选择与两位 reviewer

先尝试“首屏 / 其余全部”两组。首屏明显改善，但弱网首次备份约 861 → 1,869ms，新增约 1 秒阻塞，故未采用。两个未参与实施的 subagent 分别审查构建/契约兼容性与交互/失败恢复，并交叉检查测量口径；共同要求继续按领域量测，避免把等待转移到首个常用页面。

最终 119 个公开契约分为六组：startup 5、device 23、documents 3、data 26、responsibility 32、connections 30。初始五项为 devices、pairings、personal-vault、personal-spaces、personal-workspace-history；按实际请求加载其余组。量测早期使用 122 个 schema 根，其中三个为内部共享 schema，不能当作 122 个公开契约。

实际代码完成后两位 reviewer 均只读复评，无阻塞发现：

- loading_review：核对分组完整性、同一 Ajv 实例、同步接口兼容、策略逐行差分、导出与类型、manifest/许可证、首屏静态依赖闭包；随后确认工作目录修正正确。
- ux_review：核对 generation 与取消等待、加载失败不发送请求也不误登出、共享 import 不被单个请求取消、原语义检查及浏览器故障测试。指出 119 个正例不是所有 union 分支的穷举，此限制保留。

上述为源码和证据复核，不计为额外运行测试。

## 实现与校验边界

- 生成器复用原 Ajv 实例及 `strict: true`、`allErrors: true`、`inlineRefs: false` 和 schema 图，增加 `@anyvia/contracts/browser/owner-lazy` 异步入口。旧同步导出保留；七个旧浏览器/Node 入口及校验器与拆包前快照逐字节一致。
- 原 `responses.ts` 的路由映射、请求绑定、字段间语义判断提取到 `response-policy.ts`，仅将 schema 校验函数作为参数注入；原同步 wrapper 保留。消费契约维持原加载方式。
- 每个请求先加载相应校验器再发送网络请求，包括写操作。加载失败明确提示尚未发送、可刷新重试，不将资源失败视为服务端非法响应，不清空身份。
- 等待期间支持用户取消、默认 15 秒超时和重新绑定 token；加载完成后再检查 generation 与 signal。取消一个请求不会取消其他请求共享的模块加载。Headers、options 与 Uint8Array 在等待前快照；响应仍经过原 schema 及路径/请求语义检查。
- 新产物纳入已有 manifest 和第三方许可证收集；打包后移除生成器拥有的临时 CJS/entry 文件，保留自包含 ESM chunks。最终 manifest 中 297 个文件的 SHA-256 全部匹配。

## 验证与失败记录

| 检查 | 结果与范围 |
| --- | --- |
| Node 专项 | 4 文件、137 项通过：119 契约正例与嵌套/缺失/额外/格式等变异一致性、分组覆盖、请求等待/取消/超时/身份及原响应语义 |
| Chromium 专项 | 22 个不同用例通过，分批运行；包括导航、文档预览、搜索、锁定轮询、事项、本人回应，以及真实 chunk 失败/挂起时不发送旧写请求 |
| 仓库外 npm pack 消费 | 119 契约正例与非法输入的新旧接口对照通过，原生 ESM 动态导入及 TypeScript 类型消费通过；未安装依赖 |
| 构建 | `pnpm build` 修复后通过；最终清理临时生成物后 `pnpm build:architecture-package` 与仓库外消费再次通过 |
| 静态检查 | 根 `pnpm typecheck`、相关源码/测试 ESLint、`check:web-client`、`check:boundaries`、`git diff --check` 通过 |
| 兼容与制品 | 7 个旧同步产物字节一致；最终 manifest 297 项一致；实际首屏资源与测量一致 |

首次失败没有被后续通过覆盖：

1. 首次全量构建暴露新增 helper 未设置根工作目录，导致从 `protocol/` 启动时许可证收集错误解析 metafile 的 node_modules 路径。补齐 `absWorkingDir: root` 后全量构建通过；保留 `build-full.log` 与 `build-full-retry.log`。
2. 后续 typecheck 曾与失败中的生成过程重叠，声明文件尚未生成而失败；生成完成后顺序执行通过。保留 `typecheck-final.log` 与 `typecheck-retry.log`。
3. 新请求单测最初六项因合成 context 回执层级错误失败，修正 fixture 为真实契约形状后通过，未放宽校验。保留 `node-initial.log` 与 `node-final.log`。
4. 新浏览器挂起用例最初未初始化资料库，被正常引导至 onboarding，导航断言失败。修正合成环境初始化后该用例单独通过；同批其他 16 项已通过，另五项领域用例通过。日志为 `browser-tests.log`、`browser-held-retry.log`、`browser-domains-tests.log`，不是声称一次完整运行 22 项。
5. 原型与量测脚本曾遇到工作区根找不到 Vite、隐藏备份导航、并行生成器暂时移除共享导出、本人回应页 ready 条件过时；分别修正工具路径、展开菜单、隔离固定协议快照、采用当前页面状态后重测。最终汇总脚本也曾误读 manifest 字段名，改用实际 `outputs` 后通过。这些属于工具/夹具失败，不作为产品收益数据。

完整命令日志、可复用量测脚本、固定合成正例来源说明均在 [证据目录](./2026-10-23-contract-split-evidence/)。

本轮使用已有 Node **22.23.2**，仓库 `.node-version` 为 **22.23.4**；未安装 runtime，因此不代表指定版本验收。未运行完整 gate/全部 Node 测试、全部平台包消费者、Firefox/WebKit、真机、远端 CI、部署或业务验收。119 正例与变异覆盖、同一编译器/schema 及旧同步字节一致提供此次拆包的回归证据，不宣称穷尽全部合法 payload。
