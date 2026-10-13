# Octoooo CORE 日用修复 · 实施 readback

日期：2026-09-08。实施者 Grok CLI。repair-13（review-11 独立 GREEN 后完整 lint/typecheck/test 通过，完整三引擎 `test:browser:all` 失败 10 项）。**不是独立评审，不宣称新候选 GREEN，不宣称 `SOFTWARE_READY`，不宣称新完整门禁通过。**
未 commit / 未 push / 未部署。本会话按指令未跑 sandbox browser；三引擎完整 browser 由 supervisor 宿主执行。

## 候选

- clone：`/Users/wangyixiao/WorkSpace/Octoooo-core-daily-20260908`
- 分支：`codex/daily-use-convergence`
- 起始 HEAD：`96d2605da609d660dc0d2b5539fb0c8c3f61614a`
- 验收映射（本文件）：逐项 25 ID
- 唯一 P2：[2026-09-08-core-daily-deferred-p2-Astra.md](2026-09-08-core-daily-deferred-p2-Astra.md)
- O1 清单：[2026-09-08-core-o1-run-checklist-Astra.md](2026-09-08-core-o1-run-checklist-Astra.md)
- W0 档案：[2026-09-08-watch-lite-w0-history-archive-Astra.md](2026-09-08-watch-lite-w0-history-archive-Astra.md)

## 25 项映射

