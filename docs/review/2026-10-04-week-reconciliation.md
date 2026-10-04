# 2026-10-04 最近一周整合与双向核对

范围：2026-09-27 00:00:00 +08:00 至输入 main `f08e18ccff193dfeda09d52f338b54dfeb7ad084`，另纳入本机未提交 Linux 待机工作。Git author/committer 日期及 merge 逐父展开用于追踪，不用 checkout mtime。34 commit、1193变更路径、299份Markdown/文本/JSON/YAML资料和配置（其中106 Markdown），完整双向关系见[逐路径表](2026-10-04-week-reconciliation-ledger.md)与[固定输入清单](2026-10-04-week-reconciliation-inventory.json)。

状态：可判断工程修复已完成；两个fresh只读subagent初轮发现的P2及验收缺口已修复，增量复核无成立的剩余阻断。两个固定候选、覆盖边界及逐clone裁决见[独立复核记录](2026-10-04-cross-review-and-clone-reconciliation.md)。本机适用检查通过；最终候选GitHub同步及CI以对应提交Actions终态核验，清理在同步确认后执行。不是实体设备、全部历史路线或公开发行验收。

## 整合裁决

检查主工作区、WorkSpace、Codex/Cursor worktrees及/tmp；随后扩大扫描Codex tasks、Documents、Desktop及artifacts内导出clone，共检查951个Git仓库并匹配17个本项目checkout。本仓仅main和主worktree；取回origin后全部已知refs均为main祖先，无额外待合并commit。当前未提交Linux工作保留并纳入候选。

`/tmp/anyvia-attention-20261001/candidate`独立clone的两个分支也是main祖先。60个dirty/untracked输入逐项核对：26文件字节匹配已合入`a2cf8a3`的历史内容、28个删除已有main体现、6文件diff只涉及后来B1接线、official quota依赖注入或unused清理；无独有实现需要覆盖回main。随后发现15个旧artifacts导出clone（32661文件），全部分支祖先、32040文件匹配历史，其余621文件归并为70变体经两个reviewer逐项判断为已被后续完善替代/空白/独有参考网页，没有有效产品更新需回填。完整备份及一次真实恢复已验证，见独立复核记录。恢复备份位于仓外`Octoooo-task-artifacts/reconciliation-20261004`，清理只在push确认后执行。`.playwright-browsers`等缓存不视为源码或待合并功能。

## 方案与实施的裁决

- 现行权威保持09-29模块化方案、ADR0001、protocol合同与packages/apps实现；09-22旧架构/IM/语音/消费评审及原始输入保持历史，不能用旧Prompt覆写已修复main。逐路径表将历史、现行、生成、配置分开解释，生成hash只证明完整性。
- 9月27日至10月2日的架构合并、Windows迁移、B1/quota/注意力、HTTP停止、Owner保存/迟到响应及WindowsACL/decoder修复，按各commit路径对照现行模块、负例及交付门。此前核对证据见[10月2日报告](2026-10-02-week-reconciliation.md)，本轮重新执行适用工程门，未把其旧PASS当新验收。
- Windows组合测试30秒是多子进程用例总预算，业务/解码/网络内部时限未放宽；生命周期fixtures等待实际close且有有界兜底。输入HEAD的Public CI36969309490和Windows36969309347实际为success，不以历史pending抹掉其后终态；本轮新HEAD仍另验。
- AF06-B真实第二Provider、Realtime M2–M5、人工读屏、完整Schema覆盖、签名/干净物理机器、后台与长稳仍是明确开放条件，不能通过改文档/合成测试宣称完成。按现行阶段说明保留；本次源码同步不启用真实Provider、不替换日用实例、不公开发行。

## 本轮修复

