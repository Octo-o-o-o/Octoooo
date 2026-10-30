# 用户体验速度复查与实施（2026-10-23）

结论：本轮针对 Anyvia Web Owner 的实际等待、重复请求、首访加载和离线准备实施了可量测的改进。两位独立只读 subagent 交叉复查方案和候选，最终未报告本轮范围内阻塞项。没有提交、推送、安装或切换日用服务；浏览器与网关测试均使用隔离合成资料。

## 范围与优先级

基线源码为 `a65fa427a30db2ee1cbe73aeccf8351178062de1`，主线原有未提交文档保留。运行时为本机既有 Homebrew Node 22.23.2（能加载当前 SQLite ABI），不是 `.node-version` 的 22.23.4 产品运行时验收。两个候选使用相同生成依赖构建；未安装依赖。

| 已确认问题 | 本轮方案及实现 | 用户价值及边界 |
| --- | --- | --- |
| Owner 入口静态引入低频页面 | 18 个页面/面板改为模块级 `lazy`；内容区按路由重挂，导航与锁定入口常驻 | 首屏少下载、解析页面代码；再次打开复用模块；加载失败可继续导航或明确选择重载，不自动丢草稿 |
| 离线草稿缓存了整套 Owner | 从离线 entry 递归 imports、dynamicImports、CSS/assets，构建缺依赖即失败 | 仅预缓存离线编辑所需 7 项；授权 API、Owner HTML、业务明文不进入缓存 |
| 每次搜索串行 vault→spaces→search | 新查询保留 fresh vault 校验，省去 spaces；相同权限/空间可保留先前结果并标明正在搜索 | 网络等待少一轮；旧结果期间禁用编辑/确认/删除/分页，失败、锁定、空间/权限改变仍清屏 |
| 小索引完成后前端仍固定等 850ms | 首次复查 100ms，然后 200/400/800/1600ms，封顶 2500ms、最多 30 次 | 小数据更快呈现；大索引仍串行退避，隐藏/取消/代次检查保留 |
| 个人资料轮询在慢响应下会叠加 | 单飞；主动操作、隐藏、卸载取消旧轮询，finally 只释放本请求 | 慢网不积累重复状态请求，旧响应不覆盖新操作 |
| 记录页带 signal 却没有期限，可能一直 busy | 整次读取 15 秒预算，超时中止、释放按钮，允许明确重试 | 不再无限等待；迟到响应被拒收 |
| OwnerClient 退出/重绑仅丢结果，JSON 仍继续传输 | 普通 JSON 与 binary 一样登记控制器；bind 主动取消，仍核对身份代次 | 减少无用传输和占用，不影响调用方 signal；长任务没有被擅自加 15 秒期限 |
| 公开哈希程序资源重复下载 | 最初候选增加 immutable header；最终与并发网关工作提供的 manifest 校验缓存集成 | 第二次访问验证实际浏览器缓存命中；HTML/API/404/未哈希资源仍 no-store |

懒加载复查额外关闭了两个回归风险：备份 OAuth 回调的捕获和 URL 清理由轻量 `backup-callback.ts` 在入口立即执行，页面延后加载后单次取走；跨页面共用的 personal/onboarding 样式保留在入口，不依赖先访问其他页面。

## 对照证据

以下为本轮 UX 候选（并发协议依赖再生成前）的同依赖对照：本机 Chromium、25 条合成资料、每候选 3 次的中位数。首次显示从点击“我的资料”计到 20 条结果进入 DOM，包含首次路由加载及索引创建。查询等待测试对每个 API 请求固定增加 120ms，仅模拟网络等待，不替换服务端响应；不代表外网 P95 或真机 SLO。

| 指标 | 基线 | 本轮候选 | 解释 |
| --- | ---: | ---: | --- |
| 首次显示 20 条资料 | 931.9ms | 481.6ms | 约少 48%；主要关闭人为轮询等待 |
| 已就绪索引搜索（每请求增加 120ms） | 408.6ms | 293.2ms | 约少 28%；GET 从 3 次降到 2 次 |
| Owner 初始 JS+CSS 原始字节 | 6,599,385 | 6,129,246 | 约少 7.1%；整套合同校验器仍占大头 |
| 同批初始资产离线 gzip 大小 | 677,432 | 553,821 | 约少 18.2%；这是压缩计算值，不是本轮网络耗时 |
| 离线草稿预缓存原始字节 | 7,043,214 | 258,324 | 约少 96.3%，保留真正依赖 |
| 第二次进入 Owner 的初始 JS/CSS `transferSize` | 原逻辑 no-store | 每项均为 0 | 相同构建、同浏览器缓存命中；不承诺跨版本零下载 |

证据：[逐次时序与请求路径](2026-10-23-ux-performance-evidence/browser-probe.json)、[资产对照](2026-10-23-ux-performance-evidence/asset-comparison-final.json)、[实际缓存记录](2026-10-23-ux-performance-evidence/browser-cache.json)。初始资产统计含 HTML 声明的 modulepreload 和 CSS，不把延后下载伪装为全产品体积消失。

