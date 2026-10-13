# Anyvia Agent Host

独立出站 Host 使用 `anyvia.host/1`。Device、Owner 与 Host 凭据分开。需要 Node 22.13–22.x 和与 OS/CPU/Node ABI 匹配的原生 SQLite/Koffi 包。

```sh
node /absolute/install/dist/main.js --help
node /absolute/install/dist/main.js init /absolute/new/private-home
node /absolute/install/dist/main.js run /absolute/private/config.json
node /absolute/install/dist/main.js status /absolute/private/config.json
```

配置是 `anyvia.agent-host/1`：显式 private HOME、tenant/node、authority、可信签名公钥、TLS 客户端证书及 CA、manifest、实例/checkout/可执行文件摘要、专用 runtime HOME。任何缺失或不匹配都会拒绝启动/交付；不自动读取日用 Agent、Owner token、个人 `.env` 或 Keychain。实例启动不等于获得控制权，中心必须批准 manifest 与当前执行范围。

默认 `owned-runtime` 不承诺任务 OS 身份与 Host journal 的强隔离，不签发可信 `not_executed`。要求强隔离/可信未执行证明的任务必须使用经实际验证的 profile。Host 重启保留 journal 和未知结果；现存 writer.lock 需要先查旧进程与账本，不能直接删除后重新交付。

WSS 不可用时在保持相同 mTLS/效果身份/游标规则下使用 HTTPS 长轮询；证书校验始终启用。断线暂停新授权，原生已接受操作的证据先写 journal，再补传。工作区结果默认交 patch；不回写用户原目录。

本地发行：先运行根 `pnpm build`，再 `pnpm exec tsx scripts/build-agent-host.ts /absolute/new/output`。制品记录 OS/CPU/ABI、协议、schema、SBOM、文件哈希与本地测试公钥签名。该签名不是平台签名、公证或公开发行授权。三种 OS 各自在匹配环境构建验证，不能跨平台复制原生依赖当作已支持。

service 模板为各平台入口；实际服务安装测试只在本任务唯一当前用户身份下运行并清理；不修改日用登录项或现有系统服务。安装、升级与 drain 必须保留 data/journal/checkouts，先核未知集合；只替换兼容二进制。卸载移除应用/已授权服务注册，保留这些目录及恢复锚点。删除数据需要另外明确选择。

能力登记先由 Surface 发起 probe challenge，再运行 `probe <private-config>` 上传 mTLS 报告，审核匹配实例与 checkout 后批准 manifest。当前报告只证明 owned-runtime 控制协议就绪，不升级为强 OS 身份/来源追踪/硬金额保证。详见 [使用指南](../../docs/multi-device-cloud-usage.md)。发行策略、撤销、安全最低版本、双签根轮换、中断向前恢复和程序回滚见 [运维与恢复](../../docs/multi-device-cloud-operations.md)。
