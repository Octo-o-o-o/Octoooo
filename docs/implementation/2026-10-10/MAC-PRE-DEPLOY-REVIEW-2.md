# Mac 上线前独立核对（第二轮及修复复验）

第二轮原稿对应 `review-candidate-inputs-2.json` 的 295 项冻结输入。以下保留各独立审查原稿；结论不自动延伸到后续修复。四个角度均未判定完整产品验收通过。


## 产品/onboarding（完整原稿）

结论：第二轮产品/onboarding **不能判完整验收通过**。295 个冻结文件 SHA 全匹配，基线为 `b14e5b1043fd31a820ef362b4643e7fbab114c07`。确认两项新增可修问题；第一轮部分问题已修，完整范围仍有缺项。

以下路径均相对于 `/Users/wangyixiao/WorkSpace/Anyvia-mac-continuation-20261010`。

1. **[P1] 删除一个旧版本附件，会擦除整份成果的全部版本，确认界面未披露影响。**

   位置：`apps/gateway/src/adapters/sqlite/personal-artifacts-erasure.ts:24–30`；`apps/web/src/owner/personal-attachments.tsx:263–268`。

   触发路径：在成果页上传版本 1，再追加独立文件版本 2，验收版本 2；进入“管理原始附件”，删除版本 1 对应附件。附件确认文案只说明删除“这个附件”。服务端先把命中版本的 `artifactId` 加入删除集合，随后擦除该成果**所有版本对象、成果对象和版本索引**。连接链路为 `personal-vault.ts:307` → `personal-data-cleanup.ts:16` → 上述擦除方法。

   后果：版本 2 文件本身仍可存在于原始附件中，但整份成果的稳定身份、父子关系、版本来源和已验收版本记录消失。用户只确认了删除一个文件，实际损失扩大到其他未选版本的元数据。

   替代路径核对：原始附件下载只能保住其他版本字节，不能恢复上述成果关系；成果独立删除 API 本身保留文件，但生产成果页没有对应删除入口，也不能抵消原始附件页的隐含级联。`tests/personal-artifacts.test.ts:63–69` 覆盖单版本删除及投影丢失场景，没有覆盖“删旧附件、仍有新版本及验收记录”的用户影响。修复应明确级联范围并获得相应确认，或在删除单版本文件时保留其余版本及必要墓碑，不能仅移除安全清理。

2. **[P2] 暂停或移除连接后，已保存请求及本地历史入口一并被禁用。**

   位置：`apps/web/src/owner/personal-connections.tsx:27`；`personal-opencode-invocation.tsx:17`；`personal-openclaw-invocation.tsx:22`。

   触发路径：提交 OpenCode/OpenClaw 请求并保存历史，然后暂停或移除该连接，再查看记录。父组件把 `paused/removed` 合并为 invocation 组件的统一 `disabled`；“查看已保存请求”“打开请求”“核对已保存状态”“查看节点已保存历史”全部受它控制。

   后果：停用工作方也阻断用户读取自己的历史记录，尤其无法查看未知派发的已保存事实。界面只剩“以新实例和新账户绑定重新添加”，用户必须恢复连接生命周期才能访问本应只读的历史，不符合移除后保留自己的记录的产品要求。

   替代路径核对：`personal-invocation-list.ts:7–17` 的列表本身只读；OpenCode HTTP GET 分支和 `personal-opencode-invocations.ts:53` 的已存历史读取不要求重新启动执行宿主。OpenClaw 同样有独立 GET 历史入口。连接的 `History` 组件只显示连接版本，记录页未提供这些 invocation 历史的替代入口。应把本地读取与新派发／源端刷新／取消的可用条件拆开；不应为恢复历史而重新授予行动能力。

第一轮修复复核：

- **Linux scoped Codex onboarding：源码修复成立。** `personal-onboarding-source.ts:38–39` 现在仅识别精确 profile、execution scope 及对应 policy；随后仍要求完整原生回执、当前边界、当前连接状态和相同 runtime binding（36、42–44 行），没有直接用诊断成功替代往返。
- **OpenCode/OpenClaw 离页恢复：活跃连接下的实现缺口已补。** 新只读列表允许取回请求 ID，重开操作不创建 preview、不发送任务；退出页面／刷新后仍可读取本地状态和历史。现有两项浏览器测试源码覆盖离页／刷新、重开及未重复发送，但未覆盖上述停用连接场景。
- **其他 provider onboarding：第一轮问题仍存在。** `personal-onboarding-source.ts:14、23、34` 仍仅列举、接受 Codex trial，其他 provider 固定返回未验证。不能把本轮 Linux Codex 修复概括成统一 onboarding 已完成。
- **成果库：第一轮“完全没有生产入口”的判断已过时。** 现有实现已包含导航、稳定 artifact/version、上传、分页筛选、预览／下载和版本验收；验收旧版本不会自动迁移到新版。HTML/SVG 等按文本显示，未发现此路径执行主动内容。
- 成果来源当前仍是 `owner_import/unverified`；原 Agent 修改／原生版本回流、PDF 和办公安全预览、完整打开路径仍未实现或未验。这些保留为既知完整范围缺项，不冒称本轮新增发现。

覆盖与证据限制：

- 本轮完成只读源码、固定 SHA、相关测试源码及第一轮报告核对；未修改文件、未读取凭据、未访问真实服务、未执行作者提供的命令，也未运行测试。
- 所提供完整 gate 数字属于已有工程证据；不能据此推导所有 provider、设备或产品旅程真实通过。
- 未验：真实首次登录／问答、中断后源端对账、真实图片／视频成果回流、移动及 Watch 真机交互、非开发者试用、真实备份换机恢复和七天日用观察。
- 用户本人一人不能计作五位试用者；设备齐全不等于已完成真机验收。当前结论不支持 Mac 日用切换。


## 协议/连接架构（完整原稿）