| ID | 实施要点 | 验证入口 | 状态 |
| --- | --- | --- | --- |
| S0-01 | 隔离 worktree 哨兵 + vitest list | `tests/core-daily.test.ts` CORE S0 sentinel | 已实施；focused 日志见 ignored 路径 |
| S0-02 | kit HTML 浏览器 globals，不关全仓 no-undef | `eslint.config.js`；eslint `_kit.js` | 已实施 |
| S0-03 | README / docs/05 / 06 / 08 / 11 / 16 当前状态；T0/真机未验 | 上述文档 | 已实施 |
| S0-04 | 测试用合成配置与临时目录 | 各新测试 | 已实施 |
| S1-01 | 1.0 Git `91abbe09` 正式 Store/Gateway 创建后迁移；离线批准无 delivery 后 rotate 仍可见 | `tests/core-daily.test.ts` CORE S1-01/02；`legacy-1.0-seed.mjs`；`legacy-1.0-offline-rotate-seed.mjs` | repair-2：资格不再用 `delivery.updated_at` |
| S1-02 | 后来加入同 target 拒绝；不明仅 owner；不改写旧 routing hash；撤销后再批准/改 target 不继承 | 同上；撤销重批后 B read/dismiss 不得复活 A | repair-2：B003 |
| S1-03 | 配置传递 inventory；backup 复制实际 `OCTO_DEVICES_PATH`；坏/未知 fail-closed | CORE S1-03；自定义 inventory/cwd + **CORE recovery** | repair-1 修 backup 固定 cwd/devices.yaml |
| S1-04 | `GET /v1/owner/activities` 与 `/:id` | CORE S1-04/05/06/07 | 已实施 |
| S1-05 | status 闭集、limit 50/100、游标、无副作用；全部列表逐条 status 与 failed delivery | CORE S1-05 owner 列表；browser CORE owner 全部列表 | repair-2：B009 |
| S1-06 | owner 与 device state 分离、no-store、锁定/401 清尽特权落点（含 Desk grid、草稿分域、chip/详情/列表/devices/attrs）；read/dismiss 按 device scope | Web `inbox-scope`；browser CORE owner / Desk+草稿 / 在途锁定+401；core-daily scope；非 CORE 三入口离线草稿 | repair-3：B001；repair-4：B008 401 断言改为先确认 HTTP 401 与 snapshot 锁定，再清 DOM/内存，settings 锁定行需显式导航；repair-5：断线动作须可见未发送提示；repair-13：CORE-B013 缓存 scopes 支持临时离线编辑草稿与未提交反馈，真正无 scope 仍 disabled |
| S1-07 | 弱端不因 owner 详情扩权；撤销与 token 边界；旧消息更新不因错误历史资格放行；owner 对无路由项动作后当前列表/详情回读权威状态 | CORE S1-04…07；CORE recovery；scope 撤销 401；撤销重批后 WS 更新；browser CORE owner 无路由动作回读；CORE owner 动作回读不被 WS 列表刷新作废；CORE owner 初始详情 GET 不覆盖已完成动作回读；core-daily S1-07 无广播 | repair-4：B011 REST 成功后 owner GET 回读；repair-5：详情回读后先关 overlay 再切范围；repair-6：owner 异步代次拆成 identityEpoch / listGen / detailGen，WS 列表刷新不再作废同身份详情回读；详情状态节点精确等于 read/dismissed；repair-7：竞态测试 dnd 准备项经真实 UI 重切 owner 范围加载，核心 B 仍靠 WS，hold 只拦详情 GET；repair-9：初始 openDetail GET 参与 writeSeq/appliedSeqById，不写 actionSeqById；repair-13：网络注入 context 按 Playwright 安装包 `serviceWorkers: "block"`，hold/500 用实际拦截计数，PWA SW 测试保持 allow |
| S1-08 | high 弱/通知固定「有更新」；历史 endpoint full 不得绕过当前档（含当前通道 cap）；full/owner 保留 | `src/visibility.ts` 当前上限；`src/routing.ts` `presentationCapForChannel`；`src/presentation.ts`；CORE S1-08 静态+撤销重批 API+同 ID Web→Mac | repair-3：B010 设备/高敏上限；repair-10：补当前 `device.target` 通道 cap |
| S1-09 | Reply/Event 同事务；POST+WS 预提交无残留；JSONL 失败后 stop/start Gateway 补写同 event_id；部分 write 失败后恢复仍为合法 JSONL | CORE S1-09（含重启补写与部分 write） | repair-1 补 POST/WS 与 Gateway 重启；repair-11：短写后回滚/截断未完成尾并补写原 event_id |
| S2-01 | hello 闭集协商；未知/缺字段不发 auth/pair 且保留凭证；合法 1.0 继续 | `web/app.js` selectSharedProtocol；browser CORE hello | repair-1：B005。本会话未跑 Chromium |
| S2-02 | 1.1 来源展示；1.0 隐藏缺字段；不改版；断线重连与离线未发送提示 | browser-ui CORE 1.1 来源；browser CORE 重连与离线提示；非 CORE 主 journey reconnect + 三入口离线 | 已实施；repair-5：断线早退补 `reportUnsent`；repair-13：reconnect 普通内容明确 `sensitivity: "low"` 并断言新 id；临时离线可填详情草稿且不静默。本会话未跑 browser |
| S2-03 | 仅 permission_prompt 固定文案 | `examples/claude-code/hooks/permission-prompt.mjs` | 已实施 |
| S2-04 | 合成敏感字段不外发；stdin 超时/超限有界退出；网络 5s；无 retry | `tests/permission-prompt.test.ts` | repair-1：B006 |
| S2-05 | 无 retry；async 按安装包 schema 核验 | 示例 README；`@anthropic-ai/claude-code@2.1.259` `bin/claude.exe` `Kl()` async 字段；**未跑真实 Claude 会话** | 已实施（真实事件未验） |
| S2-06 | 只交付示例；未改真实 settings；hook 启动环境含 HOST/PORT/URL/ROOT/TOKEN | O1 §5；examples README；permission-prompt 非默认端口模板发送 | repair-3：B007 |
| S4-01 | 完整六项门禁；owner 详情须等 HTTP 渲染后再断言锁定清理；401 锁定不得在 inbox 等待隐藏 settings 控件 | **未跑全集**；`full-2-test-browser-all` 10 failed 已读完整日志；browser CORE owner 在途锁定+401、无路由回读、WS 列表刷新与动作回读竞态、初始详情 GET 与动作回读竞态、离线提示；非 CORE 主 journey / 三入口 | 未验全集；repair-13：修 reconnect 投影、离线草稿 CORE-B013、WebKit `page.route` vs SW。本会话未跑 sandbox browser，**不**把 focused lint/typecheck 当完整门禁 GREEN |
| S4-02 | 隔离 backup 恢复 + Gateway 可见性；部分写入恢复后 backup/verify 须能逐行 JSON.parse | CORE recovery；自定义 inventory/cwd；O1 同一 env-file 双 inventory；S1-09 部分 write 后 `scripts/backup.mjs` create+verify | repair-2：B007 模板与合成核验；repair-11：部分写入恢复后正式 backup/verify |
| S4-03 | O1 清单：备份回退/hook 差异/退出模板命令；hook env 与 endpoint 校验字段对齐 | O1 文件；CORE S4-03 合成 env/hook；permission-prompt 原样模板 | repair-3：B007 |
| S4-04 | 本 readback + P2 + 未验项 | 本文件；P2 含 CORE-P2-003 deferred | 已写；不称七天日用/手表/Tab5/T0 通过 |
| S4-05 | 单主机/来源/两 Web/一通知 + 维护责任 | O1 | 参数待确认；backup env 与 hook 卸载模板已按实际 CLI 校正 |
| S4-06 | 收益/成本模板 | O1 §7 | 空模板，无样本 |

