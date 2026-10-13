# 10 · Tab5 到货前软件收口与现有设备预演

> owner 2026-08-31 当前授权：完整阅读项目，查清阶段与缺口，将不依赖 Tab5 的工作推进完成，并给出现有设备测试步骤。
> 本轮 supersede docs/09 的执行流程与旧状态说明，保留其功能、安全和物理证据验收条件；不改写历史 RED/ACCEPT。
> docs/09 缺少当前 V2 contract，且旧返工条款允许第二次红灯后换施工会话，与当前预算冲突；旧 prompt 不再作为可派发入口。
> task=`no-tab5-readiness`，stage=`software-and-device-rehearsal`，cycle=`owner-2026-08-31`。
> 本轮初始 repair_rounds_used=0、rereview_rounds_used=0、review_ordinal=1；用户本次明确继续交付授权开启新 cycle，旧轮次不清零或抹去。
> 唯一 ledger 与运行状态在 `docs/private/2026-08-31-readiness/`，该目录 gitignored；全程不 commit、不 push。

## 1. RECONCILE 与目标

当前分支 `feat/tab5-firmware`，本会话 `git log` 读到 HEAD `7ab4349e538870bae1c116e9d782e125fff55b2d`。
初始完整 dirty candidate 的 git-diff-v1 fingerprint 为 `dc10a4ae55f7f5261ee24053a9cf07840424b1ccd631040c3549b4263090cd5b`。
既有 P0/P1/P2 加固及其测试必须保留；最新历史 readback 接受代码但未取得功能测试绿灯，不能把历史结论代替本轮验证。
本轮不重做已有实现，主要补浏览器兼容与真实跨页面验收、修订失真的当前阶段说明，并准备可操作的设备预演。

## 2. 范围与边界

- 延续 docs/07、docs/09 的薄网关、三份契约、Activity、Web/Mac/ntfy、路由、固件和运维边界。
- Surface reply 只入 `test-inbox`，`side_effect_allowed=false`；不接真实 agent、shell、文件或网络工具。
- 不修改真实 `.env`、原 DB/JSONL、既有 Tailscale Serve/Funnel、launchd、其他项目或活动 hook；不停止已有进程，不发送真实 ntfy 推送。
- 不接云服务器、Apple TV/Watch、音箱、其他 ESP32 或 AI 服务的新 adapter；这些仍需另立范围与设备信息。
- Tab5 不在场，固件只构建与核验 manifest；不刷写，Stage 2 通用构建不等于设备专用镜像。
- supervisor 只编排、记录、执行合同门禁与隔离实例；产品/测试/功能文档改动由独立 Grok 实施。
- 实施允许改浏览器测试、其配置/诊断、package scripts，以及 README、docs/02、05、06、08、09、device evidence template；如发现其他代码的可复现验收问题，仅在这些既有功能范围内修复，禁止顺手重构。
- 不读取历史实施 transcript 或依赖其自述作为证据。reviewer 只读实际候选与合同，不继承实施上下文。

## 3. 单阶段验收合同

### A1 · 浏览器兼容与跨 Surface 可见行为

- 同一产品页面的真实 smoke 可选择 Chromium、Firefox、WebKit；保留 `pnpm test:browser` 的 Chromium 默认行为，新增 `pnpm test:browser:all` 跑三引擎。
- 三引擎分别实际启动，不可跳过未安装或启动失败的引擎，不可把 WebKit 结果写成 Safari/iPad 真机通过。
- 每引擎覆盖首次配对、未批准不收 Activity、收显、reply、read、刷新身份复用、网关重启后权威 sync、Crypto fallback、撤销后重新配对。
- 补两个独立浏览器 context 的同一 Activity 收显/已读收敛，在线收敛必须测量并断言 ≤2000ms；一处离线后另一处已读，恢复后旧卡片必须消失。
- 浏览器日志/异常沿用现有脱敏机制；不得输出 source/owner/device token 或真实私有地址，不写敏感截图/trace。
- 缺浏览器的错误须指向正确 engine 和安装位置。安装与运行保持一致的 `PLAYWRIGHT_BROWSERS_PATH`。
- focused gate：`pnpm typecheck`、`pnpm exec vitest run tests/browser-diagnostics.test.ts tests/web-device-id.test.ts`；浏览器功能门禁在可运行浏览器的主机执行。

### A2 · 状态、缺口与设备测试手册

