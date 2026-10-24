# 设备授权前台提醒与忽略

本轮接续 Windows/macOS 托盘状态实现。已有工作区改动保留；修改前副本位于 `.git/pairing-attention-before-20261022/`。未提交、推送、安装或替换日常使用的 App。

## 行为与平台对应

| 平台/入口 | 本轮行为 |
| --- | --- |
| Windows 桌面 | 网关就绪后约每 2 秒核验并查询设备请求。新请求恢复现有窗口、打开设备授权页并尝试置前；系统未允许切换焦点时调用任务栏闪烁。托盘提供设备待授权数量及入口。 |
| macOS 桌面 | 相同请求与去重规则。恢复最小化窗口，打开设备授权页，调用 AppKit 激活请求；必要时请求应用注意提示。系统模态窗口或设置表单打开时暂缓自动提醒。 |
| 浏览器 Owner（含移动浏览器、Linux 浏览器） | 每 5 秒更新授权列表和忽略状态；其他页面显示“有设备等待授权”的页内入口。共享忽略与清除忽略功能，不尝试从后台强制打开浏览器。 |
| Android/iOS 原生设备端 | 现有逻辑是发送配对请求并等待 Owner 批准：Android `SurfaceClient.kt`，Apple `SurfaceStore.swift`。由连接的 Windows/macOS Owner 桌面响应本轮提醒；未增加设备端的 Owner 凭据或批准权限。 |
| Linux 原生桌面 | 仓库目前只有 Windows/macOS 原生桌面宿主。本轮不声明 Linux 原生托盘或抢焦点验收通过。 |

优先级沿用：异常警告高于待处理标记；网关未运行的底图为灰色。未忽略的设备授权加入待处理标记；设备摘要连续读取失败 3 次或被截断则标警告。资料库锁定、未初始化不影响设备授权提醒。

窗口出现仅代表已经提醒。托盘未读仍保留到请求获批、失效、断开或被忽略。按请求键去重，重复轮询、短暂断线不会反复抢焦点；App 重启后仍有效的未忽略请求可以再次提醒。

授权页保持可访问，即使旧导航配置曾隐藏它。原生入口会定位并聚焦授权区域；未初始化资料库时不跳转到首次设置覆盖该入口。现有完整面板复用，保留原有窗口生命周期及保存逻辑。

## 忽略语义

- 每个待授权卡片增加“忽略此设备”。按稳定 `device_id` 保存到网关 SQLite，重启、重新获取配对码后仍有效。
- 忽略只抑制提醒与未读，不授权、不拒绝、不撤销凭据。卡片仍可手动授权。
- “配对与设备 → 高级 → 清除忽略”清除当前网关的全部设备忽略设置；显示忽略数量。清除会更新提醒版本，使仍有效的请求再次提醒。
- ID 来自配对协议，不是硬件身份证明；设备清除身份、更换 ID 后按新设备处理。
- 飞书受众绑定继续走原专用授权路径，不被普通设备自动弹窗接管。

## 数据与边界

新增 `device_pairing_attention(device_id, ignored, revision)`。只有 Owner 可以调用：

- `GET /v1/pairing-attention`
- `POST /v1/pairings/:code/ignore`
- `POST /v1/pairing-attention/clear-ignored`

请求只接收空对象，不接受查询参数。忽略操作要求请求仍未过期且有活跃的配对连接。摘要最多返回 64 个请求，未忽略请求优先；总待处理数量仍准确，截断明确标记 `complete=false`。原生响应读取限制为 32 KiB。摘要不包含 Owner Token、授权凭据或私有请求正文。

原生在发送 Owner 凭据前继续核验本机网关身份；保留 TLS 固定/禁止重定向机制，并检查进程代次、来源及 Owner 身份。停机、身份切换、窗口退出后的旧异步响应不能生效；轮询单次执行且过期请求不能弹出。

## 验证

- Node/Fastify 真实 HTTP + WebSocket 及相关回归：6 个测试文件、21 项通过。覆盖 Owner 权限、无隐式授权、新配对码仍忽略、断开/过期排除、清除后版本变化、手动批准、SQLite 重开持久化、摘要大小和契约校验。
- Chromium 使用真实网关验证授权深链、隐藏导航配置、未初始化资料库、新请求轮询、忽略、高级清除、手动批准及页面焦点；1 项通过，390 px 无横向溢出。证据：`test-results/pairing-attention/chromium/authorization.png`。
- Windows 原生构建通过，0 警告/0 错误；12 项托盘视觉状态及异步状态测试通过，新增授权提醒去重、忽略/清除、过期、身份切换、停止时旧响应、单次轮询与退出抑制验证。
- Mac mini（arm64、macOS 27.0.1）在独立 `/tmp/anyvia-pairing-check.D7lGib` 构建同一份源码，macOS 13 deployment target；相同原生状态测试通过。使用 Xcode 工具链；保留已有 Swift weak-capture 编译警告。远端项目 checkout 未修改。
- 根项目与 Web TypeScript 检查、相关 ESLint、API 索引/契约镜像检查通过，Owner Web 构建通过。

证据集中在 `artifacts/pairing-attention-20261022/`，包含 Windows/macOS 结果、构建日志、浏览器/网关测试日志与 Mac 源码哈希。未做安装版双机真实设备长时间联调；系统焦点策略、全屏/多桌面/锁屏下的实际激活效果仍需交互验收，不能把状态机测试当作这些系统场景已验收。

平台 API 依据：[Microsoft SetForegroundWindow](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-setforegroundwindow)、[Apple App activation changes](https://developer.apple.com/videos/play/wwdc2023/10054/)。前台激活是系统控制的请求，兜底提示不绕过系统焦点限制。