| 问题 | 选择与实施 | 验证 |
|---|---|---|
| Linux预览污染持久化偏好 | 预览单独保存选择值，已提交prefs保持原背景；仅应用写入，返回/断连/新HITL丢弃预览，音乐同步不提前保存 | 实际ShellWindow离屏handler回归 |
| 新配置默认none与旧照片默认不一致 | 默认photos；旧配置仍按photos推导，未知预设仍none；选照片时启用照片，旧照片开关在photos/none间同步 | 核心回归、Qt实际handler |
| idle关闭选择器、大字体背景入口越界 | 编辑器排除idle跳页；设置固定几何，选择器按高度调整列数 | 1280×800五档字体几何断言 |
| 动效用量错误窗口/单位截断 | 去掉统一“近7天”；显示实际窗口；金额/token沿现有usage_label，不画百分比进度，数值栏按字宽 | 完整Qt构建及既有UsageBoard行为回归 |
| CMake核心漏HitlChime链接 | 补实际源文件，不引入Qt依赖 | 实际CMake编译/ctest |
| 图素材安装与CI遗漏 | qmake install同时安装binary、7插画及8预览；可重现一次性Linux测试容器加入CI，逐文件cmp安装字节 | 完整App/五组Qt测试/素材解码及DESTDIR安装检查 |
| 预览工具不能创建输出目录 | 显式mkpath并检查失败；同步示意图标题、重出8图 | 实际离屏工具执行 |
| 资产清单落后于新增图片 | 重生成345资产清单，仍UNVERIFIED，不编造许可 | inventory/check:assets |

## 本机实际证据

日志与逐项exit code在`artifacts/week-audit-20261004/`，runner有硬时限和完整终态。初轮Linux构建/各测试通过后预览工具因不存在输出目录失败，保留`linux-qt.log/json`；修复后`linux-native.log`整体exit0。

- 完整gate：118 suites /1733 tests、Chromium62、E2E及build exit0。
- 合同包、双Web交付、仓外SDK、离线installer、Mac DMG原生走查：逐项exit0，`checks.json`；Mac仍ad-hoc候选。
- Linux：完整Qt5.15 App、CMake/ctest、reconnect10、presentation6、tts8、consumption、实际ShellWindow回归、8图生成与安装cmp全部通过。目标为Debian arm64容器；没有重跑GM800真机帧率/ALSA/触控。
- 本周178个现存JSON可解析、现行Markdown本地相对文件链接无断链；历史绝对artifact/外部链接未当作实时存在证明。资产345项结构/hash一致。
- 两个独立subagent：独立确认普通断连仍保留paired token、Drift缓存8槽耗尽。实际新Qt回归在修复前exit1并分别输出两条FAIL，修复后实际ShellWindow断连及三皮肤连续渲染像素回归通过，`motion-regressions-before-v2.log` / `linux-post-review.log`。首次回归编译缺Credentials头失败，保留原日志，不计语义反例。
- 预览取消改用真实认证状态；Drift缓存改为四光斑各一有界槽，palette变化即替换，不跳过绘制。
- 文档review还发现固定输入hash误混入后来修复字节，改全部从声明输入HEAD Git blob计算；补当前候选fresh source export，离线frozen install、全build、workspace typecheck全部exit0。输入HEAD字段记录来源，导出的当前文件hash标明dirty候选，不能冒充release HEAD。
- reviewer明确为风险导向源码交叉复核；原始大型输入/历史报告有选段，不能称106份逐句全量或1193路径全量运行验收。

公开许可、维护承诺、真实模型/实体设备/读屏与长稳需要相应owner决定、环境及证据。保留其未验或BLOCKED状态；没有随本次GitHub源码提交自动放行。

## Windows 新候选实际失败与定位

提交 `661a1f6` Public run 37200131982 七个job成功。Windows run 37200131940 attempt 1在真实图片浏览器草稿保存失败，attempt 2在受限解码单元测试失败，均为父层8秒超时；不能归为仅UI等待不足或宣称偶发已修复。两个attempt独立日志保存在本机，首次失败没有被重跑抹掉。其余Windows原生ACL/decoder隔离、安装及架构门通过。

后续仅增加Windows helper固定阶段的单调耗时与父层失败/close/慢协议返回诊断：严格白名单8名称、8192字符缓冲、支持CRT的CRLF及跨chunk；不输出路径、原始stderr、图片、环境或凭据。原生OS自检另核阶段实际输出及时间顺序。父层8秒、原生7秒、内存/Job/ACL/网络/文件/队列限制均不变。此改动用于定位，不预称根因已修复；新增候选必须另验实际CI终态。两reviewer独立发现初版只接受LF的诊断缺陷，已改CRLF并补行首限定。