## 两位 subagent 的交叉复查

- `ux_review`：独立复查搜索、授权边界、取消、轮询与超时，检查加载方案；补出了记录页自带 signal 导致无限等待的问题，并要求 changed/locked 分支回退、旧轮询取消和搜索期间禁用写操作。独立合成验证 JSON bind 后传输中止、调用方 signal 不受影响、未触发错误身份失效。复评了 100ms 起步退避。
- `loading_review`：独立复查依赖、懒加载、离线白名单及公开缓存，同时检查搜索/取消方案。明确指出合同校验器才是首屏大头；核对真实离线依赖闭包。OAuth 修复后沿 18 个 lazy 入口检查 61 个本地模块的顶层执行逻辑，未发现另一处必须入口执行的 URL/存储/监听副作用。最终集成逐个验证 35 项公开资源 manifest、原始哈希、gzip/br 解压一致性。
- 评审未参与实施，意见按源码和测试裁决。备份 OAuth 时机风险由主线程最后复查发现，修复后再请 reviewer 复评；不是把首轮未发现问题当作完整验收。两位结论仅覆盖列明范围，不是所有原生端/部署验收。

## 验证与初始失败

已确认的前端候选：Owner 生产构建、Web 类型检查、改动文件 ESLint、diff 空白检查通过；3 个 Node 文件 10 项、5 个 Chromium 文件 15 项通过。覆盖慢 JSON 取消、node/fastify 缓存边界、真实 `/owner` lazy chunk/CSS、模块复用、加载失败导航恢复、OAuth 返回、搜索分页/撤权、慢轮询不叠加、15 秒记录超时重试、浏览器完全关闭且服务停机后的加密草稿恢复、备份页面。日志为 [browser-verified.log](2026-10-23-ux-performance-evidence/browser-verified.log)、[node-verified.log](2026-10-23-ux-performance-evidence/node-verified.log)。

保留的失败与后续处理：

1. 初次 Web 类型检查：生成合同缺 `localCompletedAt/finish_local`，与现有源码不同步；重新生成 packages 后通过，未放宽类型。
2. 初次及同条件重跑的搜索测试在原有 1 秒断言失败，页面仍在 building 0/25；改进轮询退避后原断言及全文流程通过，未增加其等待阈值。旧源码对照可通过首次显示，但缺少新“保留上次结果”行为，因此在新增断言处预期失败；该失败没有计入候选通过。
3. 新 lazy 测试首次未展开折叠菜单便点备份，属于测试操作错误；改成真实展开菜单后验证加载。未使用 force-click 跳过可见性。
4. 一次 lint 正则冗余转义、探针相对导入路径和 Playwright 环境路径错误已修正；没有因此安装浏览器。
5. 最终集成期间，并发网关工作替换静态资源实现、更新协议并重新生成依赖；保留了类型不一致及依赖暂缺导致的 suite 导入失败。后续整合检查另记，不将早先通过冒充变化后的整仓验收。

并发依赖生成恢复、资源 manifest 重建后，当前集成状态复核：全仓 `pnpm typecheck` 通过；相同 5 个 Chromium 文件 15 项、3 个 Node 文件 10 项再次通过。见 [全仓类型检查](2026-10-23-ux-performance-evidence/integrated-typecheck-recheck.log)、[集成浏览器回归](2026-10-23-ux-performance-evidence/integrated-browser-recheck.log)、[集成 Node 回归](2026-10-23-ux-performance-evidence/integrated-node-recheck.log)、[集成缓存命中](2026-10-23-ux-performance-evidence/browser-cache-integrated.json)。这些结果不替代另一组网关全部改动的专项验收。

本轮 Web 源码与测试哈希见 [source-sha256.json](2026-10-23-ux-performance-evidence/source-sha256.json)，最终集成 Owner 构建逐文件哈希见 [owner-build-sha256.json](2026-10-23-ux-performance-evidence/owner-build-sha256.json)。

## 并发工作与未做事项

同一工作区另有网关性能实施，见其独立 `2026-10-23-gateway-performance` 记录。本轮没有回退它的扫描、索引、JSONL、同步或协议更改。静态压缩、ETag、服务端资源缓存及 manifest 构建由该工作提供；本轮仅与其缓存语义集成、补 readonly tuple 排序的一行类型兼容，并保留浏览器/HTTP 验证。不可把整份工作区 diff 都算成本轮改动。

后续真正有价值的部分是按合同类型拆分生成校验器，而不是跳过合同校验。首屏仍约 6.1MB，需另设生成/导出兼容方案并对全部公共接口回归。授权信息和业务结果暂不做 TTL 持久缓存，已存在的权限双重核验不删除；本人决定/派发/验收不做“假成功”的乐观完成。历史列表已有分页与取消，未发现值得本轮额外重写的收益。

未运行全仓 gate/full、Firefox/WebKit、新平台安装、手机/实体设备、真实云账户或部署验收。网关静态白名单对部分 PDF/文档 worker 后缀的旧限制不在本轮解决范围。没有性能指标可以替代这些未验收事项。
