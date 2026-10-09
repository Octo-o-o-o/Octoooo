# 外部前置条件

本表是待核实清单，不表示已经缺失、取得或获授权使用账户。不得扫描无关秘密；仅登记安全凭据引用。当前未做真实 provider、设备、云备份验收。补充证据后逐项更新，阻塞不删除 required。

| ID | 待核实条件 | 用途 / 受影响范围 | 当前状态 / 解除证据 |
|---|---|---|---|
| EXT-PROVIDERS | 每个 Codex/Claude/Gemini/Cursor/OpenCode/OpenClaw/Hermes profile 的正式 runtime、独立测试实例、授权账户与费用预算 | W07–W09；真实问答、原生待决、拒绝、取消、重连、成果与用量 | unverified；逐 profile 保存版本、schema 与真实 conformance，不拿一个通过代表全部 |
| EXT-CONSUMERS | dot、Grok Bot、Muse 的真实产品身份、地区/套餐/管理员要求、官方平台审核、测试账户、可用方向 | ADD-DOT/GROK/MUSE；官方资料接口与反向会话控制分验 | unverified；官方来源与真实账户验证另录，不用模型 API 替代 |
| EXT-SAYDO | 固定 Saydo 实例、源端受保护适配器接入、Focus 权威及 actor 限制 | W10；两侧真实请求消费 | unverified；需源端合同及集成证据，关闭 Saydo 不影响单 Agent 路径 |
| EXT-OCTODESK | 可用版本化 OctoDesk 接口、明确实例与最小授权 | ADD-OCTODESK | unverified；已有 SSH 基础设施不构成修改另一项目或发消息的授权 |
| EXT-MCP | 至少两类真实 MCP client，modern/legacy 与 stdio/HTTP 版本来源 | W05；受控上下文读、候选与回执 | unverified；客户端存在不代表新 wire 已支持 |
| EXT-OAUTH | OneDrive / Google Drive OAuth 应用、合法回调、所需 scope、测试文件夹、授权账户及配额 | W14；断点上传、manifest 发布、限制日志、换机恢复 | unverified；安全引用，不把 token 写进恢复包 |
| EXT-NAS | 专用本地/NAS 测试目录、故障注入空间、恢复目标和恢复密钥 | W14；一致快照、恢复、GC/key pin | unverified；禁止对日用库故障注入或同步 WAL |
| EXT-PLATFORMS | Windows x64、macOS arm64/x64、Linux x64/arm64 隔离运行环境 | W02/W13–W17；安装升级、退出、原生模块、免 Node/npm 自包含安装 | unverified；本机或远程机器可访问不等于所有 CPU profile 可验证 |
| EXT-MOBILE | iOS/Android 手机和平板、Apple Watch、折叠/分屏可用设备 | W13/W16；实际麦克风相机、后台、权限拒绝、系统入口、接续 | unverified；模拟器与浏览器检查独立标记 |
| EXT-MAINTAINED | inventory 中全部现役 native / Wear / Harmony / GM800 / Tab5 / Passport / Linux surface | R21/W13；旧能力、新摘要和可信设备转交 | unverified；GT3/Mosaico 沿历史状态，不能突然变必交或静默删除现役 |
| EXT-SIGNING | Windows 签名、Apple 签名公证及平台发布凭据的授权安全引用 | W15–W17；最终签名 RC 的精确 hash | unverified；不拿未签名构建替代签名验收 |
| EXT-PUSH | APNs/FCM/适用正式推送通路及真机 entitlement | W13/W16；锁屏隐私、送达/打开/业务回应分离 | unverified；无推送仍需 App 内待回应闭环 |
| EXT-USABILITY | 5 位代表性试用者各 3 个标准旅程及明确试用授权 | T15 / 09-J / onboarding | not_started；至少 4 位正确识别全部关键决定/限制，误批/越界 0；不能由开发脚本冒充 |
| EXT-OBSERVATION | 最终 RC 与配置的至少 7 天代表性真实日用窗口 | W15/W16 | not_started；含真实缺席/返回、重启、备份恢复及待人请求；相关稳定性变更重开窗口 |
| EXT-RELEASE | 具体上线目标、日用切换授权和窗口、停旧写者/最终快照/回退位置 | W17 | not_started；先形成同 hash 完整候选，最后处理确实缺少的发布条件 |

解除每项条件应附：核实时间、负责人、profile、非秘密账户能力类别、最小权限、安全引用、用途、费用上限（若有）、证据 ID 和仍未知的范围。`blocked_external` 行在 requirements/support-matrix 的 blockers 引用这里的 ID。不得因时间过去把 unverified 自动变为具备。