S3、G15、G20、G21、W1、T0–T3、E1 后置。

## repair-13 修复事实

独立 review-11 对当时候选判 GREEN。随后完整 `lint` / `typecheck` / `test`（937）通过；完整三引擎 `test:browser:all` 失败 10 项（`full-2-test-browser-all.log` 全文）。本轮未派独立 review，**不自称新候选 GREEN**。未放宽高敏保护、未全局跳过 SW、未 forceclick、未 skip 失败项。

| ID | 根因处理 |
| --- | --- |
| reconnect 投影（非 CORE 主 journey，三引擎） | 离线 `activities.create` 未标 sensitivity，默认 high，弱端固定公开「有更新」，测试却等原文 title。普通内容改为明确 `sensitivity: "low"`，仍断言旧卡消失、新 title 与实际 sync 新 `data-activity-id`。CORE high 公开文案测试未改。 |
| CORE-B013 | `deviceHasScope` 只看缓存 scopes，不再要求 `authed`。临时断线可编辑列表/详情/独立回发草稿；无 live 连接走 `reportUnsent`，不发请求、不清输入/详情。真正无 scope 保持 disabled；撤销仍清 scopes/token。 |
| WebKit `page.route` vs SW | 安装包 `playwright-core@1.62.1` types.d.ts：`page.route`/`context.route` 不拦截已被 Service Worker 接管的请求。仅 hold/HTTP 故障注入 context 设 `serviceWorkers: "block"`；PWA SW 正常缓存/离线测试保持 allow。拦截用实际请求计数/状态，hold 阶段断言 overlay 仍隐藏。 |

本会话 lint / typecheck / focused 10 文件日志：`docs/private/core-daily-20260908/repair-13-*`。三引擎完整 browser 由 supervisor 宿主执行。

## repair-12 修复事实

独立 review-10 对当时候选判 GREEN。随后完整门禁 `full-1-lint` 失败：`src/private-fs.ts:916:18 preserve-caught-error`（inner catch `truncateError` 抛出的 AggregateError 把 `cause` 设为外层短写错误）。本轮未派独立 review，**不自称新候选 GREEN**，不改写 review-10 报告。未关规则、未加 disable。

将回滚失败收集后在外层 catch 抛出 AggregateError：`errors[0]` 与 `cause` 仍为原短写错误，`errors[1]` 为回滚 truncate 错误。成功追加、truncate 成功回滚、权限/inode/nlink 逻辑未改。

| ID | 根因处理 |
| --- | --- |
| CORE-B012 | 仅修 lint 出口：`appendPrivateFile` 回滚失败符合 `preserve-caught-error`；原错误与回滚错误仍均可追溯。 |

本会话 lint / typecheck / focused 10 文件日志：`docs/private/core-daily-20260908/repair-12-*`。新候选完整门禁与独立评审由 supervisor 执行。

## repair-11 修复事实

独立 review-9 关闭原 B001–B011，余 1 项 P1：CORE-B012。本轮未派独立 review，不自称 GREEN。未改 `web/app.js` / `tests/browser.test.ts`。

`writeFully` 接受短写；后续 `write` 失败时 `appendPrivateFile` 原先只 close，JSONL 留下无换行前缀。启动 `reconcileJsonl` 忽略不可解析片段再追加完整事件，拼成 `前缀+JSON\n` 坏行；backup 只丢弃未以换行结束的尾，已换行坏行会让逐行 `JSON.parse` 失败。

| ID | 根因处理 |
| --- | --- |
| CORE-B012 | `appendPrivateFile` 在部分写入失败后按原 size 原地 `ftruncate` 回滚，不 rename/unlink、不 chmod。`EventJournal.writeJsonl` / `reconcileJsonl` 在扫描与追加前只截掉明确未以换行结束的尾片段，保留已完成记录；SQL 仍为权威，补写原 `event_id`。正式 POST `/v1/replies` 与 WS `reply.submit` 注入真实短写后下一 `write` 抛 ENOSPC，并使回滚 `ftruncate` 失败（与 writeFully 成功短写之后、回滚 truncate 之前的中断窗口同盘状态）；SQL 一条 Reply/Event、202/`reply.accepted` 语义保持。去掉注入后一次 Gateway 重启：整份 JSONL 非空行均可 `JSON.parse`，该 `event_id` 恰好一条，先前完整事件仍在；再重启幂等。`scripts/backup.mjs` create 与 `verify` 成功。 |

