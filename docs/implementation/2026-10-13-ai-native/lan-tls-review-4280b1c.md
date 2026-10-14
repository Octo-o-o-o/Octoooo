# LAN TLS 固定候选独立验收

- 日期：2026-10-13；review / accept，fresh 只读独立子会话。
- 候选：`4280b1c0f2649324102b323fc80e6c9ae0dd76e2`，检查前后 HEAD 相同、工作树干净；本报告是唯一新增文件。
- 结论：**GREEN（仅本次限定源码与兼容转发范围）**。未发现具有可触发路径的阻塞问题。该结论不表示完整 PLAN、Mac 部署、GM800 真机或完整语音业务验收完成。

## 覆盖与证据

1. `scripts/lan-device-policy.mjs:3-17`：22 个方法/路径组合采用精确匹配；个人入口限 input POST、catalog/summary/artifacts GET，speech ID 限 32 位小写十六进制，租约动作限 start/renew/cancel/playback。Owner 路径、不同方法、额外路径段、绝对 URL、双斜杠和编码路径不进入转发分支。
2. `scripts/lan-device-tls.mjs:19-24`：先检查原始 request target，后构造上游 URL；放行路径固定以单个斜杠开始，查询串不能改变 URL origin。Authorization 与设备身份头沿用原请求，Host 被固定为配置上游，未注入任何 Owner 或设备凭据。独立 Node 检查覆盖全部 22 个路由、五类查询串、十类路径扰动、六类禁止方法及 Owner 路径，输出：`{"allowedRoutes":22,"assertionCases":468,"upstreamEscapeFound":false}`。每个放行 URL 均断言 origin 等于配置上游且 pathname 保持对应允许路径。
3. `tests/lan-device-tls.test.ts:12-74`：实际 TLS helper + HTTP fixture 验证个人和 speech 转发、POST body/Authorization 保留、Owner/额外路径拒绝且未到达 upstream。该 fixture 自身不验证 Gateway 鉴权。独立读取 `/tmp/anyvia-lan-tls-check-01.log`，SHA256 为 `069b2a784f3324ba63ffe4f82023b176b89714cd68ebb2d916f04e52cc102c75`，与提供值一致；原输出为 `Test Files 2 passed (2)`、`Tests 4 passed (4)`、`Duration 12.88s`。日志位于 WSL，但内容显示运行目录 `C:/WorkSpace/Octoooo-ai-native-delivery`，不能将存储位置作为 Linux 原生平台测试证据。日志未嵌入候选 SHA；这是已核对内容和摘要的父级运行证据，不冒充 reviewer 独立重跑 TLS 测试。
4. Gateway 权限追踪：`apps/gateway/src/gateway.ts:392-401` 原生 device listener 先 allowlist 再 requireDevice；兼容 helper 转发到普通 HTTP listener，因此还独立追踪后者的路由鉴权。`apps/gateway/src/gateway/protocol-adapter.ts:387-390` 给全部个人设备 handler 传入 `requireDevice(request,"activity:view")`；`:1373-1392` 校验 bearer、设备 ID、token hash、吊销、暂停、active 和 scope。个人 input handler 在读 body 后重验身份；catalog/summary/artifacts 在返回前重验设备和授权；Owner 分支另用 Owner token，未由 helper 放行。
5. Speech 权限追踪：`apps/gateway/src/gateway/protocol-adapter.ts:1280-1323` 按路由构造 device actor 并 requireDevice；`apps/gateway/src/gateway/presentation-http.ts:17-21` 区分 Owner/device actor，`:46-77` 将设备 ID/actor 传至业务层。`apps/gateway/src/modules/presentation/application/service.ts:469-519` start/renew 检查授权、代际及 fence 状态，cancel/playback 通过 ownedJob 限定设备；`:522-534` 音频及 envelope 通过 authorizedJob；`:841-849` 重验来源、版本、有效期和策略，`:862-866` 禁止跨设备 job。新增转发未绕过这些检查。
6. 独立运行 `pnpm exec eslint scripts/lan-device-policy.mjs scripts/lan-device-tls.mjs tests/lan-device-tls.test.ts`：退出码 0，无诊断。

## 实际边界

仅验上述三份文件及必要 Gateway 权限调用链；候选中 `surfaces/linux/display/src/app/main.cpp` 不在本次范围。未连接硬件、未部署、未推送、未改源码。当前 Windows PATH 未提供 openssl，因此本会话未独立重跑两份 TLS 测试，也未把父级测试日志视为新真实 Gateway + helper 端到端鉴权测试。对范围内权限结论采用源代码调用链检查，对转发目标构造补充了独立可执行断言。未提出推测性发现。
