# 可选管理面补齐

> 2026-09-27 整合更新：Owner 管理从 `/owner` 进入；普通 `/` 设备页不读取 Owner token。以下实施记录保留当时日期，现行入口以 architecture-delivery.md 和本轮主线核对为准。

本轮在现有 Web OWNER 管理面上增量实现，承接 09-20 用户授权；取代早期讨论中“尚无管理面、等 full-v1 收口再做”的状态判断，不替代 r7 真实设备与七天日用验收。

## 范围与语义

- 汇总已配对设备、配置中的 Provider 与已经观测到的 AI 来源；配置、配对、连接和健康分别展示，未观测不能写成在线。
- 设备 Disable/Enable 保留身份、凭据和授权；禁用立即阻断查询、输入、同步、推送与子设备授权，恢复无需重新批准。Revoke 仍为不可复用旧凭据的撤销。
- AI 来源按 source_id 暂停接收新的任务观测（覆盖同源各实例），不停止外部 Agent，不删除历史或停用独立的用量采样。只管理已观测来源，不把静态 ai-* 盘点假装成可控制连接。
- 可视化编辑设备 scopes 与现有 query grant；显示 legacy/explicit 差异、历史授权及精确来源 key。不提升设备 auth_class，不绕过父子约束；保存后失效旧会话/同步游标。
- SQLite 保存管理开关与审计，不从浏览器修改 YAML/env。新管理 API 仅 owner 可用，设备公网入口仍默认不开放它们。
- Console 无需打开或解锁；已配对设备继续按既有默认权限工作。新增 AI adapter、配置密钥向导与原生客户端界面不在本轮。

## 验收与门禁

1. 隔离网关 API 测试：非 owner 被拒；清单不泄漏凭据；停用/恢复、持久化、撤销不可被启用绕过；子设备与 WS/HTTP 均受控；停用来源拒绝新观测，其他来源不受影响。
2. 权限测试：scope/查询范围收缩即时生效，非法 scope 与子设备扩权拒绝；失效表单不覆盖新授权。
3. 浏览器交互：清单、停用/恢复、权限表单、来源控制可操作；锁定管理面后收件箱仍可用；保存桌面与窄屏截图作视觉自检。
4. 定向测试后跑 `pnpm gate`（lint、typecheck、单测、Chromium、e2e、build），以及 `git diff --check`。本轮自检不称独立验收，不部署、改真实凭据或 commit。

## 本轮实现与验证（2026-09-20）

本地候选已落盘，入口仍为设置 → OWNER 管理面 → 设备。管理开关持久化于 SQLite；暂停用 HTTP 423 与既有 WS `authorization_changed` 语义，避免临时暂停删除客户端凭据。管理接口拒绝过期授权版本；源码/API/隔离 Chromium 交互已自检，没有部署或真机升级，也没有独立验收。

命令与本会话结果：

- `pnpm exec vitest run tests/management.test.ts tests/query-authorization.test.ts tests/device-ingress.test.ts tests/device-relay.test.ts`：首轮 4 files / 18 tests passed。随后增加持久化重开、旧游标与重新配对断言，包含于下面的全量测试。
- 改动文件 `pnpm exec eslint` 与 `pnpm typecheck`：exit 0。
- `pnpm test`：60 files passed / 1 failed，1214 tests passed / 1 failed。唯一失败 `tests/firmware-theme.test.ts:72` 断言旧名 `Octoooo Tab5`；本会话 `git show HEAD:tests/firmware-theme.test.ts` 和 `git show HEAD:firmware/tab5/main/octo_ui.c` 已确认 HEAD 的测试仍用旧名而固件已用 `Anyvia Tab5`，未修改它们。
- `pnpm test:browser`：Chromium 2 files / 46 tests passed，含停用/恢复原身份、来源开关、可视化权限保存和管理面锁定后继续收消息。桌面 1360px 与窄屏 390px 截图已查看，窄屏无水平溢出。
- `pnpm e2e`：`status=passed`，实时显示 21ms、已读收敛 6ms、关闭收敛 4ms，离线重连收敛 true。
- `pnpm build`、`git diff --check`：exit 0。
- **完整 `pnpm gate` 未通过**：lint 停于已有官网制品 `artifacts/anyvia-site-candidates/signal-v1/app.js` 的 65 个错误及已有未提交助手改动 `src/assistant.ts:655` 的未使用 `now` 参数，共 66 个错误。本轮没有改动这些文件或降低门禁。其余步骤另行运行，结果如上；不得据此称整体 GREEN。

完整命令日志与 runner 退出码存于 gitignored `artifacts/management-console/checks/`；桌面/窄屏图为 `artifacts/management-console/chromium-{desktop,mobile}.png`。浏览器与 API 使用临时 SQLite/本机随机端口；原生实体暂停/恢复未现场测试。工作区原有助手、品牌、安卓智慧屏等改动保留，候选未 commit。