## repair-10 修复事实

独立 review-8 关闭 B011，余 1 项 P1：CORE-B010。本轮未派独立 review，不自称 GREEN。未改 `web/app.js` / `tests/browser.test.ts`（B011）。

有效呈现（docs/19 §2.2 与 `src/routing.ts` `effectivePresentation`）= min(事方请求, 设备 cap, 通道 cap, 敏感度封顶, context 封顶)。历史投影**当前**上限只收紧、不改写 `routing.decided`：min(原决定 cap, 当前设备 `presentation_cap`, 当前通道 cap, 当前 high×weak/life)。通道闭集复用生产 `channelCap`（web-surface=full, mac-notification=summary, ntfy-mobile=summary, activity-inbox=silent）；未知通道 fail-closed 为 summary。当前 context 不重算（会改写通道集合/资格）。资格函数未改。

| ID | 根因处理 |
| --- | --- |
| CORE-B010 | `presentationCapForDeviceActivity` 把历史 `presentation_by_target` 与当前设备 cap、当前 `device.target` 通道 cap、high×auth/occasion 取更低档。正式路径：Web strong/work/full 收 high 全文 → revoke 同 ID → 批准 mac-notification strong/work/full 新 token；1.1 与旧 1.0 的 list/history/WS sync 与合法 peer `activity.updated`（含 nested event）不得含原 title/body/action label，须含固定公开文案；1.0 出站无 sensitivity。Mac notifier 仅 mock `CommandRunner`，最终 `-title/-message` 仍为「有更新」，未发真实系统通知。正例：未改 target 的 strong Web 仍 full；summary 仍 summary；silent 仍无 push。后来加入同 Mac target 仍无历史资格。 |

## repair-9 修复事实

独立 review-7 关闭 B010，余 1 项 P1：CORE-B011。本轮未派独立 review，不自称 GREEN。

写入 `owner.activities` 的路径：初始 `openDetail` GET、动作 `refreshOwnerActivity`、分页/reset `loadOwnerActivities`、WS `upsertActivity`→`loadOwnerActivities`。写入详情 DOM 的路径：上述两条 GET 成功后的 `fillDetail`、动作/初始 GET 失败时用当前 map 补呈现、device 范围缓存、`closeDetail`/`clearOwnerPrivilegedState` 清空。重复打开推进 `detailGen` 并取新 `writeSeq`；锁/401/换 token 走 `identityEpoch`。

| ID | 根因处理 |
| --- | --- |
| CORE-B011 | `openDetail` 初始 GET 取 `writeSeq` 并走 `applyOwnerFetchedActivity`（与动作回读、列表共用 `appliedSeqById`），不写 `actionSeqById`。同 activity：较新已应用的动作/列表结果挡住旧初始 unread，fill 当前权威记录，不倒退；动作 POST/回读失败时初始 GET 仍可呈现，catch 也从当前 map 补详情，避免浮层永久不显示。旧列表 vs 动作、重复打开 vs 旧读仍靠 `appliedSeqById` + `detailGen` + `ownerActionCurrent`。受控 browser：dnd A 经 UI 重切 owner 列表加载；先 hold 初始详情 GET（已读到 unread），点标题时浮层仍隐藏，从原卡片 read/dismiss（无 forceclick）；放行动作 POST 与第二个 owner GET 后列表/详情精确等于 read 或 dismissed，再放初始 unread，状态/正文/当前选择仍为新值。另覆盖 POST 失败（初始 GET 仍打开 unread 详情）与动作回读 GET 500（未放初始响应时已呈现当前列表权威 unread）。保留已有不同 activity 并发、连续响应倒序、切换/关闭列表回读、锁换会话、WS 新消息刷新负例 |

## repair-7 修复事实

宿主 CORE Chromium `focused-browser-7.log`：原 11 条 CORE 通过，仅新并发测试准备阶段失败（1 failed / 11 passed / 18 skipped）。独立 review-5 余 P1 CORE-B011 未关闭。本轮未改产品代码、未派独立 review、不自称 GREEN。

| ID | 根因处理 |
| --- | --- |
| CORE-B011 / 竞态测试准备 | `focused-browser-7.log` 页面为 owner 空列表（`全部事项 0` / `没有可查阅事项`）。`tests/browser.test.ts` 在已打开空 owner 列表后 dnd 正式创建 A 并直接 `waitForTitle`；dnd 不向本 device 发 WS，列表不会自动加载。准备阶段改为与已有 CORE 相同的真实 UI：关详情后切本设备再切全部。readA / dismissA / 连续动作 / 切详情 A+C / lockA 均如此；readB / dismissB / lockB 仍只等正式来源 POST 的 WS 刷新，不人为重切范围替代竞态。hold GET 按 pathname 只拦 `/v1/owner/activities/:uuid`，先 `route.fetch()` 再 hold fulfill，不拦列表。连续动作无 B、无 WS，GET 未放行时列表/详情保持 unread，放行当前 dismiss 回读后才精确等于 dismissed。未 forceclick、未去掉 hold、未放宽 `#detail-status` 精确等于 |

