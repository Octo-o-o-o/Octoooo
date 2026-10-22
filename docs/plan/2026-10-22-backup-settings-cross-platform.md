# Anyvia 备份、跨机器恢复与统一配置面板补充方案

日期：2026-10-22（Asia/Shanghai）。状态：检查与设计，未实施产品改动。

检查基线：`8fc4ce58ffc677a46fa70b5acbbccdd4adfbdf38` 加当前工作区已有的 Web 导航、Windows 面板改动。那些改动属于现有工作，未覆盖或回退。本报告针对仓库当前实现，不把它等同于用户已安装版本；没有连接 Mac/Linux 主机，没有读取日用凭据或操作真实备份、登录、网络与服务。

## 1. 结论与应先解决的问题

1. **已有备份引擎，缺少普通用户可完成的入口与配置流程。** Windows 简洁面板和 Mac 设置窗口主要提供恢复。Web 的“备份与恢复”已有创建加密备份、目录/Google Drive/OneDrive 目标、校验、暂停续传和清理；但添加目标须手写独立私有配置文件，未配置时整个操作区不可用。
2. **现有备份是 Anyvia 网关资料快照，不是整台机器或完整运行环境备份。** 不含 `.env`、多数连接 profile、外部凭据、终端登录态、操作系统权限、Tailscale 状态、Agent 原生会话目录、工程源码及未提交内容。
3. **数据格式有跨平台基础，但不能宣称 Mac → Windows 完整迁移已经成立。** SQLite、JSONL 和附件包可由目标系统读取；目标运行时、路径、凭据、网络、授权和恢复后的可用性另需处理并验收。
4. **云恢复与桌面切换存在真实格式断点。** 页面让用户选择 `preparedDirectory`，桌面却要求原始备份 manifest。已经通过合成资料复现。
5. **恢复隔离是已有的正确保护，但缺少面向用户的结束流程。** 当前会标记 `restore_quarantined=1`，恢复后登录/操作认证、连接、任务和多类授权受限；检索未发现完整的重新建立运行身份并恢复日常使用的入口。不能通过直接改为 0 来“修复”。
6. **Tailscale 应纳入“网络与远程访问”，备份可迁移配置意图，不复制节点身份。** 新设备重新登录、重新核对 tailnet、地址、入口及网络策略。
7. **不要再建立一个平行设置体系。** 保留现有业务页面，统一设置导航、配置来源和本机执行桥；每个配置项只保留一个权威编辑器。

## 2. 现有实现与证据

### 2.1 入口与缺口

| 检查项 | 当前行为 | 补充决定 |
|---|---|---|
| Windows 简洁面板 | 端口、启动/停止、登录启动、数据目录展示、恢复 | 新增“立即备份”及最近结果；复杂选项进入同一完整面板 |
| Mac 设置窗口 | 上述内容，加会话扫描开关、保存设置 | 与 Windows 对齐功能，采用原生目录选择与系统登录项 |
| Web 设置 | 主要是外观偏好、导航配置 | 扩成设置导航首页，不复制已有页面表单 |
| Web 备份页 | 已有加密备份/恢复任务，未配置时要求手写文件 | 增加目标向导、本地保存、计划、覆盖清单、恢复预检及维护接力 |
| 连接中心 | 添加已配置 profile、配对、诊断、暂停/移除/重加、改名、历史和部分试运行 | 补“创建/编辑节点 profile”和凭据管理；继续复用此中心 |
| 本机配置维护 | `configure` 目前主要支持端口和扫描；运行组合更新只允许 PORT/URL/SESSION_SCAN | 扩展有类型的配置事务，不允许 UI 任意写 `.env` |
| Linux | 网关 CLI/安装包、Agent Host、独立显示 Surface | 补网关设置 CLI/TUI 与服务监督；Linux 显示 Surface 不是网关桌面管理程序 |
| Tailscale | 主要是注释/手册中的外部部署方式，无统一设置模块 | 新增探测、配置差异、服务映射和恢复向导 |

证据路径：

- [Windows 设置](../../surfaces/desktop/windows/Anyvia/GatewaySetupForm.cs)、[Mac 设置](../../surfaces/desktop/macos/AnyviaApp.swift)。
- [Web 备份](../../apps/web/src/owner/personal-backup.tsx)、[导航](../../apps/web/src/owner/main.tsx)、[菜单](../../apps/web/src/owner/product-menu.tsx)。
- [备份目标解析](../../apps/gateway/src/backup-cloud/config.ts)、[备份 HTTP](../../apps/gateway/src/backup-cloud/owner-http.ts)。
- [运行配置](../../apps/gateway/src/config.ts)、[配置变更范围](../../apps/gateway/src/runtime-combination-configuration.ts)、[安装器](../../apps/gateway/src/installer.ts)。

### 2.2 当前到底备份了什么