结论：本角度为 **INCOMPLETE**。已确认第一轮价格次日过期问题及请求恢复入口缺口获得实质修复；发现 1 个新增 P2。295 项冻结 SHA-256 全部匹配，未修改仓库、凭据或调用外部真实服务。

**[P2] 切换已保存 OpenClaw 请求后，历史分页沿用上一请求的 offset**

- 位置：`apps/web/src/owner/personal-openclaw-invocation.tsx:22`。打开已保存请求清除了 preview、history、detail，但没有清除 `nextOffset`；第 34 行仍显示“读取来源下一页”，第 21 行将旧 offset 与新的 `activeId` 一起提交。
- 触发：请求 A 读取原生历史后获得 `nextOffset=20`，随后在同一组件内打开请求 B，直接点击仍显示的“读取来源下一页”。
- 后果：请求 B 的首次历史读取从 offset 20 开始，跳过其前 20 条记录。不会误发 A 的会话 ID，也不会重新发送任务，但 B 的恢复历史会出现可避免的缺页。
- 独立证据：将冻结候选 TSX 在内存中转译，用 hook 状态替身执行实际“打开请求”与分页事件处理函数，结果：
  ```json
  {"afterSwitchActiveId":"request-B","afterSwitchNextOffset":20,"nextButtonVisible":true}
  {"action":"refreshHistory","id":"request-B","offset":20,"spaceId":"unified","expected":{}}
  ```
  此验证仅捕获请求对象，没有网络操作或磁盘写入。
- 替代路径证伪：第 18 行 `change()` 确实清除 offset，但保存记录的打开按钮没有调用它；`openclaw-invocation-runtime.ts:51–53` 仅验证 offset 是非负整数，再传给当前请求的 `chat.history`；`personal-openclaw-invocations.ts:74–79` 不要求先读 offset 0，不会补齐遗漏页。手动点击“读取这次原生会话历史”可恢复，但不能消除切换时错误保留的分页入口。
- 覆盖缺口：现有 `tests/openclaw/integration/owner-ui.test.ts:10` 验证单请求刷新恢复和零重复发送，没有覆盖两个请求间分页切换。本轮未执行真实浏览器复现。

已复核且未确认新增确定缺陷的部分：

- **请求恢复接线**：`personal-invocation-list.ts:7–15` 使用空间、连接、节点及权限世代绑定签名游标；读取通过各 provider 的 authenticated record reader。两个 provider 的服务、HTTP 与 UI 均已接入列表。打开已保存记录清除 preview，不存在自动 submit 调用，第一轮“离页后完全没有重开入口”已解决。
- **价格维护与发布窗口**：`model-price-evidence.ts:6–12` 保留证据过期拒绝和固定模型、保守费率核验；`scripts/model-price-evidence.ts:6–11` 从固定官方地址刷新有界证据；`scripts/build-delivery.ts:13` 要求后续 8 天仍有效。独立执行候选纯函数确认：旧截止日 2026-10-11 被接受；新截止前 1ms 接受，截止时拒绝；不足完整 8 天的发布边界拒绝。本轮未联网重新核验官方正文，因此不独立背书 `sourceSha256` 与当前在线内容相符。
- **成果模型与契约**：已核对 TypeScript 类型导出、Owner schema/runtime 注册、API index、composition/gateway 装配和 Owner 路由鉴权。`personal-artifacts.ts` 对导入绑定附件 revision/hash、父版本及成果 revision；验收再次核对实际附件；列表游标绑定筛选、权限世代和成果变更序列；扫描最多 200 项并返回 continuation，允许空匹配页继续检索。版本详情与列表响应结构和 schema 未发现确定冲突。未将现有测试源码视为本轮执行通过。

仍须真实记为 **INCOMPLETE**：

- `personal-onboarding-source.ts:14,23,34` 仍仅接入 Codex 首次往返证据；非 Codex provider 的独立首次真实往返未关闭。
- Mac 受控执行隔离未在本轮验收；生产组合中的 OpenCode/OpenClaw 默认 scope 仍来自 Linux runtime，不能由软件 peer 或可注入 scope 测试推导 Mac 可用。
- `protocol/src/personal-artifacts.ts:2–9` 当前来源限定 `owner_import / unverified`；`personal-artifacts.tsx:44` 的生产导入填写空 case/thread/turn，尚无经过验证的来源 artifact、原生会话控制和修改版本回流。因此新增成果库只关闭本地收藏、版本、预览和验收部分，不能关闭完整来源闭环。

完整 gate-9 的退出 0 属于既有运行证据；本轮未重跑 gate、真实 provider、Mac 隔离或完整成果来源旅程，不据此宣布完整产品验收通过。


## 数据安全/授权（完整原稿）

结论：本角度 **RED，确认 1 个 P1 删除残留问题**。冻结清单 295 个文件 SHA-256 全部匹配；未修改文件、未访问真实服务、凭据或 Keychain。

