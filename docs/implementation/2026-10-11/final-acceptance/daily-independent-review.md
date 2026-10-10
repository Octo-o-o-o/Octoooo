# 实际日用切换独立只读核验

结论：PASS（限定于本次 Mac 日用运行切换）。可声称“最终签名 App 已安装，原日用 LaunchAgent 已切换至包内运行时，当前进程及公开服务响应已独立验证”。未发现阻断此限定结论的问题。不能据此声称 5 人 7 日、真实云模型或全部物理设备验收通过。

核验日期：2026-10-11（Asia/Taipei）。候选：9285a35；交付目录 architecture-delivery-01pHYi。本次没有重新核验 Git push 或 source7 原生验收，它们是主持提供的上游事实。

## 独立实测

- `ps` 与 `launchctl print` 均确认 PID 51196，父 PID 1，启动时间 2026-10-11 04:27:47，state running，last exit code never exited。入口为 `/Applications/Anyvia.app/Contents/Resources/node/bin/node` 加包内 `gateway/runtime/service.mjs`。
- `lsof` 确认 PID 51196 同时监听 192.168.31.132:8788 与 127.0.0.1:8788；对原 SQLite、WAL 与 writer-lease 文件枚举出的持有 PID 唯一为 51196。这是当前单 writer 的进程证据，没有打开或查询数据库内容。
- 工作目录仍为 `<HOME>/WorkSpace/Octoooo`。当前 plist 与保留旧 plist 比较：所有原环境条目值未改、无删除；DOTENV_CONFIG_PATH 保持一致。新增三个 key：ANYVIA_ACP_CONNECTIONS_FILE、ANYVIA_CLAUDE_MAC_SCOPE_FILE、ANYVIA_OPENCODE_MAC_SCOPE_FILE。因此可说“原有环境条目保留”，不宜说整个环境字典完全相同。未输出任何环境值或凭据。
- 安装 App 与最终包 desktop/Anyvia.app 的 644 个文件／链接条目逐项比较完全一致（普通文件 SHA-256、权限及符号链接目标）；差异 0。
- `codesign --verify --deep --strict` 通过；`xcrun stapler validate` 通过。
- LAN `/health` 返回 200。`/owner` 返回 200，HTML 与安装文件经 static.ts 定义的资产前缀和 embedded-gateway meta 两项转换后逐字节相等。
- `/owner-assets/assets/owner-Blh9rUmy.js` 返回 200，6,271,227 bytes，与安装文件逐字节一致；SHA-256 为 6ea3ada9d49c22dc4faf609e33f508a02eef5940d7da344fdfd2eded39593579。
- 核验过程中最初探测了不正确的 `/owner/` 与 `/owner/assets/...`，均为 404；依据实际 static.ts 路由改用上述正确地址后通过，不作为运行故障。

## 报告证据与恢复边界

- 读取 state.json、live-verification.json、rollback-runtime.json、RECOVERY.md。原 Owner HMAC 证明与未认证 401 仅由现有 live-verification.json 证明，本 reviewer 未重新使用凭据或执行身份请求，故不得表述为 reviewer 独立复验了 HMAC。
- previous/Anyvia.app、previous/com.octoooo.gateway.plist、previous/gateway-dist 以及恢复说明均存在。旧 plist SHA-256 与记录相符：fb707e0ab4c5db2f080282c907fc843ccebe00373c77c0c6dd25151c3b228503。
- 原 Homebrew Node 文件仍存在，SHA-256 与 rollback-runtime.json 相符：fd54a31ecde6bd2f3da179e26d6fdbc4bb077cd0a3a8037e236eee569d21c4d3。
- backup manifest 存在；其列出的 6 项文件均存在且 stat 字节数匹配，包括 SQLite、events、三份 contract 与 devices.yaml。manifest 记录 1,832 个事件、无截断记录。本次严格只核 metadata，没有读取 SQLite/events 正文或重算其内容哈希；备份内容校验采用既有 verified 报告，未实际执行恢复。
- 回退前必须停止新 writer、保留后续写入的故障快照，并配合停机前原数据与旧运行组合恢复；不能仅换回旧二进制。prepare-restore 是隔离恢复且撤销旧令牌，不等价于原节点无缝回退。旧依赖完整性与完整恢复演练不属于本次实测。

## 保留的失败事实及未验范围

首次预检误把实际 .env.ai-passport 当成 .env，在停机／安装前拒绝。第二 runner 已安装并启动，但 postcheck 先遭 fetch timeout，继而遇到身份仅 loopback 可验证、HTML 经 static.ts 重写而断言不适配的问题。主持修复外置验证器，在同一新 PID 上恢复通过；本次看到 PID 51196 自上述启动时间持续运行，无重复切换证据。以上经过来自切换记录，并非本 reviewer 现场观察。

本次仅执行自写只读检查与公开 GET；未改服务、配置或产品文件，未读取 .env、Keychain 或 provider 账户，未访问真实 SQLite 内容，未发送消息或模型调用，未跑测试套件。未验 5 人 7 日、真实云模型、全部物理设备、重启后恢复及灾难恢复演练。
