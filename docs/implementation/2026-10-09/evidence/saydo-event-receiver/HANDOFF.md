# SayDo 事件接收器交接检查点

2026-10-10 用户要求收尾并转 Mac 继续。本包只冻结 ignored candidate，未合入 Anyvia 正式源码，不能直接宣称整包通过。

## 已接线且曾用真实输入验证

- Anyvia 与独立 SayDo 子进程真实 Windows 私有管道、PID/birth、签名 AEAD；仅本轮随机 test WinCredential 与隔离 DPAPI 材料，已按完整 descriptor 删除并核对不存在。
- 事件原映射、私有握手句柄、AEAD 观察记录和同事务原回执；不改 Case 状态、本人事实、硬规则或行动权。
- T08.840 原事件保存/ACK/Case 删除；T08.841 ACK 审计失败后保留原 receipt、重新监听后只对账；T08.842 本地接收审计失败零 receipt、源 unknown 不重发；T08.843 真实连接暂停后的最终 ACK writer 拒绝；T08.844 SQLite 副本调用 production quarantine 后只读历史/拒绝旧同步；T08.845 Node 与 Fastify Owner HTTP 各一项。
- T843 原夹具在 SQLite trigger 回调内执行 domain pause，触发驱动 busy-query 而回滚；原红保留。修正为在实际 ACK 方法入口插入 pause 然后仍调用原方法，网络/身份/原断言未替换，不把该 timing spy 称为无插桩测试。
- 完整 production backup→restore 尚未跑；T844 仅实际 SQLite 副本+生产隔离函数。

## 当前冻结输入与证据不能混同

上述绿测绑定各运行 JSON 中 before/after 源码 SHA。随后增量添加了共享历史读取校验（重算原 receipt 摘要）、事项 Owner 面板、统一记录投影和严格 schema。新增部分状态为 implemented_unverified，尚未重新跑真实业务/浏览器/完整门禁，不能把旧绿外推到整个冻结包。

070054431615Z projection-types 为当时 service/protocol overlay 0 diagnostics、sourceChanged=false。最终 typecheck 工具随后增加 Web 模式，070118596380Z Web 检查报 5 个类型解析错误：react/react-dom/vite/client types 未按 apps/web node_modules 定位，连带 SVG 与 ImportMeta.env 错误。原工具失败留存，尚未修，也未得到最终全部 Web 类型结果。没有启动新的构建。

## 待继续完成

1. 修复隔离 Web typecheck 的 typeRoots/配置目录解析，再验最终 receiver/projection 的实际服务、严格 AJV、生命周期及类型/lint。
2. Owner 面板目前在事项详情中，初次高级映射描述导入；原 scope/CAS 不替换。需真实三引擎浏览器、键盘/手机布局、锁定/隐藏/解绑/取消竞态测试。未产生浏览器截图。
3. 统一记录页新增 saydo 只读 domain，含受管来源 proof、原审计时间、恢复隔离标记和删除遮断；需真实分页/损坏/跨空间/删除/恢复反例及原记录页回归。
4. 全 production backup→restore、rotation 包含新 AEAD 对象与 registry 的真实回归；当前只有注册+quarantine实现和有限副本测试。
5. API inventory/生成器、正式新测试归属/registry、候选 lint、独立安全 review、最新 formal raw-base 三方合并尚未完成。不要直接覆盖正式树。
6. 源端当前每会话一次连接；关闭后须显式新监听并 Owner 同身份 CAS 更新 peer 描述。单次 sync 固定 peerRevision/digest，长期 mapping 不永久绑 endpoint。可恢复常驻 listener/lease 重连、无需反复工程描述的完整产品体验仍未实现。
7. candidate/respond 与 B1 写入仍是先前设计草案，未借本包实现。不得声称四效果、持续同步或全部 W10 完成。

## 源与依赖

- Anyvia 基线及每文件 original raw SHA：BASE.json。candidate 是生产路径镜像，original 保存原正式字节。根侧同时改配对 UI，必须三方保留；本包 main.tsx 只增 saydo domain 返回事项的分支。
- SayDo C 代码 7f7082a253ccbec641330429d40e5c1574acc465；证据 8c0e067b3458369ce33a234c3879e309e5fee1fa，树已清洁。
- source-peer.mts 固定引用 Windows 独立 SayDo worktree 的源码，run-check.py 固定本机 Node22 路径。Mac 必须独立 clone/安装依赖，按精确 commit 配置路径，不能复制 node_modules、liveDB、原生输出或任何 credential。Windows 管道/DPAPI/WinCredential 测试不能冒充 Mac 验收。
- source fixture 只创建新的随机 test 命名空间凭据，绝不读取/枚举已有凭据。不得为 Mac 测试用 mock 替换身份证明。

## 可执行的本机检查（只在明确 Windows fixture 条件满足时）

`python artifacts/w10-anyvia-event-receiver-development/run-check.py receiver-services node_modules/vitest/vitest.mjs run --config artifacts/w10-anyvia-event-receiver-development/vitest.config.mts`

`python artifacts/w10-anyvia-event-receiver-development/run-check.py receiver-types artifacts/w10-anyvia-event-receiver-development/typecheck.mjs`

`python artifacts/w10-anyvia-event-receiver-development/run-check.py receiver-web-types artifacts/w10-anyvia-event-receiver-development/typecheck.mjs --web`

包装器只生成本目录证据，不修改共享 dist。当前所有子进程/检查均已结束。冻结包不含临时 DB、凭据、密钥、node_modules、web runtime 或 native build。仅源码/工具/原始证据明示 allowlist 可纳入 Git。