1. **[P1] 成果删除信任未认证的 `state` 投影，可能报告成功但保留可解密版本。**

   位置：`apps/gateway/src/adapters/sqlite/personal-artifacts-erasure.ts:15,27`。

   触发：某成果版本的 `personal_objects.state` 被单独改为 `deleted`，但 `envelope`、revision 与身份字段仍完整，然后通过 `PersonalArtifacts.deleteOwner()` 删除成果。命名空间扫描只读取 `state='active'`，因此跳过该版本；后续仍把成果与版本投影标为 erased，并返回成功。

   后果：成果的文件名、来源标识等版本正文仍以可解密密文保留在数据库。属于删除承诺失真；不是发现未授权用户可以直接读取正文。触发前提是数据库投影损坏、旧写入器残留或篡改，与现有“删除投影也必须清除正文”的防护范围一致。

   **独立运行证据**：直接加载冻结候选 TS 源码，使用 SQLite `:memory:`、真实 `PersonalVault`／`PersonalArtifacts`／`PersonalCases`，仅附件 metadata admission 使用合成替身。正常创建版本后，只改变其 state，再删除成果，输出：
   ```json
   {
     "deletion": {"deleted": true, "filesRetained": true},
     "residual": {"state": "deleted", "bytes": 1143},
     "recoverable": true
   }
   ```
   `recoverable` 通过现有 `readCaseObjectForErasure()` 实际解密并核对合成来源字段得到。

   替代路径已证伪：
   - `personal-vault.ts:287–289` 的 AEAD AAD 不包含 state，因此修改它不破坏密文认证。
   - `personal-artifacts-erasure.ts:29–30` 只更新 SQL 投影，不补擦 envelope。
   - 普通 `readCaseObject()` 在 `personal-vault.ts:417–421` 同样限定 active，无法发现残留。
   - `tests/personal-artifacts.test.ts:63–70` 覆盖的是删除 `personal_artifact_versions` 投影行，没有覆盖已隐藏但仍有 envelope 的对象。
   - 项目已有 `personal-vault.ts:391–403` 的认证残留读取／擦除能力；新成果 erasure 未使用它。

   建议修复边界：按非空 envelope 枚举并认证删除范围，真实擦除残留后才能报告成功；正文损坏须明确失败，不能跳过。

已核对、未确认新增绕过的边界：

- **Owner 与空间授权**：`personal-http.ts:67–73` 先执行 Owner 验证；成果读写经过 `attachmentScope`，写入另验证完整 `PersonalWriteBoundary`。版本和成果读出核对 AEAD 正文与 SQL 身份、revision、附件和来源事项投影。
- **版本与验收**：历史使用不可覆盖的 `case-revision:` 对象；追加版本保存旧 `acceptedVersionId`，不会把旧验收变成新版本验收。`inspectReady` 验证同空间、精确 revision、ready 和认证 metadata，但这是 metadata admission，不是字节完整性扫描。
- **恢复隔离**：成果 metadata 属于保留内容；invocation restore 标 quarantined，vault authority epoch／generation 增加。旧写入边界失效。列表本身不 prepare runtime、不重发请求、不续期权限。
- **游标**：成果游标绑定空间、节点、权限代际、变更序列与筛选条件并校验 HMAC；调用记录游标绑定 provider 表、空间、连接及权限代际。SQL 表名限制为静态联合类型。
- **预览与下载**：字节在生成可用 URL 前核对完整长度与 SHA-256；32 MiB 内存上限。HTML／SVG／Markdown 经 React 文本节点展示，PDF／JS 等不使用主动渲染器。下载使用 octet-stream；服务端设置 no-store、nosniff、sandbox CSP。
- **生命周期**：切换版本、清空预览与组件卸载撤销 Blob URL；代际变化／空间变化触发组件重建，卸载中止请求。上传上限 1 GiB，服务端上传／下载各限制两个并发。

未验覆盖：未重新执行完整 gate、浏览器真实解码／恶意文件动态测试、实际锁库并发网络故障、磁盘备份恢复、真实 provider／Mac 隔离或七天日用观察。现有 gate-9 成功不能关闭上述残留路径，也不能替代这些运行验收。


## 测试/迁移/运维（完整原稿）

结论：冻结候选 `review-candidate-inputs-2.json` 的 295 个文件摘要全部匹配。本角度未确认新增源码缺陷；新成果持久化、请求列表迁移和价格续期机制已有实际实现及工程测试证据，但尚不能通过“完整真实验收后替换 Mac 日用实例”的门槛。以下结论只对应冻结第二版，不覆盖后续修改。

核对结果：

- **成果 schema／备份恢复已接线。** `apps/gateway/src/adapters/sqlite/personal-schema.ts:25,273` 注册并迁移成果表；`personal-artifacts-schema.ts:3–6` 将成果、版本及序列表列为恢复保留对象。`tests/personal-artifacts.test.ts:83–99` 实际创建磁盘数据库与附件，调用 `createBackup`、`verifyBackup`、`prepareRestore`，重新打开恢复库，核对成果接受版本、认证后的附件原始字节、锁库与恢复隔离，并确认旧写入边界不能继续接受版本。它不是 mock 恢复测试。替代路径核对：字节沿现有附件清单备份，`backup.ts:397–401,448` 取得 pin 并复制附件；无需另造一套成果字节备份。但此测试不证明真实 NAS、OneDrive、Google Drive 或换机恢复已验收。

- **请求列表迁移为追加索引，不重写历史。** `personal-opencode-invocations-schema.ts:8` 和 `personal-openclaw-invocations-schema.ts:8` 添加 `(space_id,connection_id,id)` 索引，均为 `IF NOT EXISTS`。`personal-invocation-list.ts:7–15` 从已有请求表读取，游标绑定 provider 表、节点、空间、连接、授权 epoch 和 vault generation，列表本身不启动执行器、不续期、不重发。`tests/opencode-task-opencode-invocations.test.ts:32` 覆盖执行器不可用时的列举、分页、跨连接及锁库拒绝；`tests/openclaw/integration/owner-ui.test.ts:10` 覆盖刷新页面后找回请求、保持只发送一次及单次停止。此结论仅覆盖迁移与请求重开基本路径，不能替代其他 reviewer 对停用连接后历史读取的专项发现。

- **原“次日硬过期”已有可维护替代路径。** `model-price-evidence.ts:6–7` 验证 30 天有界证据；当前证据到期为 **2026-11-09 00:00 UTC**。`scripts/model-price-evidence.ts:6–10` 从固定官方 HTTPS 地址重新核验型号、上下文与保守价格后更新证据，要求重新构建验证；`scripts/build-delivery.ts:13` 和 `package.json:30` 的 gate 在构建／验收时要求剩余超过 8 天。`tests/opencode-linux-model-target.test.ts:13` 覆盖七天后可用、不足发布窗口拒绝、擅自延长期限及价格变化拒绝。它是“可更新、随制品固定的价格证据”，不是运行时自动续期；30 天后拒绝仍是明确维护条件。本轮没有访问官方网络，未独立认证原网页内容。

