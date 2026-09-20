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
| harmony | `verify-harmony-20260919T175006352125Z` | harmony-push-lifecycle-race, hvigor-version, harmony-build-default, harmony-build-ohosTest | 全 0（4/4） | `4b405e05…77203` |
| watches | `verify-watches-20260919T175252745499Z` | watchos-native-ui, wear-build-lint-unit, wear-native-ui, gt3-lite-protocol, gt3-bridge-unit | 全 0（5/5） | `0aedbf1a…bcbfd8` |

入口命令（候选根）：

```sh
bash surfaces/scripts/verify-surfaces.sh --platform apple --mode mock
bash surfaces/scripts/verify-surfaces.sh --platform android --mode mock
bash surfaces/scripts/verify-surfaces.sh --platform harmony --mode mock
bash surfaces/scripts/verify-surfaces.sh --platform watches --mode mock
```

## 边界与未覆盖项

- GT3 项为协议/桥接软件测试；官方穿戴 SDK 与 HAP 真机构建不可得，**不视为 GT3 真机验收**。
- harmony 手机/平板 UI 合同检查未出现在本次 results 列表（脚本该平台共 4 项）；如需逐项核对以 results.json 为准。
- 未执行：真机安装、签名证书、推送通道、七天试用。全部保留为 C2 后未完成项。
