# Usage / AI 消耗

本机候选，默认关闭；现有额度页仍独立。当前默认读取固定 CodexBar 0.60.5 的 all-provider cost 输出，纳入最近30日有 token/成本的来源；YoUsage 本地账本补充其未覆盖的工具。这里的成本是来源报告的参考估算，不是现金账单。原生与设备概览的当前状态见多端验收记录。

## 配置与启用

1. 自行管理的现有 CodexBar CLI：读取 `--version`，用 `shasum -a 256 /absolute/path/to/CodexBarCLI` 核对二进制。网关不下载安装CLI。
2. 在自己的网关环境中配置 `.env.example` 的 `OCTO_CONSUMPTION_*`。`ENABLED=true` 才会启动采样；路径必须绝对，SHA256必须与文件一致，`PROVIDERS` 仍只接受 codex/claude，控制初始化来源与原生日志根；all-provider 采样还可能返回其他工具，必须分别授予新来源 key。`TIME_ZONE`须与CodexBar的日界偏好一致。可以只读查询：`defaults read com.steipete.codexbar tokenCostUsageBucketTimeZone`；没有该键时检查debug域，否则沿用配置时区。读取器前后复核偏好，变化会停止接收该轮结果，不修改CodexBar偏好。
3. 按现行网关运行手册启动该候选。首次读取90日可能数十秒，后续5分钟一轮；请求只访问SQLite缓存。all-provider 超时至少180秒，错误不会清空旧投影。
4. 用更新后的Web连接，从 `/owner` 打开 OWNER 设备管理。需要设备为 `surface/web-surface`、computer/mobile/tablet、strong/work/full，无parent，并协商 `consumption_v1`。勾选「查看 AI token 与参考成本（最近90日）」及自定义范围里的具体「AI 消耗」来源，保存后旧会话重新认证。不会因已有quota权限而自动获得新权限。
5. 一级导航“消耗”（设置左侧）显示最近30日，按来源切换并点击日期查看详情；API仍支持7/30/90日查询。OWNER管理的来源key在采样成功前也会列出，初始化状态不显示为零。

读取范围固定为绝对路径的 `CODEX_HOME`（默认当前用户 `~/.codex`，包括 `sessions` / `archived_sessions`）和 `CLAUDE_CONFIG_DIR`（默认 `HOME/.claude` 的 `projects`）。向子进程显式传入启动时冻结的配置根，因此首版不自动纳入 `~/.config/claude` 或 Claude Desktop 的隐藏独立项目库；需要它们时应另设计明确的来源身份，不能冒充完整机器账。

YoUsage 根在启动时按 `YOUSAGE_HOME` / `HUMANUSAGE_HOME` / `HOME/.yousage` / `HOME/.humanusage` 顺序冻结；账本目录身份与 rules-v3.json 日界配置纳入 dataset。配置或目录变化停止接收，重启后须重新授权；运行中不自动发现新的目录。输出保留 input/output 分量与实际 `day_boundary`。

source identity绑定路径、canonical realpath、目录dev/ino、hash、时区和DATASET_ID。每轮前后核验；目录替换、symlink切换或原本不存在的日志目录出现后，当前身份拒收新结果；重启会分配新dataset，原授权不跟随。普通日志追加不改变身份。授权覆盖整个指定日志根中的历史，可能包含多个账号；`account_id=null`，不宣称自动识别账号切换。若在原目录中原地替换历史文件或改变无法识别的账号/用途，须显式更换DATASET_ID并重新授权。Anyvia 不输出账号凭据；all-provider 子进程自身的来源行为由固定 CodexBar 决定，不能将其结果一概称为本机原生日志。

## 合同和兼容

