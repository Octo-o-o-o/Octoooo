# 2026-10-25 两仓保全、整合与清理

> 后续范围及主线结论以[开发源码整合收口](2026-10-25-development-merge-closeout.md)为准：用户已明确仅整理开发源码、不发包，发布类验证延期；此前Actions等待及main阻断属于历史快照，原失败证据继续保留。

范围是用户授权的两仓保全、合格更新整合、推送和可恢复清理；本轮暂停联调，没有新邀请、本人验证请求、Native任务或模型调用。整体接入仍 `IN_PROGRESS`，全部完整 J01–J22/P01–P08仍NOT_RUN，72h未开始。

## 工作入口及远端保全

Anyvia 原主工作区由 main/a65 的混合 dirty 候选收敛到已推送的 `codex/preserve-anyvia-primary-20261025`。原 staged为空、原 index及原始源码/私有字节已分别保全。转换工作入口时没有 reset/stash/clean/源码 checkout；少量明确的文档隐私投影保留 raw→public SHA。此后的收口文档提交沿同一分支追加，精确最终头见本机 `artifacts/local-consolidation-20261025/final-manifest.json`。

| Anyvia 分支 | 保全提交 | 含义 |
| --- | --- | --- |
| `codex/preserve-anyvia-primary-20261025` | `2ffbf443b0d02588aa0e2e8ca00ad84746a6098d`及后续收口文档提交 | 原 Windows 主候选；未接受的工程检查点 |
| `codex/preserve-anyvia-backup-settings-20261025` | `3e2b66d858765a3d529852e5b03fc2ba3f86f41b` | 旧工作区未提交 delta 置于共同a65基点；原dd751完整树/index另有原字节归档 |
| `codex/preserve-anyvia-development-standards-20261025` | `a9b0173ade435cd310c68241a97f9b8fde2a2565` | 开发规范工作区候选，不能直接覆盖主候选 |
| `codex/preserve-anyvia-mbp-main-20261025` | `fbf34d7343d82923cad2ed7e901aacfc6d1c4c88` | Mac日常仓53修改/131未跟踪候选 |
| `codex/preserve-anyvia-mbp-sdk32-export-20261025` | `a39caeef45b795b83476ed4a8091f99586a91abe` | 旧no-checkout运行源导出；原9496 staged deletions不当作用户批量删除或合并候选 |
| `codex/preserve-anyvia-source17-sdk45-draft-20261025` | `bfc7b9fade8f14eb48f4d3bf6b0f94b5b91b8201` | 2191草稿文件置于`preserved-drafts/source17-sdk45/`，未覆盖产品源码；一份`.local`配置只在私备保留 |
| `codex/ignore-private-recovery-20261025` | `41f506c0ea4caa54e075f4f0dcdea79c03388250` | 仅新增`/runtime-private/`忽略的独立PR9 |

各提交构建前使用固定临时 index，对实际暂存内容扫描；未放宽规则。主候选1847、backup84、development556、Mac185/1053、草稿2192文件最终高置信扫描均0 finding。这不是完整历史/所有秘密审计。草稿初次扫描因`vitest.local.config.ts`触发私有文件规则而FAIL；原文件保留私备，未改名绕规则或新增例外，移出发布树后重新完整扫描。原候选中的空白错误保留为 diff-check FAIL，不把保全提交当质量接受。

原`runtime-private/.../ticket.key`曾是未忽略私有文件，扫描拒绝后才增加精确目录忽略；该路径没有已跟踪记录或Git历史，私钥未进入本轮推送。真实配置、DB、key、token不进GitHub。已知实机路径/身份只在本机映射中，公开文档投影的原字节与历史hash另存。

前五个既有源码头及独立忽略提交已从GitHub真正fetch到隔离恢复镜像，逐ref相等、完整fsck exit0；178,204,122字节LFS对象也从GitHub下载并核对SHA。最终文档头/草稿头的复核和最终增量bundle回执同在本机证据目录，不能只用push退出码代表可恢复。

## main 的实际结果

Anyvia `main` 保持 `a65fa427a30db2ee1cbe73aeccf8351178062de1`。完整混合候选仍缺最终外部消费者/多引擎检查及对应完整独立复核，留保全分支。gate25是其固定实现候选的历史核心门禁通过，不能代替全部merge条件。

