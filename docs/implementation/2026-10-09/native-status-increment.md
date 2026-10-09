# 受管原生状态查询增量

状态：in_progress；仅 W04 增量，未完成真实产品账户与设备验收。

正式链路是 Owner 选择已绑定的受管原生会话，确定性编译一次 thread/read(includeTurns:false)，经过既有 Mandate 范围核对与操作绑定认证，再经唯一 Dispatch 授权、持久队列和 worker 读取状态。回执加密保存；idle 不表示事项完成。无来源回执的 unknown 不释放预算或自动重试。页面提供刷新与已保存回执核对，不再次发 RPC。

编译器与尝试表已登记恢复隔离，Case 删除独立检查 AEAD 名称空间，SQL 引用丢失不能保留正文。已保存回执在最终 Dispatch 事务内重新核对版本及完整内容摘要，防止另一个 SQLite 连接在观察与结算之间篡改或擦除。

生产装配：apps/gateway/src/gateway/composition.ts、personal-human-runtime.ts、personal-native-status-http.ts、personal-routes.ts；正式 UI 是 apps/web/src/owner/personal-native-status.tsx，在 Mandate 页面调用真实 API。API 台账包括查询、编译、提交与核对四个入口。协议与双份 schema 已生成并匹配。

## 集成来源与恢复

隔离包 integration-manifest.json SHA256：5139980cfb0097b2948afe8da86270b74e13e6750bb4e85a5b5a4bfd970e9a5b；patch SHA256：7844a3339f1da90b1278022e9494bfd12fce68cebc39319ce7596f93dcdc463d。主线逐一核对 29 个原始 base/draft hash 后应用。恢复前像保留在 artifacts/native-status-root-stage；schema 按仓库规范使用 LF。

## 正式验证

- 20261009T194327324417Z-native-status-formal-api：失败，发现遗漏 API 台账四条入口；已补齐。
- 20261009T194735512510Z-native-status-formal-api-fixed：API 生成通过；运行中其他源码变化，不能视为冻结候选证据。
- 20261009T194840222635Z-native-status-formal-packages：协议及客户端构建通过，源码稳定，制品因构建改变。
- 20261009T194919286439Z-native-status-formal-web：正式 Web 构建通过，源码稳定，制品因构建改变。
- 20261009T194919281410Z-native-status-formal-services：命令错误，重复 maxWorkers 参数，测试未启动；保留失败。
- 20261009T194953662907Z-native-status-formal-services-command-fixed：13 项服务测试通过，源码与制品指纹稳定。含 Node/Fastify HTTP、真实子进程 JSON-RPC、共享预算、故障回滚、重启隔离、删除及跨连接回执竞态。

20261009T194953663054Z-native-status-formal-three-engines：三引擎 4 pass / 2 skip，源码与制品指纹稳定；跳过项是 Firefox/WebKit 缺 CDP 软件认证器，不能视为物理认证验收。主线查看了 390px Chromium 完整回执截图，无横向溢出；现有长表单仍属于工程 Owner 页面，W06 非开发者品牌体验尚未完成。测试子进程是明确标识的合成协议端，不能作为真实 Codex 账户证明；软件 WebAuthn 只验证协议行为。choose_within_mandate、周期触发与真实外部账户验收仍未关闭。

## 主线追加 worker 竞态修复

20261009T195203591710Z-native-status-worker-receipt-race-red：新增 T03.713 fresh/saved 两例真实跨连接破坏回执，原 worker 两处直接 reconcile 均未拒绝，2 项红；源码与制品稳定。将两处统一调用 reconcileSaved，并保持原 expected 边界后，20261009T195242651868Z-native-status-worker-receipt-race-fixed 全部 15 项通过，双指纹稳定。手动与自动核对现在都在唯一 Dispatch 事务内重新验证回执。

可持续复查包：evidence/native-status/review-and-formal-browser.zip，69 个成员，SHA256 dec66e3ed1df12c36fdab4790fc761958126dfb7313c5fb61e300b04602fc4b1。内含最初隔离包、最终主线 29 个文件及正式浏览器截图，已验证成员 SHA 与 ZIP CRC。首次归档时复验仍在运行：Chromium/Firefox 截图已更新，WebKit 仍为上一轮；不将混合截图包认作统一候选。

20261009T195336321901Z-native-status-worker-fixed-three-engines：worker 修复后正式三引擎4 pass / 2 skip，双指纹稳定。最终同一轮8张截图另存 worker-fixed-browser.zip，SHA256 6663730ea7bb1c6702154820a3a15d39e92bfcca66d59f9a5731fef0cd966235，已验证 ZIP CRC。