- 最小修改 README 与 docs/05 的当前状态，不再把编译或历史门禁等同于所有设备端到端交付。
- 修正 docs/02、06 中与当前契约、阶段和显式 deferred 决策冲突的陈旧用词；不改历史裁定，不扩大功能范围。
- docs/08 增加按现有设备的矩阵：MacBook Pro、Mac mini、Windows、iPad Pro、MatePad/Harmony/Android、Tab5；Watch/TV/音箱等明确未接入，不宣称自动互通。
- 提供可复制的隔离 `.env.rehearsal` 命令，所有相关 CLI/服务/备份均绑定同一 profile，避免另一个终端意外操作默认实例。默认不启用 ntfy。
- 明确 `home` 只到 Web/Mac，`away` 只到 ntfy（未配置时不凭空有推送），`dnd` 不外推；context 影响新 Activity，切回 home 不保证重投历史 away/dnd 消息。
- 至少有双 Web 配对、投递、≤2s 已读、reply→inbox、离线恢复、刷新、撤销后重配、网关重启持久化、backup verify 的逐项步骤与期望。
- 手机/Pad/Windows 只需浏览器，不要求安装 Node；前台 Web 不承诺后台 push。WebKit 是兼容预演，真机仍由 owner 补证据。
- HTTPS 使用独立 root listener；产品 `/ws` 和静态资源基于根路径，不建议挂任意子路径。现有 Serve/Funnel 不作修改，必须核对所选入口 tailnet-only 后才分享；同一可信 LAN 的临时 HTTP 方案说明限制，不开放公网。
- 修订 evidence 模板：示例不得默认冒充本轮已运行证据；覆盖上述设备，物理项保持 warning/skipped。
- focused gate：`pnpm exec vitest run tests/device-evidence.test.ts`，对模板执行 `pnpm evidence:devices -- --input docs/device-evidence-template.json --output docs/private/2026-08-31-readiness/template-check`。

### A3 · 当前候选的机器验证与准备（supervisor 在语义 GREEN 后执行）

- 完整软件门禁一次：`CI=true pnpm gate`；另跑 `CI=true pnpm test:browser:all`。
- 既有 ESP-IDF v5.5.5 工具链依次执行 `idf.py -B build-stage1-verified build`、`idf.py -B build-stage2-verified build`（cwd firmware/tab5）、`idf.py -B build build`（cwd firmware/tab5/coprocessor）；只使用无设备凭据的通用配置。
- 三套 manifest 用 `pnpm firmware:manifest --stage <stage> --build-dir <directory>` 生成，独立比较所有 binary/lock 的大小、SHA-256、stage/target、toolchain；不输出 sdkconfig secret。
- 创建新的 `.env.rehearsal`，loopback 空闲端口、独立 data/log/backup，不覆盖已有文件；`preflight` 通过后只启动本轮自己拥有的实例，health=200。
- 浏览器实际打开此实例，owner API 批准本轮测试浏览器、可见消息；只发明确标为测试的内容，不启用 ntfy、不修改其他服务。
- 实例健康、backup verify、私有数据权限，以及原 `.env`/DB/JSONL/Serve 配置未变必须有实际证据。其他设备不可操作时保持未验证。
- 功能失败不得称 GREEN；基础设施问题按 `BLOCKED_REQUIRED_GATE` 记录；范围内且预算未用尽可返工一次。

## 4. 监督流程与独立 readback

实施只跑 focused gates；语义 review GREEN 后 supervisor 跑 A3 完整门禁。初始独立 reviewer 只有一名，Codex `gpt-5.6-sol/max`，零上下文且代码只读。只读沙箱无法运行动态测试时，应如实记录由主机执行 A3，不将 EPERM 当产品结论。
reviewer 核对 A1/A2 与 docs/07/09 的功能、安全合同，以实际文件为证；不读历史实施过程，不重复历史大范围无关评审。
报告必须有唯一 `review-manifest`。supervisor 用当前 HEAD/fingerprint/ordinal 执行 `validate_review_manifest.py`，只按 `next_action` 流转。
首轮范围内 P0/P1 或验收失败自动回到原 Grok 修一次；新候选只允许一个全新零上下文 reviewer 复审。第二次 RED 停止并报告 owner。
P2 默认进唯一 ledger；整个任务最终交付前一次 sweep，若仍有效且在范围内，由实施线一次合并修复并只跑受影响门禁，不再通用复审。

## 5. 交付与真实设备余项

本次软件推进、机器门禁、手册可交付；不伪造 Tab5、iPad、Windows、Harmony 或 Mac mini 现场证据。
私有交付报告保存：阶段矩阵、每项证据、门禁原始摘录、实际启动入口/停止方式、设备验收顺序、待 owner 的入口/部署决策。
launchd 安装/kill/重启、Tailscale 配置变更、真实 ntfy 发布及硬件刷写属于单独执行窗口，本轮不自动实施。

```workflow-v2
{"policy_version":2,"policy_revision":"2.1","reviewers_per_candidate":1,"max_repair_rounds":1,"max_rereview_rounds":1,"max_semantic_children_per_parent":1,"second_red_action":"stop_for_owner","full_gate_policy":"once_on_final_candidate_then_only_after_relevant_change","recursive_review_allowed":false,"p2_default_action":"record_and_defer_to_final_sweep","p2_immediate_fix_requires_owner":true,"max_final_p2_sweeps":1,"task_mode":"supervised_delivery","first_red_action":"auto_repair_once","rereview_context":"fresh_zero_context","full_gate_timing":"after_semantic_review_green","post_green_continue":"preaccepted_next_stage_only","reviewer_write_scope":"review_artifacts_only","review_manifest_validator_required":true}
```
