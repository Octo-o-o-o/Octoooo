# OpenCode 受控 Linux 空工作区

本增量是 Linux x86_64 固定部署配置，默认关闭；真实 WSL 软件验证不等于目标 Linux VM 或官方账户验收。复用个人 Case、唯一 Dispatch 和已有 OpenCode Human/历史/取消生命周期，不建立新授权账本。

管理员在独立 Linux 文件系统检出中运行 `python3 scripts/controlled-host/build-opencode.py --output-parent /absolute/private/builds`。父目录须本人所有且0700。GCC Ubuntu15.2.0-16ubuntu1，静态构建两个固定 helper；输出SHA与受审查pin不一致时拒绝，不自动改pin。官方 OpenCode 1.18.35 glibc Linux x64二进制 SHA256 77b2cfe4b97df6f15c3673b22100b9f79c711f25ecb9bf513bb82526b15d24fa。runtime还精确验证bubblewrap与5个glibc文件hash，因此不是任意发行版可自动启用；不匹配需独立验证新profile。

节点本地环境 `ANYVIA_OPENCODE_LINUX_SCOPE_FILE` 指向私有JSON文件；字段为root/binary/ingress/cleanup绝对路径和hostId。root是已存在0700私有受管目录。与旧personalOpenCode配置互斥。无model字段时，只可诊断，任务硬拒。可选model严格包含credentialFile、recipientId、maxOutputTokens、maxCostMicros；credentialFile必须为本人私有文件且显式由部署者选择，不扫描既有凭据。JSON不含密钥，子进程仅见无效占位值，实际key只由宿主固定TLS代理使用；不得复制Owner.env。

当前唯一计费编译器固定anthropic/claude-haiku-4-5-20251001/default、api.anthropic.com/v1/messages、单次API请求。它是OpenCode真实Agent选择的模型配置，绝不是ChatGPT dot/Grok Bot/Meta Muse连接，也不代表OpenCode或Claude消费产品订阅认证。费用上限按200K输入保守一小时cache写入2美元/MTok加输出5美元/MTok计算，为税前API用量，不保证完整账单。报价2026-10-11T00:00Z失效后硬拒，不能切换模型或自动采用新价格。真实账户与付费执行尚未验证。

命名空间只有公开空只读工作区，home/tmp各64MiB临时盘；无外网路由、禁嵌套userns，固定受管Unix控制入口和唯一模型relay。实际native agent列表末条deny-all经过核对，不能据此扩成任意目录或其他provider隔离证明。helper限制120秒生命周期、90秒CPU、128fd、8转发进程；未提供cgroup总RSS硬上限，后续资源与目标VM验收仍必要。

Owner按真实Case显示固定模型、接收方、API预算、报价过期和账户未核验，再明确确认一次。Dispatch先原子预留后consume/unknown；真实TLS写前再次核验同一binding，lock/过期/撤权拒绝，无ACK或503不退预算、不自动重试上游。受管scope重启不能自动复用旧unknown。实际允许的模型返回与原生任务执行状态分别展示。

已有证据：T08.940实际原生model回执，941真实官方进程→namespace→本地TLS503仅一次；942–945真实SQLite最终拒绝/unknown预算；946独立Linux Node22/SQLite/Managed runtime联合，947 TLS排队时lock后peer0；948真实Owner三引擎预览/软件原生问答旅程。TLS peer、账户与OS证据边界分别标注，不以软件服务假冒真实产品。完整W09/W13尚未结项。
