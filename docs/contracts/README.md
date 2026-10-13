# 核心契约与 Validator Profile

三份 schema 使用 JSON Schema Draft 2020-12，当前内部预发布版本均为 `1.1.0`。
`1.0.0` 历史 schema 位于 `docs/contracts/history/`，仅作只读校验与回放。
`pnpm test:contracts` 同时验证两版。信封内 `payload_version` 仍为 const `1.0.0`
（包装未变）。它们在首次公开 release 前仍可修订；公开发布后，同一版本只允许勘误，
不兼容变更必须提升版本。

1.2.0 来源、用量、授权与分页同步增量见 [独立合同](1.2.0/README.md)。它不把旧 WS 握手闭集扩展为 1.2.0；旧设备输出同样经过当前对象授权。

消耗响应独立使用 `consumption/1`，由 `Octoooo-Consumption-Version: 1` 显式协商，不改变旧 WS 协议闭集。唯一 schema 在 `protocol/docs/contracts/consumption/response.schema.json`；本目录为受校验镜像。Node 与 browser 的 `validConsumptionContract` 使用同一 schema；公共类型在 `@anyvia/contracts/resources`。金额为非负整数 microusd 字符串或 null，Token 为安全整数或 null；partial/unknown 不补零，来源日界不被改写。

source-delivery（B1）是独立版本线（`anyvia.source-delivery/1`）的可靠纯通知合同，默认关闭、未部署；合同权威在 [protocol/docs/contracts/source-delivery/README.md](../../protocol/docs/contracts/source-delivery/README.md)，本目录下相关 schema 为生成镜像。

## 合规校验要求

契约合规不是“任意 JSON Schema validator 返回 true”，而是同时满足：

1. 支持 Draft 2020-12；
2. 启用 `uuid`、`date-time`、`uri` 的 format assertion；schema 同时对 UUID 和时间添加 pattern，
   避免未启用 format 时把明显非法值误收；
3. Provider inventory 的 `providers[].id` 必须唯一；Activity 的 `deliveries[].surface_id` 必须唯一；
   Activity 1.1 的 `actions[].id` 必须唯一（semantic keyword `uniqueBy`；JSON Schema `uniqueItems`
   只是 defense-in-depth，不得当作唯一性唯一门禁）；
4. inline event 的 `subject.id` 必须与其 payload 中的资源 id 一致；
5. 1.1 `routing.decided` 的 `presentation_by_target` 与 `action_policy_by_target` 键集必须各自等于
   `payload.data.targets`（semantic keyword `keysetEqualsTargets`）；
6. 运行 `src/contracts.ts` 的 reference validator，或实现与它等价的语义检查。
   `validateContract` 按实例 `schema_version` 选择 1.0.0 / 1.1.0 校验器；缺省或未知版本
   `valid: false`。

项目门禁命令：

```sh
pnpm test:contracts
```

## 加载规则

- canonical 1.1.0：`protocol/docs/contracts/{activity,event-envelope,provider-inventory}.schema.json`；
  `protocol/docs/contracts/quota.schema.json` 只有 1.1.0（无 1.0.0 历史版，配额投影为 1.1 新增资源）。本目录为受校验镜像。
- 历史 1.0.0：`protocol/docs/contracts/history/{activity,event-envelope,provider-inventory}.1.0.0.schema.json`；根目录同名路径为镜像。
- `protocol/src/contracts.ts` 与 `protocol/src/schema-runtime.ts` 维护两版 validator；`src/contracts.ts` 为兼容 facade。Activity 必须在 event-envelope 之前（`$ref` `$id`）。
- `ProviderRegistry.fromFile` 解析 YAML 后走 `validateContract("provider-inventory")`：按 inventory 自身 `schema_version` 选择对应校验器，校验失败则拒绝加载。合法历史 1.0 inventory 可被 reference validator 读取；Registry 不拿 canonical const 做比较。
- 正式发布/部署门禁：根目录 `devices.yaml` 必须与当前 canonical provider-inventory const 一致（`1.1.0`）。这不是 `fromFile` 的加载语义。用指定版本的校验器去校验另一版实例会失败，但加载路径不会对合法 1.0 文件强制 1.1。

