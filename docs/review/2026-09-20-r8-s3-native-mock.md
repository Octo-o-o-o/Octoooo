# r8 S3 原生面 mock 验证记录（2026-09-20）

候选：`Octoooo-r8-20260920-a17c3e` @ `codex/ai-monitor-r8-integration`（base `f02781f`）。
证据级别：软件与自有模拟器检查（results.json `evidence_level: software and owned simulators only`）。不代表真机、签名、商店或真实推送验收。

## 环境准备（候选内本地操作）

- `surfaces/mobile/android/local.properties`：gitignored，按原仓内容复建（`sdk.dir=~/Library/Android/sdk`）。
- `surfaces/mobile/harmonyos/oh_modules`：`ohpm install --all`（DevEco ohpm）。
- `surfaces/artifacts/`：候选内为真实目录（非原仓符号链接）。

## 逐平台结果

| 平台 | 结果目录 | 检查项 | 退出码 | results.json sha256 |
| --- | --- | --- | --- | --- |
| apple | `verify-apple-20260919T173623740253Z` | xcode-version, swift-version, apple-clear-lifecycle, core-unit, apple-native-ui | 全 0（5/5） | `41ea68a7…91d76` |
| android | `verify-android-20260919T174025164107Z` | gradle-version, android-build-lint-unit, phone-pad-ui, android12-largefont-ui | 全 0（4/4） | `5214d23f…777` |
| harmony | `verify-harmony-20260919T175006352125Z` | 前四项成功；harmony-phone-native-ui-contract 失败，pad 未运行 | 平台失败（phone 退出 1） | `4b405e056339894bcf91b7389dafc16b273f07ce4430e102d25a1eca4ec77203` |
| watches | `verify-watches-20260919T175252745499Z` | watchos-native-ui, wear-build-lint-unit, wear-native-ui, gt3-lite-protocol, gt3-bridge-unit | 单项 5/5；平台 PARTIAL，退出 2 | `0aedbf1a1f403667f5d026d5549003178a184911d5f640677fb5be06b1bcbfd8` |

入口命令（候选根）：

```sh
bash surfaces/scripts/verify-surfaces.sh --platform apple --mode mock
bash surfaces/scripts/verify-surfaces.sh --platform android --mode mock
bash surfaces/scripts/verify-surfaces.sh --platform harmony --mode mock
bash surfaces/scripts/verify-surfaces.sh --platform watches --mode mock
```

## 边界与未覆盖项

- GT3 项为协议/桥接软件测试；官方穿戴 SDK 与 HAP 真机构建不可得，**不视为 GT3 真机验收**。
- 复验更正：Harmony 脚本共 6 项，results 的第 5 项退出 1。`harmony-boot-20260919T175021Z/emulator.log` 明确实例不存在，`harmony-instances` 目录为空。不是「仅四项」；手机失败导致平板未运行。原始日志和全部 19 个单项日志哈希已重新核对一致。
- 未执行：真机安装、签名证书、推送通道、七天试用。全部保留为 C2 后未完成项。