- **新测试已进入正常项目配置。** `vitest.config.ts:16` 的 node 通配覆盖新增服务／HTTP／备份测试；`:6` 将成果 UI 从 node 项目排除，`vitest.browser.config.ts:17` 将其注册到浏览器项目。未发现新增成果测试游离于测试项目之外。

已读取并校验两份日志与回执的 SHA-256 一致：

- `combined-full-gate-9.json/log`：终态 EXIT 0；主测试 **2310 pass／55 skip**、tooling **311 pass**、smoke **1 pass**、native **9 pass**、浏览器 **163 pass／4 skip**，e2e 和 API 索引检查通过。
- 完整 gate 的浏览器命令明确为 **Chromium**，见日志 `:286`、`package.json:27,55`。它不是三引擎完整回归。
- `artifact-local-gate.json/log`：EXIT 0，成果专项 **29 项服务测试＋3 项浏览器测试**通过。结合三引擎项目配置，可用于成果专项覆盖；旧 `three-browsers-2` 不能扩展为整个新候选的三引擎通过。
- 本 reviewer 未再次运行测试，以上是对已有运行证据、配置与测试内容的独立只读核对。

仍未完成的验收条件：

1. **精确最终制品。** 最新源码尚未形成重新签名、公证并按同一 hash 验收的 RC。可用的 `WQ_NOTARY` 只消除了凭据配置条件，不等于公证成功；旧签名制品不能代表新增成果和修复。
2. **迁移及回退实演。** 仍需精确 `.app` 经正式启动器、实际环境与原配置完成隔离迁移启动；最终停写备份、保留原运行组合及恢复回退演练未被本轮工程测试替代。第一轮报告 `MAC-PRE-DEPLOY-REVIEW.md:66–67` 所述边界仍适用。
3. **真实环境。** 真实 provider 全旅程、真实备份后端及全部必需设备旅程不能由软件 peer／本地临时目录测试冒充。用户已有全套设备，应记录为真实设备验收待做，不宜写“缺设备”。
4. **持续观察与试用。** 至少七天代表性日用观察未完成；当前只有本人一名，五位非开发者试用的参与者条件未满足。不得用重复脚本或五次本人测试折算。

全程只读，未修改文件、未访问凭据或真实服务、未执行作者提供的测试命令。本角度不对其他 reviewer 已确认的源码问题作撤销判断；后续修复必须绑定新冻结清单和新证据复查。


## 修复与有限复验

- 改为在明确删除整份成果记录后，才允许删除其原始附件；成果页增加全部版本删除确认，并明确原始文件保留。
- erasure 改为枚举非空密文，使用认证残留读取/擦除，避免可变 state 隐藏残留。另一 fresh 核验在纯内存 DB 对固定旧源码做红测（1127 字节仍可解密），对修后同一反例做绿测（密文为零）；不是全量删除认证。
- OpenCode/OpenClaw 把本地读取和执行禁用分离；暂停、移除或恢复隔离后仍可读保存的请求，不能发送、刷新源端或取消。
- 切换 OpenClaw 请求时清除 nextOffset。
- 三引擎专项 `review2-fixes-2`：13 pass / 2 skip；之前 `review2-fixes` 错误地只构建 legacy web-client、仍使用旧 Owner 制品，9 fail，保留失败记录。


## UI/产品有限复验原稿

结论：本轮限定的三项 UI/产品修复，源码复验成立，未发现仍可确认的同类阻断缺陷。此结论是固定候选的只读代码与测试覆盖复验，不是完整产品 green，也不是本轮独立执行浏览器或真实 provider 验收通过。

范围：候选 `/Users/wangyixiao/WorkSpace/Anyvia-mac-continuation-20261010`；基线 `b14e5b1043fd31a820ef362b4643e7fbab114c07`；按 `review-candidate-inputs-3.json` 独立计算 295 个文件 SHA-256，全匹配。下述路径相对此候选。

1. 暂停/移除/恢复隔离连接的本地读取与执行已拆分。
   - `apps/web/src/owner/personal-connections.tsx:27` 对 OpenCode/OpenClaw 传入 `disabled={busy}`，另将连接 quarantined、vault restoreQuarantined、paused/removed 组合为 executionDisabled。
   - `personal-opencode-invocation.tsx:17`、`personal-openclaw-invocation.tsx:22–36`：已保存请求列表、打开请求、本地状态、本地历史及本地下一页仍只受 disabled/busy 控制；prepare/preview/submit 位于 executionDisabled 的 fieldset；源端 refreshHistory、cancel 单独禁用。打开旧请求清空 preview/consent，没有自动发送。
   - `apps/gateway/src/adapters/sqlite/personal-invocation-list.ts:7–17`、两个 invocation adapter 的 list/get/history 只走空间鉴权和已存加密对象；本地读取不要求重新运行 source runtime，不因旧请求 quarantine 直接拒绝读取。锁定后仍受 vault 保护。
   - 浏览器测试实际新增覆盖：OpenCode removed 后列表/状态/历史可读、源端读取/取消禁用、prompt 次数仍为 1；OpenClaw paused 后同类检查、chat.send 仍为 1。
   - 覆盖限制：现有这两条浏览器测试并未遍历 OpenCode paused、OpenClaw removed 及两者真实备份恢复隔离的完整矩阵。相同父组件谓词和读取路径支持代码结论，但不得称该矩阵已实测全过。

