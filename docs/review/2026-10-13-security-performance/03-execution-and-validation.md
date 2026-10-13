# 实施分组、依赖与验收

本轮交付的是审计与实施方案，不是修复提交。下列 prompt 可在用户决定开工后分别派发；当前没有发布、部署或远程实施。风险依据与最终取舍见[合并清单](02-findings-and-decisions.md)。

## 哪些现在最值得做

| 批次 | 工作 | 现在的收益 | 前提/依赖 |
| --- | --- | --- | --- |
| 第一批：信任与正常使用阻断 | 后端 B-01；桌面 D-01；移动 M-01/M-02 | 修配对凭据交付、失效实例信任、草稿恢复阻断、录音取消隐私 | D-01需Windows隔离平台实验；M-02需Harmony平台补验；配对兼容先统一 |
| 第一批可并行：局部且易验 | 后台 A-01；Web W-01/W-02 | 小文档预算、请求可结束、跨屏静默更新收敛 | 两个Web同步问题同一SDK作者串行改；文档worker相对独立 |
| 第二批：日用规模与资源 | 后端 B-03/B-02/A-02；桌面 D-02；Web W-03与移动M-04 | 事件热路径、同步库增长、备份响应性、偏好进程数、快照算法 | 先量化再比较；不删除安全校验；共享根因合并设计 |
| 第二批：候选/能力启用门槛 | 桌面 D-03；Harmony M-03 | 干净打包、旧授权显示/后台轮询隔离 | D-03在下次Windows分发前；M-03在该项目语音能力启用前 |
| 条件批次 | Apple M-05；Android M-06 | 成果解码上限、限流入口恢复 | M-05先原生测量与预算设计；M-06确认代理/入口实际返回429 |

这不是把所有 P2 一律推迟：A-01/W-02 是小而直接的主路径修复，适合与 P1 的平台验证并行。D-01 已有防护和攻击者条件复杂，不能为了抢先“关闭 P1”只加一个定时器。

## 五个实施单元

| 单元 | 方案 | 可复制 prompt | 独占实现 |
| --- | --- | --- | --- |
| 桌面 | [desktop](plans/desktop.md) | [desktop prompt](prompts/desktop.md) | Windows宿主/bridge/状态、Windows组装脚本 |
| 后端 | [backend](plans/backend.md) | [backend prompt](prompts/backend.md) | Gateway配对、sync、events、在线backup/private-fs |
| 管理后台 | [admin](plans/admin.md) | [admin prompt](prompts/admin.md) | Owner Office解析/worker/client；备份UI验收协作 |
| Web | [web](plans/web.md) | [web prompt](prompts/web.md) | Device SDK与React消费、TS SyncCache、生成浏览器制品 |
| 移动 | [mobile](plans/mobile.md) | [mobile prompt](prompts/mobile.md) | Swift/Kotlin/ArkTS原生实现与各端测试 |

A-02 虽由后台审计发现，只派给后端修。W-03/M-04 是同类去重算法在不同客户端的实现，统一验收语义后由各端维护；服务端分页全扫描归后端关联工作，不能再计一个新问题。B-02 的游标存储与 W-02 的尾随更新是不同根因，都需要修，不因都叫“同步”而合并掉其中一项。

## 依赖顺序

```mermaid
flowchart TD
  Baseline[核对当前候选与在途改动] --> Pair[后端确定配对挑战拥有权与兼容策略]
  Pair --> Consumers[仅在合同改变时更新相关客户端]
  Baseline --> Desktop[桌面实例失效与通道验证]
  Baseline --> Android[Android真实存储构造修复]
  Baseline --> Harmony[Harmony录音取消与生命周期]
  Baseline --> Preview[Office输出预算]
  Baseline --> SDK[Web请求取消与尾随同步]
  SDK --> Cache[各端增量快照去重]
  Baseline --> Storage[后端日志/游标/备份优化]
  Consumers --> Integration[固定候选集成回归]
  Desktop --> Integration
  Android --> Integration
  Harmony --> Integration
  Preview --> Integration
  Cache --> Integration
  Storage --> Integration
  Integration --> Independent[Fresh只读复评与平台未验清单]
```

实现可以用独立 checkout/分支协作，不要让多个作者写同一工作区。本轮的并行只读 subagent 各写自己的报告，不等于未来业务代码可以无边界并发写。换机用明确 commit/dirty交接记录，不复制依赖、活动数据库或原生产物。

## 验收矩阵

| 对象 | 能证明修复的证据 | 不能代替它的证据 |
| --- | --- | --- |
| B-01 | 隔离网关的实际WS/HTTP批准流程，非拥有者无token，恢复/重放/旧端兼容 | 只测私有广播方法、跳过合法target/owner审批 |
| D-01 | 合成Windows面板中原listener替换、自有/外部退出、轮询/reload无凭据泄露 | 仅不同origin跳转被阻止、定时Probe单测 |
| M-01 | Android真实factory/controller读取旧文字及媒体/索引/outbox回归 | 只测试抽象内存store或检查字符串拼写 |
| M-02/M-03 | 延迟/取消/后台/换绑夹具 + Harmony平台生命周期验证 | 单次正常录音、Node mock等同真机 |
| A-01 | 超预算前拒绝且不postMessage完整巨大结果；正常文档与Unicode边界通过 | 收到文本后拒绝、10秒超时存在 |
| W-01/W-02 | 响应头/body挂起取消；唯一尾随事件在静默inbox自动收敛 | 重连一次正常、持续发新事件掩盖丢尾部 |
| W-03/M-04 | 多规模key访问计数近线性，重复/offset/epoch仍严格失败 | 一次小样本变快、删除重复校验 |
| B-02 | 实际SQLite状态预算、旧cursor重放、授权reset、长期空delta容量 | 只加expiry索引、只测返回页数 |
| B-03 | 大小不同日志追加读量有界、半行/失败/重启/身份替换保持恢复 | 删除历史日志、只测event_id缓存命中 |
| A-02 | 大包/慢I/O下heartbeat和取消可调度，篡改/恢复隔离仍拒绝 | async函数声明、仅加解密循环有yield |
| D-02 | 连续输入工具启动次数有界，关闭/导航flush及身份/reset不丢 | 只测最终显示值、去掉运行验证 |
| D-03 | 连续候选解包无旧文件、实际runtime hash/version匹配、安装升级另验 | 干净CI首次构建成功、只有源码版本号 |

性能指标优先用算法次数、读字节、游标行/JSON字节、进程启动数与并发数；之后才比较同环境延迟和内存。没有基线不承诺“提升X倍”。源代码、内存夹具、实际驱动、浏览器、原生平台、签名制品、真机和长稳分别记录。

## 测试与退出条件

先按现行 CONTRIBUTING 运行能击中修改的定向测试，再运行受影响包/平台的必要检查。共享合同/导出变化包含消费者与生成漂移验证；Web变更需要浏览器层，原生变更需要对应工具链。不要将历史 gate 或其他平台成功复制成当前结果，也不为仅写方案文档无条件运行全量打包。

每项退出需要：候选身份、实际差异、反例回归、相应平台证据或明确未验、无退化的授权/不确定结果语义、独立复评。平台无法测试时可以交可审阅源码，但不得将该项标完整验收。P1只修一半、测试未跑、适用条件未确认都须保留，不能被其他绿色检查冲掉。

回退遵守：不回滚业务账本/库以重放未知命令、不删除草稿/备份/日志、不给旧客户端静默扩权、不将加密降成明文。签名、安装、远程运行、生产变更和发布需要各自授权；本轮没有这些动作。