| 内容 | 当前备份 | 当前恢复结果 / 局限 |
|---|---|---|
| 网关 SQLite | 整库序列化快照 | 保留库内资料、记录历史、事项、回执、观察及配置行；部分行被撤销/隔离，不是全部恢复为可用 |
| `events.jsonl` | 完整行，截去未写完尾行 | 恢复历史事件文件；不能据此重放外部动作；与数据库不是一个跨文件原子事务 |
| 个人资料与历史 | 在数据库内 | 需快照对应的资料库恢复口令解锁 |
| 加密附件 | 精确快照 pin + chunk 清单/字节/哈希 | 复制到新数据库的附件目录；不是任意外链或任意磁盘文件备份 |
| `devices.yaml` 和三份 schema | 包含在原始备份中 | `prepareRestore` 不复制它们到恢复目录；桌面恢复使用目标实例的 provider inventory |
| 设备记录、token hash、配对、scope | 作为数据库内容进入快照 | 设备全部撤销、token hash 重置；配对和若干 grant/sync/push 注册清空，需重新配对 |
| Agent/连接历史、任务、审批、MCP 记录 | 库内行保留或按表策略处理 | 旧权限隔离；队列进入 unknown/uncertain 等状态；不能重新执行或认为取消成功 |
| 提醒、语音、飞书配置行 | 库内部分存在 | 恢复会禁用/隔离相关行为；外部 secret 文件没有一起恢复 |
| 网关环境配置、云备份配置 | 不包含 | 受监督恢复生成最小新 env，重建 Owner/Source token，关闭扫描和本机解锁 |
| Agent profile / SDK / 二进制 / 原生依赖 | 不包含 | 目标机器重新发现、安装、验版本和能力；不能复制 Mac 二进制到 Windows |
| API key、OAuth/CLI 登录、OS 密钥 | 外部文件不包含；不能据此声称整包完全无敏感信息 | 单独处理可导出业务密钥；第三方登录及设备身份重新建立 |
| TTS / avatar 媒体目录及 secrets | 不在备份文件白名单 | profile 元数据存在不等于媒体字节或凭据已恢复 |
| Agent Host 独立配置、账本、checkout | 不包含于网关备份 | 要设计独立 Host 备份域，不能以网关备份覆盖远端 Host |
| 工程源码、未提交修改、外部 Agent 原始聊天 | 不包含 | 使用各自 Git/项目/原生产品备份；Anyvia 保存引用及缺项报告 |
| 浏览器主题、导航和本地草稿 | localStorage/IndexedDB 等不属于网关备份 | 增加偏好导出；未同步草稿独立提示，不能承诺服务端已经保存 |
| 登录启动、系统服务、防火墙、证书、终端授权、Tailscale | 不包含 | 转为目标平台安装和重新授权步骤 |

**两个口令必须区分：** `.avb` 外层备份口令负责解密备份包；资料库恢复口令负责解锁其中的个人资料。现有实现没有把两者合一。旧快照在密钥轮换后可能仍要求当时的资料库口令。向导应逐一检查，不能“包能解密”就提示“恢复成功”。

**本地原始目录不是全包加密格式：** CLI `createBackup` 生成普通文件快照；个人资料/附件自己的加密不代表 SQLite 所有字段、事件日志及 inventory 全部加密。`.avb` 才提供外层 AES-256-GCM + scrypt 封装。产品默认导出加密包，原始快照只作为维护内部格式。

证据：[快照与恢复](../../apps/gateway/src/backup.ts)、[加密封装白名单](../../apps/gateway/src/backup-cloud/envelope.ts)、[恢复隔离](../../apps/gateway/src/adapters/sqlite/restore.ts)、[个人表恢复规则](../../apps/gateway/src/adapters/sqlite/personal-schema.ts)、[外部语音 secrets](../../apps/gateway/src/speech/secrets.ts)、[浏览器偏好](../../apps/web/src/shared/preferences.ts)。

### 2.3 应优先修复的衔接问题

| 编号 | 触发、影响与证据 | 建议 |
|---|---|---|
| B1 / P1 | 云 `service.ts` 将解封目录再次 `prepareRestore`，返回只含数据库、事件和 `restore.json` 的 `preparedDirectory`；Web 让用户拿该目录到桌面恢复；`PreparedRestoreController.prepare` 先调用 `verifyBackup`，要求原始 `manifest.json`。照界面操作会失败 | 引入有类型的恢复源与不可变验证票据；原始备份和已隔离副本分别验证，不能将其中之一伪装成另一种 |
| B2 / P1 | 新节点没有目标配置，Web 无创建目标表单；桌面只有目录恢复，无直接 `.avb` 选择解密。首次备份/换机需要人工配置文件和拆解路径 | 本地加密导出及任意已有 `.avb` 导入作为无需云账户的基础能力 |
| B3 / P1 | 恢复明确设置全库隔离；重新添加连接、注册认证器等仍拒绝；未找到完整重新投入使用流程 | 新建恢复接管流程，历史权限永久失效，新权限重新登记；显示“资料可读/待重建连接/可日用”分阶段结果 |
| B4 / P2 | 包含 `devices.yaml`，桌面恢复却用目标 inventory；env 与连接配置不迁移 | 清单明确“已备份/已应用/需映射/未恢复”；不要把校验成功当作所有配置恢复 |
| B5 / P2 | 当前页面没有计划备份和目标编辑；任务进度主要手动读取；保留清理需主动操作 | 增加调度、自动进度、失败提示、保留策略及空间预算；先保证可恢复，再做清理 |

B1 复现：[脚本](../../artifacts/configuration-audit-20261022/reproduce-backup-handoff.mts)。Windows 合成库得到 `rawBackup=verified`、`preparedStatus=prepared`，而 `verifyBackup(prepared.directory)` 报“持久化文件不存在”。没有读取真实用户库。

B3 是当前源码接口覆盖缺口，不是绕过隔离的建议。应补语义正确的恢复接管，不允许提供“关闭恢复隔离”开关。

## 3. 设置面板结构：一个入口，一份配置

完整面板保留“现在、记录、待回应、事项、成果、我的资料”等日用业务入口；“设置”进入以下导航。连接中心可同时作为常用入口，但打开的是相同页面和相同对象。