## repair-6 修复事实

独立 review-5 余 1 项 P1：CORE-B011。原 B008 已关闭，本轮未改该根因。本轮未派独立 review。

| ID | 根因处理 |
| --- | --- |
| CORE-B011 | owner 异步入口改为有限代次表：`identityEpoch`（解锁/锁定/401）、`listGen`（列表请求）、`detailGen`（详情选择与动作回读）。`loadOwnerActivities` 只推进 `listGen`，正常 WS `activity.created/updated` 刷新列表不再递增身份代次，因此不误杀同 owner 的详情回读。打开另一项、关闭详情、新动作回读推进 `detailGen`，迟到响应不得覆盖新详情或把旧动作写回更新状态。lock/换会话/401 仍走 `identityEpoch`。详情状态写入 `#detail-status` 与 `#detail[data-activity-status]`，测试用精确等于而非 `includes("read")`。受控 browser 竞态：dnd 创建 A → home → owner 开 A 并 read/dismiss、hold owner GET、正式来源 POST B 触发 WS 列表刷新并确认完成后再 release；负例覆盖连续动作迟到次序、切换详情、锁定后换会话再放行。未靠删除检查或不刷新列表规避 |

## repair-5 修复事实

宿主 CORE Chromium 原始失败见 `focused-browser-5.log`：3 failed / 8 passed / 18 skipped。B008 401 路径已通过；B011 列表 read 前段已显示 read。本轮未派独立 review。

| ID | 根因处理 |
| --- | --- |
| CORE-B008 / 离线提示 | `submitActivityAction` 原先 `deviceHasScope`（要求 `authed`）在 WS close 后静默返回，漏 `reportUnsent`。改为：无 `activity:read` scope 仍静默；断线（`authed===false` 或 socket 非 OPEN）走 `reportUnsent`（文案仍为「连接断开，操作未提交，重连后请重试」）。CORE 离线测试保留可见 toast / last-error / 卡片仍在，不断言删除 |
| CORE-B011 / 详情 overlay | 详情 read/dismiss 后 overlay 仍开，点击 `#inbox-scope-device` 被 `#detail` 挡住。测试按用户旅程先 `#detail-close` 再操作背景；`showOwnerInbox` 与历史切范围同样先关 overlay。不 force click |
| CORE-B011 / 撤销负例 | 撤销后页面进入「等待 owner 批准」，不能再等可能被重绘清掉的失败 toast。测试改为：先 hold POST dismiss、确认仍在 inbox 且已发出，再 revoke，放行后断言真实 HTTP 401 + 可见「操作失败：设备认证失败」+ DB unread；随后断言配对页、无 device token、配对/详情不出现私密 body、DB 仍 unread。不把任意错误当通过 |

## repair-4 修复事实

| ID | 根因处理 |
| --- | --- |
| CORE-B008 | 修正 `tests/browser.test.ts` 401 路径：先记录 `GET /v1/owner/activities` 实际 401，再等 `__octoOwnerSnapshot` `unlocked===false` 且无 token；断言 chip/Desk/内存清除时保持 inbox，不把隐藏 settings 内 `#owner-lock-row` 的 `isVisible()` 当作锁定完成。验证 settings 锁定行时显式导航。未删回归、未 skip、未放宽成恒真。迟到成功/失败、Desk、草稿分域、普通 device 保持路径未改 |
| CORE-B011 | Web 列表与详情的 read/dismiss 改为设备 REST `POST /v1/activities/:id/read\|dismiss`（仍要求 `activity:read`，不用 owner token 扩权）。200 后若 owner 仍解锁，再 `GET /v1/owner/activities/:id` 更新当前全部列表与已打开详情；设备投影响应用于本设备未读集合，不写入 owner 私密 DOM。WS 断线仍报未提交。无 scope 不发请求；撤销/网络失败不改 UI；回读途中 lock/401 仍走 fetchGen，不复活 owner 草稿。未向无资格 device 广播私密 payload。普通设备双端仍靠 REST 触发的既有 `broadcastForActivity` |
| CORE-B001/B007/B010 | 前轮独立关闭，本轮未改这些根因 |

