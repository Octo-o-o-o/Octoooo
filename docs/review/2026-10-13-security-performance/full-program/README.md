# 全量改进方案与逐项 Prompt

本版响应“有价值的部分都准备方案，不只最值得处理的部分”。覆盖前两轮27个正式记录ID，同时把已记下的低优先级、条件项和待调查方向展开为有结束条件的工作包。W-03/M-04是同类算法在不同客户端的实现，不把27个ID说成27个独立漏洞。

本轮交付方案，**尚未修复业务代码**。已确认项有实施路线；未确定收益/平台语义的项有调查、成立后的实施分支和不成立时的关闭条件。所有条目都有对应prompt；优先级用于安排顺序，不再决定是否准备方案。

当前共 **53个工作包：27个正式记录、22个调查与条件实施包、4个共同基础包**。这是方案工作量分类，不是53个已确认缺陷。逐项prompt包含在对应章节；调查项也已备好条件实施分支，不以“下次再写方案”收口。

## 从哪里开始

| 文档 | 内容 |
| --- | --- |
| [共同基础与执行顺序](foundation-and-execution.md) | FP-01–04：可信候选、可重跑基线、长期资源验证、作者边界和集成顺序；含总调度prompt |
| [后端全量方案](backend.md) | 配对、同步、日志、备份、扫描、静态HTTP，以及队列/索引/容量与摄入调查；每项prompt |
| [Web与管理后台全量方案](web-admin.md) | 请求/同步、文档worker、验证器与页面拆分、轮询、官网、离线和渲染调查；每项prompt |
| [桌面、移动端与发布全量方案](native-packaging.md) | 全部原生正式项及菜单/天气/FD/缓存/重连/推送/发行候选；每项prompt |
| [覆盖边界与明确保留项](coverage-boundaries.md) | 哪些已被反证、哪些不能直接删、哪些仍须平台/部署证据 |
| [完整工作包登记](registry.json) | 可机器核对的ID、主责文档、阶段类型和标题 |
| [逐项 Prompt 派发索引](prompts-index.md) | 53份独立prompt文件；含62段执行文本（部分调查/条件实施分开），可直接按ID派发 |
| [独立方案复核](plan-cross-review.md) | 对覆盖、设计约束、验收、prompt及冲突的fresh复核 |
| [文档完整性验证](validation.json) | 链接/编号覆盖/格式与源码完整性检查，非业务验收 |

## 前两轮正式记录：全部保留独立主责

| ID | 工作 | 主责方案 |
| --- | --- | --- |
| B-01 | 配对凭据交付归属 | [后端](backend.md) |
| B-02 | 空delta投影、游标保留与存储有界化 | [后端](backend.md) |
| B-03 | 事件日志追加改为有界尾读 | [后端](backend.md) |
| A-02 | 在线备份校验不阻塞网关交互 | [后端](backend.md)，管理后台协作验收 |
| PB-01 | 开启扫描时无Devin候选不枚举进程 | [后端](backend.md) |
| PB-02 | snapshot分页重复JSON/权限查询放大 | [后端](backend.md) |
| PB-03 | 近期未变token日志复用与增量工作 | [后端](backend.md) |
| PF-F2 | 公开hash静态传输、缓存与同步I/O | [后端](backend.md)，[Web](web-admin.md)协作 |
| W-01 | SDK请求总期限与生命周期取消 | [Web/后台](web-admin.md) |
| W-02 | 同步中的尾随更新收敛 | [Web/后台](web-admin.md) |
| W-03 | TypeScript快照去重近线性 | [Web/后台](web-admin.md) |
| A-01 | Office解析与输出预算 | [Web/后台](web-admin.md) |
| PF-F1 | 合同验证器共享拆分、页面按需加载 | [Web/后台](web-admin.md) |
| PF-F3 | Owner周期刷新不抢占自身慢请求 | [Web/后台](web-admin.md) |
| D-01 | Windows失效网关后的面板信任撤销 | [原生/发行](native-packaging.md) |
| D-02 | Windows偏好持久化合并与flush | [原生/发行](native-packaging.md) |
| D-03 | 独立staging与最终制品清单 | [原生/发行](native-packaging.md) |
| M-01 | Android真实草稿存储构造恢复 | [原生/发行](native-packaging.md) |
| M-02 | Harmony录音启动取消与资源预算 | [原生/发行](native-packaging.md) |
| M-03 | Harmony身份派生状态与轮询清理 | [原生/发行](native-packaging.md) |
| M-04 | Swift/Kotlin/ArkTS快照去重近线性 | [原生/发行](native-packaging.md) |
| M-05 | Apple成果预览解码预算与复用 | [原生/发行](native-packaging.md)；平台测量前不宣称OOM |
| M-06 | Android临时429保留绑定并退避 | [原生/发行](native-packaging.md)；默认部署触发未证 |
| N-01 | 三移动端稳定版本形象资源复用 | [原生/发行](native-packaging.md) |
| N-02 | Android媒体失败有限重试和实例释放 | [原生/发行](native-packaging.md) |
| PK-01 | map独立诊断制品与运行包分离 | [原生/发行](native-packaging.md) |
| PK-02 | 固定平台native依赖运行文件白名单 | [原生/发行](native-packaging.md)；裁剪前验证安装/修复 |

