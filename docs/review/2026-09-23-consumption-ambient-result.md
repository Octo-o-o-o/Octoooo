# Linux / Tab5 / Passport：每日消耗概览

2026-09-23。三端已实现独立消耗页、七日趋势及token/参考美元切换，沿用现有皮肤；本地源码、制品和离屏组件检查通过。**尚未刷写/部署、未授予真实设备权限，也未完成三台实物的展示、手感、联网和持续内存验收。** 本轮当前宿主直接实施与自检，没有将前一轮独立review结论外推到新增代码。

Canonical：[接入方案§14](../plan/2026-09-23-yousage-borrowing-assessment.md#14-linux--tab5--passport-消耗概览用户追加)。[启用与操作](../profiles/usage-consumption.md#linux--tab5--passport-的七日概览)。用户追加明确需要每日M/B token与美元，允许切换指标，因此新增独立概览权限，取代上一轮这三端仅显示限制说明的方案。完整 `consumption:view` 的强认证明细限制不变。

## 界面与交互

| 设备 | 视觉与导航 | 操作 |
|---|---|---|
| Linux智慧屏 | 用量/事项之后、设置之前；来源分列，大号日指标、七日柱形趋势，夜海/晨雾/点阵皮肤 | 点击上部切Token/USD，点击趋势选日期；原滑动和四点导航保留 |
| Tab5 | 同序四点导航；留白横向布局、64px Noto数字、两来源独立趋势 | 触摸切指标、整段日期命中区选择日；Tab/左右切页，上下选日，Enter/Space切指标 |
| Passport | 原个人页→用量→事项→消耗→设置链中增加页；240×320单指标，32px数值、七根日柱、短状态 | 上下切日期，越过七日边界返回相邻页；确定轮换来源×token/USD；长按上返回个人页；原长按语音保留 |

默认选择最近来源统计日。token以K/M/B紧凑显示；小屏超大美元也以K/M/B缩写，不挤压图表。金额至少两位，小于一美分但非零显示`<$0.01`，不显示为免费。大数为紧凑近似显示，底层仍为精确微美元字符串/整数。

图表按来源与所选指标独立缩放，页面明确“独立刻度”，不把不同来源的柱高当成共用绝对轴；缺失日为缺口/短线，不插值、不补零。没有输入/输出/cache表格、额度环或伪造动画，视觉焦点是当天数字。过期/读取失败标记历史采样；全部金额仅为参考估算。

## 数据与边界

- 新增 `consumption:glance` 与 `GET /v2/consumption/glance`，设备bearer+id+显式消费版本header。固定7日，无任意日期/分页参数，最多2来源×7日。先按设备source key过滤，再投影日期、token、微美元与状态；无账号、会话、路径、dataset id及明细。
- OWNER管理页显式增加概览勾选项，仍需具体来源授权。root surface/web-surface、non-silent、active；子设备不允许扩权。已有quota权限与完整消费权限不会自动变成概览权限。
- 不新增WS消费事件；旧协议/未协商投影剥离新scope。设备使用显式HTTP版本读取概览，完整明细接口准入未放宽。
- ESP共享定容量模型与HTTP reader：60秒读取、8秒超时、8KB响应上限、禁止HTTP重定向、TLS证书验证、连接代次拒绝旧结果，内存保存不落磁盘。HTTP失败/拒绝与断线清空。Tab5事项快照lease独立，不因事项失效永久停止消耗读取。
- Linux使用现有QNetworkAccessManager和相同版本/大小/超时边界，身份变化取消请求并清屏；旧代次不能覆盖新状态。
- UI样例均为合成`1.26B / $161.70`，并含一个未知日；不是用户真实消耗或账单。

## 真实验证

所有命令由有超时、日志和终态的runner执行；证据位于ignored `artifacts/usage-integration/`。

| 检查 | 结果 |
|---|---|
| 主仓 `pnpm gate` | `ambient-gate.json`退出0，123.422秒；lint/typecheck、78文件1444测试、Chromium2文件61测试、e2e/build通过。两套测试含重复执行，不能相加为独立用例数。此后只改原生显示/格式、原生测试和文档，未再改TS网关 |
| 最终Linux完整Qt制品 | `ambient-final-linux.json`退出0，5.021秒；现有隔离Qt5 Linux容器实际qmake/make，非只编核心库。未在GM800目标系统运行 |
| Linux网络回归 | `ambient-linux-network.json`退出0，69.258秒；Qt摘要10 passed/0 failed/0 skipped（含init/cleanup）。新增用例实际接收HTTP概览、核版本header、403清屏、清配对后拒绝迟到返回；保留既有重连/语音测试 |
| 最终Tab5 ESP32-P4制品 | `ambient-final-tab5.json`退出0，10.045秒；独立`build-consumption`，完整链接与分区大小检查。没有刷写 |
| 最终Passport ESP32-C3制品 | `ambient-final-passport.json`退出0，22.080秒；独立尺寸优化构建、沿用分区；app约占现有分区96%，持续运行heap/线程栈余量仍需板上测量 |
| 最终原生UI检查 | `ambient-final-ui.json`退出0，11.038秒；Passport使用生产octo_ui.c、相同LVGL/字库，旧导航/音频/皮肤回归及新消费导航、指标切换、撤权清屏通过；Tab5使用生产消费组件、主题和字库，Linux使用生产QPainter组件 |
| 数值边界 | C验证0美元、微额、M与最大安全微美元缩写；Qt验证B、USD、微额、null；网关验证独立scope、来源隔离、7日固定范围、缺失null、禁止完整接口与90日扩张 |
| 字体与截图 | 3端×3皮肤×2指标=18张合成截图，另Passport撤权空态，宿主查看；Linux容器首次缺中文，补只读测试字体挂载后重新渲染。Tab5新增数字子集附OFL许可与生成元数据 |

Tab5/Qt截图验证的是生产消费组件，不是整套shell或真实触屏照片；Passport截图使用完整生产页面。图片分别在 `ambient-screens/tab5-contact.png`、`passport-contact.png`、`linux-contact.png`，单张Linux在`ambient-qt-render/`。构建结果不证明真机帧率、户外可读性、触控校准、板上TLS与完整固件消费网络链路。

首次Tab5构建因新字库声明放错编译条件失败，修复后重建通过；Passport导航测试首次保留了旧设置相邻页预期，修正后完整host检查通过。这些失败日志保留，不归因为flaky。Linux首轮无中文截图不作为最终图。

## 候选与未执行项

本轮文件前态保存于`ambient-baseline/`，保留此前所有未提交改动。`ambient-candidate.json`记录本轮收尾后的HEAD+git-diff-v1，覆盖整棵dirty工作树，不表示其他并行增量已由本轮审核。`ambient-artifacts.json`记录本轮三个制品和关键截图的大小、SHA256。

未执行commit/push、设备刷写、Linux部署、常驻网关重启、真实设备grant、真实金额展示、真机长稳/内存/音质测试。原生ESP采样器已完整编译，但本轮没有在板上跑HTTP消费链路。其他前端维持上一轮状态；GT3、Harmony模拟器与Android display既有未验项不因本轮通过而转绿。YoUsage exporter/来源切换仍不属于本轮完成项。