2. OpenClaw 打开保存请求已清理来源分页。
   - `personal-openclaw-invocation.tsx:22` 打开请求事件明确执行 setNextOffset(null)，并与旧 history/detail/preview 一起清空。
   - 来源第一页入口固定 refresh(0)，下一页只有 nextOffset 非 null 才显示；busy 时不能切换，旧请求响应不能在正常 UI 切换中重新填回分页。
   - `tests/openclaw/integration/owner-ui.test.ts:10` 先让已派发 A 获得 nextOffset=20，再创建未发送 B 并打开，断言来源下一页按钮消失；返回 A 后继续停止，chat.send 始终一次。覆盖了第二轮确定触发路径。

3. 删除被成果引用的附件已先拒绝；成果删除入口披露全部版本影响并保留文件。
   - `personal-attachments.ts:315–325` 在 IMMEDIATE 事务内校验原 revision/boundary 后，先调用 assertArtifactAttachmentUnreferenced，再删除 refs、更新附件及调用 attachmentErase；GC 和 stopStreams 位于事务成功之后。
   - `personal-artifacts-erasure.ts:23–39` 扫描非空加密版本对象并认证归属，独立于可丢失的 projection 和 mutable state；命中同空间附件即抛 ClientError 409。此拒绝发生在附件/成果内容写入之前，事务不会继续级联或 GC。
   - `personal-artifacts.ts:114–121` 成果删除校验当前 revision 后仅擦除成果/版本元数据；未调用附件删除。`personal-artifacts.tsx:63` 有独立确认，明确说明全部版本、来源、父子关系、验收记录会删除，原始文件仍保留；也有保留成果退出入口。
   - `tests/personal-artifacts.test.ts:122–135` 的 T11.950 覆盖旧文件+新版验收，拒删旧文件后整个 accepted artifact 不变、两版均在、旧附件 hash 不变；明确删除成果后才可删旧附件，新文件仍可读。T11.943 覆盖 projection 丢失；T11.951 覆盖 mutable state 隐藏残留的明确删除。
   - `tests/personal-artifacts-ui.test.ts:37–41` 检查全部版本与文件保留文案、取消确认、确认后详情消失。
   - 覆盖限制：T11.950 直接 adapter 调用验证拒绝及内容保留，不是 HTTP 409 的专门断言；既有 HTTP 测试主要验证成果 delete。未看到“附件 UI 删除旧版本被拒 → 回成果删全部 → 回附件再删”的完整浏览器旅程。源码 ClientError 409 与先检查后写入的路径明确，无据升级为新缺陷。

运行证据边界：读取了 `review2-fixes-2.json`（completed/exit 0）和对应日志（9 files，13 passed，2 skipped），属于既有运行回执。浏览器配置定义 Chromium/Firefox/WebKit 三项目；本次未自行重跑，简要日志也未逐项列出引擎与跳过原因，不能将 skipped 算通过。T11.950/951 本轮核对了测试源码，不将作者的 core 运行说明冒称本 reviewer 独立执行结果。

本轮未读取凭据、未联网、未写仓库、未运行作者命令；仅写本报告。第二轮其他已知产品范围缺项不在本轮授权复验中，也未因此关闭；本报告不支持整个产品、Mac 日用切换或真实 provider 完整验收 green。


## 删除修复有限复验原稿

# 成果删除修复 fresh 只读复验

结论：**RED，1 个 P1 阻塞项仍存在。** 原 state 隐藏密文残留修复在此次独立内存检查中通过，但“先明确删除整份成果，才能删引用附件”的约束没有覆盖资料删除路径。仅评价此次成果删除修复范围，不构成全产品安全结论。

固定候选：`/Users/wangyixiao/WorkSpace/Anyvia-mac-continuation-20261010`。对 `review-candidate-inputs-3.json` 的 295 个文件逐一计算 SHA-256，全部匹配。

## [P1] 删除资料会绕过附件引用保护，隐性擦除整份成果及已验收新版本

主要位置：`apps/gateway/src/adapters/sqlite/personal-vault.ts:649-652`；关联路径 `personal-vault.ts:305-307` → `personal-data-cleanup.ts:18` → `personal-artifacts-erasure.ts:12-18`。本次新增保护只位于 `personal-attachments.ts:319`。

正常可达触发：附件 A 关联资料 R，同时作为成果 X 的旧版本；X 的已验收新版本使用独立附件 B。Owner 删除 R，且 R 是 A 的最后一个资料引用。`deleteOwnerRecord` 调用 `deleteRecordAt`，后者删除引用并直接调用 `attachmentErase(A)`。这一入口没有调用 `assertArtifactAttachmentUnreferenced`，随后 `erasePersonalDataScope({attachmentIds:[A]})` 找到 X，并擦除 X 的全部版本，包括引用 B 的已验收版本。无需 state 篡改、跨空间访问或错误权限代际。

后果：用户只确认删除资料，却不可逆地丢失整份成果的版本与验收 metadata；新版本原始附件 B 虽保留，其成果身份与验收记录已消失。UI `apps/web/src/owner/personal.tsx:308` 使用 `apps/web/src/shared/messages.zh-CN.ts:693` 的记录及派生记录删除提示，没有提示整份成果/全部版本删除。此路径不满足新策略要求的明确 `artifact.deleteOwner` 操作。

独立运行证据：通过 stdin 直接加载当前候选 TS 源码（禁用 tsx cache），SQLite `:memory:` 使用真实 PersonalVault、PersonalArtifacts、PersonalCases。附件 admission 使用合成 metadata，资料引用 fixture 写入与 `PersonalAttachments.link` 相同的 `personal_attachment_refs`；未模拟磁盘字节。

1. 创建 Owner 资料 R、成果 X 的旧版（A）和新版（B），接受新版。
2. 给 R 添加 A 的唯一资料引用。
3. 独立调用新引用 guard 确认其拒绝删除 A。
4. 调用实际 `deleteOwnerRecord`，成功返回；X 的 erased=1，旧版和已验收新版 envelope 均为空。