## 版本选择与投影

REST 与 WS 的协议闭集为 `{1.0.0, 1.1.0}`。所选为 `1.0.0` 时，已升版的 Activity / Event / routing
必须先下投影再发送；所选为 `1.1.0` 时，这些已升版资源按 1.1 形状发送。生产者自身仍为 1.0 的事件
（例如 `reply.received`）保持其信封 `schema_version`，协商不会把它们升成 1.1。是否对已升版资源发送新形状只由
`protocol_version == "1.1.0"` 决定，不用 capability 交集。`GET /health` 的 `version` 字段不是协议选择。

### REST

按下列顺序取第一条出现的值：

1. 请求头 `Octoooo-Protocol-Version`（精确匹配闭集）；
2. versioned Accept：`application/vnd.octoooo+json; version=<semver>`，或
   `application/vnd.octoooo.v<semver>+json`；
3. 已认证 Device 行上持久化的 `protocol_version`（source-token 的 `POST /v1/events` 没有这项）；
4. 缺省 `1.0.0`。

冲突与未知：

- 头与 Accept 都出现但值不同 → `400`，`code=version_conflict`，不写库。
- 解析到的版本不在闭集 → `406`，`code=unsupported_protocol_version`，body 含 `requested` 与 `supported`。
- 成功绑定后的 JSON 响应回显 `Octoooo-Protocol-Version`（含缺省 `1.0.0`）。单次 REST 头只作用于该响应，不回写 Device。
- `POST /v1/events` 的 `Content-Type` 若带 vnd 版本，必须与所选协议一致，否则 `400`。1.0.0 入站只收 `title` / `body` / `correlation_id`；1.1.0 才允许事属性可选键。body 出现 `source` → `400`。

### WS 首包 grammar

服务端连上即发 `hello`，同时广告 `protocol_version`、`capabilities`、`activity_schema`、
`event_schema`（均为 `1.1.0` 形状；`capabilities` 闭集为 `device_profile`、`presentation_tiers`）。
hello 是服务端广告，不是本会话已选项。HTTP upgrade 不读自定义头；客户端版本只能从认证前首包
JSON 进入：

| 字段 | 消息 | 约束 | 缺省 |
|---|---|---|---|
| `protocol_version` | `pair.request` 与 `auth` 可选 | 精确匹配 `{1.0.0, 1.1.0}` | 省略：已有 Device 则用其持久化值，否则 `1.0.0` |
| `capabilities` | 同上可选 | 元素 ∈ `{device_profile, presentation_tiers}` | 省略：已有 Device 则用其持久化数组，否则 `[]` |
| `profile` | 仅 `pair.request` 可选 | 仅当本会话所选 capabilities 含 `device_profile` | 省略则批准时按缺省填 |

`pair.request` allowlist = `type, device_id, label, protocol_version, capabilities, profile`。
`auth` allowlist = `type, device_id, token, protocol_version, capabilities`。
所选为 `1.0.0` 时 `capabilities` 必须省略或 `[]`，非空 → 关闭，`code=capability_version_mismatch`，不写库。
未知 / 不在闭集的 `protocol_version` → 关闭（close `4406`），`code=unsupported_protocol_version`，不写 Device / pairings。
`auth.ok` 在所选为 `1.1.0` 时回显 `protocol_version` / `capabilities` / `activity_schema` / `event_schema`。
`auth.ok` 与随后的 `sync` 都带 UTC ISO8601 `server_time`，设备可用来校待机钟。

### 1.1 对 1.0 消费者下投影

