# Windows 本地与 GitHub 交接完整性复核

日期：2026-10-10（Asia/Shanghai）。用户要求再次检查本地所有相关分支、worktree 和 clone，避免 Mac 取得不完整的接续资料。本次只核查保存和远端可取得性，未集成候选、运行产品验收或操作 Mac。

## 发现与补救

Anyvia `main` 起始本地与 GitHub 均为 `77b88c7576d35fc88d93b9a100a73154d15434da`，工作区干净。本地 `fix/windows-build-tools-detection` 的 `706e01b3c61cfb5fc6c380b6ff7c6ce88b9e7827` 已是 main 祖先，无须另推同样内容。远端其余七个历史分支仍在，已核对远端 refs；本地主仓无 stash 或额外 worktree。

配套 SayDo 的 `codex/anyvia-w10-20261010` 有 16 个 main 之后的提交，此前虽通过 Anyvia 内的 Git bundle 保存，但没有直接发布为 SayDo 远端分支。本次已普通推送该分支并用 `git ls-remote --heads` 验证远端为 `8c0e067b3458369ce33a234c3879e309e5fee1fa`。SayDo main 保持 `e0bd7bfc50146650d4192d156fe1c527d53099f8`；未将候选合入 main。

## 实际盘点的相关目录

| 本地目录 | 状态 | Mac 可取得的对应内容 |
|---|---|---|
| `C:\WorkSpace\Octoooo` | main；本地两个分支均被远端 main 包含 | Anyvia main |
| `artifacts/w13-native-media-development/apple-candidate` | detached `d65d1b1`，clean | 所有正式源码与 `surfaces/mobile/apple/` 字节相同 |
| `artifacts/w13-native-media-development/android-candidate` | detached `0dec1ee`，clean | 所有正式源码与 `surfaces/mobile/android/` 字节相同 |
| `artifacts/w13-native-authorized-media-development/apple-media-candidate` | detached `13c0621`；3 个修改、2 个新文件 | 84 个跟踪源码/资源由正式树和 media ZIP 覆盖；全部 5 个未提交文件与 `native/apple/overlay/` 逐字节相同 |
| `artifacts/w13-native-authorized-media-development/android-candidate` | detached `a93c6af`；2 个修改 | 112 个跟踪源码/资源由正式树和 media ZIP 覆盖；全部 2 个未提交文件与 `native/android/overlay/` 逐字节相同 |
| `C:\WorkSpace\Saydo` | main，clean | SayDo main；修复分支与 main 同 SHA |
| `C:\WorkSpace\Saydo-anyvia-w10-20261010` | W10，clean | 本次补推的 SayDo W10 分支；原 Anyvia bundles 仍保留 |
| `C:\WorkSpace\Saydo\.tmp\deepseek-fix` | detached `b2a5660`；7 个暂存/未暂存文件 | HEAD 已是 SayDo main 祖先；全部 7 个当前文件与 SayDo main 完全相同，没有独有源码遗漏 |

原生 clone 中的 `CANDIDATE.json` 是本地候选包装元数据，按既有冻结规则不作为正式源码；平台 HEAD、基线、未提交路径和验证边界均保存在媒体包 manifest 中。独立原生提交未另发布为 Anyvia Git 分支，但全部当前源码可由正式树与逐文件候选包重建；不能因此直接把候选覆盖正式树。

盘点搜索根包括 `C:\WorkSpace`、用户 Documents/Desktop/Downloads、Windows TEMP、Codex worktrees、Codex `.tmp`/`tmp`/attachments 与 `C:\tmp`。检查 Git 标记并读取 remotes，跳过依赖、构建缓存及海量测试临时目录；另核对已登记 worktrees。未发现其他相关 clone。搜索遇到其他项目运行时、用户目录兼容链接和部分测试临时目录的访问拒绝，未提升权限或更改 ACL。本报告不声称遍历 Windows 系统目录、WSL 或两台 Mac。

## 候选与归档校验

| 本地当前候选 | Git 中归档 | 逐字节核对 |
|---|---|---|
| OpenClaw root `candidate/` | `evidence/mac-handoff-20261010/openclaw-root-merge-candidate.zip` | 61/61 |
| SayDo receiver `candidate/` | `evidence/saydo-event-receiver/receiver-checkpoint-20261010T0710.zip` | 33/33 |
| 媒体 `overlay/` | `evidence/mac-handoff-20261010/media-native-handoff.zip` | 72/72 |
| W11/W12 `candidate/` | `evidence/mac-handoff-20261010/attention-w11-w12-handoff.zip` | 24/24 |

`packages.json` 的七个交接 ZIP 外层 SHA256 全部匹配。已跟踪 evidence 下 112 个 ZIP 的完整 CRC 检查全部通过。没有打包凭据、活动数据库、依赖或构建输出，也没有清理或提交整个 ignored artifacts 目录。

从 GitHub 新建无本地对象复用的完整 clone，取得 `77b88c7`；另外一个浅 clone 也取得同一 SHA。完整 clone 从远端下载 LFS 对象并通过 `git lfs fsck`，不是仅检查原仓本地缓存。SSH 的 LFS 协议/认证尝试曾等待无输出，停止本次核查启动的相应进程后以单次 HTTPS remote override 继续；未改全局配置、SSH 信任或安全设置。Git 对象下载约 1 GiB，耗时不能误判为缺失。

全新完整 clone 的 7,211 个跟踪文件已与本地逐文件比较：6,971 个字节相同，239 个仅 CRLF/LF 不同；唯一内容差异是本轮正在补充的 `MAC-CONTINUE.md`。产品源码和归档没有其他内容差异，新下载的 112 个 evidence ZIP 的 CRC 也全部通过。LFS ZIP 为 178,204,122 字节，SHA256 为 `36ad45a305c55be22635e2775484f91bf05d214e4133b0e2f1d246358b163855`，与 Git LFS pointer 一致。Git 对象连通性检查通过。修改的接续文档和本报告将共同提交推送，收尾再核对远端 SHA 与下载后的文档。

## 接续边界

Mac 先取得最新 Anyvia main 并运行 `git lfs pull`，从 [MAC-CONTINUE.md](MAC-CONTINUE.md) 继续；源端需要 SayDo W10 分支，不能只 clone SayDo main。候选包保留 original/base 与最新源码，按各包说明三方合并。此次确认保存和下载，不改变未集成、未验证、未上线的状态，也不关闭既有 Keychain 与自动审批异常记录。