[PR9](https://github.com/Octo-o-o-o/Octoooo/pull/9)只有忽略私有恢复目录的一行规则，正反例、实际暂存扫描和独立复核通过。但GitHub两项检查均**没有启动**，原注释为“The job was not started because an Actions budget is preventing further use.”，run40118476393。保留FAIL及阻断，不改Actions预算/策略或绕检查合并。用户恢复Actions可用额度后，重跑该固定头检查，再按普通流程合并。

OctoDesk会话回报三个保全头均已正常hooks/固定提交扫描/DCO后push并核远端：

| OctoDesk分支 | 提交 |
| --- | --- |
| `codex/preserve-anyvia-native-r439-20261025` | `96cd4c2bacadf566ed26166863ab51a49909d464` |
| `codex/preserve-primary-working-20261025` | `30533b9f8b2e020d81dd1ee410654b053b0635af`（原staged树另有独立父提交） |
| `codex/preserve-other-platform-candidates-20261025` | `7fab0dc254366a9db2dbe30286265db7f8ad9755` |

Native接入仍非main接受：生产build FAIL40、联合/模型0。其DataQuery机会项在正规runtime/core build后，完整premerge仍8suite/85test FAIL，未合main，不继续扩业务修复。历史首次环境失败和后续失败分别保留。Native主仓入口已收敛到30533工作分支，当前index是合法新入口，不再声称等于收拢前原index。

## 同机恢复证明

Windows受限恢复根通过本人+SYSTEM的受限ACL保留；实际位置及原身份映射见忽略的`runtime-map.private.json`。以下均不上传GitHub：

- 三份原源码ZIP分别11044/9493/9853路径，全部实际解包逐hash；原index、working/staged patch、refs/reflog/stash另存。完整Git bundle实际镜像恢复127 refs，并保80 reflog tips。
- 忽略内容库18,610对象，13,789,785,206压缩字节，全部实际展开核SHA；包括完整接入证据/冻结候选、原私有根和旧输出。主仓旧产物内依赖补充也独立恢复验证。其他会话worktree的额外依赖补充因长路径失败，**不计完整依赖备份**；其原树保留，未清理。
- Mac原Gateway/Host正常停止后，冷备141文件全部实解/hash一致，25个SQLite用项目Node/SQLite quick_check通过。两个Mac源仓原源码/原Git metadata另行实际解包/fsck；仅源码delta经Windows推送。
- Mac旧导出去重库39,398对象、2,424,762,916压缩字节，七组全量文件/链接和原metadata已实解验证，再做删除/薄化。
- Mini独立Recovery保持candidate9原进程运行；64,630,230字节同机archive、4816文件/链接、SQLite在线一致性备份实际解包及quick_check通过，没有改水位、key或服务配置。

恢复说明`RECOVERY.md`和内容组恢复工具保留在受限恢复根；工具已实际恢复一组文件并核SHA，不写原路径。Windows原`data/backups/runtime-private`、Mac原Gateway/Host、Native原profile和workspace物理锚点均保留。未代填恢复口令，未验证新机器/Keychain/硬盘故障灾备；其他活服务数据库不因文件副本存在就宣称热恢复通过。

## 实际清理及保留

Windows主仓26组旧品牌/Windows阶段输出和`native-test-runtimes`在恢复验证后，再逐文件核当前hash、检查进程引用、持久删除意图/结果，全部删除。该次C卷空闲观测增加 **83,113,590,784字节**；先前一次仅删除验证展开副本的观测为22,541,987,840字节。压缩对象、原源码ZIP、Git bundle和关键接入证据根全部保留。

Mac删六组旧Anyvia运行导出，旧sdk32源导出薄化为原两个private home及devices.yaml；144个原锚点路径/dev/inode/hash不变。当前SDK44 pairing-recovery-r1及固定Node/launcher保留。该次空闲观测增加 **18,250,915,840字节**（包含可删除的验证展开副本）。两条已是main祖先的旧本地分支在归档ref核对后正常`branch -d`；唯一旧Mini部署快照及所有未接受候选保留。

两份Anyvia、五份Native managed worktree被app逐一拒绝“owned by another task”，原树保留，没有绕过限制。Native另有原profile/workspace薄化、任务验证副本清理和其他平台原clone保留，精确最终回执见本机证据中的Native收拢报告。空间数据是各时间窗的卷级观测，可能包含并行会话活动，**不跨窗口相加当作隔离测得的净释放量**。

原Anyvia Gateway/Host及Native诊断窗口已正常停止；Mini独立Recovery和provider Gateway/ingress/tunnel保留。本轮不启动新服务、重建邀请或调用模型。

## 后续与本人项目

唯一续做入口仍是[一次有界真实任务 Prompt](2026-10-25-ONE-BOUNDED-TASK-CONTINUE.md)，已改用当前保全分支、恢复映射和停止状态；它包含协调当前Native会话的明确授权，不需要另一份OctoDesk Prompt。新会话先恢复原302e child结果/签名负事实并修截止时间展示，再安排一次本人窗口和最小任务授权。

当前收拢仅有两类本人事项：恢复GitHub Actions可用额度以关闭PR9门禁；若要继续回收七份其他会话owned worktree的空间，从其原会话/Codex界面归档。原内容已保全，当前未删除。未来联调的原口令解锁、系统本人验证、Native原目录选择/批准和可能的未用campaign主体迁移，集中列在同一Prompt，当前不用提前操作。
