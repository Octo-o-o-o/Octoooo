# 首批 UI 规范

## Style Policy
沿用web/styles.css和docs/14的console/paper视觉语言；device-surface-kit提供布局反例。深色克制控制台，墨水纯黑白，平台导航原生化。图片文字有误时以03-screen-specs的语义为准，不逐字移植错误。

## Adjustment Level
Level2打磨，Level3新端布局；不改业务模型。

## Rules
未读圆点独立于等待/运行/完成状态。显式标读只清未读；收包/通知打开不等于read。各端共用一份Activity读态。离线显示最后采集时间；弱端无批准/回复/撤回任务。服务端先裁剪敏感信息。移动触控至少44逻辑点，腕上与嵌入式按真机毫米核对。系统Sans与线性图标，无Emoji。


## 已采纳：AI用量常驻

原视觉方向用户认可；新增用量一级入口与平静态默认候选。订阅/account/window逐项显示已用百分比、重置和采集时间；tokens、金额另列，不算百分比总分。设备常驻能力见[usage-ambient.md](usage-ambient.md)，不会把前台页面一概称为系统锁屏。