## 使用方法与责任

此前低优先级或仅留观察的方向，现全部有具体工作包：

| ID | 调查与条件实施内容 | 方案 |
| --- | --- | --- |
| MB-01 | 500ms后台队列、查询计划与pending索引、事件唤醒 | [后端](backend.md) |
| MB-02 | 目录遍历总预算、完整度语义与昂贵适配隔离 | [后端](backend.md) |
| MB-03 | Codex名称索引未变复用与增量读取 | [后端](backend.md) |
| MB-04 | captureLegacy扫描与权限账本增量 | [后端](backend.md) |
| MB-05 | 匿名配对容量、限流与事件资源预算 | [后端](backend.md) |
| WA-M1 | 官网访问、样式、实际引用资产预算 | [Web/后台](web-admin.md) |
| WA-M2 | 隐藏Device的必要保活、同tab/多tab请求协作 | [Web/后台](web-admin.md) |
| WA-M3 | 离线shell内容摘要、双版本升级原子性 | [Web/后台](web-admin.md) |
| WA-M4 | 长列表、图片与媒体资源的实际热点 | [Web/后台](web-admin.md) |
| NP-01 | macOS菜单每秒分配与按需刷新 | [原生/发行](native-packaging.md) |
| NP-02 | 天气任务所有者与生命周期 | [原生/发行](native-packaging.md) |
| NP-03 | Harmony音乐FD所有权和释放 | [原生/发行](native-packaging.md) |
| NP-04 | Harmony形象缓存配额与垃圾清理 | [原生/发行](native-packaging.md) |
| NP-05 | runtime多入口bundle重复与启动副作用 | [原生/发行](native-packaging.md) |
| NP-06 | legacy发行选装与可恢复回退 | [原生/发行](native-packaging.md) |
| NP-07 | macOS工具stdout/stderr并发drain | [原生/发行](native-packaging.md) |
| NP-08 | Android断连后摘要短暂残留 | [原生/发行](native-packaging.md) |
| NP-09 | 已下载成果单独grant撤权的产品语义与清理 | [原生/发行](native-packaging.md) |
| NP-10 | 同步连续分页与HTTP响应全局预算 | [原生/发行](native-packaging.md) |
| NP-11 | Harmony前台弱网退避重连 | [原生/发行](native-packaging.md) |
| NP-12 | 推送退订、重连和平台长稳 | [原生/发行](native-packaging.md) |
| NP-13 | Apple本地图片读取/normalize主线程与取消 | [原生/发行](native-packaging.md) |

此外D-01附有桌面OAuth可用性实验及安全handoff路径，不通过开放任意导航来实现。FP-01–04为上述全部工作提供基线、观测、长稳和调度支持。

每个域文档里的逐项prompt以共同约束为前置，可连同该工作包正文直接派发。需要整组执行时使用FP-04总调度prompt；先核当前候选与依赖来源，再按共享文件排作者，不能同时让几个作者改同一sync/生成器/生命周期状态机。

调查包与实施包同样有交付要求。调查成立就按准备好的分支实施；证据不支持收益时保留基线和结论关闭，不要求为了“投入足够”制造改动。当前没有逐项工期或百分比提速承诺；这些需要可信基线与目标平台测量。

旧[第一轮裁决](../02-findings-and-decisions.md)和[性能复核结论](../performance-followup/README.md)仍是证据来源，原稿不覆盖复核收窄。特别保留：静态资源继承全局no-store、干净桌面session scan默认关闭、PDF已lazy、既有dist不是当前发布制品、Node/junction偏差、Harmony FD尚未证实泄漏。

全部工作包在本轮的共同状态为“方案就绪”；这与后续“验收通过”不同。发布、真实业务数据测试、外部服务和远程机器访问不包含在本轮动作中。