| 设置分组 | 内容 | 现有功能归属及迁移方式 |
|---|---|---|
| 概览与本机 | 当前管理节点、运行方式、版本、平台、健康、存储、启动项、端口 | 统一原生简洁面板能力；简洁面板保留快捷操作，不保存另一份设置 |
| 备份、恢复与迁移 | 立即备份、目标、计划、历史、校验、导入、跨机器预检、恢复接管 | 扩展原 `backup`，旧 hash/入口继续指向这里 |
| 网络与远程访问 | 本机/LAN/Tailscale、设备入口、TLS、代理与诊断 | 新页面；相关 MCP/WebAuthn/回调的地址调整在此给影响预览，跳转原编辑器 |
| Agent、模型与 API | 受管实例、远端 Host、模型服务、账户、凭据引用、运行 profile | 扩展原连接中心；MCP 作为其子页；连接与模型提供商不是同一概念 |
| 设备与访问权限 | 设备配对、scope、对象 grant、输入/媒体许可、凭据撤销 | 整合 devices/management 的导航，配对与细粒度授权仍是不同步骤；保留单一设备详情 |
| 终端与执行权限 | 原生登录终端、运行环境、项目/目录范围、命令/文件/网络权限、审批和审计 | 补当前缺口；设置默认规则，具体实时请求仍进入“待回应” |
| 通知、语音与呈现 | 安静时间、路由情境、ntfy/飞书/原生推送、STT、TTS、avatar | 复用 attention/context/feishu/speech/studio；拆分全局配置与业务队列 |
| 资料与隐私 | 空间、资料库安全、本机解锁、恢复口令、密钥轮换、共享与保留 | 从“我的资料”中抽出设置组件；业务页面保留入口，不复制状态与提交逻辑 |
| 用量与资源 | 来源、账户、刷新/扫描策略、预算、并发、超时、容量 | 用量看板保持日用；设置页管理采集与预算，区分 quota 和 consumption |
| 外观与交互 | 语言、时区、主题、缩放、菜单、默认页、可访问性 | 复用现有 Preferences/NavigationSettings；明确哪些仅当前客户端有效 |
| 维护与诊断 | 配置差异、生效状态、日志脱敏、健康检查、更新、迁移/恢复任务 | 复用现有维护/升级账本；不新增绕过门禁的开关 |

页面顶部始终显示：**正在管理哪台机器、哪个节点、哪个空间**。不要把浏览器所在机器误当网关机器。设置项显示“当前值、来源、作用域、是否已生效、是否需重启”；执行高影响本机操作时回到相应主机的可信本机入口。

原生简洁面板建议只保留：状态、打开完整面板、启动/停止、立即备份、从备份恢复、最近备份时间、登录启动、数据目录。其“立即备份”调用同一个备份服务或打开同一个向导。

## 4. 已可配置的参数如何全部纳入

下面是产品配置域，不将环境变量逐个裸露成文本框。源码参数索引见同目录 `2026-10-22-settings-key-inventory.md`；索引只含键名与源码位置，不含本机值。

| 配置域 | 现有字段/参数 | 面板处理 |
|---|---|---|
| 网关 | `OCTO_HOST/PORT/URL/ALLOW_REMOTE/SERVE_WEB/WEB_ORIGINS` | 地址方案、监听网卡、端口、精确允许来源；修改前检查冲突与连接中断 |
| 存储 | `OCTO_DB_PATH/EVENT_LOG/DEVICES_PATH`、`ANYVIA_HOME` | 展示实际解析路径、占用、权限；更换路径走停止/复制校验/切换，不做热修改字符串 |
| 本地备份 | `OCTO_BACKUP_DIR/KEEP` | 统一到备份目标；兼容旧 CLI 配置，显示当前保留数量来源 |
| 云/目录备份 | `OCTO_PERSONAL_BACKUP_CONFIG`：root、profiles、provider、directory、maxBytes、maxTotalBytes、retentionCount、OAuth 配置 | 可视化创建/编辑/试连；credentialFile 改为凭据引用；现有限额 profile≤8、单包≤1GiB、总量≤20GiB、保留1–100；扩容须同步测试，不只放大表单 |
| 会话扫描 | `OCTO_SESSION_SCAN/INTERVAL_MS/HISTORY_MS/HOME`、`OCTO_OBSERVE_HOST/INSTANCE` | 开关、间隔、历史窗口、来源目录和作用范围；展示收集哪些内容；桌面与源码默认不一致需如实显示 |
| 账户额度 | `OCTO_QUOTA_OFFICIAL/COMMAND/INTERVAL_MS/TIMEOUT_MS/STALE_MS`、Claude usage file、Cursor state DB 等 | 按来源配置；优先只读官方渠道；外部命令只由本机高级配置管理 |
| 消耗统计 | `OCTO_CONSUMPTION_*` | 启停、来源、时区、dataset、版本/哈希；与额度分开，不能把历史/未知当实时零成本 |
| STT | 命令、fallback、超时；云脚本 provider/model/timeout/hotwords/resource/发送间隔 | 常用服务表单 + 本机引擎选择，命令执行必须受管；密钥不进设备固件 |
| 意图模型 | `OCTO_ASSISTANT_LLM_API_KEY/BASE_URL/MODEL/TIMEOUT_MS` | 单独“意图理解模型”用途，不能改它就同时换掉工作 Agent |
| TTS/avatar | 已有 profile、endpoint、voice、model、secret、设备 grant、次数/字节预算、HITL | 继续复用 speech/studio；补凭据状态和备份覆盖提示 |
| ntfy/回调 | `OCTO_NTFY_SERVER/TOPIC/TOKEN/PRIORITY`、`OCTO_CALLBACK_BASE_URL/SECRET` | 联动校验，展示真实连通性与最后投递结果 |
| 原生推送 | `OCTO_APNS_*`、`OCTO_FCM_*`、`OCTO_HARMONY_PUSH_*` | 服务账户/密钥导入、环境/主题/项目、试发、过期和故障；设备端通知权限另列 |
| 飞书 | App ID、tenant、secret、test audiences、control acceptance | 账户配置与既有配对/订阅页面合并导航；验收材料字段不是普通“开启控制”选项 |
| 设备 TLS | `OCTO_DEVICE_TLS_*` | 专用入口、证书状态、到期、替换；与 Owner 管理端监听分开 |
| 旧 LAN TLS / 中继 | `OCTO_LAN_TLS_*`、relay upstream | 识别为已有部署；纳入网络拓扑，不自动再起一个同端口服务 |
| Owner / Source 凭据 | `OCTO_OWNER_TOKEN/SOURCE_TOKEN` | 生成、轮换、作用范围和最近使用；默认不回显；恢复生成新的 |
| 本机解锁 / 操作认证 | `OCTO_PERSONAL_LOCAL_UNLOCK`、WebAuthn origin/rpId、现有本机材料 | 复用本人身份/本机解锁；地址变更提示认证器影响，迁移后重新注册 |
| MCP 服务身份 | issuer/resource/ownerApplication/allowedOrigins/loopback development | 复用 MCP 页面；生产地址与开发例外分开，不给设备用户改服务身份 |
| 外部 connector/source | `OCTO_CONNECTORS_FILE/SOURCE_CONNECTORS_FILE/SOURCE_DELIVERIES_FILE`、动态专用 token | 编辑已受信 schema；实例、endpoint、来源、间隔、凭据引用、协议/作用域；保存不等于授予执行 |
| 本机 Surface | Mac device id/token、terminal-notifier、Node 路径 | 本机适配页；设备 token 新配对，运行时由发行管理，不从源系统照搬路径 |
| Agent Host | private HOME、authority、tenant/node、mTLS/CA、manifest、实例/checkout/执行摘要 | 在连接中心单独“运行主机”详情；中心与 Host 双方完成注册，不能复制旧签名身份 |