- Activity：剥 `source` / `urgency` / `sensitivity` / `presentation_request` / `actions`；写回
  `schema_version="1.0.0"`；永不发 `status=acknowledged`。
- Event：写回 `schema_version="1.0.0"`；inline Activity 同样下投影；delivery `read` / `dismissed`
  → 若 `acknowledged_at` 非 null 则为 `acknowledged`，否则 `delivered`。
- routing 视图：剥 `channels` / `presentation_by_target` / `action_policy_by_target`；`targets`
  下投影为 Provider id 列表（复制 `channels`）。
- `routing.decided` 信封：`schema_version="1.0.0"`；payload 只保留 `activity_id` / `targets` /
  `reasons`，其中 `targets` 取自 `channels`。

## 配额投影（quota）

网关默认向本机官方客户端读额度，聚合为配额投影（schema `urn:octoooo:schema:quota:1.1.0`），
不再用 CodexBar 的自动网页或浏览器 cookie。默认官方本地读取来源：Codex（只读启动
`codex app-server` 的 `account/rateLimits/read`）、Claude（钥匙串或 `~/.claude/.credentials.json`
里的 `claudeAiOauth` 请求官方 `GET /api/oauth/usage`，无登录态才退回状态栏快照
`OCTO_CLAUDE_USAGE_FILE`）、DeepSeek（官方 API key 读余额）、Kimi（`KIMI_CODE_API_KEY` 或官方 CLI
未过期 access token）、Grok Build（`grok agent stdio` 的 `x.ai/billing`，缺方法时走官方 CLI 登录态
billing 接口）、Cursor（本地会话查询 `cursor.com` 用量接口）、GLM / ZCode（`Z_AI_API_KEY` /
`BIGMODEL_API_KEY` / `ZHIPU_API_KEY` / `ZHIPUAI_API_KEY` / `GLM_API_KEY` 或本机 key 文件）。Devin 及任何仍靠浏览器
cookie 的来源不再主动抓取，旧窗口标为历史采样。仅当 `OCTO_QUOTA_OFFICIAL=0` 时才回退
`OCTO_QUOTA_COMMAND` 采样命令（该命令不会在官方读数开启时执行）；projection 的
`sampler.configured` 不再等于「配置了命令」，官方读取开启时即为 configured。DeepSeek 余额与当日消费以
`money:balance:*` / `money:today:*` 前缀窗口进入 usage facts，metric 复用 `token_count`，
显示层按该前缀格式化 ¥/$。相关协议面：

- scope：`quota:view`（surface role 可持有；只在配对批准时写入，旧 token 需 revoke 后重新配对）。
- WS 下行：`auth.ok` + `sync` 之后，若设备持 `quota:view`，服务端发 `{type:"quota.sync", quota:<projection>}`；
  每次采样（无论成功或失败）向仍已认证且持该 scope 的会话广播其对象授权范围内的投影 `{type:"quota.updated", quota:<projection>}`。
  无该 scope 的会话不收任何 quota 帧；无 client→server 的 quota 消息类型。
- REST：`GET /v1/quota` → `{quota:<projection>}`；设备 Bearer token + `x-octo-device-id` 需持
  `quota:view`（缺失 → 403），或 owner token。官方读取与回退命令都不可用时照常 200，projection 的
  `sampler.configured=false`。
- projection 的 `used_percent` 为来源原值（可超过 100，null 表示未知），采样失败保留历史窗口行；
  `stale` 由采样超时、未来样本及窗口已重置但未重新采样共同判定；重置不把用量归零。projection 不带 `protocol_version`
  协商维度：1.0 会话同样原样接收（quota 键不在 1.0 下投影剥离列表内）。

## 语音输入（audio.*）

