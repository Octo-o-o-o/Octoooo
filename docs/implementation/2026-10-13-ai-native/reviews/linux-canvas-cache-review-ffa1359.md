# Linux canvas copied-cache fix review — ffa1359

结论：接受原 `linux-artifacts-review-f645021.md` P2 的源码修复；本次窄范围没有新增阻塞发现。固定候选 `ffa1359f472a6dfc176f292514e4e413e7119ff3`。这不是完整 Linux/PLAN GREEN，动态 Qt 回归由主任务另行记录。

## 范围与方法

Fresh、只读独立复评，核对固定 `git show ffa1359`、该提交的 main.cpp、PersonalArtifactReader.h、test_motion.cpp。只写本报告，不修改产品、远端或设备，不运行模型 CLI，也未独立运行 Qt 程序。工作区 HEAD 核实为同一完整 hash；已有文档改动未触碰。

验收对象仅为 reader 清理后 ShellWindow 仍持有正文/引用副本这一 P2，以及新增 changed 回调是否引入缓存重建或索引时序回归。

## 修复与路径证据

- `surfaces/linux/display/src/app/main.cpp:379–384` 的 changed 回调同步清空 `artifact_layout_key_`、`artifact_text_pages_[0/1]`、`artifact_hits_`、`artifact_hit_refs_`，然后请求 update。正文与完整 metadata 共用这两份 page 缓存（`:765–771`），所以两种展示均覆盖。目录完整 QJsonObject 只长期保存于 hit refs；布局 key 中的 versionId/hash 也被清掉。余下 artifact 成员（`:3422–3429`）只有矩形、页码与 metadata 模式标志，无正文或私有 metadata 副本。绘制/点击函数中的 refs/previews/metadata 是局部值，不是退出后继续存活的 ShellWindow 成员。
- `PersonalArtifactReader.h:39–41` 的 clear 先增 generation、abort，再清 reader 状态并同步 notify；`:123–124` 的 fail 也会 notify。因此回调既覆盖 clear，也覆盖读取/授权校验失败。清理不依赖下一次画布绘制，即使之后只绘 public 或关闭画面，两列副本仍已清空。
- 隐私退出：main.cpp `return_to_public():613–614` 首先 clear；闲置 `:605–610`、面板关闭 `:909`、画布公共按钮 `:800` 都进入该路径；画布收起 `:801` 直接 clear。
- 鉴权/作用域丢失：reader `:25–26` 的 session changed 处理在 active 时 clear；ShellWindow `:425–428` 的失权公共退出也 clear。
- 已打开预览到期：reader `:28–31` 每秒检查 previews 的 valid，到期 clear。该修复覆盖这条既有失效路径。这里不声称新增了目录中未打开 grant 的独立到期扫描，也不声称即时服务器撤回推送已验。
- 新输入：main.cpp 的 open_focus_voice、open_text_draft、start_talk 都首先调用 reader clear。因此开始键盘/语音入口时两列缓存同步清除，不依赖输入随后能否成功。

## 回调时序与替代路径核对

- draw_artifacts 每次重建 hit 矩形与引用；layout key 已清空，下一次绘制必按当前 previews 重新分页。key 至少含 column/height/mode，不会意外等于空 key。预览从两份变成一份时，第二份页缓存已在通知阶段清空，旧第二列不会因绘制循环只处理第一列而残留。
- reader 成功路径先安装新 previews，再 notify；open 则先移除旧 previews、置 busy，再 notify。changed 不修改 reader，也不触发网络请求。主线程绘制没有事件循环重入调用；update 只请求后续绘制，不在清理中读取半更新缓存。
- 点击目录前将 ref/previews 复制到局部，再调用 open；open 中同步通知清 hit 数组后立即从点击处理 return，没有继续使用失效索引。busy 时目录点击被守卫。通知到下一次重绘间 hit 数组为空，最多暂时没有可点击目录行，不会访问错配引用。
- clear 先增 generation，旧请求 finished 校验 generation 后返回，不能在清理后通过旧成功回调重新填入 preview。单纯 notice 变化也会重新分页；原 changed 已清布局 key，因此页码回到起点的行为不是本补丁新增。

## 测试证据与未验

`test_motion.cpp:189–200` 先构造并绘制两个长版本、确认两份分页及目录 hit，再翻页，调用 open_text_draft，新增断言要求两份 pages 和 hit refs 全空。这是针对原残留的有效断言，且其前置状态确实非空；本复评只核对测试源码，未宣称执行成功。

新增断言没有逐个动态触发公共退出、auth loss、计时到期，也没有单独断言 metadata 模式或两份转单份。这些路径的本次结论来自共同 clear/notify 调用链及缓存成员完整性核对。主任务的候选 Qt 构建/回归结果须单列，不能由本报告替代。

不涵盖真实 Gateway/授权撤回推送、目标 Linux 安装与硬件触控、挂起恢复、图片异常负载、allocator 内存覆写、其他旧报告或整项 PLAN 验收。