参数登记必须标注：用户可编辑、可执行专用操作、只读事实、内部字段、平台不支持。`ANYVIA_UPGRADE_OPERATION`、父进程 PID、验收摘要/证明、内部 capability 和测试开关不开放成普通输入框。不能让“尽可能可配置”破坏运行组合与身份绑定。

## 5. Agent、API 与凭据的完整设计

### 5.1 复用已实现连接能力

| 已有适配 | 配置已有部分 | 要补的配置体验 |
|---|---|---|
| Codex | root、executable、版本/二进制摘要/schemaDigest、hostId、maxRuntimes；另有 Linux 受控 profile | 软件发现/安装位置、受管工作区、能力探测、官方登录、运行限制；哈希由核验产生，不要求用户填任意值 |
| Claude Agent SDK | id、hostId、root、executable、maxRuntimes；Mac scope | profile 创建/编辑、账户材料引用、支持的平台能力、终端登录入口 |
| OpenCode | root、executable、hostId、maxRuntimes；Mac/Linux scope、模型目标 | 服务 profile、模型/凭据/预算、受控运行状态；已存在原生协议不能再实现另一套 |
| OpenClaw | url、token、bindingKey、hostId；Mac/Linux 受控 scope | 连接地址、私有凭据、原 Gateway 配对、握手/任务能力分开展示 |
| ACP | generic、Gemini CLI、Cursor CLI、Hermes、Grok Build；args/files/version/maxRuntimes；Grok credential/proxy/output 限制 | 已知适配模板 + 通用 ACP；交互终端认证补齐；参数数组，不拼 shell |
| SayDo / Anyvia Assistant | 本机 pipe 配对、业务连接与独立模型配置 | 原服务状态、配对修复、模型接收方、maxCostMicros/maxOutputTokens；保持独立任务/审批权威 |
| ChatGPT dot、Grok Bot、Meta Muse | 独立消费产品连接与 MCP/OAuth 授权族登记 | 继续使用现有 MCP/产品连接；不能由登记名称推断官方身份、原生控制或完整接入 |
| 外部 Connector / Agent Host | 专用 token、实例/工作区/host、传输与 manifest | 节点/主机选择、健康、版本、能力、重新绑定与恢复清单 |
| 仅被扫描/统计的工具 | 如 Kimi、GLM/ZCode、DeepSeek、CodeBuddy、Qwen 等来源 | 标明“会话观察/额度”与“可控制”能力；不能因检测到安装就宣称可执行 |

每个 Agent 卡片用独立状态展示：安装、协议握手、账户、模型目录、执行隔离、资料许可、单次任务回执。当前实现中的 Windows/macOS/Linux 执行限制保留；新增配置界面不会使未验证的能力变成可用。

### 5.2 模型与 API 服务

建立统一的“服务配置”对象，与 Agent 实例通过引用关联。字段包括名称、协议适配器、base URL、认证方式、凭据引用、模型 ID、部署/API 版本（适用时）、超时、重试、并发、最大输出、代理、CA、用途以及成本预算。

先接入已有意图模型、STT、TTS、OpenCode/OpenClaw/SayDo 模型配置；新增 OpenAI 兼容、Anthropic、Gemini、Azure、Ollama/本地服务等时逐个实现适配器和能力检测，不能把所有协议伪装成一个 base URL 表单。模型列表动态发现，也允许经验证的手填 ID；推理强度、temperature、top_p、上下文长度、工具支持只在对应服务实际支持时开放。

请求用途分开：默认工作 Agent、意图识别、资料整理、语音转写、语音输出等。新增默认路由按空间/任务类型选择；fallback 不默认跨账户、跨服务披露资料，需在路由规则中明确。预算分别显示请求次数/token/时间和可强制的货币上限；未知成本不能显示成 0。

