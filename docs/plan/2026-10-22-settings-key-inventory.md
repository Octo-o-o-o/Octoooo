# 配置键源码索引（2026-10-22）

与 [完整方案](2026-10-22-backup-settings-cross-platform.md) 配套。只扫描 Git 跟踪的产品/运行脚本源码，不读取实际环境、私有配置或凭据。

方法：枚举 OCTO_/ANYVIA_ 标识，以及直接 env 属性访问。它是源码候选索引，不是声称每个标识都是运行时配置：包含内部协议、测试/演示符号和动态前缀，已单列处理。间接键访问、JSON profile、数据库配置和硬编码常量另见主方案，不能只依靠正则认定清单完整。

实施前检查共 141 个 OCTO_/ANYVIA_ 候选标识。每项最多列三个位置；位置是当前工作区源码行。

| 键名/标识 | 归属 | 面板处理 | 源码位置 |
|---|---|---|---|
| `ANYVIA_ACP_CONNECTIONS_FILE` | Agent profile | 现有私有配置入口；新增受管编辑器与核验 | [apps/gateway/src/config.ts:378](../../apps/gateway/src/config.ts#L378) |
| `ANYVIA_AVATAR_DECODER_IMAGE` | 语音/模型/呈现 | 按用途复用服务配置，命令/镜像由本机受管 | [apps/gateway/src/avatars/isolate.ts:77](../../apps/gateway/src/avatars/isolate.ts#L77)、[apps/gateway/src/avatars/isolate.ts:80](../../apps/gateway/src/avatars/isolate.ts#L80) |
| `ANYVIA_BROKER_TEST` | 内部/工具符号 | 只读事实或内部协议；不作为用户可编辑参数 | [surfaces/desktop/macos/DesktopLocalUnlockBroker.swift:12](../../surfaces/desktop/macos/DesktopLocalUnlockBroker.swift#L12) |
| `ANYVIA_CHROME_PATH` | 工具路径 | 诊断/工具用途，按真实使用位置决定是否需要产品 UI | [scripts/verify-ai-native-focus.mjs:72](../../scripts/verify-ai-native-focus.mjs#L72) |
| `ANYVIA_CLAUDE_CONNECTIONS_FILE` | Agent profile | 现有私有配置入口；新增受管编辑器与核验 | [apps/gateway/src/config.ts:384](../../apps/gateway/src/config.ts#L384) |
| `ANYVIA_CLAUDE_MAC_SCOPE_FILE` | Agent profile | 现有私有配置入口；新增受管编辑器与核验 | [apps/gateway/src/config.ts:375](../../apps/gateway/src/config.ts#L375) |
| `ANYVIA_CODEX_CONNECTIONS_FILE` | Agent profile | 现有私有配置入口；新增受管编辑器与核验 | [apps/gateway/src/config.ts:374](../../apps/gateway/src/config.ts#L374) |
| `ANYVIA_CONNECTION_OK` | 内部/工具符号 | 只读事实或内部协议；不作为用户可编辑参数 | [apps/gateway/src/adapters/sqlite/connection-trial-types.ts:4](../../apps/gateway/src/adapters/sqlite/connection-trial-types.ts#L4)、[apps/gateway/src/gateway/controlled-host/controlled-linux-connections.ts:93](../../apps/gateway/src/gateway/controlled-host/controlled-linux-connections.ts#L93)、[apps/gateway/src/gateway/personal-connections-runtime.ts:55](../../apps/gateway/src/gateway/personal-connections-runtime.ts#L55) |
| `ANYVIA_CONNECTOR_` | 动态凭据族 | 这是前缀，不是完整环境键；各实例独立 secret | [apps/gateway/src/adapters/external-connectors.ts:20](../../apps/gateway/src/adapters/external-connectors.ts#L20) |
| `ANYVIA_CONTROLLED_CODEX_FILE` | Agent profile | 现有私有配置入口；新增受管编辑器与核验 | [apps/gateway/src/config.ts:377](../../apps/gateway/src/config.ts#L377) |
| `ANYVIA_DESKTOP_PARENT_PID` | 内部/工具符号 | 只读事实或内部协议；不作为用户可编辑参数 | [apps/gateway/src/installer.ts:234](../../apps/gateway/src/installer.ts#L234)、[apps/gateway/src/installer.ts:244](../../apps/gateway/src/installer.ts#L244)、[surfaces/desktop/macos/DesktopWalkthrough.swift:174](../../surfaces/desktop/macos/DesktopWalkthrough.swift#L174) |
| `ANYVIA_GATEWAY_ORIGIN` | 连接/宿主桥 | 由连接配置生成；凭据引用与运行绑定，不直接裸填 | [scripts/serve-web.mjs:8](../../scripts/serve-web.mjs#L8) |
| `ANYVIA_HOME` | 存储 | 显示有效路径；迁移使用维护事务 | [apps/gateway/src/installer.ts:51](../../apps/gateway/src/installer.ts#L51)、[scripts/r6-isolated.py:9](../../scripts/r6-isolated.py#L9)、[scripts/run-upgrade-check.py:116](../../scripts/run-upgrade-check.py#L116) |
| `ANYVIA_MCP_ACCESS_TOKEN` | 连接/宿主桥 | 由连接配置生成；凭据引用与运行绑定，不直接裸填 | [apps/gateway/src/adapters/mcp-stdio.ts:17](../../apps/gateway/src/adapters/mcp-stdio.ts#L17)、[surfaces/desktop/macos/McpCredentialLauncher.swift:62](../../surfaces/desktop/macos/McpCredentialLauncher.swift#L62) |
| `ANYVIA_MCP_CREDENTIAL_REF` | 连接/宿主桥 | 由连接配置生成；凭据引用与运行绑定，不直接裸填 | [apps/gateway/src/adapters/mcp-stdio.ts:11](../../apps/gateway/src/adapters/mcp-stdio.ts#L11)、[apps/gateway/src/cli.ts:282](../../apps/gateway/src/cli.ts#L282)、[surfaces/desktop/macos/McpCredentialLauncher.swift:62](../../surfaces/desktop/macos/McpCredentialLauncher.swift#L62) |
| `ANYVIA_MCP_LOOPBACK_DEVELOPMENT` | 连接/宿主桥 | 由连接配置生成；凭据引用与运行绑定，不直接裸填 | [apps/gateway/src/adapters/mcp-stdio.ts:22](../../apps/gateway/src/adapters/mcp-stdio.ts#L22)、[surfaces/desktop/macos/McpCredentialLauncher.swift:62](../../surfaces/desktop/macos/McpCredentialLauncher.swift#L62) |
| `ANYVIA_MCP_RESOURCE` | 连接/宿主桥 | 由连接配置生成；凭据引用与运行绑定，不直接裸填 | [apps/gateway/src/adapters/mcp-stdio.ts:17](../../apps/gateway/src/adapters/mcp-stdio.ts#L17)、[apps/gateway/src/adapters/mcp-stdio.ts:19](../../apps/gateway/src/adapters/mcp-stdio.ts#L19)、[surfaces/desktop/macos/McpCredentialLauncher.swift:62](../../surfaces/desktop/macos/McpCredentialLauncher.swift#L62) |
| `ANYVIA_MCP_SECRET_MOUNT` | 连接/宿主桥 | 由连接配置生成；凭据引用与运行绑定，不直接裸填 | [apps/gateway/src/adapters/mcp-credential-protection.ts:13](../../apps/gateway/src/adapters/mcp-credential-protection.ts#L13) |
| `ANYVIA_MODEL_CAPABILITY` | 内部/工具符号 | 只读事实或内部协议；不作为用户可编辑参数 | [apps/agent-host/src/linux-worker.ts:26](../../apps/agent-host/src/linux-worker.ts#L26)、[apps/agent-host/src/native-rpc.ts:43](../../apps/agent-host/src/native-rpc.ts#L43)、[apps/agent-host/src/native-rpc.ts:44](../../apps/agent-host/src/native-rpc.ts#L44) |
| `ANYVIA_NOTARY_PROFILE` | 内部/工具符号 | 只读事实或内部协议；不作为用户可编辑参数 | [scripts/notarize-desktop.ts:7](../../scripts/notarize-desktop.ts#L7)、[scripts/notarize-desktop.ts:8](../../scripts/notarize-desktop.ts#L8) |
| `ANYVIA_OPENCLAW_CONNECTION_FILE` | Agent profile | 现有私有配置入口；新增受管编辑器与核验 | [apps/gateway/src/config.ts:381](../../apps/gateway/src/config.ts#L381) |
| `ANYVIA_OPENCLAW_LINUX_SCOPE_FILE` | Agent profile | 现有私有配置入口；新增受管编辑器与核验 | [apps/gateway/src/config.ts:382](../../apps/gateway/src/config.ts#L382) |
| `ANYVIA_OPENCLAW_MAC_SCOPE_FILE` | Agent profile | 现有私有配置入口；新增受管编辑器与核验 | [apps/gateway/src/config.ts:383](../../apps/gateway/src/config.ts#L383) |
| `ANYVIA_OPENCODE_CONNECTION_FILE` | Agent profile | 现有私有配置入口；新增受管编辑器与核验 | [apps/gateway/src/config.ts:379](../../apps/gateway/src/config.ts#L379) |
| `ANYVIA_OPENCODE_LINUX_SCOPE_FILE` | Agent profile | 现有私有配置入口；新增受管编辑器与核验 | [apps/gateway/src/config.ts:380](../../apps/gateway/src/config.ts#L380) |
| `ANYVIA_OPENCODE_MAC_SCOPE_FILE` | Agent profile | 现有私有配置入口；新增受管编辑器与核验 | [apps/gateway/src/config.ts:376](../../apps/gateway/src/config.ts#L376) |
| `ANYVIA_PC_FILETIME` | 内部/工具符号 | 只读事实或内部协议；不作为用户可编辑参数 | [apps/gateway/src/adapters/saydo/windows-pipe.ts:303](../../apps/gateway/src/adapters/saydo/windows-pipe.ts#L303)、[apps/gateway/src/adapters/saydo/windows-pipe.ts:312](../../apps/gateway/src/adapters/saydo/windows-pipe.ts#L312) |
| `ANYVIA_PC_OVERLAPPED` | 内部/工具符号 | 只读事实或内部协议；不作为用户可编辑参数 | [apps/gateway/src/adapters/saydo/windows-pipe.ts:306](../../apps/gateway/src/adapters/saydo/windows-pipe.ts#L306) |
| `ANYVIA_PC_SECURITY_ATTRIBUTES` | 内部/工具符号 | 只读事实或内部协议；不作为用户可编辑参数 | [apps/gateway/src/adapters/saydo/windows-pipe.ts:305](../../apps/gateway/src/adapters/saydo/windows-pipe.ts#L305)、[apps/gateway/src/adapters/saydo/windows-pipe.ts:350](../../apps/gateway/src/adapters/saydo/windows-pipe.ts#L350)、[apps/gateway/src/adapters/saydo/windows-pipe.ts:377](../../apps/gateway/src/adapters/saydo/windows-pipe.ts#L377) |
| `ANYVIA_PC_TOKEN_USER` | 内部/工具符号 | 只读事实或内部协议；不作为用户可编辑参数 | [apps/gateway/src/adapters/saydo/windows-pipe.ts:304](../../apps/gateway/src/adapters/saydo/windows-pipe.ts#L304) |
| `ANYVIA_PLAYWRIGHT_PATH` | 工具路径 | 诊断/工具用途，按真实使用位置决定是否需要产品 UI | [scripts/verify-ai-native-focus.mjs:69](../../scripts/verify-ai-native-focus.mjs#L69) |
| `ANYVIA_SOURCE_` | 动态凭据族 | 这是前缀，不是完整环境键；各实例独立 secret | [apps/gateway/src/adapters/external-sources.ts:21](../../apps/gateway/src/adapters/external-sources.ts#L21) |
| `ANYVIA_UPGRADE_HOME` | 内部/工具符号 | 只读事实或内部协议；不作为用户可编辑参数 | [apps/gateway/src/config.ts:341](../../apps/gateway/src/config.ts#L341)、[apps/gateway/src/config.ts:342](../../apps/gateway/src/config.ts#L342)、[apps/gateway/src/config.ts:343](../../apps/gateway/src/config.ts#L343) |
| `ANYVIA_UPGRADE_OPERATION` | 内部/工具符号 | 只读事实或内部协议；不作为用户可编辑参数 | [apps/gateway/src/config.ts:341](../../apps/gateway/src/config.ts#L341)、[apps/gateway/src/config.ts:342](../../apps/gateway/src/config.ts#L342)、[apps/gateway/src/config.ts:343](../../apps/gateway/src/config.ts#L343) |
| `ANYVIA_VOICE_STEER_OK` | 内部/工具符号 | 只读事实或内部协议；不作为用户可编辑参数 | [scripts/voice-project-native-proof.ts:75](../../scripts/voice-project-native-proof.ts#L75)、[scripts/voice-project-native-proof.ts:101](../../scripts/voice-project-native-proof.ts#L101) |
| `ANYVIA_VOICE_STEER_WAIT` | 内部/工具符号 | 只读事实或内部协议；不作为用户可编辑参数 | [scripts/voice-project-native-proof.ts:70](../../scripts/voice-project-native-proof.ts#L70) |
| `ANYVIA_WEB_PRODUCT` | 内部/工具符号 | 只读事实或内部协议；不作为用户可编辑参数 | [scripts/serve-web.mjs:5](../../scripts/serve-web.mjs#L5) |
| `OCTO_ALLOW_REMOTE` | 网络/网关 | 类型化编辑，联动验证及生效状态 | [apps/gateway/src/platform/endpoint.mjs:121](../../apps/gateway/src/platform/endpoint.mjs#L121)、[apps/gateway/src/platform/endpoint.mjs:130](../../apps/gateway/src/platform/endpoint.mjs#L130) |
| `OCTO_APNS_ENABLED` | 通知与推送 | 复用对应页面；补服务账户、地址和参数配置 | [apps/gateway/src/adapters/push/provider.ts:12](../../apps/gateway/src/adapters/push/provider.ts#L12) |
| `OCTO_APNS_KEY_FILE` | 通知与推送 | 复用对应页面；补服务账户、地址和参数配置 | [apps/gateway/src/adapters/push/provider.ts:12](../../apps/gateway/src/adapters/push/provider.ts#L12) |
| `OCTO_APNS_KEY_ID` | 通知与推送 | 复用对应页面；补服务账户、地址和参数配置 | [apps/gateway/src/adapters/push/provider.ts:12](../../apps/gateway/src/adapters/push/provider.ts#L12) |
| `OCTO_APNS_SANDBOX` | 通知与推送 | 复用对应页面；补服务账户、地址和参数配置 | [apps/gateway/src/adapters/push/provider.ts:12](../../apps/gateway/src/adapters/push/provider.ts#L12) |
| `OCTO_APNS_TEAM_ID` | 通知与推送 | 复用对应页面；补服务账户、地址和参数配置 | [apps/gateway/src/adapters/push/provider.ts:12](../../apps/gateway/src/adapters/push/provider.ts#L12) |
| `OCTO_APNS_TOPIC` | 通知与推送 | 复用对应页面；补服务账户、地址和参数配置 | [apps/gateway/src/adapters/push/provider.ts:12](../../apps/gateway/src/adapters/push/provider.ts#L12) |
| `OCTO_ASSISTANT_LLM_API_KEY` | 语音/模型/呈现 | 按用途复用服务配置，命令/镜像由本机受管 | [apps/gateway/src/config.ts:169](../../apps/gateway/src/config.ts#L169)、[scripts/set-env-secret.sh:3](../../scripts/set-env-secret.sh#L3) |
| `OCTO_ASSISTANT_LLM_BASE_URL` | 语音/模型/呈现 | 按用途复用服务配置，命令/镜像由本机受管 | [apps/gateway/src/config.ts:171](../../apps/gateway/src/config.ts#L171) |
| `OCTO_ASSISTANT_LLM_MODEL` | 语音/模型/呈现 | 按用途复用服务配置，命令/镜像由本机受管 | [apps/gateway/src/config.ts:173](../../apps/gateway/src/config.ts#L173) |
| `OCTO_ASSISTANT_LLM_TIMEOUT_MS` | 语音/模型/呈现 | 按用途复用服务配置，命令/镜像由本机受管 | [apps/gateway/src/config.ts:178](../../apps/gateway/src/config.ts#L178) |
| `OCTO_BACKUP_DIR` | 备份恢复 | 扩展现有备份页；计划等新增项见主方案 | [apps/gateway/src/backup.ts:340](../../apps/gateway/src/backup.ts#L340)、[apps/gateway/src/gateway/composition.ts:231](../../apps/gateway/src/gateway/composition.ts#L231)、[apps/gateway/src/preflight.ts:607](../../apps/gateway/src/preflight.ts#L607) |
| `OCTO_BACKUP_KEEP` | 备份恢复 | 扩展现有备份页；计划等新增项见主方案 | [apps/gateway/src/backup.ts:341](../../apps/gateway/src/backup.ts#L341)、[apps/gateway/src/backup.ts:343](../../apps/gateway/src/backup.ts#L343)、[apps/gateway/src/gateway/composition.ts:231](../../apps/gateway/src/gateway/composition.ts#L231) |
| `OCTO_CALLBACK_BASE_URL` | 通知与推送 | 复用对应页面；补服务账户、地址和参数配置 | [apps/gateway/src/adapters/mac-surface.ts:47](../../apps/gateway/src/adapters/mac-surface.ts#L47)、[apps/gateway/src/config.ts:188](../../apps/gateway/src/config.ts#L188)、[apps/gateway/src/config.ts:196](../../apps/gateway/src/config.ts#L196) |
| `OCTO_CALLBACK_SECRET` | 通知与推送 | 复用对应页面；补服务账户、地址和参数配置 | [apps/gateway/src/adapters/mac-surface.ts:49](../../apps/gateway/src/adapters/mac-surface.ts#L49)、[apps/gateway/src/adapters/mac-surface.ts:50](../../apps/gateway/src/adapters/mac-surface.ts#L50)、[apps/gateway/src/config.ts:189](../../apps/gateway/src/config.ts#L189) |
| `OCTO_CLAUDE_USAGE_FILE` | 用量与来源 | 展示采集来源、平台与当前有效参数 | [apps/gateway/src/config.ts:132](../../apps/gateway/src/config.ts#L132)、[scripts/claude-usage-statusline.mjs:14](../../scripts/claude-usage-statusline.mjs#L14) |
| `OCTO_CONNECTORS_FILE` | 外部连接/来源 | 受管 schema 编辑器；不把 URL 保存等同执行授权 | [apps/gateway/src/config.ts:360](../../apps/gateway/src/config.ts#L360) |
| `OCTO_CONSUMPTION_DATASET_ID` | 用量与来源 | 展示采集来源、平台与当前有效参数 | [apps/gateway/src/consumption/config.ts:33](../../apps/gateway/src/consumption/config.ts#L33) |
| `OCTO_CONSUMPTION_ENABLED` | 用量与来源 | 展示采集来源、平台与当前有效参数 | [apps/gateway/src/consumption/config.ts:11](../../apps/gateway/src/consumption/config.ts#L11) |
| `OCTO_CONSUMPTION_EXECUTABLE` | 用量与来源 | 展示采集来源、平台与当前有效参数 | [apps/gateway/src/consumption/config.ts:12](../../apps/gateway/src/consumption/config.ts#L12) |
| `OCTO_CONSUMPTION_PROVIDERS` | 用量与来源 | 展示采集来源、平台与当前有效参数 | [apps/gateway/src/consumption/config.ts:14](../../apps/gateway/src/consumption/config.ts#L14) |
| `OCTO_CONSUMPTION_SHA256` | 用量与来源 | 展示采集来源、平台与当前有效参数 | [apps/gateway/src/consumption/config.ts:13](../../apps/gateway/src/consumption/config.ts#L13) |
| `OCTO_CONSUMPTION_TIME_ZONE` | 用量与来源 | 展示采集来源、平台与当前有效参数 | [apps/gateway/src/consumption/config.ts:15](../../apps/gateway/src/consumption/config.ts#L15) |
| `OCTO_CURSOR_STATE_DB` | 用量与来源 | 展示采集来源、平台与当前有效参数 | [apps/gateway/src/adapters/usage/official-quota.ts:322](../../apps/gateway/src/adapters/usage/official-quota.ts#L322) |
| `OCTO_DB_PATH` | 存储 | 显示有效路径；迁移使用维护事务 | [apps/gateway/src/backup.ts:337](../../apps/gateway/src/backup.ts#L337)、[apps/gateway/src/config.ts:339](../../apps/gateway/src/config.ts#L339)、[apps/gateway/src/gateway/composition.ts:231](../../apps/gateway/src/gateway/composition.ts#L231) |
| `OCTO_DEMO_CANDIDATE` | 内部/工具符号 | 只读事实或内部协议；不作为用户可编辑参数 | [scripts/recordings/core-walkthrough.mjs:9](../../scripts/recordings/core-walkthrough.mjs#L9) |
| `OCTO_DEVICES_PATH` | 存储 | 显示有效路径；迁移使用维护事务 | [apps/gateway/src/backup.ts:339](../../apps/gateway/src/backup.ts#L339)、[apps/gateway/src/config.ts:346](../../apps/gateway/src/config.ts#L346)、[apps/gateway/src/gateway/composition.ts:231](../../apps/gateway/src/gateway/composition.ts#L231) |
| `OCTO_DEVICE_TLS_CERT_FILE` | 网络/网关 | 类型化编辑，联动验证及生效状态 | [apps/gateway/src/device-ingress.ts:11](../../apps/gateway/src/device-ingress.ts#L11) |
| `OCTO_DEVICE_TLS_ENABLED` | 网络/网关 | 类型化编辑，联动验证及生效状态 | [apps/gateway/src/device-ingress.ts:7](../../apps/gateway/src/device-ingress.ts#L7) |
| `OCTO_DEVICE_TLS_HOST` | 网络/网关 | 类型化编辑，联动验证及生效状态 | [apps/gateway/src/device-ingress.ts:8](../../apps/gateway/src/device-ingress.ts#L8) |
| `OCTO_DEVICE_TLS_KEY_FILE` | 网络/网关 | 类型化编辑，联动验证及生效状态 | [apps/gateway/src/device-ingress.ts:10](../../apps/gateway/src/device-ingress.ts#L10) |
| `OCTO_DEVICE_TLS_PORT` | 网络/网关 | 类型化编辑，联动验证及生效状态 | [apps/gateway/src/device-ingress.ts:9](../../apps/gateway/src/device-ingress.ts#L9) |
| `OCTO_EVENT_LOG` | 存储 | 显示有效路径；迁移使用维护事务 | [apps/gateway/src/backup.ts:338](../../apps/gateway/src/backup.ts#L338)、[apps/gateway/src/config.ts:345](../../apps/gateway/src/config.ts#L345)、[apps/gateway/src/gateway/composition.ts:231](../../apps/gateway/src/gateway/composition.ts#L231) |
| `OCTO_FCM_ENABLED` | 通知与推送 | 复用对应页面；补服务账户、地址和参数配置 | [apps/gateway/src/adapters/push/provider.ts:13](../../apps/gateway/src/adapters/push/provider.ts#L13) |
| `OCTO_FCM_KEY_FILE` | 通知与推送 | 复用对应页面；补服务账户、地址和参数配置 | [apps/gateway/src/adapters/push/provider.ts:13](../../apps/gateway/src/adapters/push/provider.ts#L13) |
| `OCTO_FCM_PROJECT_ID` | 通知与推送 | 复用对应页面；补服务账户、地址和参数配置 | [apps/gateway/src/adapters/push/provider.ts:13](../../apps/gateway/src/adapters/push/provider.ts#L13) |
| `OCTO_FEISHU_APP_ID` | 通知与推送 | 复用对应页面；补服务账户、地址和参数配置 | [apps/gateway/src/channels/feishu/protocol.ts:7](../../apps/gateway/src/channels/feishu/protocol.ts#L7)、[apps/gateway/src/channels/feishu/protocol.ts:10](../../apps/gateway/src/channels/feishu/protocol.ts#L10) |
| `OCTO_FEISHU_APP_SECRET` | 通知与推送 | 复用对应页面；补服务账户、地址和参数配置 | [apps/gateway/src/channels/feishu/protocol.ts:10](../../apps/gateway/src/channels/feishu/protocol.ts#L10) |
| `OCTO_FEISHU_CONTROL_ACCEPTANCE` | 通知与推送 | 复用对应页面；补服务账户、地址和参数配置 | [apps/gateway/src/channels/feishu/protocol.ts:11](../../apps/gateway/src/channels/feishu/protocol.ts#L11) |
| `OCTO_FEISHU_TENANT` | 通知与推送 | 复用对应页面；补服务账户、地址和参数配置 | [apps/gateway/src/channels/feishu/protocol.ts:10](../../apps/gateway/src/channels/feishu/protocol.ts#L10) |
| `OCTO_FEISHU_TEST_AUDIENCES` | 通知与推送 | 复用对应页面；补服务账户、地址和参数配置 | [apps/gateway/src/channels/feishu/protocol.ts:8](../../apps/gateway/src/channels/feishu/protocol.ts#L8) |
| `OCTO_HARMONY_PUSH_CATEGORY` | 通知与推送 | 复用对应页面；补服务账户、地址和参数配置 | [apps/gateway/src/adapters/push/provider.ts:14](../../apps/gateway/src/adapters/push/provider.ts#L14) |
| `OCTO_HARMONY_PUSH_ENABLED` | 通知与推送 | 复用对应页面；补服务账户、地址和参数配置 | [apps/gateway/src/adapters/push/provider.ts:14](../../apps/gateway/src/adapters/push/provider.ts#L14) |
| `OCTO_HARMONY_PUSH_KEY_FILE` | 通知与推送 | 复用对应页面；补服务账户、地址和参数配置 | [apps/gateway/src/adapters/push/provider.ts:14](../../apps/gateway/src/adapters/push/provider.ts#L14) |
| `OCTO_HARMONY_PUSH_PROJECT_ID` | 通知与推送 | 复用对应页面；补服务账户、地址和参数配置 | [apps/gateway/src/adapters/push/provider.ts:14](../../apps/gateway/src/adapters/push/provider.ts#L14) |
| `OCTO_HARMONY_PUSH_TEST` | 通知与推送 | 复用对应页面；补服务账户、地址和参数配置 | [apps/gateway/src/adapters/push/provider.ts:14](../../apps/gateway/src/adapters/push/provider.ts#L14) |
| `OCTO_HOST` | 网络/网关 | 类型化编辑，联动验证及生效状态 | [apps/gateway/src/installer.ts:104](../../apps/gateway/src/installer.ts#L104)、[apps/gateway/src/local-env.ts:63](../../apps/gateway/src/local-env.ts#L63)、[apps/gateway/src/local-env.ts:399](../../apps/gateway/src/local-env.ts#L399) |
| `OCTO_LAN_TLS_CERT` | 网络/网关 | 类型化编辑，联动验证及生效状态 | [scripts/lan-device-tls.mjs:9](../../scripts/lan-device-tls.mjs#L9)、[scripts/lan-device-tls.mjs:12](../../scripts/lan-device-tls.mjs#L12) |
| `OCTO_LAN_TLS_HOST` | 网络/网关 | 类型化编辑，联动验证及生效状态 | [scripts/lan-device-tls.mjs:7](../../scripts/lan-device-tls.mjs#L7) |
| `OCTO_LAN_TLS_KEY` | 网络/网关 | 类型化编辑，联动验证及生效状态 | [scripts/lan-device-tls.mjs:10](../../scripts/lan-device-tls.mjs#L10)、[scripts/lan-device-tls.mjs:12](../../scripts/lan-device-tls.mjs#L12) |
| `OCTO_LAN_TLS_PORT` | 网络/网关 | 类型化编辑，联动验证及生效状态 | [scripts/lan-device-tls.mjs:6](../../scripts/lan-device-tls.mjs#L6) |
| `OCTO_LAN_TLS_UPSTREAM` | 网络/网关 | 类型化编辑，联动验证及生效状态 | [scripts/lan-device-tls.mjs:8](../../scripts/lan-device-tls.mjs#L8) |
| `OCTO_MAC_DEVICE_ID` | 本机 Surface/设备 | 设备专属设置；token 重新配对 | [apps/gateway/src/adapters/mac-surface.ts:26](../../apps/gateway/src/adapters/mac-surface.ts#L26) |
| `OCTO_MAC_DEVICE_TOKEN` | 本机 Surface/设备 | 设备专属设置；token 重新配对 | [apps/gateway/src/adapters/mac-surface.ts:45](../../apps/gateway/src/adapters/mac-surface.ts#L45) |
| `OCTO_NODE` | 运行时 | 来源/版本只读；通过安装维护操作更改 | [scripts/observe-hook-v2.mjs:15](../../scripts/observe-hook-v2.mjs#L15)、[scripts/observe-hook-worker.py:24](../../scripts/observe-hook-worker.py#L24)、[scripts/observe-hook.sh:3](../../scripts/observe-hook.sh#L3) |
| `OCTO_NODE_PATH` | 运行时 | 来源/版本只读；通过安装维护操作更改 | [scripts/launchd.mjs:40](../../scripts/launchd.mjs#L40) |
| `OCTO_NTFY_PRIORITY` | 通知与推送 | 复用对应页面；补服务账户、地址和参数配置 | [apps/gateway/src/config.ts:227](../../apps/gateway/src/config.ts#L227)、[apps/gateway/src/config.ts:248](../../apps/gateway/src/config.ts#L248)、[apps/gateway/src/config.ts:295](../../apps/gateway/src/config.ts#L295) |
| `OCTO_NTFY_SERVER` | 通知与推送 | 复用对应页面；补服务账户、地址和参数配置 | [apps/gateway/src/config.ts:212](../../apps/gateway/src/config.ts#L212)、[apps/gateway/src/config.ts:245](../../apps/gateway/src/config.ts#L245)、[apps/gateway/src/config.ts:246](../../apps/gateway/src/config.ts#L246) |
| `OCTO_NTFY_TOKEN` | 通知与推送 | 复用对应页面；补服务账户、地址和参数配置 | [apps/gateway/src/config.ts:213](../../apps/gateway/src/config.ts#L213)、[apps/gateway/src/config.ts:219](../../apps/gateway/src/config.ts#L219)、[apps/gateway/src/config.ts:254](../../apps/gateway/src/config.ts#L254) |
| `OCTO_NTFY_TOPIC` | 通知与推送 | 复用对应页面；补服务账户、地址和参数配置 | [apps/gateway/src/config.ts:211](../../apps/gateway/src/config.ts#L211)、[apps/gateway/src/config.ts:240](../../apps/gateway/src/config.ts#L240)、[apps/gateway/src/config.ts:242](../../apps/gateway/src/config.ts#L242) |
| `OCTO_OBSERVE_DIAG` | 内部/工具符号 | 只读事实或内部协议；不作为用户可编辑参数 | [apps/gateway/src/cli.ts:145](../../apps/gateway/src/cli.ts#L145) |
| `OCTO_OBSERVE_HOST` | 会话观察 | 扫描范围/采样设置；源身份不可任意冒用 | [apps/gateway/src/adapters/session-scan.ts:75](../../apps/gateway/src/adapters/session-scan.ts#L75)、[apps/gateway/src/cli.ts:540](../../apps/gateway/src/cli.ts#L540)、[scripts/observe-hook.sh:3](../../scripts/observe-hook.sh#L3) |
| `OCTO_OBSERVE_INSTANCE` | 会话观察 | 扫描范围/采样设置；源身份不可任意冒用 | [apps/gateway/src/adapters/session-scan.ts:76](../../apps/gateway/src/adapters/session-scan.ts#L76)、[apps/gateway/src/cli.ts:539](../../apps/gateway/src/cli.ts#L539) |
| `OCTO_OWNER_TOKEN` | 安全/身份 | 专用凭据或注册操作；默认不回显，不恢复旧授权 | [apps/gateway/src/adapters/external-connectors.ts:22](../../apps/gateway/src/adapters/external-connectors.ts#L22)、[apps/gateway/src/adapters/external-sources.ts:22](../../apps/gateway/src/adapters/external-sources.ts#L22)、[apps/gateway/src/cli.ts:332](../../apps/gateway/src/cli.ts#L332) |
| `OCTO_PERSONAL_BACKUP_CONFIG` | 备份恢复 | 扩展现有备份页；计划等新增项见主方案 | [apps/gateway/src/config.ts:356](../../apps/gateway/src/config.ts#L356)、[apps/gateway/src/config.ts:358](../../apps/gateway/src/config.ts#L358) |
| `OCTO_PERSONAL_LOCAL_UNLOCK` | 安全/身份 | 专用凭据或注册操作；默认不回显，不恢复旧授权 | [apps/gateway/src/config.ts:334](../../apps/gateway/src/config.ts#L334)、[apps/gateway/src/config.ts:372](../../apps/gateway/src/config.ts#L372)、[apps/gateway/src/prepared-restore-controller.ts:39](../../apps/gateway/src/prepared-restore-controller.ts#L39) |
| `OCTO_PERSONAL_MCP_ALLOWED_ORIGINS` | MCP | 复用原 MCP 页面，补服务身份设置 | [apps/gateway/src/config.ts:419](../../apps/gateway/src/config.ts#L419) |
| `OCTO_PERSONAL_MCP_ALLOW_LOOPBACK` | MCP | 复用原 MCP 页面，补服务身份设置 | [apps/gateway/src/config.ts:419](../../apps/gateway/src/config.ts#L419) |
| `OCTO_PERSONAL_MCP_ISSUER` | MCP | 复用原 MCP 页面，补服务身份设置 | [apps/gateway/src/config.ts:419](../../apps/gateway/src/config.ts#L419) |
| `OCTO_PERSONAL_MCP_OWNER_APPLICATION` | MCP | 复用原 MCP 页面，补服务身份设置 | [apps/gateway/src/config.ts:419](../../apps/gateway/src/config.ts#L419) |
| `OCTO_PERSONAL_MCP_RESOURCE` | MCP | 复用原 MCP 页面，补服务身份设置 | [apps/gateway/src/config.ts:419](../../apps/gateway/src/config.ts#L419) |
| `OCTO_PERSONAL_WEBAUTHN_ORIGIN` | 安全/身份 | 专用凭据或注册操作；默认不回显，不恢复旧授权 | [apps/gateway/src/config.ts:417](../../apps/gateway/src/config.ts#L417) |
| `OCTO_PERSONAL_WEBAUTHN_RP_ID` | 安全/身份 | 专用凭据或注册操作；默认不回显，不恢复旧授权 | [apps/gateway/src/config.ts:417](../../apps/gateway/src/config.ts#L417) |
| `OCTO_PORT` | 网络/网关 | 类型化编辑，联动验证及生效状态 | [apps/gateway/src/installer.ts:104](../../apps/gateway/src/installer.ts#L104)、[apps/gateway/src/installer.ts:167](../../apps/gateway/src/installer.ts#L167)、[apps/gateway/src/installer.ts:182](../../apps/gateway/src/installer.ts#L182) |
| `OCTO_QUOTA_COMMAND` | 用量与来源 | 展示采集来源、平台与当前有效参数 | [apps/gateway/src/adapters/usage/quota-command.ts:55](../../apps/gateway/src/adapters/usage/quota-command.ts#L55)、[apps/gateway/src/adapters/usage/quota-command.ts:65](../../apps/gateway/src/adapters/usage/quota-command.ts#L65)、[apps/gateway/src/config.ts:115](../../apps/gateway/src/config.ts#L115) |
| `OCTO_QUOTA_INTERVAL_MS` | 用量与来源 | 展示采集来源、平台与当前有效参数 | [apps/gateway/src/config.ts:120](../../apps/gateway/src/config.ts#L120) |
| `OCTO_QUOTA_OFFICIAL` | 用量与来源 | 展示采集来源、平台与当前有效参数 | [apps/gateway/src/config.ts:138](../../apps/gateway/src/config.ts#L138)、[apps/gateway/src/installer.ts:104](../../apps/gateway/src/installer.ts#L104)、[apps/gateway/src/quota.ts:14](../../apps/gateway/src/quota.ts#L14) |
| `OCTO_QUOTA_STALE_MS` | 用量与来源 | 展示采集来源、平台与当前有效参数 | [apps/gateway/src/config.ts:129](../../apps/gateway/src/config.ts#L129) |
| `OCTO_QUOTA_TIMEOUT_MS` | 用量与来源 | 展示采集来源、平台与当前有效参数 | [apps/gateway/src/config.ts:124](../../apps/gateway/src/config.ts#L124) |
| `OCTO_SAYDO_B1_MODEL_CONFIG` | Agent profile | 现有私有配置入口；新增受管编辑器与核验 | [apps/gateway/src/config.ts:357](../../apps/gateway/src/config.ts#L357) |
| `OCTO_SCENES` | 内部/工具符号 | 只读事实或内部协议；不作为用户可编辑参数 | [scripts/verify-gallery-surfaces.mjs:60](../../scripts/verify-gallery-surfaces.mjs#L60) |
| `OCTO_SERVE_WEB` | 网络/网关 | 类型化编辑，联动验证及生效状态 | [apps/gateway/src/config.ts:362](../../apps/gateway/src/config.ts#L362) |
| `OCTO_SESSION_HISTORY_MS` | 会话观察 | 扫描范围/采样设置；源身份不可任意冒用 | [apps/gateway/src/adapters/session-scan.ts:79](../../apps/gateway/src/adapters/session-scan.ts#L79) |
| `OCTO_SESSION_HOME` | 会话观察 | 扫描范围/采样设置；源身份不可任意冒用 | [apps/gateway/src/adapters/session-scan.ts:77](../../apps/gateway/src/adapters/session-scan.ts#L77) |
| `OCTO_SESSION_SCAN` | 会话观察 | 扫描范围/采样设置；源身份不可任意冒用 | [apps/gateway/src/adapters/session-scan.ts:73](../../apps/gateway/src/adapters/session-scan.ts#L73)、[apps/gateway/src/installer.ts:104](../../apps/gateway/src/installer.ts#L104)、[apps/gateway/src/installer.ts:168](../../apps/gateway/src/installer.ts#L168) |
| `OCTO_SESSION_SCAN_INTERVAL_MS` | 会话观察 | 扫描范围/采样设置；源身份不可任意冒用 | [apps/gateway/src/adapters/session-scan.ts:78](../../apps/gateway/src/adapters/session-scan.ts#L78) |
| `OCTO_SHOT_BEGIN` | 内部/工具符号 | 只读事实或内部协议；不作为用户可编辑参数 | [scripts/tab5-screenshot.py:17](../../scripts/tab5-screenshot.py#L17) |
| `OCTO_SHOT_END` | 内部/工具符号 | 只读事实或内部协议；不作为用户可编辑参数 | [scripts/tab5-screenshot.py:18](../../scripts/tab5-screenshot.py#L18) |
| `OCTO_SOURCE_CONNECTORS_FILE` | 外部连接/来源 | 受管 schema 编辑器；不把 URL 保存等同执行授权 | [apps/gateway/src/config.ts:361](../../apps/gateway/src/config.ts#L361) |
| `OCTO_SOURCE_DELIVERIES_FILE` | 外部连接/来源 | 受管 schema 编辑器；不把 URL 保存等同执行授权 | [apps/gateway/src/config.ts:359](../../apps/gateway/src/config.ts#L359) |
| `OCTO_SOURCE_TOKEN` | 安全/身份 | 专用凭据或注册操作；默认不回显，不恢复旧授权 | [apps/gateway/src/adapters/external-connectors.ts:22](../../apps/gateway/src/adapters/external-connectors.ts#L22)、[apps/gateway/src/adapters/external-sources.ts:22](../../apps/gateway/src/adapters/external-sources.ts#L22)、[apps/gateway/src/cli.ts:297](../../apps/gateway/src/cli.ts#L297) |
| `OCTO_STATUSLINE_NEXT` | 会话观察 | 扫描范围/采样设置；源身份不可任意冒用 | [scripts/claude-usage-statusline.mjs:25](../../scripts/claude-usage-statusline.mjs#L25) |
| `OCTO_STT_CLOUD_MODEL` | 语音/模型/呈现 | 按用途复用服务配置，命令/镜像由本机受管 | [scripts/stt-cloud.mjs:8](../../scripts/stt-cloud.mjs#L8)、[scripts/stt-cloud.mjs:9](../../scripts/stt-cloud.mjs#L9)、[scripts/stt-cloud.mjs:205](../../scripts/stt-cloud.mjs#L205) |
| `OCTO_STT_CLOUD_TIMEOUT_MS` | 语音/模型/呈现 | 按用途复用服务配置，命令/镜像由本机受管 | [scripts/stt-cloud.mjs:10](../../scripts/stt-cloud.mjs#L10)、[scripts/stt-cloud.mjs:34](../../scripts/stt-cloud.mjs#L34) |
| `OCTO_STT_COMMAND` | 语音/模型/呈现 | 按用途复用服务配置，命令/镜像由本机受管 | [apps/gateway/src/adapters/media/transcription.ts:111](../../apps/gateway/src/adapters/media/transcription.ts#L111)、[apps/gateway/src/config.ts:153](../../apps/gateway/src/config.ts#L153)、[scripts/stt-cloud.mjs:2](../../scripts/stt-cloud.mjs#L2) |
| `OCTO_STT_FALLBACK_COMMAND` | 语音/模型/呈现 | 按用途复用服务配置，命令/镜像由本机受管 | [apps/gateway/src/adapters/media/transcription.ts:114](../../apps/gateway/src/adapters/media/transcription.ts#L114)、[apps/gateway/src/adapters/media/transcription.ts:128](../../apps/gateway/src/adapters/media/transcription.ts#L128)、[apps/gateway/src/config.ts:156](../../apps/gateway/src/config.ts#L156) |
| `OCTO_STT_TIMEOUT_MS` | 语音/模型/呈现 | 按用途复用服务配置，命令/镜像由本机受管 | [apps/gateway/src/config.ts:161](../../apps/gateway/src/config.ts#L161) |
| `OCTO_STT_VOLC_SEND_INTERVAL_MS` | 语音/模型/呈现 | 按用途复用服务配置，命令/镜像由本机受管 | [scripts/stt-cloud.mjs:6](../../scripts/stt-cloud.mjs#L6)、[scripts/stt-cloud.mjs:121](../../scripts/stt-cloud.mjs#L121) |
| `OCTO_TERMINAL_NOTIFIER` | 本机 Surface/设备 | 设备专属设置；token 重新配对 | [apps/gateway/src/adapters/mac-surface.ts:52](../../apps/gateway/src/adapters/mac-surface.ts#L52)、[apps/gateway/src/adapters/mac-surface.ts:54](../../apps/gateway/src/adapters/mac-surface.ts#L54) |
| `OCTO_UI_STAGE_FULL` | 内部/工具符号 | 只读事实或内部协议；不作为用户可编辑参数 | [scripts/firmware-manifest.mjs:295](../../scripts/firmware-manifest.mjs#L295) |
| `OCTO_UI_STAGE_MINIMAL` | 内部/工具符号 | 只读事实或内部协议；不作为用户可编辑参数 | [scripts/firmware-manifest.mjs:292](../../scripts/firmware-manifest.mjs#L292) |
| `OCTO_URL` | 网络/网关 | 类型化编辑，联动验证及生效状态 | [apps/gateway/src/installer.ts:182](../../apps/gateway/src/installer.ts#L182)、[apps/gateway/src/installer.ts:183](../../apps/gateway/src/installer.ts#L183)、[apps/gateway/src/local-env.ts:65](../../apps/gateway/src/local-env.ts#L65) |
| `OCTO_VOICE_DEVICE_TOKEN` | 本机 Surface/设备 | 设备专属设置；token 重新配对 | [scripts/voice-reference-client.ts:5](../../scripts/voice-reference-client.ts#L5)、[scripts/voice-reference-client.ts:22](../../scripts/voice-reference-client.ts#L22)、[scripts/voice-reference-client.ts:25](../../scripts/voice-reference-client.ts#L25) |
| `OCTO_WEB_ORIGINS` | 网络/网关 | 类型化编辑，联动验证及生效状态 | [apps/gateway/src/config.ts:364](../../apps/gateway/src/config.ts#L364)、[apps/gateway/src/config.ts:411](../../apps/gateway/src/config.ts#L411) |

## 外部服务与工具环境引用

以下为源码实际直接访问的其他环境键，包含第三方工具路径、API key 与测试变量。API key 作为凭据引用；系统/测试变量不因此开放为设置。动态读取的凭据别名仍需适配器登记。

| 键 | 处理 | 首个源码位置 |
|---|---|---|
| `BIGMODEL_API_KEY` | 密钥/认证引用；按服务绑定，不回显 | [apps/gateway/src/adapters/usage/official-quota.ts:343](../../apps/gateway/src/adapters/usage/official-quota.ts#L343) |
| `CLAUDE_CONFIG_DIR` | 工具/服务参数；按用途及平台核对 | [apps/gateway/src/consumption/config.ts:22](../../apps/gateway/src/consumption/config.ts#L22) |
| `CODEX_HOME` | 工具/服务参数；按用途及平台核对 | [apps/gateway/src/consumption/config.ts:21](../../apps/gateway/src/consumption/config.ts#L21) |
| `DASHSCOPE_API_KEY` | 密钥/认证引用；按服务绑定，不回显 | [scripts/stt-cloud.mjs:215](../../scripts/stt-cloud.mjs#L215) |
| `DASHSCOPE_BASE_URL` | 工具/服务参数；按用途及平台核对 | [scripts/stt-cloud.mjs:213](../../scripts/stt-cloud.mjs#L213) |
| `DEEPSEEK_API_KEY` | 密钥/认证引用；按服务绑定，不回显 | [apps/gateway/src/adapters/usage/official-quota.ts:396](../../apps/gateway/src/adapters/usage/official-quota.ts#L396) |
| `DEEPSEEK_KEY` | 密钥/认证引用；按服务绑定，不回显 | [apps/gateway/src/adapters/usage/official-quota.ts:396](../../apps/gateway/src/adapters/usage/official-quota.ts#L396) |
| `DOCKER_HOST` | 工具/服务参数；按用途及平台核对 | [scripts/multi-device-local-infra.ts:16](../../scripts/multi-device-local-infra.ts#L16) |
| `DOTENV_CONFIG_PATH` | 工具/服务参数；按用途及平台核对 | [apps/gateway/src/config.ts:347](../../apps/gateway/src/config.ts#L347) |
| `DOUBAO_TTS_API_KEY` | 密钥/认证引用；按服务绑定，不回显 | [scripts/recordings/tools/add-tts-narration.mjs:262](../../scripts/recordings/tools/add-tts-narration.mjs#L262) |
| `GLM_API_KEY` | 密钥/认证引用；按服务绑定，不回显 | [apps/gateway/src/adapters/usage/official-quota.ts:343](../../apps/gateway/src/adapters/usage/official-quota.ts#L343) |
| `HUMANUSAGE_HOME` | 工具/服务参数；按用途及平台核对 | [apps/gateway/src/consumption/config.ts:27](../../apps/gateway/src/consumption/config.ts#L27) |
| `KIMI_CODE_API_KEY` | 密钥/认证引用；按服务绑定，不回显 | [apps/gateway/src/adapters/usage/official-quota.ts:262](../../apps/gateway/src/adapters/usage/official-quota.ts#L262) |
| `KIMI_CODE_HOME` | 工具/服务参数；按用途及平台核对 | [apps/gateway/src/adapters/usage/official-quota.ts:263](../../apps/gateway/src/adapters/usage/official-quota.ts#L263) |
| `OCTOOOO_AINDLE_CANDIDATE` | 工具/服务参数；按用途及平台核对 | [scripts/verify-weak-surfaces.ts:10](../../scripts/verify-weak-surfaces.ts#L10) |
| `PORT` | 工具/服务参数；按用途及平台核对 | [scripts/serve-web.mjs:23](../../scripts/serve-web.mjs#L23) |
| `PROD` | 工具/服务参数；按用途及平台核对 | [apps/web/src/shared/origin.tsx:24](../../apps/web/src/shared/origin.tsx#L24) |
| `REPO_DEMO_RECORDER_FONT_FILE` | 工具/服务参数；按用途及平台核对 | [scripts/recordings/tools/generate-video-cover.mjs:373](../../scripts/recordings/tools/generate-video-cover.mjs#L373) |
| `REPO_DEMO_TTS_ATTEMPT_TIMEOUT_MS` | 工具/服务参数；按用途及平台核对 | [scripts/recordings/tools/add-tts-narration.mjs:900](../../scripts/recordings/tools/add-tts-narration.mjs#L900) |
| `REPO_DEMO_TTS_DEBUG` | 工具/服务参数；按用途及平台核对 | [scripts/recordings/tools/add-tts-narration.mjs:707](../../scripts/recordings/tools/add-tts-narration.mjs#L707) |
| `SILICONFLOW_API_KEY` | 密钥/认证引用；按服务绑定，不回显 | [scripts/stt-cloud.mjs:208](../../scripts/stt-cloud.mjs#L208) |
| `SILICONFLOW_BASE_URL` | 工具/服务参数；按用途及平台核对 | [scripts/stt-cloud.mjs:203](../../scripts/stt-cloud.mjs#L203) |
| `VOLCENGINE_API_KEY` | 密钥/认证引用；按服务绑定，不回显 | [scripts/recordings/tools/add-tts-narration.mjs:264](../../scripts/recordings/tools/add-tts-narration.mjs#L264) |
| `VOLCENGINE_SPEECH_API_KEY` | 密钥/认证引用；按服务绑定，不回显 | [scripts/stt-cloud.mjs:180](../../scripts/stt-cloud.mjs#L180) |
| `VOLCENGINE_SPEECH_FLASH_URL` | 工具/服务参数；按用途及平台核对 | [scripts/stt-cloud.mjs:182](../../scripts/stt-cloud.mjs#L182) |
| `VOLCENGINE_SPEECH_RESOURCE_ID` | 工具/服务参数；按用途及平台核对 | [scripts/stt-cloud.mjs:126](../../scripts/stt-cloud.mjs#L126) |
| `VOLCENGINE_SPEECH_WS_URL` | 工具/服务参数；按用途及平台核对 | [scripts/stt-cloud.mjs:123](../../scripts/stt-cloud.mjs#L123) |
| `VOLCENGINE_TTS_API_KEY` | 密钥/认证引用；按服务绑定，不回显 | [scripts/recordings/tools/add-tts-narration.mjs:263](../../scripts/recordings/tools/add-tts-narration.mjs#L263) |
| `WINDIR` | 工具/服务参数；按用途及平台核对 | [apps/gateway/src/gateway/personal-claude-runtime.ts:18](../../apps/gateway/src/gateway/personal-claude-runtime.ts#L18) |
| `XDG_DATA_HOME` | 工具/服务参数；按用途及平台核对 | [apps/gateway/src/adapters/session-scan.ts:109](../../apps/gateway/src/adapters/session-scan.ts#L109) |
| `YOUSAGE_HOME` | 工具/服务参数；按用途及平台核对 | [apps/gateway/src/consumption/config.ts:27](../../apps/gateway/src/consumption/config.ts#L27) |
| `ZHIPUAI_API_KEY` | 密钥/认证引用；按服务绑定，不回显 | [apps/gateway/src/adapters/usage/official-quota.ts:343](../../apps/gateway/src/adapters/usage/official-quota.ts#L343) |
| `ZHIPU_API_KEY` | 密钥/认证引用；按服务绑定，不回显 | [apps/gateway/src/adapters/usage/official-quota.ts:343](../../apps/gateway/src/adapters/usage/official-quota.ts#L343) |
| `Z_AI_API_KEY` | 密钥/认证引用；按服务绑定，不回显 | [apps/gateway/src/adapters/usage/official-quota.ts:341](../../apps/gateway/src/adapters/usage/official-quota.ts#L341) |

## 非环境变量的配置域

- 备份 profile：root、directory、provider、OAuth、容量和保留；主方案 §4。
- Agent profile：运行目录/二进制/参数/版本/核验文件/并发、宿主隔离、模型接收方和预算；主方案 §5。
- 设备、对象 grant、MCP、提醒、语音、飞书、资料库与本人认证：数据库/API 配置；复用已有编辑器，见 §3。
- 本机启动项、OS 权限、Tailscale、终端/WSL/SSH、客户端外观与草稿：各自作用域，不从 env 清单推断已经支持。
- 固定上限、计划备份与资源策略：有界新增，见 §7；安全能力、签名/摘要验证、恢复隔离不作为可关闭开关。

生成工具：`artifacts/configuration-audit-20261022/build-key-inventory.py`。