## repair-3 修复事实

| ID | 根因处理 |
| --- | --- |
| CORE-B001 | 锁定/退出/401 同一套清除：`#desk-grid`（`stopDesk` 与 `clearOwnerDom` 都清空）、chip/seg/详情/replies/devices/pairings/pending、owner 内存与 session token。行内草稿按 `data-inbox-scope` 分域保存，owner 草稿不按 activity ID 写回 device 卡；device 草稿在切到 owner 后仍保留。晚到 owner HTTP 仍用 fetchGen；Desk widget 写 context 时再读 `unlocked`。browser 覆盖 owner→Desk→settings→lock、隐藏 Desk 无 dnd、同 ID 草稿不互串、401 |
| CORE-B007 | O1 与 examples README 的 hook 启动模板补齐 `OCTOOOO_ROOT`/`OCTO_HOST`/`OCTO_PORT`/`OCTO_URL`/`OCTO_SOURCE_TOKEN`；非 loopback 通配监听须 `OCTO_ALLOW_REMOTE=true`。写明 hook 不加载自定义 `.env`。前轮 DOTENV_CONFIG_PATH 一致传递、ambient `OCTO_*` 清理、绝对 backup 路径、精确 `hooks[]` 卸载均保留 |
| CORE-B010 | `presentationCapForDeviceActivity` 把历史 `presentation_by_target` 与当前 device auth/occasion/`presentation_cap` 取更低档；不改 eligibility、不改 routing 事件。REST list/history、WS sync、update/nested event 共用该 cap；silent 正确降档。撤销后默认 weak 与其它当前上限不得泄露 high 全文；仍授权 strong/work/full 正例保留全文 |
| CORE-B002/B003/B004/B005/B006/B008/B009 | 前轮已关闭，本轮未改这些根因 |

## repair-2 修复事实（累积，未回退）

| ID | 根因处理 |
| --- | --- |
| CORE-B001 | 锁定清 `#context-chip` 文本/`data-context`、`#context-seg .on`、详情正文与 owner 内存；延迟成功/失败 `/v1/context` 不能复活。普通 device 数据保留 |
| CORE-B003 | `deviceEligibleForActivity` 不再把 `delivery.updated_at` 当历史资格。1.1 仍按 `device:<id>` target；旧 channel 只用当前 target + 历史批准时点 `<= routing.decided_at`。Gateway list/history/WS sync/更新同一函数。默认 fallback 仍是 `device.approved_at`，正式入口传入 `authorizationStartedAt`（pairing 在最后一次 revoke 之后） |
| CORE-B007 | O1：同一 `ENV_FILE` 传给 preflight/backup/verify；先 unset `OCTO_*`；verify 用 backup JSON 的绝对 `.backup`。hook 按完整 command+timeout+async 只删 `hooks[]` 成员。合成双 inventory 与混合 matcher 已跑命令/exit |
| CORE-B009 | owner 全部卡片显示权威 status，failed delivery 用现有 `badge.bad`；本设备列表仍只画 unread-dot。合成 ntfy 503 写入 failed |
| CORE-B002/B004/B005/B006/B008 | review-2 已关闭，本轮未改这些根因 |

## repair-1 修复事实（累积，未回退）

| ID | 根因处理 |
| --- | --- |
| CORE-B001 | `lockOwner` 清详情正文/meta/replies/devices DOM 与 owner 内存；所有 owner 异步用 fetchGen+token；browser 延迟 HTTP 拦截后释放 |
| CORE-B002 | `auth.ok` 保存 scopes；read/dismiss 按 `activity:read`，不以 `state.activities` 成员代替 |
| CORE-B003 | 资格用 pairing.approved / pairing.approved 事件在最后一次 revoke 之后的时间，而不是会被 rotate 改写的 `approved_at`；已轮换旧记录走 pairing 证据 |
| CORE-B004 | `createBackup` 按 `OCTO_DEVICES_PATH` 复制 inventory，bundle 内仍名 `devices.yaml` |
| CORE-B005 | hello 只接受完整 1.0.0 / 1.1.0 闭集；未知/缺字段/不一致不发 auth/pair、不删凭证 |
| CORE-B006 | stdin 超时/超限 destroy 管道并 `process.exit(1)` |
| CORE-B007 | O1 补 backup/launchd/preflight 模板命令、hook 前后 JSON 与只删本次 item 的方法 |
| CORE-B008 | owner 详情等待 HTTP 正文再断言；锁定检查清理而非只 hidden |
| CORE-P2-003 | 仅入 P2 ledger，deferred，本轮不修 |

