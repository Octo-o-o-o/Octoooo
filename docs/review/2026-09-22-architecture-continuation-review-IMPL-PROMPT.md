# 继续原实施任务：剩余验收与整合准备

将下列全文发给原实施任务。它是下一步执行建议，本文件本身不授权尚未批准的外部动作。

---

继续 Anyvia 架构候选，当前宿主直接完成，不派发、不重做 P0–P8，不重新创建工作树。只使用：
`/Users/wangyixiao/WorkSpace/Octoooo-architecture-p0-p1`

先读：
1. 项目 AGENTS.md 与 `docs/README.md`。
2. `docs/review/2026-09-22-architecture-consolidated-final.md`（已定方向，不重写）。
3. `docs/review/2026-09-22-architecture-continuation-execution.md`（前序记录和平台未完成项）。
4. `docs/review/2026-09-22-architecture-continuation-review.md`（最新问题裁决与修复）。
5. `artifacts/architecture-continuation-review/final-candidate.json`、`products.json` 及对应日志；旧 `architecture-continuation/final-candidate.json` 已不是当前候选。

目标：一次连续完成本地可实施的剩余验证、必要修复和主线整合准备；真正依赖账号、设备、许可选择或外部写入的事项集中列明所需条件。不要用更多抽象、空接口或只写新计划代替实施；不要把阻塞项改称通过。

先核对当前 HEAD、dirty 状态和最新 manifest。若与交接后又有新修改，逐项识别保留，不恢复旧文件。前序基线 HEAD 为 `251f7134dd29623b29090979e996958b108d069f`、分支 `codex/architecture-p0-p1`；以实际查询为准。主仓 `/Users/wangyixiao/WorkSpace/Octoooo` 只读，已有并行修改不得覆盖。

必须保留本轮修复：
- SDK 在解析 JSON 前处理 401/403 并清空授权缓存，保留响应 generation 隔离。
- Web taskPanel 在项目授权撤销时清空正文/输入/待发缓存并禁用提交，过期响应不能覆盖新状态。
- TLS 设备预检按请求的 method + 精确设备路径白名单检查；Owner API 不得放行，实际请求仍须设备凭据；禁止 wildcard CORS。
- Harmony mock pipeline 的签名预检。原工程已有 signing 声明，不能再次直接运行 assembleHap 试错。先准备独立临时 unsigned 候选并查任务图；不改原签名配置、不读取输出私钥/密码、不安装签名产物。现有 guard 不是任意插件无签名的证明。
- `pnpm check:web-client` 是根 gate 的一部分；SDK 改动应重建并核对 `web/client.js`；保留 SW cache 更新。
- 前序 TTL、Snapshot/cache epoch、端口/SessionRef、Codex target normalization、attention intent 持久化、unknown 不盲重试、正文设备隔离等修复不能回退。

执行顺序：

A. 先核对环境和剩余项，不重复已有通过检查。
核实本机可用 iPhone/Android 平板模拟器、Wear OS image、Harmony emulator/image 与 unsigned build task、Linux 目标工具链、ESP32 编译环境；只使用已安装条件，缺少时记录准确版本与入口，不改全局配置或下载大镜像来猜。对已具备条件的任务，创建本任务专属实例，合成 Gateway/项目/数据库运行，结束只清理自己创建的资源。实现者上一轮已有完整记录，先复用失败证据再决定新尝试。平台工具返回 exit 0 但输出失败，不算通过。

B. 关闭具备条件的本地平台缺口。
优先 iPhone、Android 平板、display 真实交互而非首屏；若本机已具备 Wear/Harmony/Linux/firmware 目标条件再验证。测试配对、分页、read/dismiss、撤权、离线重连等实际支持能力。只读端不加续问、companion 不凭空加录音权限、projection 不伪装完整副本。原生源码变化需执行该平台相应构建/测试；仅文档修正不重跑所有平台。

C. 第二 Agent 和外仓先做具体接入准备。
只读核实真实第二 Agent 的官方接口、版本及现有账号/连接条件，明确 observer/usage/control 分别支持什么；默认无调用真实 Agent、付费推理或访问私人会话正文的授权。能本地完成的 adapter/fixtures/conformance 准备在真实接口明确后做，不能为了“第二来源”再造一个 mock control。未给出外仓修改授权时圆屏仓只读，不搬迁或覆盖在途代码。不扩跨设备正文 grant。

D. 准备整合与公开贡献条件。
逐项比对主仓在途改动与候选，输出具体冲突/兼容点、推荐提交边界及回滚步骤；可在本任务临时副本模拟整合并验，不修改主仓。不要为形式拆成大量小 PR。许可证、公开源码/第三方素材范围、真实 Agent/设备操作、远端 CI 触发和发布签名是集中所需决定，未批准前不 commit/push/merge/publish/deploy/install/flash。不要把本机 darwin/arm64 SQLite 包当 Windows/Linux 通用包。

验证要求：
- 修改影响 Gateway/Web/SDK 时执行项目隔离 runner 的 `pnpm gate`，仓外 `pnpm test:delivery`；合同包相关变化执行 `pnpm test:architecture-package`，以及 `scripts/check-architecture-boundaries.ts`。每个 required 检查是真实完成退出，不以超时/skip/pass 数抵消失败。
- 本轮已知基线：Node 1333、Chromium 47、合同包 14 步，另有仓外浏览器撤权回归。数字只用于辨认基线，不是通过阈值。
- npm 网络有历史 ECONNRESET，可使用当前 lockfile SHA-512 逐包校验的已有公开 tarball，注入任务专属全新 consumer cache 离线执行原检查；不改 lockfile 或测试，不改用户 HOME/全局缓存，并注明离线条件。
- 保护旧日志、补丁、制品，不累计重跑用例为独立覆盖。不循环尝试相同已知失败，先查原因。
- 最终以 HEAD + 全量 tracked/untracked binary patch 固定候选，在临时目录从 HEAD 重建核对文件集合、字节和 symlink；核对主仓未改。生成新发行物则写清源码指纹、ABI、测试证据，旧包不冒充当前包。
- 日志不包含真实 token/签名材料/用户会话正文。未验的真机、真实来源、推送/后台、远端 required CI、正式发行分别保留状态。

持续完成已授权部分，不每做一个阶段就问是否继续。若缺少必须本人决定的条件，先完成其余独立工作，最后一次给出最小所需决定与可以直接执行的操作范围。不要自动激活监督交付或声称自己独立验收自己。

最终更新已有 canonical review/执行记录并给出：本轮实际完成与回报、修复列表、真实测试及失败/skip/not-run、候选/完整 patch/制品链接、主仓保护结果、剩余条件及下一步操作。不要用“P3–P8 完成”覆盖真实缺口。没有额外实质问题即停止，不凑轮数或扩架构。