### 5.3 凭据管理

- 后端/本机私有存储持有 secret；页面只展示名称、类型、用途、状态、更新时间、轮换、删除，不把原始值塞进 localStorage 或日志。
- 兼容现有环境变量与私有文件，但用 credential reference 建立引用关系；优先迁移现有持久化实现，不同时维护三份值。
- 用户自己添加、服务允许迁移的 API key 可选择放入备份的独立加密密钥区；默认不包括。恢复后先核对接收方，再启用使用该 key 的连接。
- CLI OAuth、浏览器 cookie、Passkey/Windows Hello/Keychain/TPM 私钥、Tailscale node key、设备 token 不做可迁移密钥导出。官方登录采用来源支持的流程。
- 无桌面 Linux 支持外部 secret 文件/文件描述符输入；没有 Secret Service 时不能假装有系统钥匙串。自动备份密钥的保管与可恢复性明确分开。

## 6. 终端授权：明确四类不同能力

“终端授权”不能用一个“完全访问”开关代表所有需求。

| 类型 | 应提供的功能 | 权限及恢复规则 |
|---|---|---|
| Agent 登录终端 | 启动指定实例的交互登录、打开官方验证页面、取消、超时、查看登录结果 | 当前 ACP 页面明确有未接入 terminal 模式；补受控 PTY，绑定主机/实例/一次登录，不变成任意 shell |
| Agent 工具审批 | 命令、参数、cwd、文件改动、网络目的、来源请求 ID、一次/会话/项目范围、到期和撤销 | 复用“待回应”原生请求通道；保留 unknown，不能断线后重发批准；无原生强制能力时显示不支持 |
| 用户工作终端 | shell 配置、项目目录、Windows/WSL/SSH 环境、尺寸/编码、复制粘贴、重连策略 | 新能力独立授权，默认不自动接管已有终端；终端进程和登录会话不能靠备份复活 |
| 本机系统维护 | 服务安装、启动项、网络/证书安装等精确操作 | 本机受限操作桥 + 系统认证；不把普通网关变管理员，不给浏览器一个执行任意命令的接口 |

执行策略字段建议：只读/工作区写入、允许目录与禁止目录、网络范围、外部 MCP 工具范围、审批规则、会话有效期、最大并发、执行超时、输出/日志限制、环境变量允许列表、取消行为、提升权限规则。命令白名单必须绑定可执行文件身份、参数结构、cwd 和解释器行为，不能只靠字符串前缀。

权限始终展示“请求的策略”和“平台实际可强制的策略”。无法强制目录/工具隔离时不允许 UI 通过设置声称已具备。操作系统已有授权状态可读、可引导用户到系统设置，不由程序批量恢复。

本机现有 CodexAdminBridge 只是这台开发机的运维设施；不是 Anyvia 产品的默认依赖，不打包进用户产品。

## 7. 尚未配置化但应该补的参数

| 新配置域 | 建议参数 | 实施约束 |
|---|---|---|
| 自动备份 | 开关、每日/每周/间隔、时区、休眠后补跑、电池/计量网络策略、最大时长、失败重试、连续失败提醒 | 节点调度器负责；打开浏览器不是执行条件；同一节点单 writer/单任务租约 |
| 保留与空间 | 按数量/天数/总大小、固定保留、最小可恢复份数、磁盘预留、临时文件生命周期 | 先完成新包及验证，再清理自有旧包；不得删除别的节点的备份 |
| 备份范围 | 资料、附件、可迁移配置、客户端偏好、可选 API key、媒体资源、独立 Host 数据 | 字段级覆盖表；原始数据库快照暂不承诺任意按表裁剪，配置导出和逻辑资料导出分开 |
| 扫描与观察 | 每个来源开关、根目录/排除目录、历史窗口、会话上限、标题与内容采集等级 | 当前部分根目录/上限是代码默认值；增加显式授权、脱敏和来源说明 |
| 用量策略 | 按 provider 开关、刷新间隔、失败退避、最大陈旧时间、账户选择 | 不把刷新视图等同强制调用服务；不得加入浏览器 cookie 抓取 |
| 资源限制 | 每实例并发、队列长度、最大运行时长、CPU/内存/输出限制、重试 | 按实际 OS 能力展示；区分单进程和进程树限制 |
| 通知 | 通道优先级、时区、工作日/静默期、升级提醒、去重间隔、失败重试 | 复用已有 attention/context 策略，避免两份安静时间互相覆盖 |
| 网络 | 连接/请求超时、重连退避、代理/no_proxy、证书信任与到期提醒 | 不提供“永久关闭 TLS 校验”普通选项 |
| 日志与隐私 | 级别、保留天数/总量、诊断包脱敏、原文采集开关 | 审计保留与普通日志清理分开；不能用清理抹除撤权/未知执行证据 |
| 终端 | 默认 shell、profile、WSL distro、SSH host 引用、启动目录、session TTL、idle timeout | 机器级配置，跨机器只恢复模板后重新发现与确认 |
| 外观 | 系统主题跟随、语言/时区、字体/缩放、减少动画、默认页、托盘行为 | 区分账户偏好与当前屏幕/设备偏好；不复制旧窗口坐标到不同显示器 |
| 更新与维护 | 更新通道、检查频率、维护窗口、失败保留策略 | 版本完整性、签名、协议兼容等检查不能通过配置关闭 |

配对 TTL（当前 10 分钟）、请求正文上限（当前 32 KiB）以及附件/音频限额可提供高级“在协议上限内收紧”的选项；扩大上限必须同步客户端/固件和内存预算验收。不能将所有代码常量都变成无限制旋钮。

