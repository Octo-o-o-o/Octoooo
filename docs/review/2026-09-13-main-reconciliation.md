# 2026-09-13 主线整合与近30天双向核对

状态：**代码与文档修复、候选完整门禁及两位独立 reviewer 的交叉核对已完成。** 本报告记录候选验收；干净提交上的发布门禁、GitHub提交和本机副本删除，以本机发布/清理回执及远端 Git SHA 为准，不提前声明执行结果。

## 范围与清单

窗口从 2026-08-14 00:00 Asia/Shanghai 至本次扫描时间。发现18份同项目 Git 仓库：当前主仓、两个 r6 候选、CORE 候选、W0候选、旧整合候选及12份归档 review 快照。扫描 WorkSpace、Codex/Cursor/Claude worktree 根、Documents、Desktop、Downloads 与 /tmp；按远端身份排除 Waveshare 实验和上游 FoloToy。未把同名目录当成同项目。所有本地 heads/remotes 的提交均已是 main 祖先；本轮的实质是未提交候选内容整合，不伪造无意义 merge commit。Codex 内部 tree checkpoint 不是分支提交，不删除。

窗口内38个唯一 Git commit 的文件清单与文档关联见 `main-reconciliation/commits.json`；文档及配套资源逐路径、内容hash与修改提交见 `main-reconciliation/documents.json`。另外34个B独有替代路径见 `main-reconciliation/alternative-paths.json`；90份去重的ignored历史Markdown（含2份外部Aindle参考）见 `main-reconciliation/private-history.json`。主仓另有244份ignored历史Markdown，见 `main-reconciliation/main-private-history.json`；正文留在原私有目录，不复制到GitHub。重复段落与已读合同精确复用，其余按文件顺序补审。这些保全并按后续canonical收口核对，不能把旧派发prompt当作现行指令。代码提交没有同批文档时，关联现有规范和后续 readback，不能把“没有同批.md”自动判成缺实现。没有提交的 r6/Passport/P240 更新明确属于本次候选，不能伪造为历史commit。

## 合并裁决

- 采用已整合 A/B 两套 r6 的 v2 合同和实现；旧B的 v1替代模型不与之并存。依据是 `2026-09-13-r6-duplicate-consolidation.md` 与已保存的逐路径裁决，源hash重新核对。备份用去重内容存储，不再制造完整clone。
- r6最初导入清单逐文件比对证明：main后续变化仅两份P240文档与Tab5网络文件；新增Passport/工具/硬件资料保留。两份P240保留较晚实测。Tab5采用r6分页；Passport保留其已实施的旧WS网络与回复确认，网络文件归入Passport自身，分别构建。
- 还原只读1.0历史事件schema；`quota:view` 的新增约束属于1.1，不改写1.0历史合同。
- 取回CORE候选缺失的readback/P2/O1历史记录，保留过去RED和失败记录，不用新软件门禁回填旧候选GREEN。
- 其他项目（AI_Monitor/Aindle/Q10/Round）的代码与移动端独立目录不在本仓 Git 合并/删除范围；不会为清理Octoooo clone而删除其父目录里的其他项目或原生源码。

## 文档与实现的裁决