## 未验 / 风险

- repair-13：lint `repair-13-lint.exit` = 0；typecheck `repair-13-typecheck.exit` = 0；focused 10 文件 447 通过，`repair-13-focused-s1-s2.exit` = 0。**未**跑 sandbox browser（已知失败）。完整三引擎 `test:browser:all` 由 supervisor 宿主执行后再 freshreview。不宣称 GREEN。
- 独立 Codex review 与完整 lint/typecheck/test/test:browser:all/e2e/build **未在本会话作为最终门禁跑完**。不宣称 GREEN。
- repair-11 focused S1/S2：10 文件 / 447 通过；`repair-11-focused-s1-s2.exit` = 0。typecheck `repair-11-typecheck.exit` = 0。未跑 browser（按指令禁止再试 sandboxbrowser）。本 readback 与上述 focused 结果**不是**独立语义 GREEN。
- repair-10 focused S1/S2：10 文件 / 442 通过；`repair-10-focused-s1-s2.exit` = 0。typecheck `repair-10-typecheck.exit` = 0。未跑 browser（按指令禁止再试 sandboxbrowser）。
- repair-9 focused S1/S2：10 文件 / 441 通过；`repair-9-focused-s1-s2.exit` = 0。typecheck `repair-9-typecheck.exit` = 0。browser `repair-9-browser-core-chromium.exit` = 1：sandbox Chromium `SIGSEGV` / `SEGV_ACCERR` / `kill EPERM`，未重试、未 skip。新增 CORE 初始详情 GET 竞态在 `tests/browser.test.ts`，不在这 10 个文件内。
- repair-7 typecheck：`repair-7-typecheck.exit` = 0。未跑 focused 10 文件（产品代码未改）。未跑 browser（sandbox Chromium 已知不可启动，未重试、未 skip）。宿主 `focused-browser-7.log` 保留：1 failed / 11 passed / 18 skipped，exit 1。
- repair-6 focused S1/S2：10 文件 / 441 通过；`repair-6-focused-s1-s2.exit` = 0。typecheck `repair-6-typecheck.exit` = 0。未跑 browser（sandbox Chromium 已知不可启动，未重试、未 skip 新回归）。新增 CORE 竞态在 `tests/browser.test.ts`，不在这 10 个文件内。
- repair-5 focused S1/S2：10 文件 / 441 通过；`repair-5-focused-s1-s2.exit` = 0。typecheck `repair-5-typecheck.exit` = 0。未跑 browser（sandbox Chromium 已知不可启动，未重试、未 skip 新回归）。
- repair-4 focused S1/S2：10 文件 / 441 通过；`repair-4-focused-s1-s2.exit` = 0。typecheck `repair-4-typecheck.exit` = 0。未跑 browser（sandbox Chromium 已知不可启动，未重试、未 skip 新回归）。宿主 CORE Chromium `focused-browser-5.log`：3 failed / 8 passed / 18 skipped，exit 1。
- repair-3 focused S1/S2：10 文件 / 440 通过；`repair-3-focused-s1-s2.exit` = 0。typecheck `repair-3-typecheck.exit` = 0。未跑 browser（sandbox Chromium 已确认不可用，测试已补、未 skip、未重试）。
- repair-2 focused S1/S2：10 文件 / 436 通过；`repair-2-focused-s1-s2.exit` = 0。typecheck `repair-2-typecheck.exit` = 0。未跑 browser。
- repair-1 focused S1/S2：10 文件 / 433 通过；`repair-1-focused-s1-s2.exit` = 0。typecheck `repair-1-typecheck.exit` = 0。受影响文件 lint `repair-1-lint-changed.exit` = 0。
- implement-1 历史 focused：S1/S2 10 文件 / 425 通过；typecheck exit 0；CORE recovery 1 通过。原始日志保留在 `docs/private/core-daily-20260908/` 初次文件名，本轮不覆盖。
- repair-1 focused browser `vitest --project chromium -t CORE`：sandbox Chromium `SIGSEGV` / `SEGV_ACCERR` / `kill EPERM`；`repair-1-browser-core-chromium.exit` = 1。repair-9 同失败一次、未重试。supervisor 需在可启动浏览器的宿主跑完整三引擎 `test:browser:all`（含非 CORE 主 journey reconnect 与三入口离线，以及 CORE hold/500 注入）。CORE 覆盖：重连与离线提示、owner 无路由 read/dismiss 回读（含关详情再切范围）、**WS 列表刷新与动作回读竞态（dnd 准备项经 UI 重切范围加载；B 仍靠 WS；详情状态节点精确等于 read/dismissed）**、**初始详情 GET 与卡片 read/dismiss 回读竞争（浮层仍隐藏时点卡片；先放动作 GET 再放初始 unread；read 与 dismiss；POST 失败与回读 GET 500 不得永久无详情）**、动作回读负例（在途 401 与撤销后配对）、owner 锁定清 chip、Desk 隐藏文本、同 ID 草稿不互串、在途 context 成功/失败、401（显式导航 settings）、全部列表 status/failed、无目标/无 scope。
- 真实 Claude 会话、真实 settings、真实 ntfy、真机、Tab5、launchd、O1 真实窗口未验。
- 旧 1.0 正例依赖本 clone git 历史 `91abbe099988f81ae06805687503e47ff1b9cbc3`。
- B001/B007/B010 不是 P2，未降级。唯一 P2 ledger 仍只含 CORE-P2-001/002/003 deferred。本轮不修延期 P2。

