# OpenClaw macOS 受控执行证据（2026-10-11）

候选软件链通过：官方 OpenClaw 2026.9.9、官方独立 Node 26.8.2 Darwin arm64、macOS sandbox-exec、完整依赖快照、原生 protocol 4 签名握手、原生事项会话与完整回复/history。模型对端是本机合成 TLS 服务，凭据也是合成值；没有读取供应商账户或执行付费请求，不能视为账户实网验收。

- `native-tests.log`：8 文件、10 测试通过；未跳过。
- `native-runner.json`：有界 runner 的真实退出码、耗时及日志 hash。
- `runtime-provenance.json`：Node tar 对官方 HTTPS SHASUMS 的比对结果、实际可执行文件 pin、npm lock hash 和完整依赖闭包 hash。未声称校验 PGP 签名。
- Node 22 被官方 OpenClaw runtime admission 拒绝，因此仅为这个 scope 使用独立 Node 26；未升级项目或全局 Node。

实际覆盖：

1. `T11.999`：受控官方进程建立签名连接；错误本地 relay 凭据拒绝；单次已绑定写守卫触发一次真实原生模型请求；合成 TLS 原文通过原生事件、终态和 history 返回；原始供应商凭据只留宿主。
2. `T11.998`：同一 pin 过的 Node 实际创建 detached 子进程，系统 PGID 与主进程不同，且忽略 SIGTERM。lsof 按本 scope 独占可执行文件的 text 映射识别子进程，强制结束后确认无映射、无进程组才删除快照。替换 executable inode 后拒绝清理并保留目录；保留目录计入 8 个实例容量，不能重新分配绕过失败。测试对自己记录的 PID 执行了明确恢复。
3. `T11.995–997`：快照与源文件独立；源变更、额外输入、错误 pin、逃逸 symlink、中止拒绝；配置仅允许固定字段；祖先目录只授予精确 metadata 访问；单 listener 与单 relay endpoint 规则不变。
4. `T11.990–994`：既有 Claude/OpenCode 官方 Mac scope、合成 TLS 请求及配置解析回归通过。

生产边界：`allowFork` 默认 false，只由 OpenClaw scope 显式开启；允许执行的文件仍仅为该 scope pin 过的 Node。所有后代继承相同文件和网络 OS 边界。模型调用仍需单次 Dispatch 最终守卫；未知或未完成请求不自动重试。lsof 不可用、输出不完整、执行文件身份改变、残留未清除时保留目录并占用容量。配置入口为私有文件 `ANYVIA_OPENCLAW_MAC_SCOPE_FILE`，未自动启用账户或生产调用。

本轮 TypeScript 与修改文件 lint 也通过。完整项目 gate、独立评审、发布状态另由主会话记录，本文不替代它们。
