# 产品与 onboarding 增量审查：个人资料

审查时间：2026-10-09 19:15 +08:00。审查者：独立子任务 provider_research。范围为当前 Owner 个人资料 UI、vault HTTP、空间导出；这不是最终四路交叉验收，也不是完整 onboarding 验收。未修改生产代码。

## 结论与新增发现

当前隔离 Chromium 主旅程通过，能够诚实展示候选、冲突、本节点删除、明文导出以及未接通的范围。2026-10-09 19:25 +08:00 增量复核：PROD-INC-01 已修并有真实丢失响应回归，PROD-INC-03 已展示连接节点；PROD-INC-02 已明确提前告知，但草稿恢复能力仍未完成。以下保留初始发现及修复状态。

| ID | 等级 | 发现与证据 | 最小处理与状态 |
|---|---|---|---|
| PROD-INC-01 | P1 | 初始 `save()` 每次提交生成新 `source.eventId`，POST 已提交但响应丢失后重试可重复创建资料。 | **已修，回归通过。** 当前草稿使用稳定 `draftEvent`，服务端相同来源/输入返回原记录，异内容 409。`UPGRADE.T02.204` 实际提交 POST 后丢弃 ACK，再点保存只保留一条记录；`UPGRADE.T01.103` 补充原记录一致性与异内容冲突断言。 |
| PROD-INC-02 | P2 | 隐藏页面调用 `clearSensitive()`，未保存 draft 被清空；初始提醒没有在已解锁编辑页明确说明草稿丢失。 | **告知已修，恢复能力未完成。** 页面现在持续展示“未保存内容仅在当前页面内存中。切到后台、锁定或离开页面会清除，请先保存”；保持隐藏清理的安全行为。加密草稿恢复仍是明确未完成项，不能以提醒替代。 |
| PROD-INC-03 | P2 | 初始页面只称“本节点”，没有展示连接 Gateway 和节点标识，不能辨认资料所在节点。 | **已修，源码已复核。** “当前资料节点”展示 `client.base` 与 `vault.nodeId`，明确资料在该网关且不代表同步或异地备份。未声称数据库物理路径或备份目标已经验证。 |

## 已执行验证

运行：

```powershell
& 'C:/Users/satan/AppData/Roaming/fnm/node-versions/v22.23.2/installation/node.exe' node_modules/vitest/vitest.mjs run --config vitest.browser.config.ts --project chromium tests/personal-vault-ui.test.ts --maxWorkers=1
```

2026-10-09 19:14:22 开始，8.41 秒完成，1 文件、1 测试通过。测试 ID：`UPGRADE.T02.104 owner UI uses real encrypted gateway for records, candidates, spaces, export and lock races`。使用独立临时 Gateway、真实加密 SQLite 和隔离 Chromium，不接触日用实例。该运行是现有旅程，不是新增缺陷的专门回归。

该旅程实测覆盖：初始化双输口令、Owner 新建资料、真实 HTTP 注入模型候选、候选不进入上下文、本人确认、冲突确认被拒绝、编辑、两步删除、空间切换、明文 JSON 下载明确同意与 `recoveryPackage:false`、迟到 records 响应不恢复锁定后明文、错误口令、浏览器存储无口令/正文、390px 无横向溢出、桌面截图以及无页面异常。

截图为 `test-results/personal-vault-ui/mobile.png` 与 `desktop.png`。本次已目视检查 mobile：控件和正文可读，单列布局、44px 操作目标、导出警示与候选/来源入口可见。桌面截图由测试产生，未据此声称所有尺寸或真实手机验证通过。

验证偏差也保留：先误用 `--project node`，因该项目排除浏览器测试返回 No test files found，之后以上正确命令通过。额外尝试以纯 tsx 启动现有 `r6Gateway` 做 POST 响应丢弃复现，启动被既有 private-fs 临时目录 ACL 校验以“持久化目录权限过宽”拒绝；没有绕过 ACL，也没有把该尝试计为通过。此为早期尝试，后续正式测试已补足 ACK 丢失回归。

### 修复验证补记（19:25 +08:00）

独立复核了当前 `tests/personal-vault-ui.test.ts` 的 `UPGRADE.T02.204`：Playwright `route.fetch()` 让 POST 到达真实 Gateway 并断言 201，再 `route.abort("failed")` 丢弃浏览器 ACK；真实读取 API 确认已存在一条记录，待按钮恢复再点击保存，之后读取仍只有一条。此旅程断言的是真实存储记录数量，不是 mock 成功响应。`tests/personal-vault-gateway.test.ts` 的 `UPGRADE.T01.103` 另外断言相同来源重复请求响应 `toEqual(saved)`（包含同 ID）、总数为 1、同来源不同正文返回 409；浏览器旅程本身未单独比较重试前后的 ID，因此不夸大该断言。

已读取正式证据：`test-results/complete-upgrade/20261009T112318243852Z-personal-lost-ack-browser/result.json` 及 `output.log`。执行从 2026-10-09 19:23:18 至 19:23:29 +08:00；2 个文件、2 个测试通过，19 个被过滤跳过。第二条是同时执行的 PWA 修复测试，不将其计作个人资料的第二条旅程。`exitCode:0`、`result:pass`、`sourceChangedDuringCheck:false`、`artifactChangedDuringCheck:false`。本轮是复核现有正式证据和当前源码，没有重新运行或生成新的通过记录。

## HTTP 与产品边界检查

- `personal-http.ts` 先验证 Owner；锁定资料读取由 vault 返回 423。UI 在失败后回读状态、远端锁定轮询及客户端失效时清理敏感状态。轮询为 8 秒，不等于跨设备即时通知。
- Owner 响应及客户端 fetch 均使用 no-store；此次没有发现将正文或口令写入 localStorage/sessionStorage 的路径。离开页面清除渲染状态不等于锁定整个节点，当前文案已区分。
- 候选术语明确写明“尚未用于上下文”，冲突也不会进入预览；预览文案明确不发送给 Agent、不新增披露授权。没有将模型推断冒充本人原话的新增 UI 文案。
- 导出是当前空间可读 JSON，含来源、版本及正文；候选和过期资料也可包含。明确提醒不加密、不是完整恢复包，并要求本机下载同意。未将下载动作误报为恢复验证完成。
- 删除文案明确说明派生记录删除、旧来源抑制，以及外部副本/已下载文件不会被删除；不存在“所有外部副本已抹除”的新增承诺。
- 当前 UI 明确备份未配置、外部 Agent/首次接入/多设备流程尚未接通。上述未实施能力是已知范围，不将其重复归类为本次新增漏洞，也绝不据单条旅程标 onboarding 或升级整体 passed。

## 后续复核入口

本轮保存丢失 ACK、提前清草稿提醒及节点位置说明的修复已有上述证据。加密草稿恢复、完整 onboarding、新增 Agent 生命周期、真实产品官方接入、恢复、多设备和真实设备验收仍需各工作包独立证据；本报告不据此宣布整体验收通过。
