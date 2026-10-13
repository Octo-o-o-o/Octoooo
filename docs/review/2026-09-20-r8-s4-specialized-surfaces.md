# r8 S4 专用屏受控验证记录（2026-09-20）

所有操作在隔离副本/候选内进行；原仓与在途 dirty 工作未覆盖。仅编译与 host 测试，无 flash、无真机、无商店。

## 结果汇总

| 设备族 | 载体 | 本轮验证 | 结果 |
| --- | --- | --- | --- |
| Tab5 | 候选 `firmware/tab5`（ESP32-P4） | `idf.py -C firmware/tab5 -B build/tab5 build`（ESP-IDF v5.5.5） | **0**，产物 `build/tab5/octoooo_tab5.bin` |
| 圆屏 | `round-agent-monitor-r6-20260912-01a095b3`（ESP32-S3） | `idf.py -C mini/firmware -B build build` | **0**，产物 `build/octoooo_mini_usb.bin` |
| 圆屏 host | 同上 `mini/host/tests` | `python3 -m unittest discover -s mini/host/tests` | 405/408；3 error 见下 |
| Q10 | `q10-lab-r6-20260912-01a095b3` | `python3 -m unittest ai-terminal/test_q10_monitor.py` | **0**，44/44 |
| BOOX | 候选 `surfaces/mobile/android`（与手机/平板/Wear 共享） | 随 S3 android mock 验证 | 4/4 全 0 |
| GT3 | 候选 `surfaces/HuaWei_GT3` + watches 验证 | gt3-lite-protocol / gt3-bridge-unit | 全 0（协议/桥接软件层） |
| Oasis 1 / Scribe | `Aindle-r6-20260912-01a095b3` hub 弱端 | `npm run check` | **0**（build+test+demo+site+kindle wait 全过） |

## Aindle 三类单位适配（本轮新增改动，仅 r6 副本）

合同 1.2.0 把 usage 扩为 `used_percent|used_tokens|spent_amount|balance_amount` 后，Aindle 链路适配：

- `packages/core/src/octoooo-input.ts`：除 quota 窗口的 `used_percent` 外，新增 `subscription.usage.{h24,d7}` → `24h`/`7d` 窗口的 `used_tokens`（整数校验，非整数跳过并记录 `non_integer_tokens`）与 `spent_amount`（`currency: 'USD'`）。`balance_amount` 无来源，不编造。
- `packages/hub/src/octoooo-output.ts`：新增 `weakUsageMetric`/`weakCurrency`/`weakUsageValue`；e-ink 渲染按单位分列——percent 带 `%`、tokens 裸整数、金额 `CCY 0.00`、未知 metric 裸数值不再误标 `%`、非法币种显示未知。标题追加 `Token/支出/余额` 标签。
- `packages/hub/src/octoooo-server.ts`：`/projection.json` 弱端行新增 `metric`/`currency` 字段（白名单+大写币种校验）。
- 测试：`octoooo-input.test.ts` +2（三类分列/USD、非整数 token 跳过）；`octoooo-output.test.ts` +1（单位渲染负例 + projection 字段）。`npm run check` 退出码 0。

## 已知失败（如实记录，非本轮引入）

- 圆屏 host 测试 3 个 error：`test_voice_agent.test_health_exposes_model_without_secrets`、`test_voice_http.test_agent_health_matches_collect_health_fields`、`test_agent_health_omits_token_and_psk`，均 `RemoteDisconnected`。该副本语音链路文件（bridge/adapter/live_cards 等）处于在途 dirty 状态，按 R1 未触碰；判定为在途工作/环境失败。`test_octoooo_projection.py` 等合同相关测试通过。
- GT3 官方穿戴 SDK / HAP 构建不可得：仅协议与桥接单测，不视为真机验收。
- Oasis/Scribe 锁屏/前台属 Kindle 真机行为，软件层仅验证渲染输出与 PNG 租约测试。

## 未执行（保留至 C2/真机阶段）

flash、真机安装、PTT/USB 实测、Oasis 锁屏三轮恢复、Scribe 休眠返回、Q10 实机按键、七天试用。
