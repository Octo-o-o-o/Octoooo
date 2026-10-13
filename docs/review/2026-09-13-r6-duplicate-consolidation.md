# r6 重复实施整合

用户 2026-09-13 明确要求暂缓 GT3，并检查合并其他会话的重复实施。本轮整合到已有 `*-r6-20260912-01a095b3` 五个隔离候选，不覆盖仍有 AI Passport 会话活动的原仓。尚未 commit/push，未启动 C2 外部操作。最终门禁与独立复核终态在 `artifacts/r6/consolidation-20260913/FINAL.md`；本文是范围与裁决依据。

## 找到的重复工作

- 本任务「完成 Octoooo r6 集成实施验收」：A，五个 `*-r6-20260912-01a095b3` 根。
- 「实施Octoooo多端个人版」：B，`/Users/wangyixiao/WorkSpace/Octoooo-personal-r6-20260912-01a09555/{octoooo,mobile,aindle,q10,round}`。同一份 r6 交接，四仓同基线 HEAD，各自独立未提交实现；其软件 review PASS 不代表可直接叠加。
- 「审阅并实施高价值改进」：定稿 r6 文档与实施 prompt，没有另一份产品实现。
- 「适配 AI Passport 与微雪 1.75C」：原 Octoooo 工作目录仍活动，实机、个人页和音乐工作独立于这次重复 r6，保留原件与运行对象。

两套选定源码共1031个同路径同hash项；Aindle 11、Core 60、Q10 3、Round 8、Mobile 62个同路径异内容项。Mobile比较先移除A的`mobile/`布局前缀，并排除SDK/构建/模拟器磁盘。清单不是全磁盘盘点：源码按Git tracked/untracked-exclude-standard和非Git源树明确排除规则登记。两套源码快照、工作区/暂存区patch、源hash与逐路径裁决均保存在 `artifacts/r6/consolidation-20260913/`；原件全部保留，未清理其他目录。

## 合同和实现选择

保留A的 `/v2/sync/*`、`/v2/device/push`、query-grant与source_keys、原生消费者和独立Node TLS入口。B使用 `/v1/sync/*`、`/v1/device/push` 的PUT注册、另一套authorization字段、revision/资源模型和平台包名。不能把B客户端、数据库或nginx配置直接指向A。两边都未投入真实设备/来源使用，本轮没有迁移真实数据或旧token。

| 功能 | 整合裁决 |
|---|---|
| CORE恢复、owner入口、JSONL、hook示例 | 两边均已吸收CORE；保留A的保全、通知授权复查与现有回归，不重复覆盖 |
| 授权/同步与Web | 保留A合同、时间驱动delta、跨绑定缓存拒绝及现有Web同步/迟到响应保护；B的Web REST reducer是另一种传输实现，不并存第二套授权模型 |
| Claude读取 | 新增B的有界stream-json导出能力，适配A ObservationInput；仅每session最后一条观测，assistant输出不推断当前运行，去除正文/路径，提供stop和离线重放入口 |
| 用量重置 | 迁入“跨reset未重采样只标stale，不能归零”；新鲜post-reset观测优先于已reset旧高优先级样本 |
| 手机本地清除 | 根据B审查反例补齐A三平台用户清除：在首个网络等待前清内容/凭据，注销仍捕获原binding，迟到完成不清新配对 |
| Harmony可读性 | 迁入明确输入字/placeholder/背景色；四个输入框统一处理 |
| Watch/Wear | 保留A冷启动与后台恢复及只读能力；因共享代码变化复跑受影响平台门禁 |
| Oasis | 迁入shell分页、失效缓存拒绝/删除；适配A双字段认证、PNG租约响应头及复用快照的metadata；渲染后过期拒绝输出，租约不因翻页延长 |
| Aindle输出/入口 | 保留A独立输出server、HTTPS、会话、逐请求授权确认；不复制B与旧server混合的输出路由或其nginx示例 |
| Q10 | 保留A HTTPS受限投影及文件解析、连续按键租约检查；补接Core reset-stale标志；B文件专用分支是替代实现，原件保存 |
| 圆屏 | 迁入显式弱投影模式不启动Ask broker、不建立可写action store；保留A各状态只读身份、正常模式broker/PTT/USB。复跑语音软件门禁 |
| Tab5 | 保留A分页模块、LVGL实渲染与原音频/SD流程；B另一paging header覆盖相同目标，不混用重复网络/UI实现 |
| 比例演示 | A未修改的18个原比例图库路径迁入B交互增量；保留A approved-demo/surface-lab，图库独立检查。全部为合成演示 |
| GT3 | 用户明确暂缓，源码保留；统一watches增加显式`--skip-gt3`，输出`PASS_WITH_DEFERRED_GT3`，默认仍保留原PARTIAL门禁 |

## 复用与验收限制

逐路径裁决见 `path-decisions.json`，这表示全选定路径已归类，不意味着每行代码或全部截图人工穷举。未采用的替代实现仍可追溯到B原目录及本轮源码快照，不能称它们已删除、全部迁入或不再有任何价值。

两套旧完整review、GT3缺SDK历史和失败日志全部保留。整合后必须以新的源码指纹、实际命令退出码、原生截图与独立review为准，旧PASS不能自动继承到变化部分。未变化Tab5实渲染/固件可复用与hash相符的证据。

真实来源、精确目标、签名与推送项目、入口、实体安装、通知到达、三轮恢复、耗电与七天仍须C2。本轮暂缓GT3只调整该平台范围，不把这些外部门禁变为已通过，也不提前启用来源或设备。


## 整合独立审查后的修复

第一轮整合review确认3项P2：Oasis token进入curl argv；PNG成功而metadata复查失败仍绘图；reset-stale未传到Aindle/Q10/圆屏。同时要求PNG可见有效期与30秒header相符。均已实施修复：curl配置经stdin传递、token/device字段约束；Octoooo模式metadata失败立即删除临时/旧图而不绘制；HTML/PNG与weak JSON传递stale，Q10/圆屏尊重显式stale；PNG显示和header使用同一秒精度截止时间。

新增实际shell/HTTP负例、Q10和圆屏近期reset测试通过。Android新增第5项实际测试初次已通过，但runner仍按4项计数，已修正并重跑整个Android组；Wear后台恢复时等待树挂载的谓词瞬时抛错，现仅让尚无树时继续等待，30秒deadline和全部值/只读断言不变。历史失败日志保留，最新最终门禁与独立修复复核在artifact终态中记录。
