# 移动端实施方案

实施入口：[对应 prompt](../prompts/mobile.md)。证据：[初审](../raw/mobile-audit.md)、[交叉复核](../raw/mobile-cross-review.md)。最终裁决以[合并清单](../02-findings-and-decisions.md)为准。覆盖 Apple、Android、HarmonyOS；Windows 静态检查不能代替各平台 SDK/模拟器/真机结果。

## M-01：恢复 Android 草稿与媒体存储构造链（P1，可用性）

`PersonalNativeInputController.mediaStores()` 使用的 index/outbox 目录未被 `EncryptedInputDraftStore` allowlist 接受。`open()` 在把已读文字发布到 UI 之前无条件创建媒体 store，因此无图片的旧草稿恢复也失败；共享文字导入有独立路径，不能说全部文字功能都失效。

统一类型化的命名空间常量与工厂，允许明确需要的目录，保留目录白名单、noBackup、AEAD、CAS 与锁。检查 index/outbox 容量、AAD 用途与身份隔离，不能直接移除 require 或允许任意路径。区分配置/程序错误与用户尚未解锁，避免错误反复引导解锁。

验收必须经过真实 Android store/controller 构造：已解锁状态下打开无图片旧文字不丢内容；导入图片、重启恢复、原 outbox 状态核对；未知目录拒绝。旧草稿/未知发送记录不得删除来绕过错误。它是高价值附带可用性缺陷，不冒充安全漏洞或性能瓶颈。

## M-02：Harmony 录音启动可取消且资源有硬上限（P2，隐私）

在申请权限、create capturer、start capturer 的各次 await 后检查同一页面/前台/录音代次。当前手势抬起/取消在 recording 前会直接 return，因此也要处理“松手后迟到开始”，不能假设底层 cancel 已执行。cancel 先使代次失效；迟到 capturer 必须 stop/release，不能重新进入 recording。捕获层独立限制累计字节与时长，readData 必须拒绝旧实例。启动 single-flight，失败也释放局部已创建实例；后台、离页与锁定使用同一取消入口。

验收：权限弹窗期间离页、延迟 create/start、连续按下抬起、后台、停止失败。取消完成后无活动 capturer、无后续 readData 追加、无自动转写/发送，旧 promise 不改新状态。当前证据是实际 ETS 转译后的 AudioKit mock，不证明手机后台实际录音已发生。修复后需 DevEco 与真机麦克风指示/释放验收；不得擅自使用已有签名身份。

## M-03：Harmony 远端派生状态与轮询绑定当前身份（P2）

把项目目录、会话 ID、对话文字、queue 与相关异步请求统一绑定连接/身份代次。断连、撤权、清配对与换绑使旧远端投影失效；后台停止 queueTimer 和在途请求，前台重新读取。现有 SurfaceClient.stop 已销毁当时登记的请求，缺口是未停的 timer 在系统继续调度 JS 时可以再新发请求；disconnect 清凭据后新请求只会本地失败。轮询采用完成后延迟的单飞机制，旧 session/epoch 响应不可回写。

不能抹除用于未知结果核对的持久请求 ID 或用户本地草稿；应将远端展示投影与原请求账本区分。禁止后台自动重新发送任何 Agent 命令。授权已被服务端逐次核验，本项不意味着任意跨会话控制。

用合成已授权会话覆盖 revoke/disconnect/re-pair/background/late result：旧文字与目录不可重现，后台请求为 0，慢响应最多 1 个轮询在途。Harmony 项目能力原有未完成状态必须保留；若目标版本当前未启用该能力，可作为启用前门槛，不因此开放弱屏/GT3 权限。

## M-04：Apple/Android/Harmony 快照去重近线性（P2）

三端 SyncCache 各自维护 pending key Set，而不是每页重建全部前页键。与 Web W-03 是同类根因、不同实现；共享语义和测试向量即可，不强行让原生端引入 TypeScript SDK。失效、错误页、重复 ID 和提交时同时处理 staged 与 Set，保持完整快照原子可见。

1k/10k/20k 分页累计旧键访问应近线性；跨页重复必须拒绝。Harmony Node mock 的耗时不作为 Swift/Kotlin/手机性能基准，各端分别运行现有核心测试并记录 UI 线程与内存数据。服务端快照优化归后端，不在移动任务重复修改。

## 条件项：M-05 / M-06

- **M-05 Apple 成果预览**：源码有直接 UIImage/PDFDocument 构造及缺显式像素预算的路径；先用合成高像素图片和 PDF 在 iOS 验证解码/重复重绘成本，再决定缩略预览、ImageIO 头限制和版本/页缓存。若作为成果查看发布前加固，保持原文件 hash 与明确授权，不把本地导入的40MP限制当成所有远端成果都经过的保证。当前不宣称 OOM 或固定峰值。
- **M-06 Android 429（复核降为 P3）**：当前默认 Gateway 同步没有主动429分支；前置代理/替代入口确实使用限流时，改为保留绑定、按 Retry-After/有界退避恢复。401/403的真实失效与409重快照保持原语义。未使用这类入口时优先级低于上述主路径，不新增服务端限流项目来“制造”适用场景。

## 实施与回退

先 M-01、M-02，再按启用范围处理 M-03，M-04 用共享行为向量跨端推进。平台实现可独立提交候选，但不可并发写同一 checkout；需要换机遵守独立 clone/明确 commit 交接规则，不共享 node_modules/native 输出。任何目录修复或回退保留旧加密草稿和未知 outbox；不要降级到明文或弱密钥。

本轮没有修改移动源码、运行平台构建、签名或安装；各平台未验应在实施报告中继续明确列出。