## 8. 跨机器备份包与恢复流程

### 8.1 包结构与兼容

现有 v1 原始备份与 `AVBK0001` 必须继续识别。新增有版本的 manifest，记录：产品/数据 schema/备份格式版本、源平台/架构、时间/时区、模块清单、文件哈希与长度、必需能力、凭据处理方式、路径映射、权限隔离策略、独立限制水位及其可信状态。

建议模块：`data`（现有闭合快照）、`portable-settings`、`machine-templates`、`optional-secrets`、`optional-media`、`host-snapshots`（各自独立时点）、`coverage-report`。可迁移路径用逻辑引用和包内相对路径；绝对路径只作源机器说明。密钥区与普通设置分离、加密、显式选择。

**恢复目标包含版本检查，不能只比较包哈希。** 高版本数据库不降级读写，平台原生依赖由目标安装器提供。对旧格式根据 schema 实际探测，缺少版本声明不表示兼容。

本轮不重新设计已存在的加密算法。沿用有验证的封装能力，在扩大范围/大小时采用流式和明确资源边界；坏口令、篡改、截断、路径逃逸、symlink/junction、重复成员、超限都应失败。

### 8.2 备份的用户流程

1. 从简洁面板或设置点击“立即备份”。
2. 首次选择本机目录/外部磁盘/云端；本地目标无需注册云 OAuth 应用。显示所选目录实际位于哪台机器。
3. 展示覆盖清单和未覆盖项、估算容量、资料库口令状态；选择是否包含可迁移配置/可选密钥。
4. 选择备份口令或既有恢复凭据策略；支持验证和离线保管说明，不由应用暗中保存明文口令。
5. 建立快照、加密、保存/上传、回读校验、发布清单；显示每一步状态。
6. 显示“备份已验证”，并提供“隔离恢复演练”。这与“恢复后可日用”是两个指标。

定时备份不能每次等浏览器输入口令。建议新增随机包密钥 + 可迁移恢复凭据封装 + 本机受保护调度凭据；无可用安全存储时允许仅解锁期间运行或显式配置私有 secret 来源，展示限制。不要为了调度把恢复口令写入任务参数。

### 8.3 恢复与迁移的用户流程

1. 选择原始目录、`.avb` 或云端备份；恢复模式分“仅查看/演练”“迁移到此新节点”“替换此节点”，默认先预检。
2. 输入外层口令并认证包；检查资料库口令是否能解锁对应快照；显示真实快照时点、完整性与缺项。
3. 生成恢复计划：可直接恢复、须路径映射、须安装、须登录、须重新授权、不适用、被拒绝；允许保存脱敏报告。
4. 映射工程/数据/CLI/媒体路径。Mac `/Users/...` 不能字符串替换成 Windows `C:\Users\...`；核对工程身份、大小写、盘符、UNC、符号链接、权限、可执行文件来源和目标原生依赖。
5. 新目录隔离导入，保留原资料。导入不是合并两份正在工作的资料库；任意跨库合并作为独立后续功能设计。
6. 本机监督器停止已确认所有权的原进程，凭票据验证/切换/启动。浏览器仅发起请求，不能通过任意路径覆盖机器文件。
7. 恢复接管：建立目标运行身份与新授权代次；旧许可永久留在历史隔离域，设备/主机/认证器重新登记。源机器仍在线时明确选择迁移/分叉，避免两个节点共用运行身份。恢复代次保留来源血缘，不伪造最新撤权水位。
8. 依次恢复可迁移设置、API 凭据绑定、Agent 登录、Tailscale 网络及设备配对。恢复网络配置前保留当前可用入口，失败能从本机恢复。
9. 验证资料/历史/附件可读，运行配置有效，新连接可诊断；真实发消息/试运行单独确认。最终显示“资料已恢复；N 项已配置；M 项需处理”，全部满足后才称“可日用”。

恢复后不能把旧 pending 任务排队重发，也不能把旧审批签名转成新授权。旧备份不知道备份之后发生的删除/撤权；优先合入可独立验证的撤权记录，否则明确未知并保持旧权限隔离。

资料库加密身份与目标运行身份需要分别建模：现有密文/根密钥封装可能绑定源 nodeId 等 AAD，不能直接修改数据库 nodeId。恢复第一步保留可验证的源资料身份与历史血缘，创建新的目标运行/授权身份；若需要改变资料身份，必须走可验证的解密重封装迁移。接管是建立新权限，不是将历史表的 quarantined 批量清零。恢复演练始终不产生可执行授权。

对于 B1，推荐统一恢复服务返回 `restorePlanId + sourceKind + verifiedDigest + revision`，本机监督器通过受保护的工件登记拿取源。原始包执行验证后准备；已准备副本必须有覆盖数据库、事件、附件的准备凭据和来源链，不能仅相信一个路径或已有 `restore.json`，也不能重复执行隔离导致代次反复增长。

## 9. Tailscale 的纳入方式

### 9.1 可以迁移什么

- 可以备份：是否使用 Tailscale、目标 tailnet 的说明、主机名偏好、Anyvia 设备入口与本机服务的映射意图、Serve/Funnel 的计划、DNS/路由/exit node 偏好、诊断与重新配置说明。
- 需重新确认：实际 tailnet/账户、目标机器名、MagicDNS 名、IP、exit node 是否仍存在、子网范围是否适用、tags/路由是否获管理员批准。
- 不复制：`tailscaled.state`、node/machine keys、长期登录票据、TPM/Keychain 包装材料、旧 HTTPS 私钥、持久 auth key。新设备走官方登录加入网络，使用新的节点身份和地址。
- tailnet ACL/grants、DNS、设备审批是控制面状态，不是本机文件。第一版只展示/跳转官方管理，导入意图与当前状态做差异；未来支持 API 时单独申请管理权限，不随应用恢复自动改整个 tailnet。

