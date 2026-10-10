# 日用节点实际切换

2026-10-11 04:27 Asia/Taipei 已完成原 LAN 节点切换；随后恢复并完成部署后核验。当前安装 `/Applications/Anyvia.app` 是最终 source-7 的相同 644 文件/符号链接制品，完整树哈希、Developer ID deep/strict 签名和 staple 验证通过。

- 原 LaunchAgent `com.octoooo.gateway` 从旧 PID 1371 切至 PID 51196；仍由 launchd 管理。程序改为 App 内 Node 22.23.2 与 `gateway/runtime/service.mjs`。原工作目录、环境条目和实际 `.env.ai-passport` 配置路径保留。
- 原监听端点 `http://192.168.31.132:8788` health 200；未授权 Owner 请求 401。通过回环源地址向原 LAN 监听器核验 HMAC，证明沿用私有配置里的原 Owner 身份；没有放宽本地身份接口的 403 边界。
- `/owner` HTML 按现有 `static.ts` 前缀/meta 变换后与安装包一致；其 JS 响应与包内文件逐字节相同。不会展示旧 checkout 网页。
- `lsof` 确认数据库只有新 PID 一个持有者。原 writer 在备份前已退出、数据库无打开句柄；备份 SQLite/1832 条事件/合同/加密附件清单通过验证，保留 365 配置没有删除任何历史备份。
- 旧 App、旧 LaunchAgent、旧 gateway dist 735 文件与旧 Node/入口哈希已保留。私有恢复目录为 `<TOOLS>/daily-cutover-20261011-042743`，其中 `RECOVERY.md` 给出回退边界。不要将该目录当临时文件清理。原 checkout 已有用户改动未覆盖；环境文件、Keychain 和 provider 账户文件未复制。
- 三份私有安装配置位于 `Library/Application Support/Anyvia-managed-runtime`：Grok 使用已验 pin 的受控运行时并引用原父进程凭据文件；Claude/OpenCode 配置离线诊断，尚无真实模型凭据绑定。本次切换未触发新模型调用、自动批准连接或初始化第二个节点。

## 失败与恢复

第一次预检假设 `.env`，实际 LaunchAgent 为 `.env.ai-passport`，断言在停服务/安装前拒绝；重新读取实际配置后继续。第二次 runner 完成备份、安装、启动并获得健康响应，但外置校验器先遇短暂 fetch timeout，后又使用 LAN 源地址请求仅回环可用的身份接口，并将经过正常资源重写的 HTML 与原文件直接比较。这些校验失败保留，不算通过。

随后仅修外置校验器：身份核验绑定 `localAddress=127.0.0.1`，HTML 验证使用源码中既有两项变换，并继续要求 JS 字节完全一致。原新进程不重启、不重复迁移，补完单 writer、配置保留和制品完整性核验后，状态记为 `running_verified`。原 runner exit 1 与恢复后实际通过分别记录。

## 范围

这是本机安装和原 LAN 节点日用切换，不是远端设备全量部署、GitHub release 发布、真实云账号/供应商全旅程或长期稳定性证明。桌面独立 home 未初始化；没有把原 LAN 节点悄悄变为第二个本机节点。物理 iPhone 仍锁屏，隔离签名 IPA 保留，未安装。

## 安装后独立核验

fresh 只读 reviewer 通过实际 launchctl/lsof、644 条 App 内容、codesign/stapler、health/Owner HTML/JS 响应与回退材料元数据复核，范围内 PASS。Owner HMAC 引用主持既有报告，未再读取凭据；备份只核元数据，未对真实备份执行恢复演练。完整报告见 daily-independent-review.md。