| 问题 | 选择与处理 | 验证 |
|---|---|---|
| README/05/21/22仍写CORE未实施、Tab5未到货 | 当前入口对齐源码与带日期证据；旧时间线保留 | 全量文档索引、Git38提交与当前源码 |
| 1.2合同仍写原生消费者未实施 | 对齐跨仓实际实现；保留真实来源/签名/设备未验 | r6合同、profile和跨仓历史报告 |
| 语音文档承诺授权失效后仍恰好终态 | 对齐撤销后丢弃迟到结果的实现，不能向失效设备泄露 | r6-audio-binding回归 |
| r6运行脚本硬编码clone名称与本机浏览器路径 | 改为脚本自身repo根及可覆盖浏览器路径 | 本仓完整verify-r6实际执行 |
| Passport与Tab5共编网络代码不再兼容 | 按板卡/协议能力分离网络编译单元 | C3/P4构建与LVGL检查 |
| Passport 授权失效后仍保留事项/用量 | 清空网络、UI与待处理交互；迟到投影拒收 | C3构建、真实LVGL回归、独立源码复查 |
| 恢复撤销前备份会复活旧凭据 | 新增离线 prepare-restore，净化副本并强制重配对 | 真实Store恢复负例与备份不变校验 |
| 旧SW缓存新增v2鉴权响应 | 仅允许固定公开壳路径，升级v4清除旧缓存 | 独立真Chromium旧缓存/换token离线负例 |
| CORE-P2-003 owner-only详情复制无效 | 从当前已解锁owner集合复制 | 无路由owner事项浏览器回归 |
| W0-B3 单窗口显式key错配 | 有显式windowKey时拒绝不同key；保留无key的旧单窗口真实时长证据 | 单窗口5h/7d负例、唯一无key和90m正例；99项投影测试 |
| W0 P2-002非法日历日期 | 拒绝被Date.parse自动归一化的日期 | 闰年/世纪年/溢出/带偏移日期测试 |
| W0 P2-003采样时间被3行截断 | 允许垂直完整显示 | watchOS构建成功、临时S9启动截图；CUA无法识别Simulator，未完成滚动段视觉验收 |
| 历史方案或外部输入存在更大功能清单 | 不默认把建议升级为当前实现；以已采纳r6/合同为准 | docs/05、r6交接与安全边界 |
| CORE owner列表全文、Mac默认summary | 保留既有owner鉴权语义和通知隐私上限 | CORE及通知回归；不提升弱端能力 |

## 本轮已执行的软件验证

第一次完整 `scripts/verify-r6.py` exit0：lint、typecheck、1077单测、54合同、132三引擎浏览器、e2e、build、surface-lab。日志 `artifacts/r6/software-20260913T045559Z/`。修复后首次重跑因新增PWA回归缺少设备ID请求头失败，补齐测试真实鉴权参数后，三引擎定向回归通过。最新完整候选门禁 `artifacts/r6/software-20260913T054150Z/results.json` 全部 exit0：1087项测试、54项合同测试、132项三引擎浏览器测试，以及 lint、typecheck、e2e、build、surface-lab。

两个固件使用新的build-consolidation目录、默认无凭据配置构建成功；Passport实际UI检查覆盖38个主场景、按键/待机/音频及720000样本解码。首个总runner在两固件构建之后因IDF Python缺Pillow失败；独立切换到已有Python/Pillow并显式提供cmake/ninja后，Tab5生产LVGL渲染exit0。失败日志保留，不称首次全绿。当前未刷机、改生产配置或启用真实来源/通知。

## 独立交叉核对

两位 reviewer 分别核对授权/恢复/投影/固件行为与文档/合同/提交追溯，覆盖126份公开Markdown、38个历史提交的语义映射，以及90份clone历史和244份主仓私有Markdown的去重正文。四项P1（Passport失效投影、备份复活凭据、SW缓存鉴权响应、W0显式窗口错配）已修复并复查；当前矩阵另独立验证27项正负例通过。旧T0超时与真实来源验收仍按历史deferred/未知边界记录。完整review记录保留在本机任务证据目录，不把包含私有历史路径的正文发布。

## 证据与验收边界

全量枚举/hash/引用映射是自动核对；代码与行为判定结合现行合同、实现、负例和各阶段历史报告。它不是逐像素人工核对所有设计图，也不是重演30天所有物理设备操作。历史外部调研断言按原日期保存，不当作当前第三方产品能力推荐。未开始的C2、GT3暂缓与七天实际使用不报告通过。

本机原始清单、原文件去重内容、patch、门禁与后续清理证据位于仓库旁 `Octoooo-task-artifacts/consolidation-20260913`，包含不应公开的历史数据，不能整包提交GitHub。清理前必须保全独有证据、核对源码归属、确认没有活写入/依赖；清理结果另记，不提前报告删除。