- `GET /v2/consumption?days=7|30|90`，或者 `from=YYYY-MM-DD&to=YYYY-MM-DD`（结束日不含）。显式区间必须落在服务器当前来源日的最近90日内。
- 设备bearer + `X-Octo-Device-Id`，以及 `Octoooo-Consumption-Version: 1`。每次读取检查scope、能力、当前profile、active与explicit来源key。不接受quota legacy放行；先过滤来源再汇总。`include_history`仍只控制事项。
- OWNER对应路径为 `/v2/owner/consumption`，同样需要资源版本header；管理目录只有带该header才返回 `consumption_keys`。
- 新Web用 `/ws?consumption=1` 请求服务器广告新cap；旧`/ws`保持原cap。未协商客户端的auth/pair/device/event响应剥离新scope/cap；旧1.0另按原协议投影。不新增WS消费事件或SyncKind。
- `reader`/`reader_version` 来自实际快照；尚未采样为 null。all-provider 的 `scope=reader_reported`，YoUsage 的 `scope=local_native_logs`。`cost_basis` 保留已知牌价估算或 source_reported，未采样为 unknown；不把 mixed/unknown 来源强称为已核实牌价。来源不同不伪装成同一种读取器。
- 同一个dataset/tool每次完整替换当前快照。revision为本地内容修订计数，source时间独立；重复数据不重复累加，采样成功仍刷新last_success_at；同source时间的数据修正允许替换。
- `source_coverage`描述整个来源窗口，`requested_range_coverage`描述当前查询可证明范围。缺失日不补0；所有小计都是已观测/已计价范围。金额为微美元整数串，null=未知；全部未计价或混合覆盖的零值保守为null，只有已计价且无覆盖缺口的来源零值保留`"0"`。

## 故障与回滚

`reader_verification_failed`：固定二进制、来源根或时区不一致/不可读。`read_or_validation_failed`：命令失败、超时、输出过大、形状或算术不兼容、执行期间文件/来源根/时区变化。错误不包含原始stdout/stderr或路径。UI提示旧数据和过期状态，不把旧成本说成当前账单。

关闭消费开关并按既有运维流程重启即可停止采样；无需删表、迁移quota、重置设备或改YoUsage。设备撤销/暂停或scope/key移除后立即失去查询资格，Web断线/重认证清屏并拒绝迟到响应。该文档只说明启用步骤，不代表本次已更改常驻网关或已部署。

## 来源证据

固定版本源码：[CLICostCommand](https://github.com/steipete/CodexBar/blob/v0.60.5/Sources/CodexBarCLI/CLICostCommand.swift)、[CLIHelpers](https://github.com/steipete/CodexBar/blob/v0.60.5/Sources/CodexBarCLI/CLIHelpers.swift)、[CostProvenance](https://github.com/steipete/CodexBar/blob/v0.60.5/Sources/CodexBarCore/CostProvenance.swift)。该CLI从App defaults选取持久日界时区；只传TZ不足以覆盖已有偏好。没有复制上游源码。

## Linux / Tab5 / Passport 的七日概览

使用独立的 `consumption:glance`，不授予 `consumption:view`。OWNER设备管理中勾选「公开屏消耗概览（7日token与参考美元，无账号/会话）」并选择具体AI消耗来源；设备须为root surface/web-surface，presentation不能是silent。额度权限不会自动获得此权限。旧客户端不消费这个HTTP资源，无需升级WS事件格式。

接口 `GET /v2/consumption/glance`，使用device bearer、X-Octo-Device-Id、Octoooo-Protocol-Version:1.1.0、Octoooo-Consumption-Version:1，不接受查询参数。固定七日，每来源独立；金额保持微美元字符串、缺失保持null，界面以大号token或参考USD与七日柱形趋势展示。

Linux点击指标切Token/USD、点击趋势选日期；Tab5同样支持触摸，Tab/左右切页、上下选日、Enter/Space切指标；Passport上下选日，到日期边界进入相邻事项/设置页，确定轮换来源与Token/USD，长按上返回。默认选最近统计日；时区沿用来源日界。

固件不落消耗磁盘，每60秒读取、8秒超时、响应最多8KB；断线/拒绝清除，代次隔离迟到响应。正式启用仍需部署相应网关/制品及OWNER授权，本轮未执行这些动作。详细证据见[设备概览记录](../review/2026-09-23-consumption-ambient-result.md)。