实际输出：
```json
{"recordDeletionSucceeded":true,"artifactErased":true,"oldAndAcceptedNewVersionEnvelopes":["",""],"directAttachmentGuard":"would reject","fixture":"in-memory; synthetic attachment admission and reference link; no disk bytes"}
```

替代解释已排除：新版本没有引用 A；Owner 边界有效；不是调用内部 attachmentErase 人工构造入口，而是由实际 Owner 资料删除 API 进入；原始附件 B 的保留不能恢复被擦除的成果身份/验收 metadata。资料级删除事务虽保持原子性，但它原子地提交了超出提示范围的成果删除。

建议范围：把引用拒绝约束覆盖所有附件删除入口（包括资料删除最后引用的路径），在同一事务内失败回滚；在删除资料时遇到仍被成果引用的附件，可明确拒绝或按产品规则保留附件及成果，不能静默擦整谱系。补充“资料删除 + 旧附件 + 不同附件上的已验收新版本”的回归。

## 已通过的独立检查

另一个独立纯内存过程实际执行并断言：

- 40 个版本跨 32 条批次枚举；旧版本 state 改为 deleted 并丢失版本投影，显式删除成果后全部 40 个 envelope 清空。
- 隐藏 state 且投影缺失的被引用附件仍被新 guard 拒绝。
- 删除统一空间成果后，另一个空间的成果仍能正常读回。
- 事项删除擦除隐藏 head、隐藏来源版本，以及不再标同一来源事项的后续版本，符合当前整谱系语义。
- 非法 envelope 导致成果删除抛错，personal_objects 全表逐字节 JSON 快照不变，目标成果 revision 仍为 1；事务回滚成立。

实际输出：
```json
{"checks":["40-version pagination with hidden state and missing projection erased","hidden referenced attachment denied","other space retained","case deletion removes hidden head and entire lineage","invalid envelope fails and rolls back"],"result":"PASS","attachmentAdmission":"synthetic metadata stub; no filesystem bytes exercised"}
```

## 指定测试与边界核对

- `tests/personal-artifacts.test.ts:63-72`（943）：检查投影缺失仍拒绝直接附件删除，随后显式删成果再删附件。
- `tests/personal-artifacts.test.ts:122-135`（950）：直接附件删除保留已验收新版本；显式删成果后允许删旧文件且保留新文件。
- `tests/personal-artifacts.test.ts:137-150`（951）：显式成果删除覆盖隐藏版本；事项删除覆盖隐藏 head 和版本。
- 三者均未经过 `deleteOwnerRecord`，不能关闭上面的旁路。
- 对直接成果删除，`get` 仍要求 active head；隐藏 head 会失败关闭，而非返回假成功；事项删除使用残留读取并可清除隐藏 head。
- erasure 的身份字段受 AEAD AAD 及正文比对保护；可写 state 不再作为筛选；事务内同步枚举/擦除没有新增异步 TOCTOU。
- 事项删除 UI 已明确整份成果和全部版本及原始附件保留语义；这项文案不能覆盖资料删除 UI。

未运行：仓库 Vitest 文件（本轮只读要求下采用独立纯内存程序，不创建测试缓存或磁盘附件）；完整 gate、真实附件上传/物理 GC、浏览器、真实服务、凭据、Keychain、网络、备份恢复。没有修改候选仓库；唯一写入为本报告。


## 主处理：复验发现的资料删除旁路

复验 RED 未丢弃。引用保护已从 PersonalAttachments.delete 下移到 PersonalVault.attachmentErase 共同入口；资料删除最后引用也会在同一事务中拒绝并回滚，不能静默擦除成果。新增 UPGRADE.T11.952 使用真实磁盘附件/Vault/成果，验证原资料、引用、成果及已验收新版、权限代次均保持不变，明确删成果后可再删资料。服务与附件 29 项通过；fresh 复验进行中。

`combined-full-gate-10` 不能写为通过：2312 主测试、311 tooling、1 smoke、9 native 通过，Chromium 为 162 pass / 1 fail / 4 skip；T03.422 等待创建丢包提示超时，e2e/API 后置检查及 Firefox/WebKit 未执行。该场景改用已有统一就绪 fixture 并保留诊断，原丢 ACK/幂等断言不变；`cases-readiness` 三引擎 9 项通过。单次失败缺少原页面诊断，不把初始就绪推断称为已证实根因；最终完整 gate 仍需重跑。


## 第四轮引用保护 fresh 复验原稿

# 附件共同删除 guard fresh 只读复验

结论：旧 P1（资料删除绕过 guard，隐性擦除整份成果）在本次有限范围内已关闭；未发现剩余附件擦除旁路，state 残留清理复验通过。但发现一个 P2 回滚副作用：被 guard 拒绝的资料删除仍通知附件删除观察者，导致进行中的附件流被中断。因此不出具“回滚完全无副作用”的 GREEN。本报告不评价全产品安全或完整交付。

候选：`/Users/wangyixiao/WorkSpace/Anyvia-mac-continuation-20261010`。只读核源、自创 SQLite 内存验证；唯一写入为本报告。不执行作者/旧 reviewer 提供的命令，未使用秘密或网络。

## [P2] guard 拒绝后仍通知附件删除观察者，中断无关附件流

位置：`apps/gateway/src/adapters/sqlite/personal-vault.ts:649-652`、`personal-vault.ts:117-120`；行为连接 `personal-schema.ts:219`、`personal-attachments.ts:75-79`。

触发：资料存在最后一个附件引用，附件仍被成果引用；Owner 删除资料，guard 返回 409。`deleteRecordAt` 先 DELETE personal_attachment_refs，数据库 trigger 使 attachment sequence 加一，之后才将该 sequence 保存到 `attachmentMutationSequence`。guard 抛错使 SQL 事务完整回滚；但 `withObservedTime.finally` 用“已经包含未提交引用删除的 before”比较回滚后的 after，两者不等，于是误执行 onAttachmentDeletion。

