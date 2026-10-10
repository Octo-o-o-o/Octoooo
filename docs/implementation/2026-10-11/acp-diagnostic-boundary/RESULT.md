# ACP 诊断/认证原生隔离修复（作者验证）

2026-10-11。独立评审指出 generic ACP diagnose/authenticate 仅重设 HOME 后直接 spawn。作者在改动前使用 C 原生公共 fixture 真实复现：根外 canary 可读、无关 loopback 可连（`read=1;network=1;home=1`）。原始 RED 记录随本报告保存。

## 改动

- `OwnedAcpConnections` 诊断/认证只在已有真实验证边界的 macOS 启动；其他平台在分配作用域、启动子进程之前返回 422，无 direct-spawn 回退。
- `acpControl` 必须收到受控 ownedChild；Mac acquire 使用 `MacControlledProcess` 的 deny-default OS profile，禁止任意网络、fork与未列出的可执行文件，host root外文件不可读，workspace只读，仅新私有 home/tmp可写。
- 新 `acp-macos-control` 将精确 SHA256 pin 的 regular sidecars 复制到作用域内，最多64 pins、单sidecar32MiB、合计128MiB。拒绝 symlink、非规范绝对路径、组/其他用户可写文件、重复目标及摘要漂移；仅改写完全匹配 pin 的参数（或 `--option=<pin>`）。没有将原安装目录、host HOME或所有依赖目录加入读取白名单。Homebrew Node等依赖根外动态库的安装不会因兼容而放宽；需要独立、有限且可运行的部署闭包，未提供时明确失败。
- 启动前保留容量与连接代，第二次probe不共享首个transport。abort/stop等待in-flight acquire结束并确认child close、scope清理；清理失败保留容量，不伪造stopped。dispose并行尝试managed与diagnostic清理，单支失败不跳过另一支。
- 诊断仍不声称账户已验证或内置工具关闭；readOnly/networkDisabled来自本次真实OS边界。认证只有受限环境内的协议操作；诊断临时HOME随作用域销毁，不等于已登录供应商账户。

## 作者证据

- 最终相关4文件11测试PASS：真实C peer diagnose/authenticate、根外canary、无关loopback、私有home写入、精确pin sidecar与未pin sidecar对照、真实child abort、并发排他、启动中stop、无支持平台启动前拒绝、Node/Fastify Owner HTTP与既有managed ACP。
- 边界回归7文件20测试PASS：上述核心与真实官方Claude/OpenCode受控初始化、ACP SDK transport。之后仅改善 dispose/stop 对两个runtime分支并行清理，再跑最终11测试。
- 最终 root `tsc --noEmit` PASS；修改文件 ESLint PASS。首次直接调用不存在的`node_modules/typescript/bin/tsc`失败（MODULE_NOT_FOUND），纠正使用本项目`node_modules/.bin/tsc`后通过，非源码类型失败。
- 此为作者验证，独立新评审仍由主线程安排。未使用真实账户、未安装新全局组件、未改变系统策略。
