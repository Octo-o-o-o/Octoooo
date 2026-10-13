# surfaces/ · 原生 Surface 工程（原 AI_Monitor r6 候选）

2026-09-15 从 `~/WorkSpace/AI_Monitor-r6-20260912-01a095b3` 并入主仓。原候选不是 Git 仓库，并入时用完整源码 SHA256 清单核对（185 个文件逐一一致）。原始 r6 说明保留在 [README-r6.md](README-r6.md)，其中的边界（模拟器级证据、GT3 Lite SDK 缺口、真机签名待 C2）继续有效。

## 目录

| 路径 | 内容 |
|---|---|
| `mobile/apple/` | iPhone / iPad / Apple Watch，`OctooooSurfaces.xcodeproj`，Swift 核心 `swift test` |
| `linux/display/` | GM800 Ubuntu 智慧屏核心（无 Qt 依赖的身份/恢复/同步/语音轮次/触摸映射）；`cmake --build` + `anyvia-display-tests`。2026-09-21 真机已写 fb，不是 Qt 验收 |
| `mobile/android/` | 手机/平板 companion（`org.octoooo.r6.android`）、智慧屏 display（`org.octoooo.r6.display`）、Wear OS；`:core` / `:app` / `:wear` |
| `mobile/harmonyos/` | HarmonyOS 手机 / 平板，`entry@default` / `entry@ohosTest` |
| `desktop/` | 桌面 App：`macos/` 菜单栏宿主、`windows/` Windows 运行时（构建脚本在仓根 `scripts/build-windows.ps1`，2026-10-01 已合入 main） |
| `mobile/shared/contracts` | **符号链接** → [docs/contracts/1.2.0](../docs/contracts/1.2.0)。合同只在主仓一处维护，不再手工同步 |
| `mobile/shared/fixtures` | 各平台 golden fixtures（Swift / Gradle 测试按相对路径读取） |
| `HuaWei_GT3/` | GT3 Lite 页面、伴机桥接协议与 Python 合成宿主；含 `bridge.test.mjs` 与 unittest |
| `scripts/` | `verify-surfaces.sh --platform apple|android|harmony|watches --mode mock` 与各平台构建/模拟器脚本 |
| `artifacts/` | 本地制品目录（约 16 GB：android-sdk、AVD、DerivedData、历次 verify 结果、`apple-simulators.json`）。2026-09-25 由原候选目录移入，gitignored，不入库 |

## 运行

- 脚本以 `surfaces/` 为根，路径与原候选完全一致；主仓 core 默认取 `surfaces/` 的上级目录，可用 `OCTOOOO_CORE_CANDIDATE` 覆盖。
- Linux 智慧屏核心：`bash surfaces/scripts/verify-surfaces.sh --platform linux --mode mock`，或 `surfaces/linux/display/compile-tests.sh`。这只证明本机 C++ 单测，不是 GM800 Ubuntu 真机。
- Android 需要本地 `mobile/android/local.properties`（`sdk.dir=...`，gitignored）。
- HarmonyOS 首次构建前在 `mobile/harmonyos` 执行 `/Applications/DevEco-Studio.app/Contents/tools/ohpm/bin/ohpm install --all`（`oh_modules/` gitignored；缺它时 `entry@ohosTest` 编译报找不到 `@ohos/hypium`）。`verify-surfaces.sh --platform harmony --mode mock` 现在在任何 Harmony 构建前运行 `harmony-unsigned-preflight.py`；发现 signingConfig/signingConfigs 声明即阻止，包括空声明或注释，需另行准备并审阅 unsigned 候选，不修改原签名配置。此检查不保证任意自定义构建插件不会签名。构建前必须检查 `build-profile.json5` 是否含现有签名配置，不能假设 `assembleHap` 只生成 unsigned：本次候选沿用了已有配置并执行了 SignHap。不得输出签名材料或擅改身份；本轮只记录 unsigned HAP 的构建/哈希，签名任务误执行单列在连续实施记录，未安装或部署。2026-10-01 现状：因 `build-profile.json5` 含 `signingConfigs`，harmony 平台 mock 门禁当前被 `harmony-unsigned-preflight.py` 阻止，需另行准备 unsigned 候选。
- Apple 真机签名构建：`xcodebuild ... -sdk iphoneos -destination 'generic/platform=iOS' CODE_SIGNING_ALLOWED=YES CODE_SIGN_STYLE=Automatic DEVELOPMENT_TEAM=<Team ID>`；工程默认 `CODE_SIGNING_ALLOWED: NO`，Team 与 profile 不入库。
- 构建产物（`build/`、`.build/`、`.gradle/`、`.hvigor/`、`oh_modules/`、`xcuserdata/`）全部 gitignored；主仓 vitest / eslint / tsc 不扫描本目录，各平台门禁只通过 `scripts/verify-surfaces.sh` 运行。
- `artifacts/r6/android-avd/*.ini` 的 `path=` 写的是绝对路径，移动仓库后要同步修改；重跑门禁会在 `artifacts/r6/` 下新建 `verify-*` 目录。

## 证据级别

软件门禁、owner 自有模拟器、真机三级分开记录，见 [docs/profiles/r6-surfaces.md](../docs/profiles/r6-surfaces.md)。iPhone 真机安装的是 r7 时构建的签名 Debug 制品；该构建目录已在 2026-09-25 磁盘清理中删除，已安装版本不受影响，需要重装时重新签名构建。