真实观察者绑定为 `stopStreams(); collectGarbage();`；stopStreams 中断全部 active controller 并关闭下载流。于是一次明确拒绝的删除请求仍会打断其他附件上传/下载。未观察到业务表数据损失；GC 会按已回滚后的数据库判断现有文件，不能把本项描述成成果或附件数据被误删。

独立运行证据：自创内存 fixture 使用真实 PersonalVault、PersonalArtifacts、PersonalCases；合成附件 metadata/admission 和对应引用表，无磁盘附件。父资料带普通附件，派生资料带成果旧版附件，成果已验收新版使用另一个附件。删除父资料在先处理普通附件后才因成果附件拒绝。所有 SQLite 业务表（排除设计上在事务外更新的 personal_vault_clock）逐表序列化快照完全不变，authority boundary 不变，已验收成果完全相等，但删除 observer 计数由 0 变 1。随后把旧版 state 改为 deleted 并删除投影后再次请求，仍正确拒绝、业务表不变，但 observer 再次增加至 2。

替代解释：fixture 在登记 observer 之前完成所有初始化；计数在删除抛错后立刻读取；未执行实际成功附件删除；不是 lock/dispose 通知。事务 rollback 本身成立，缺陷在 finally 的内存序列快照及提交判断。

建议：在本次操作首次修改引用表之前记录序列，或显式以成功提交状态控制通知。补充拒绝后 observer/active stream 不被触发的回归。当前 T11.952 验证 objects、refs 和 authority，但没有验证 observer，因此不覆盖此项。

## 通过的范围

- 全 gateway 源码检索中 `attachmentErase` 的两个调用处为 PersonalAttachments.delete 和 PersonalVault.deleteRecordAt，两者均进入共同 guard，事务内 guard 先于 data scope 清理。
- PersonalAttachments.delete 的 stopStreams/removeBlob 位于事务调用成功返回后；该直接删除路径因 guard 抛错不会执行这些后续动作。
- guard 扫描全部非空成果版本 authenticated namespace，不依赖可写 state 或版本投影；按附件 UUID 比较。
- 资料级级联删除途中拒绝时，所有业务表、引用、authority、旧版和已验收新版保留；先前已经处理的普通附件也回滚。
- 隐藏旧版 state 且移除版本投影后，资料删除和直接共同入口均拒绝；显式删整份成果后，资料级联删除成功，新版本对应原始附件仍 ready。
- 40 个成果版本跨 32 条分页，全部 state=deleted 且所有版本投影移除；显式成果删除仍清空全部 40 个非空 envelope。
- 事项删除仍擦除隐藏的成果 head 和 version，未被新 guard 阻断。

成功运行原输出：
```json
{"dataRollback":"PASS","hiddenGuard":"PASS","explicitDeleteThenRecord":"PASS","fortyHiddenVersions":"PASS","hiddenCaseErasure":"PASS","failedDeletionObserverCalls":2,"fixture":"memory SQLite; synthetic attachment metadata; no disk bytes"}
```

运行过程：首次 fixture INSERT 占位符数错误，在任何断言前失败；修正 fixture 后第一次断言失败正是上述 observer 实测异常；将该现象作为待核事实重新验证后，上述所有断言和计数核验通过。未将失败伪称通过。

## 覆盖限制和候选标识

未运行仓库 Vitest/core29/完整 gate；作者 core29 结果不作为本报告独立运行结论。T11.952 只作源码核对。未验证真实磁盘附件、GC、浏览器/HTTP、真实流传输、真实服务、网络、凭据、Keychain、恢复备份。运行中断的后果来自实测 observer 触发与源码连接；未实际启动下载/上传。

审查结束时关键文件 SHA-256：

- personal-vault.ts: `81b0967574b745f64360137eda021bf74c857c92d79f9413e879ce5bef7a4f42`
- personal-attachments.ts: `664bbf399090a354ade6b029d749a5da740fc11fbb00c572defa8ff75a0ff011`
- personal-artifacts-erasure.ts: `02d17dc1ab3ba18eb61acf0d05e147e0d2a23eebcaadfbf94dad90768c47cc04`
- tests/personal-artifacts.test.ts: `be99531a34c153c80e69a047095c48c61c61fd283b8f65dba44f7759ab3fd4e8`


## 第五轮事务观察者 fresh 复验原稿

# 附件删除回滚误通知 P2 fresh 只读复验

结论：在本次限定复验范围内，旧报告 review4 的 P2「资料删除被成果 guard 拒绝后误触发附件删除观察者」已关闭。独立内存运行确认拒绝回滚不通知，成功提交的级联附件删除仍通知一次，且通知发生在事务结束之后。未发现该项剩余阻断；本结论不代表全产品 GREEN 或完整交付。

候选：`/Users/wangyixiao/WorkSpace/Anyvia-mac-continuation-20261010`。基线 HEAD：`b14e5b1043fd31a820ef362b4643e7fbab114c07`；候选含工作区修复，以下 SHA-256 才是本项文件指纹。复验仅核对指定修复与对应测试，不展开新审查。仓库只读，唯一写入为本报告；无网络、凭据或磁盘附件写入。

## 源码核对

- `apps/gateway/src/adapters/sqlite/personal-vault.ts:644-645` 在 `for (const recordId of deleted)` 前保存 attachment sequence，此前本操作只读取记录及构建级联集合，尚未执行引用 DELETE 或 attachment UPDATE。
- 引用删除 trigger 与附件更新 trigger 均在同一 SQLite 事务中推进 `personal_attachment_state.sequence`。guard 抛错后事务回滚到此前 sequence，`withObservedTime` 的 finally 在 `117-120` 比较相等，不通知；成功删除保留 sequence 变化，因此继续通知。
- finally 在比较前把内存快照复位为 null；独立重复拒绝以及后续成功/失败操作验证没有遗留快照造成下一次幽灵通知。
- `personal-attachments.ts:75-79` 的真实 observer 仍绑定 stopStreams 和 collectGarbage；此次修改没有改变成功删除的观察者连接。