## 日志与截图

- implement-1 原始日志（保留、不覆盖）：`docs/private/core-daily-20260908/` 下 `focused-s1-s2.vitest.log`、`typecheck.log`、`core-daily.vitest.log`、`core-recovery.vitest.log`、`browser-core-chromium.vitest.log` 及对应 `.exit`
- repair-1 日志（保留、不覆盖）：`docs/private/core-daily-20260908/repair-1-*.log` 与单独 `repair-1-*.exit`
- repair-2 日志（保留、不覆盖）：`docs/private/core-daily-20260908/repair-2-focused-s1-s2.vitest.log`、`repair-2-focused-s1-s2.exit`、`repair-2-typecheck.log`、`repair-2-typecheck.exit`
- repair-3 日志：`docs/private/core-daily-20260908/repair-3-focused-s1-s2.vitest.log`、`repair-3-focused-s1-s2.exit`、`repair-3-typecheck.log`、`repair-3-typecheck.exit`
- repair-4 日志：`docs/private/core-daily-20260908/repair-4-focused-s1-s2.vitest.log`、`repair-4-focused-s1-s2.exit`、`repair-4-typecheck.log`、`repair-4-typecheck.exit`
- repair-5 日志：`docs/private/core-daily-20260908/repair-5-focused-s1-s2.vitest.log`、`repair-5-focused-s1-s2.exit`、`repair-5-typecheck.log`、`repair-5-typecheck.exit`
- repair-6 日志：`docs/private/core-daily-20260908/repair-6-focused-s1-s2.vitest.log`、`repair-6-focused-s1-s2.exit`、`repair-6-typecheck.log`、`repair-6-typecheck.exit`
- repair-7 日志：`docs/private/core-daily-20260908/repair-7-typecheck.log`、`repair-7-typecheck.exit`
- repair-8 日志：`docs/private/core-daily-20260908/repair-8-focused-s1-s2.vitest.log`、`repair-8-focused-s1-s2.exit`、`repair-8-typecheck.log`、`repair-8-typecheck.exit`
- repair-9 日志：`docs/private/core-daily-20260908/repair-9-focused-s1-s2.vitest.log`、`repair-9-focused-s1-s2.exit`、`repair-9-typecheck.log`、`repair-9-typecheck.exit`、`repair-9-browser-core-chromium.vitest.log`、`repair-9-browser-core-chromium.exit`
- repair-10 日志：`docs/private/core-daily-20260908/repair-10-focused-s1-s2.vitest.log`、`repair-10-focused-s1-s2.exit`、`repair-10-typecheck.log`、`repair-10-typecheck.exit`
- repair-11 日志：`docs/private/core-daily-20260908/repair-11-focused-s1-s2.vitest.log`、`repair-11-focused-s1-s2.exit`、`repair-11-typecheck.log`、`repair-11-typecheck.exit`
- repair-12 日志：`docs/private/core-daily-20260908/repair-12-*`
- repair-13 日志：`docs/private/core-daily-20260908/repair-13-lint.log`、`repair-13-lint.exit`、`repair-13-typecheck.log`、`repair-13-typecheck.exit`、`repair-13-focused-s1-s2.vitest.log`、`repair-13-focused-s1-s2.exit`
- 浏览器截图：`test-results/core-daily/`（gitignored）；本轮未新截图；sandbox Chromium 启动失败
- 宿主 `focused-browser-7.log` 保留在控制目录，未覆盖旧 focused-browser-1…6 与 RED
- 完整三引擎失败原文：control `full-2-test-browser-all.log`（10 failed / 83 passed），本轮不覆盖
