# 本地分支、副本与设计接续复核

日期：2026-10-13。本次用户授权本机验收、推送两仓并合入 main；托管 Actions 因预算不能执行，单独记录为 BLOCKED，不称远端 CI 通过。没有生产部署或正式发布。

## 固定候选与实际新增

Anyvia 基线 main：c952379256e100062fe3c256a396447b4fda3029；本次设计与 lint 候选：211d264b8e7a7333478ba9b2b64beb8df05e77fc。
Assistant 基线 main：1178e4fe5dfd7f5391ff9932632684b4d040c5ba；其本次没有新增产品源码，仅补本次盘点与保存说明。

Windows 盘点 56 个 Git 标记，识别两仓 24 个 checkout（23 个独立 common-dir、1 个额外 linked worktree），核对 141 条 HEAD/本地/缓存远端引用及 35 条本地分支登记（共享 worktree 重复登记需去重）。WSL 另识别 3 个相关 clone，3 个 HEAD 均为对应基线 main 祖先。Desktop、Downloads、Windows TEMP、Codex 临时/attachments 和额外临时根补查未发现两仓 clone。搜索覆盖与排除规则存本机 JSON，不声称扫描 Windows 系统目录或远程 Macs/VM。

旧 integration、repair、test、runtime 的生产分支与历史远端引用均已由 main 包含。两个独立 reviewer 对旧 dirty 逐项复核：theme 51 个文件中 38 一致、13 保留 main 后续修复；主目录原有 307 个文件中 296 一致、11 保留后续严格修复；Assistant 两份旧 repair 的 94 条状态中 73 一致、14 被后续修复替代、5 为历史证据、2 删除已落实。额外回贴源码清单为空。

四个原生子仓 HEAD 非祖先是独立子仓历史。按 surfaces/mobile 前缀与候选归档映射后，7 个 dirty 文件全部与 main 已保存 media-native-handoff.zip 原字节一致，5 个也与正式树一致；Apple 两项保留后续接线/权限/预览修正。不是根仓漏推分支，不能把其根树直接 cherry-pick 到 Anyvia。Git 历史另存可校验 bundle；原归档的 UNCOMPILED 和真机未验边界继续成立。

新增 402 个设计文件经过选择：202 个有价值原型/输入/原始产物进入候选；200 个机器级 Oracle 修复、原始网页捕获、运行定位与重复 delivery 等留在完整恢复 ZIP。补 ESM 可复跑脚本、候选包、新稿状态和复测摘要。未替换产品 UI，未选择用户最终方案。

## 新执行验证与沿用边界

- PASS：完整 lint、build、typecheck、focused lint、diff --check；新原型真实 Chrome 27 视图渲染、原 74 交互断言、原 51 尺寸形态检查。
- PASS：新 Git 索引与 ZIP CRC/hash；包括 ZIP 文本条目共 261 个载体通过 Assistant 原公开隐私谓词，未削弱扫描规则。
- 初轮 FAIL 保留：lint 234 个未声明环境名称（230 个来自前次收口复现脚本、4 个来自新 Demo），修复是窄 Node/浏览器 readonly globals，未关闭规则。错误直接调用不存在 TypeScript 路径后按仓库 pnpm typecheck 重跑通过。离线首次安装因默认 store 缺一个包失败，使用已有项目 store 的 frozen-lockfile 安装通过。
- 聚合解释：初聚合器把 matrix 原脚本记录的可访问隐藏标签与电池伪元素宽度当作布局断言失败。原 matrix 只记录渲染诊断；保留原 JSON、日志和错误聚合结果。27 渲染无页面异常，51 形态按原 devices 谓词检查内容溢出，74 动作/安全断言均未修改。

原产品源码、测试与 runtime 补丁字节没有变化。以前固定 Anyvia 2e7c78146d3314278d1b260f10c1f29f3f89f8e0、Assistant 454430f083485f8ff274ac7e0bde3a63a9bd86ea 的 Windows/WSL 源码、三浏览器、跨仓、原生和隔离安装专项证据明确沿用，不冒充本轮全套重跑。完整账目见两仓 windows-ipc2-webkit 交接目录及本机 REPORT-MAIN-MERGE-LOCAL-v34.md。

既有原 Windows 平台能力 FAIL/BLOCKED、原 SKIP、installed 队列原 15 PASS/1 FAIL 与合格夹具 16 PASS 的区别保留。macOS 真机、目标 Linux、物理设备、真人授权、SmartScreen/UAC 真人确认及付费账号等仍 NOT_RUN。新 AI Native HTML 尚未生成，本目录保存冻结准备材料；设计会话现已另获继续授权并在工作，不套用旧原型结果。

## 保护与清理条件

所有已发现 dirty 正则文件先按原 bytes/SHA 保存本机恢复 ZIP；两仓所有本地审计 refs（含原生子仓 HEAD）另有经过 git bundle verify 的完整 bundle。凭据、原始日志与本机数据库不推 Git。独立 reviewer 结论见本机冻结盘点与候选 JSON，输入前后核验。

主目录有其他设计和安全/性能会话正在工作，保护其当前 checkout、后续新增文件及旧 SayDo。已核清的 21 个历史 Windows checkout 是本次清理候选；先复查状态、引用与运行占用，将 ignored 证据/浏览器/失败现场和 LFS 保存，之后才移除副本与合入分支。隔离候选 worktree 收口后也可移除；保留运行时、验收制品与复现材料。具体执行成功/失败、绝对路径与恢复坐标仅以本机最终清理日志为准，不以本文候选清单宣称已删除。

## 复跑与恢复

九端原型目录为 design-demos/2026-10-12-multidevice；安装仓库固定依赖后启动 node serve.mjs。设置 ANYVIA_DEMO_URL 为该 localhost 地址，ANYVIA_DEMO_REVIEW_DIR 为新输出目录，依次运行 review/browser-qa.mjs、interactions.mjs、devices.mjs、edge-cases.mjs；核对 27/30/33/11 行数、页面异常、51 layouts 与失败项。不能只依赖脚本退出码。

本机恢复时先验证 bundle 和 ZIP SHA/CRC，在全新目录从指定 audit ref/HEAD checkout，再按内嵌 dirty manifest 恢复文件和删除状态；ignored 证据根据清理映射恢复。不要把恢复 ZIP 解压覆盖在用 checkout。本机详细报告记录全部命令、日志字节与 SHA-256、制品哈希、清理范围与保留项。