## 独立运行证据

自创 Node/tsx 内存程序，直接导入候选 PersonalVault，使用 better-sqlite3 `:memory:`；不执行作者或旧 reviewer 提供的命令。创建父资料普通附件、派生子资料成果附件，附件 metadata 通过真实 vault 加密写入，使用真实 SQLite refs/attachment triggers；成果版本采用最小 authenticated namespace 合成 fixture，经过真实 guard 读取。这样父资料的普通附件会先进入删除路径，子资料随后触发成果 guard，覆盖中途拒绝而非只在首次操作前拒绝。

独立断言全部通过：

1. 连续两次 Owner 删除父资料均因“仍被成果引用”拒绝，observer 计数始终为 0。
2. 每次拒绝后全部业务表逐表快照、附件 sequence、authority boundary 完全不变。快照排除 SQLite 内部表及设计上在事务外推进的 personal_vault_clock。
3. 仅移除合成成果版本 guard fixture 后，重复同一 Owner 删除操作成功；父子资料均删除，两个附件 state 为 deleted、envelope 为空、refs 为零；observer 恰好触发 1 次，回调时 db.inTransaction 为 false。
4. 再次删除已经删除的资料被拒绝，以及随后删除无附件资料，都没有额外通知。

成功原输出：
```json
{"rollbackAttempts":2,"rollbackObserverCalls":0,"allBusinessTablesRollback":"PASS","authorityRollback":"PASS","successfulCascadeObserverCalls":1,"notificationAfterCommit":true,"postFailureAndNoAttachmentNoGhostEvent":"PASS","fixture":"memory SQLite, encrypted synthetic attachment and artifact-version metadata, no disk bytes"}
```

运行记录：第一次 fixture 初始化调用 writeCaseObject 时遗漏所需事务，初始化阶段报 409，尚未进入任何复验断言；修正自创 fixture 为事务内写入后，完整运行退出 0。该首次 fixture 错误不是候选产品失败，也未计为通过。

## 仓库回归测试核对与覆盖边界

`tests/personal-artifacts.test.ts:150-173` T11.952 使用真实磁盘附件 fixture，在已验收新版附件下载 iterator 首次 yield 后暂停，执行会被旧版成果附件 guard 拒绝的 Owner 资料删除；检查 objects 快照、authority boundary、observer=0、AbortSignal 未 abort、同一 iterator 正常结束，并检查成果及引用保留。后续删除成果再删除资料仍成功。

该测试源码针对旧 P2 有有效捕获条件：旧实现会通知，从而同时使 observer 计数和 signal 断言失败。测试的新版文件只有 “new accepted source” 一块，首块已经交付全部字节，后续 next() 只验证正常结束；不能据此宣称已覆盖多块流中余下数据持续读取。此限制不阻断本次 P2 关闭，因为 observer=0 和 signal 未 abort 直接覆盖误通知。

本次未运行仓库 Vitest/T11.952、core29、完整 gate，未独立执行真实磁盘下载/GC/HTTP 或多块流。真实磁盘回归仅核源码，独立运行证据只限内存数据库的事务、通知与成功删除路径。成功删除的 observer 行为由自创断言补足，不能将作者测试结果当作本报告的运行证据。

## 文件 SHA-256

- `apps/gateway/src/adapters/sqlite/personal-vault.ts`: `25659b87aa91da741cf800cedaa840d090521c2d9d55268abbcc263447bc763a`
- `apps/gateway/src/adapters/sqlite/personal-attachments.ts`: `664bbf399090a354ade6b029d749a5da740fc11fbb00c572defa8ff75a0ff011`
- `apps/gateway/src/adapters/sqlite/personal-artifacts-erasure.ts`: `02d17dc1ab3ba18eb61acf0d05e147e0d2a23eebcaadfbf94dad90768c47cc04`
- `tests/personal-artifacts.test.ts`: `82f713196f6a126b6d591cb82eb1a73a290fd1d5af1637b43855b5931c0cf371`


## 主处理：事务回滚修复与当前门禁

第四轮发现回滚错误触发附件观察者。已将 attachmentMutationSequence 的基准捕获提前至删除引用之前；失败事务不通知观察者，避免中止无关下载。T11.952 同时验证资料/引用/成果/权限回滚、零观察通知和实际单块下载继续完成。29 项成果与附件服务测试、类型检查通过。第五轮 fresh 只读复验确认两次拒绝均零通知且回滚，成功删除通知一次。此结论仅关闭上述局部缺陷。

`combined-full-gate-11` 完整主门禁、API 索引、Firefox/WebKit 退出 0：Node 2313 pass / 55 skip，tooling 311，smoke 1，native 9，Chromium 163 pass / 4 skip，Firefox+WebKit 272 pass / 22 skip。该轮早于观察者基准修复。

最终源码上的 `combined-full-gate-12` 退出 1：主服务、工具、smoke、native 通过；Chromium 162 pass / 1 fail / 4 skip。失败为 T03.609 保存委托草案等待超时；截图明确显示原话为空，浏览器 required 校验阻止提交，未证实后端保存故障。测试补充初始委托列表及后续 vault 读取的就绪等待、填写后精确值断言、表单有效性及请求诊断。`mandate-readiness` 三引擎 3/3 通过；输入丢失根因尚未独立证明，不将此次补验称为所有间歇失败根因关闭。


## 最终本轮检查

最后观察者修复后的 `combined-full-gate-13` 完整门禁、API 索引、Firefox/WebKit 退出 0；计数与精确制品证据见 mac-reviewed-candidate-results.json。Apple 已接受 App/DMG 公证，但独立审查仅关闭报告列明局部问题，完整产品缺项及真实验收条件不因此关闭。
