# 备份、配置中心补齐：第二阶段实现与验收

本阶段接续 `7e512c6`，开发检查点为 `c6a4335`；下文取代第一阶段报告中四项尚未实现的描述。使用独立 worktree 与 Mac、Ubuntu VM 的独立 Git clone；未修改主检出、既有安装或真实用户资料。

## 实现与对应入口

| 功能 | 入口与行为 |
| --- | --- |
| Linux 受管恢复 | installer 的 `managed-start` 监督自有子进程；私有 Unix socket 接受 `managed-control`。只有收到实际子进程退出事件后才记录原实例退出；复用既有恢复日志、预备/切换/核验和回退规则。`managed-unit` 生成用户 systemd unit。 |
| Agent profile 结构化编辑 | Windows/macOS 本机设置中的 Agent profiles。覆盖 Codex、Claude、ACP、OpenCode、OpenClaw 及当前平台的受控/隔离 profile。逐字段、数组与可选配置编辑，沿用运行时解析器、配置 revision 和 App 自有进程重启。已有连接诊断、登录和终端/工具授权继续使用原页面。 |
| 无人值守备份 | 本机设置中的“自动备份与口令托管”。1–720 小时，保留 1–365 个已验证包；登录且网关运行时执行，启动补做一次到期任务，失败后一小时重试。只清理本任务登记且摘要一致的文件，其他文件不受保留规则影响。 |
| 口令托管 | Windows CurrentUser DPAPI；macOS 独立 purpose 的登录钥匙串 helper；Linux Secret Service 或显式私有 32 字节 secret mount。密码经 stdin 传递，不写 argv/环境、日志或配置包。系统凭据不可用时失败，不回退明文。 |
| Windows Tailscale | 新增第 65 项参数 `ANYVIA_TAILSCALE_PROXY_PORT`，默认 0。配置独立本机转接端口并重启后，原 Tailscale 入口可使用。转接器验证固定上游 TLS 证书、主机名与安装 pin；支持 HTTP 流与 WebSocket。 |

Agent profile 保存并不安装 Agent、自动登录或授予执行能力。OpenClaw 密钥读回隐藏；地址或 hostId 改变必须同时提供新的 token 与 bindingKey。已有可解析 JSON 的 profile 结构不合法时，可按类型模板重建表单；新的完整配置仍严格校验。不合法 JSON 文本尚不能在表单中修复。可选 model/grok 配置和 Grok proxy 均有添加/移除入口。未通过结构校验的暂存文件及时移除。

自动备份策略、DPAPI 密文、钥匙串条目、Secret Service 条目、密钥挂载与 Tailscale 归属回执不随配置包迁移。换机后重新登记托管口令、启用调度并做一次验证。备份文件口令与原资料库口令是两层保护，均应另行保管；不能用 OS 登录或新资料库口令替代旧包的解密材料。

归档口令至少 12 个字符，最多 512 个 UTF-8 字节；超限在写入系统凭据前拒绝。已登记的旧归档若被修改，会进入 `retention_blocked` 并每小时重试清理核验，问题解除前不再生成新归档，避免失败重试耗尽磁盘。已删除的归档会从登记记录中清除；不会删除摘要不一致的文件。

## Linux 使用

使用安装包内实际 Node 与 installer 的绝对路径：

```sh
/path/to/node /path/to/runtime/installer.mjs managed-unit --home /home/me/.anyvia
```

将输出保存为 `~/.config/systemd/user/anyvia.service`，通过用户 systemd 管理。日常桌面登录可用 `systemctl --user enable --now anyvia.service`。服务器需要按管理员既有用户服务策略部署；程序不会自动开启 linger、修改整机服务或防火墙。必须保持 unit 的 `KillMode=control-group`，保证监督器退出时子进程被服务管理器收拢。

`backup-file import` 先验证加密包与资料库口令，返回 activationSourceDirectory/databaseSha256；然后向 `managed-control` 的 stdin 传 `{action:"restore",backupDirectory:"绝对已验证目录",databaseSha256:"摘要"}`。`status` 返回 pending/pid/running；待处理任务通过 id/revision 调用 `resume` 或允许阶段的 `rollback`。不能拿 PID 消失、端口空闲来替代退出见证，不能手工编造 originalExitObserved。恢复过程中断保留日志与两份资料，重启后进入维护，不自动启动旧库冒充恢复完成。

无桌面 Secret Service 的 Linux 主机可在保存备份策略时传 `mount`：文件在网关 home 外、32 字节、仅 root/当前账号可访问，父目录也必须满足已有私有挂载规则。挂载文件应由用户现有机密管理系统提供，不能随备份复制。

## 验收范围

所有跨机数据均为脚本生成的公开合成资料与口令。Mac arm64 和 Ubuntu 24.04.5 x64 使用 Node 22.23.2、pnpm 11.20.0，Windows x64 使用项目固定 22.23.2-anyvia-ipc2；各自构建原生 SQLite 与平台制品。