依据：Tailscale 官方说明 node state 含节点密钥，使用安全状态存储时可与原 TPM 绑定；据此本方案选择“重建连接与重新登录”，不承诺跨系统搬运身份。[官方安全状态存储](https://tailscale.com/docs/features/secure-node-state-storage)。

### 9.2 面板字段与操作

状态：已安装/版本/运行中/登录状态、设备名、tailnet、Tailscale IP、MagicDNS、连通性、客户端变体、服务权限、现有 Serve/Funnel 映射及是否由 Anyvia 管理。

常用操作：打开官方登录、刷新/诊断、查看设备入口 URL/二维码、启停 Anyvia 自有 Serve 映射、检测端口和证书、复制脱敏诊断。高级选项：DNS 接受、路由接受、exit node、允许本地 LAN、子网广告、SSH 能力等按平台和当前版本提供；影响整机网络的操作给出具体差异与断连风险。

默认使用 tailnet 内 Serve，Funnel 是独立的公网发布动作，恢复后默认关闭并重新确认。官方区分 Serve（tailnet 内）与 Funnel（公网）；不能以“开启 Tailscale”掩盖公网暴露。[Serve CLI](https://tailscale.com/docs/reference/tailscale-cli/serve)、[Funnel](https://tailscale.com/docs/features/tailscale-funnel)。

只发布现有设备专用 TLS/relay 允许的端点，不能直接把整个 Owner/Source 网关端口映射出去。Owner 远程管理若需要，另设明确的管理访问模式与身份校验。Tailscale 身份不能自动替代 Anyvia scope/grant。复用 [device-relay](../../apps/gateway/src/device-relay.ts) 的过滤边界。

操作以已验证 CLI/API、参数数组和受限本机桥执行。读状态后比较配置再局部修改；不使用全局 reset，不覆盖用户其他 Serve 服务。用户已有配置作为外部管理展示，接管必须明确；读取完成到提交之间检查配置版本，发生并发更改就停止。

### 9.3 各平台

Windows：检测服务和官方 CLI；仅有需要的修改请求 UAC/受限 helper。macOS：识别 App Store、Standalone、开源 `tailscaled` 等变体，不硬编码 Linux 路径；版本能力不同就显示对应状态。[macOS 变体](https://tailscale.com/docs/concepts/macos-variants)。Linux：检测系统服务、socket 与现有操作权限，精确提权，不要求整个网关 root 运行。

## 10. Windows、macOS、Linux 共用与差异

| 项目 | Windows | macOS | Linux |
|---|---|---|---|
| 完整设置 | 共用 Web UI + WebView2 | 共用 Web UI + WKWebView | 浏览器；桌面可选壳，无桌面用 CLI/TUI |
| 本机监督 | 现有 JobProcess/受管进程 | 现有受管 Process | 新增受限本机 supervisor；兼容前台/systemd user；系统服务独立安装 |
| 数据路径 | 沿用当前 LOCALAPPDATA/Anyvia 或用户选择 | 沿用当前 `~/.anyvia` | 兼容 `~/.anyvia`；新布局可支持 XDG，不能默默迁移已有目录 |
| 登录启动 | 当前用户启动项 | 系统登录项/既有 launchd 按实际安装方式 | systemd --user/桌面 autostart；headless 按部署方式 |
| 私有文件 | SID/DACL、重解析点校验 | owner/mode、Keychain | uid/mode、Secret Service 或显式私有文件 |
| 认证与权限 | Windows Hello/WebAuthn、UAC；凭据不跨机复制 | Touch ID/Keychain、系统隐私权限 | 浏览器 WebAuthn/外部认证器，polkit/sudo 受限动作 |
| 终端 | ConPTY；PowerShell/cmd；WSL 另实例 | PTY；zsh/bash；GUI PATH 与 shell PATH 分开 | PTY；bash/zsh；无桌面登录走设备码/链接 |
| Agent 运行能力 | 按现有验证能力开放 | 按现有验证能力开放 | native Linux/WSL/容器分别记录能力 |
| 网络与 Tailscale | 本机服务和用户身份分开 | 识别客户端变体 | 权限/路由依部署方式探测 |

WSL 是独立的 Linux 环境，不能把可见的 Windows exe 当 Linux CLI，也不能共享活动 DB、node_modules、运行凭据。设置中显式显示“Windows 原生 / WSL Ubuntu / 远端主机”。远程面板能管理网关业务配置，不自动获得网关所在系统的登录项、安装软件或提权能力。

## 11. 配置底座与接口设计

### 11.1 配置注册表

每项至少登记 `id/type/default/constraints/scope/platforms/source/editability/secretRef/applyMode/backupPolicy/requiresCapability/dependencies/revision`。作用域区分 node、host、space、connection、device、client；敏感设置再区分保存许可与执行许可。

配置来源明确优先级：发行默认 → 已登记持久配置 → 明确的启动覆盖。保留现有 env/file 兼容读取；覆盖状态下标记“受启动配置管理”，不要保存 UI 后仍被环境值覆盖而显示成功。目标是逐步统一持久配置入口，不一轮重写所有 loader。

设置事务：读取 effective 配置 → 修改草稿 → validate → preview（变化/影响/需重启/权限）→ CAS apply → 回读核验。可热更新的项按模块实现；路径、服务、进程 profile 等走维护事务。失败保留旧版本；已有新写入后不做数据库盲回滚。

Owner API 管理普通业务设置；本机桥只接受固定操作类型及有界结构化字段，如目录选择、服务状态、受管 profile 写入、恢复切换。不得接受任意命令、任意文件读写或任意 env blob。当前本机/HTTP 边界需要正式扩展；不能绕过现有“仅私有部署文件可决定可执行程序/目的地”的约束。

### 11.2 建议接口（新设计，不代表已存在）

- `GET settings/catalog`、`GET settings/effective`、`POST settings/preview`、`POST settings/apply`。
- `POST backup/profiles/preview|apply`、`POST backup/create`、`GET backup/jobs/:id`、`POST backup/verify`。
- `POST restore/inspect|plan`、`POST restore/prepare`、本机 `restore/activate`、`POST restore/reconcile`。
- `GET host/capabilities`、本机 `credentials/store|rotate`、`terminal/auth/start|cancel`、`network/tailscale/inspect|preview|apply`。

路径具体命名服从现有 v3 owner/router 风格；既有 `/v3/owner/personal/backup` 可以先加兼容 facade，不为了新命名删旧 API。所有长任务用 job ID、阶段、可取消点、结构化错误和恢复建议；状态可能更新时使用事件/短轮询，页面隐藏停止无关刷新。

## 12. 实施顺序与验收

| 阶段 | 交付范围 | 通过条件 |
|---|---|---|
| A：恢复闭环与备份可达 | B1–B4、可视化本地目标、加密文件导出/导入、双口令验证、恢复覆盖报告、恢复接管 | 从全新安装无需手改文件完成备份→异目录恢复→新连接登记；旧权限/未知任务不复活 |
| B：统一配置基础 | 注册表、有效配置/来源、预览/CAS/回读、公共设置导航、原生受限桥 | 现有入口无两份存储；修改有效且可诊断；端口/路径错误不破坏原实例 |
| C：连接/API/终端 | profile 编辑器、统一 secret 引用、模型用途、PTY 登录、策略与实际能力展示 | 已有适配逐个完成安装/账户/握手/任务分层；不支持能力不可假开 |
| D：跨平台与网络 | 路径映射、Tailscale、TLS/回调依赖、Windows/Mac/Linux supervisor | Mac→Windows→Linux 等真实迁移矩阵；Tailscale 新身份/自有映射核验 |
| E：自动化与完整高级配置 | 定时备份、保留/空间、诊断、扫描与用量、通知推送、资源与外观 | 休眠、断网、崩溃、过期/撤权、并发配置等故障有可恢复状态 |

A、B 需先设计共同对象边界，避免 A 临时写 env 绕过 B。D 的平台能力探测可提前开展。Tailscale 和云备份不应成为本地备份首版的前置依赖。

关键验收矩阵：

1. Windows/macOS/Linux 同机恢复，以及三平台两两迁移共六个方向；覆盖 arm64/x64。WSL 测试不能代替目标 Linux 安装/服务验收。
2. v1 原始目录、v1 `.avb`、新增格式；同版本、允许升级、拒绝新 schema 降级；配置缺失仍能导入资料。
3. 空库/有历史/附件/删除记录/密钥轮换前后、两种口令错误、媒体缺失、旧权限和 unknown 任务；恢复后数据可读与授权可用分别检查。
4. 云下载→prepare→桌面 activate 贯通，单 `.avb` 离线恢复贯通；原始与准备目录不能混淆；不能信任未认证路径。
5. 清单/事件/附件篡改、磁盘满、外盘拔出、网络中断、账号切换、取消、进程崩溃、重复提交、同目录并发；恢复保留原库且可明确继续。
6. Tailscale 已有多个服务、未安装、未登录、无权限、不同 tailnet、主机名冲突、旧 IP 不存在、跨变体恢复；不删除他人映射，Funnel 不自动开启。
7. 设置里 port/url/TLS/origin/WebAuthn/MCP/callback 联动；重启后回读实际值；客户端所在机器与被管理机器不混淆。
8. 终端登录超时、断线和取消；原生工具批准只对应精确请求；Windows/WSL/Mac/Linux 环境独立；旧终端与登录不自动恢复。
9. 自动备份无人打开面板也能执行；口令/密钥不可得有明确失败；保留删除仅针对可证明归属的备份，失败不删最后可恢复包。
10. macOS 原生、Windows WebView2、Linux 浏览器/CLI 的目录、权限和服务真实验收；路径含空格/中文/大小写差异/UNC/junction/symlink。

## 13. 最初只读检查阶段的验证（实施前）

已运行仓库标准隔离入口，使用固定项目运行时 `v22.23.2-anyvia-ipc2`：

```text
python scripts/r6-isolated.py pnpm exec vitest run --project node
  tests/personal-cloud-backup.test.ts
  tests/prepared-restore-controller.test.ts
  tests/personal-history-backup.test.ts
  tests/personal-attachments-backup.test.ts
  tests/personal-cloud-backup-account-root.test.ts
  tests/restore-configuration-link.test.ts
结果：6 files passed，21 tests passed。
```

另运行 B1 合成复现，结果如 §2.3。现有测试分别覆盖原始备份/云恢复/桌面准备，但未因此证明页面到桌面的交接成立。21 项通过也不证明 Google/微软真实账户上传、Mac/Windows 跨机器迁移、Linux 服务安装或真实 Tailscale 配置已经验收。

以上是最初只读检查阶段的记录。随后用户明确授权实施、两位 subagent 交叉评审、验收与提交，实施状态以 [实施补充与验收](2026-10-22-backup-settings-implementation.md) 为准。本总方案中的长期能力矩阵不是已实现清单。

检查期间工作区另有并行修改继续出现（Windows README、导航测试及图标等），本轮均未触碰；源码行号和候选状态以报告生成时为准，实施前需重新核对当前候选。