Surface 可经 WS 上传短语音，由可选的外部 STT 命令（`OCTO_STT_COMMAND`）识别为文本回发。
本节描述不带 `conversation_id` 的回复草稿/提交模式；设备语音助手（能力协商、`audio.cancel`、失败 `code`、助手查询与确认）以 [voice-assistant.md](voice-assistant.md) 为准，两者共用下列上传限制。
client→gateway 音频消息均要求已认证且持 `reply:create` scope（与 `reply.submit` 相同）：

```json
{"type":"audio.begin","audio_id":"<uuid>","activity_id":"<uuid, 可选>","codec":"pcm-s16le","sample_rate":16000,"channels":1,"duration_ms":12345,"request_id":"<uuid, 可选>","submit":true}
{"type":"audio.chunk","audio_id":"<uuid>","seq":0,"data":"<base64>"}
{"type":"audio.end","audio_id":"<uuid>"}
```

- 参数闭集与范围：`codec` 恒为 `pcm-s16le`；`sample_rate` ∈ [8000, 48000] 整数；
  `channels` ∈ {1, 2}；`duration_ms` ∈ [1, 30000]；`submit` 为可选布尔（默认 `true`），
  各消息字段 allowlist 之外一律 400 error 帧。`activity_id` 若提供必须存在且在当前设备对象授权内；授权在 STT 完成后再次复核。
- `submit:false` 为草稿模式：识别文本只随 `audio.result` 回给设备形成可编辑草稿，不写
  test-inbox、不发 `reply.accepted`；是否发送由用户在设备上确认后走 `reply.submit` 同一边界。
- 资源上限：WS 单帧 maxPayload 32KB（每块 `data` ≤ 32768 base64 字符，帧体含 JSON 开销须自行
  留余量）；解码后累计 ≤ 1 MiB；`seq` 必须从 0 连续递增；每台设备同时只有一个进行中的会话
  （新 `audio.begin` 丢弃旧会话）；会话 120s 过期（访问时惰性清理 + 定时清扫，网关停止时全部中止）。
  违反任一限制 → `{type:"audio.result","audio_id":"...","status":"failed","error":"...","code":"..."}` 并清除会话；
  begin 参数本身非法走既有 `{type:"error"}` 帧。两块间隔超过 15s 视为会话过期；短于 300ms 或静音（峰值 <300 且 RMS <50）
  的音频不调用 STT，分别以 `too_short`、`silent` 失败；实际时长超过 begin 声明 500ms 以上为 `too_long`。
- gateway→client 时序：`audio.end` 校验与组装通过后先发
  `{type:"audio.accepted","audio_id":"...","bytes":N}`，在原设备绑定和授权仍有效时发送终态 `audio.result`；撤销、换绑、scope 收缩或网关停止时丢弃迟到结果，不向失效设备承诺终态：
  - `status:"unconfigured"`：未配置 STT 命令，音频丢弃，不写任何存储；
  - `status:"recognized"`：带 `text` 与 `request_id`；`submit:true`（默认）时随后紧跟一条与
    `reply.submit` 响应完全同形的 `reply.accepted`（`destination:"test-inbox"`），
    `submit:false` 时不写存储、不发 `reply.accepted`（草稿模式）；
  - `status:"failed"`：解码 / 组装 / STT 执行 / 空识别结果 / `recordReply` ClientError
    （如 request_id 已绑定不同文本的 409）均归一到此，`error` 带可读原因，`code` 带机器可判定原因（码表见 voice-assistant.md）。
  - `status:"cancelled"`：设备发送 `audio.cancel`，或同设备新的 begin 中止了仍在识别的助手音频。
- `submit:true` 时识别文本复用 `ActivityService.recordReply` 原路径：同一 `reply.received` 信封
  （schema_version `1.0.0`、`source.kind:"surface"`、`source_trust=untrusted`、`action_risk=L0`、
  `side_effect_allowed=false`、`destination="test-inbox"`），`(device_id, request_id)` 幂等语义
  与 `reply.submit` 一致（同文本重放 `event:null`；不同文本 409 转 `failed`）。