- Mac / Windows / 目标 Ubuntu VM 的 AVB、AVS **6 个互导方向通过**：实际加密记录可读、源加密身份不变、旧授权隔离、未选 API key 不应用。这是格式与恢复准备互通，不是六个方向的全原生界面迁移。
- Ubuntu VM 临时真实用户 systemd unit 完成导入、监督原进程退出、恢复选择、启动核验；服务 restart 保持新选择；SIGKILL 自有网关后由 systemd 重启监督器并恢复正确实例。临时 unit 已停止、删除并 daemon-reload。
- Windows DPAPI 与 Linux private secret mount 的无人值守启动补做、归档解密/验证、禁用与移除托管口令通过。Linux Secret Service 的桌面会话未实测。
- Windows 实际 WinForms 打开 profile 表单、编辑字段、保存确认与文件读回通过；最新候选的模板修复入口、Grok 代理入口与可选配置添加已在原生表单核对。自动备份表单可见，目录、默认值、托管状态和密码遮蔽已检查。最新候选另通过 20 项 WinForms/WebView2 集成验收。
- Windows 实际 Tailscale Serve 发布/读取/撤销通过。Mac 通过 tailnet HTTPS 验证目标 HMAC，匿名 Owner 请求为 401；未开启 Funnel。Mac 既有 DNS 代理把域名解析为虚拟地址，首轮重置；验收请求使用 `curl --resolve` 指向实际 tailnet IP，同时保留正常 TLS 主机名/CA 验证，没有修改整机网络。
- macOS 实际 App 会话通过 7 项补充验收：渲染两张 SwiftUI 表单，结构化配置校验/落盘/自有网关重启，登录钥匙串托管后到期自动备份，两层口令解密和测试凭据移除。两张原生表单截图已人工目视检查，说明与状态文字完整可读。最新 DMG 还通过 32 项原生安装与运行验收。SSH 直接调用 helper 返回 -25308，作为禁止交互负例；实际 App 会话的钥匙串成功结果单独记录。

可复现脚本：`verify-backup-portability.ts`、`verify-settings-cli.ts`、`verify-scheduled-backup.ts`、`verify-linux-managed.py`；macOS `--settings-walkthrough` 只接受明确的临时合成 fixture，渲染实际 SwiftUI 并调用产品回调。它不冒称物理鼠标点击。三平台 CLI 均通过 65 项参数发现、revision 冲突拒绝、端口重置、所选参数 merge/replace 和 profile 结构修复。原始失败与重试日志保留在忽略的 artifacts 目录。

## 交叉评审与回归

两名独立 subagent 分别检查备份安全与产品/跨平台实现，并互相核对发现。修复后两者均给出指定范围内无剩余阻塞的复评结论。评审发现和闭环如下：

1. 被修改的保留归档导致失败重试持续生成新包：改为生成前先核验清理，冲突时只重试清理；回归证明重复运行稳定保持 2 份，修复旧文件后恢复为 1 份。
2. 托管口令与归档加密的长度边界不一致：统一 512 UTF-8 字节，在托管前拒绝超限输入。
3. 缺字段/未知字段 profile 缺乏修复路径，以及 Grok proxy 无法新增：补齐模板重建、可选字段添加/移除。
4. Linux 停止旧进程后建档失败可能留下空监督器：停机前拒绝超长/NUL 路径；失败且无可用任务时非零退出，由 systemd 重启并重新核对日志。VM 已验证 5000 字符路径在停机前拒绝且 PID 不变。

Windows 全量 Node 测试共 421 个文件、2716 项。首轮 2595 通过、91 失败、30 跳过；其中 Windows 链接权限相关测试通过已授权管理员桥重跑，超时/状态相关失败独立重跑通过，新增保留测试暴露的问题修复后通过。按每个文件最新结果合并为 **2686 通过、30 跳过、0 未解决失败**，不将首轮失败写成一次全绿。目标 Linux VM 的新增定向测试 3 项通过。TypeScript、ESLint、包边界、升级追踪和 Web 客户端检查通过；Windows Release 发布、macOS 原生 App/DMG 与 Linux 安装包构建通过。

主要本地证据：`artifacts/settings-final-walkthrough/windows-walkthrough.json`、`artifacts/mac-settings-walkthrough-final.json`、`artifacts/settings-final-unattended.log`、`artifacts/settings-final2-cli.log`、`artifacts/settings-final-preflight.json`、`artifacts/settings-admin-tests.json`、`artifacts/settings-rerun-nonprivileged.log`。Mac/VM 原始日志分别位于各自 `/tmp/anyvia-settings-final*`，跨机六方向记录在 Windows `artifacts/cross-platform-settings2` 及对应平台日志。证据和合成口令文件不进入 Git。

## 明确保留的边界

- 自动备份需要网关运行；不是关机离线备份服务。原有登录启动与 Linux systemd 决定进程是否运行。
- 原生云 OAuth、浏览器偏好独立迁移、跨模块统一事务包仍未实现；不能因本阶段四项落地就宣称全部设计方向均已实现。
- 任意 SQLite 表不支持 merge；精细资料继续走现有逻辑导入。AVB 完整快照与 AVS 所选参数保持各自明确语义。
- 本轮未做真实断电、外网热点、云账户上传或全部 Agent 实际推理；未改系统安全设置，未发布/推送产品。现有 Windows 安装保留，测试使用独立 stage；Mac 构建为 ad-hoc 本地候选，不等于 Developer ID 公证发布。