- 音频只驻留内存；WAV 只写入 OS 临时目录（`mkdtemp octo-stt-*`，0600），识别结束无论成败即删，
  永不落库、永不写入仓库。

## 安全边界

- Surface 永远按弱认证输入处理：`source_trust=untrusted`、只允许 L0/L1、禁止副作用，并受事件类型
  allowlist 限制。配对只识别设备，不把当前操作者提升为 owner。
- `side_effect_allowed=true` 只允许强认证 owner 事件。
- reference payload 只接受带 SHA-256 的不透明 `urn:`；核心不会自动解引用。HTTPS/file URI 与通用
  resolver 均不在 v1 范围内。
- `source` 与 `security` 必须由网关根据认证上下文构造，客户端自报字段没有授权效力。
- 运行时还必须把 source id 对应到唯一、显式 allowlisted 的 Provider。`POST /v1/events` 由网关写入
  固定 allowlisted id `webhook`；客户端 body 出现 `source` 键 → 400。

### high 在 weak／通知侧的公开投影（2026-09-08 CORE）

`sensitivity=high` 且呈现档为 `summary` 时，weak Surface 与通知通道的最终出站对象使用固定公开标题／正文「有更新」，action label 使用「查看」。权威存储与 owner 详情／`presentation_cap=full` 的授权端保留原文。`low` 不因此降级标题。历史 1.0.0 schema 不改。

## 实现现状注记（2026-09-05）

案 A 已收窄。下列为当前 1.1 落地行为，不再是「契约与实现的差距」。

1. Activity 权威状态闭集为 `unread | read | dismissed`。1.1 schema、类型与生产路径均无
   `activity.status=acknowledged`，也不生产 `activity.acknowledged` 事件。历史 1.0 journal 仍可只读解析该旧 type。
2. `acknowledged` 只存在于 delivery：receiver-only 通道的显式点击/回调写入
   `deliveries[].status=acknowledged`，不改写 Activity 权威状态，也不因此变成 `read`。
   delivery 已处于 `read` / `dismissed` / `acknowledged` 时，迟到或重复 ack 为真正 no-op。
3. delivery 状态机在 unknown / pending / delivered / acknowledged / failed 之外增加吸收终态
   `read` / `dismissed`：Activity 被标为 `read` 或 `dismissed` 后，其非 `failed` 的 deliveries
   吸收为对应终态；`failed` 保持 `failed`。1.0 消费者收到的是下投影后的 1.0 形状，不得再按四值权威状态解析 1.1 Activity。

## WebSocket 认证错误（兼容式可选字段）

网关在设备认证失败时于既有 `{type:"error", error}` 上增加可选 `code`，三份 schema JSON 未改：

| 场景 | `error.code` | WebSocket close code | close reason / 既有 `error` 文案 |
|---|---|---:|---|
| device 不存在、token 不匹配、轮换后旧 token | `auth_failed` | `4401` | `设备认证失败` |
| device 已撤销、在线 session 被撤销 | `device_revoked` | `4403` | `设备认证已失效` |

其它 WS 业务错误不带 `code`、不因此关闭连接。固件继续读取既有 `error` 字段并忽略额外 `code`。
版本协商失败（未知协议、未知 capability 等）走单独的协商关闭路径，不是上表认证错误。

### Agent input response schemas

`protocol/docs/contracts/agent-input/{catalog,queue,message}.schema.json` 固定当前 `anyvia-agent-input/1` 读回形状，镜像由 `build-architecture-package.ts --sync-mirrors` 生成。Node/browser 同源编译，公共类型位于 `@anyvia/contracts/resources`。Device SDK 的 catalog/queue/receipt/submit 运行时解码；队列和回执额外核对目标 session/request。设备私有 identity/request_hash/device_id 不在响应中。HTTP 成功但解码或绑定失败仍视为结果未知，不自动重发。状态文本保留可扩展 string，不能将未来状态当成 completed。
