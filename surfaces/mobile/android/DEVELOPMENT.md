# Android 本地开发环境

SDK 是用户级工具和只读镜像集合，AVD 是有状态设备，二者分别管理。不要把 SDK、AVD、debug keystore、快照或 `local.properties` 提交到 Git。

macOS 默认布局：

| 用途 | 位置 |
|---|---|
| 共用 SDK、platform-tools、Emulator、system-images | `~/Library/Android/sdk` |
| Octoooo AVD 注册表和持久数据 | `~/Library/Android/avd/Octoooo` |
| 标准工具配置、调试签名 | `~/.android`（沿用已有配置） |
| 构建与 UI 证据 | `surfaces/artifacts/android`，可覆盖 |

不要为了本项目升级、降级或替换其他项目正在用的共享 Emulator。确有兼容性差异时，保留完整的独立版本安装，通过 `ANYVIA_TEST_EMULATOR_SDK` 选择二进制；镜像仍由选定的 `ANDROID_HOME` 提供。不要拆分、混合两个版本的 emulator 目录文件。

## 版本与设备

[devices.json](devices.json) 声明手机、API 36 平板、API 31 平板和 Wear 的镜像、硬件 profile、内存及当前观察到的工具版本。display 使用 API 36 平板。AVD 名称保留历史标识以延续数据，但脚本不再包含历史 SDK/AVD 路径。

构建沿用 Gradle wrapper 9.5.0（校验和在 wrapper 文件）、AGP 9.3.2、Kotlin Compose 2.3.20、compileSdk 37 与 Java 17 或兼容的 Studio JBR。准备 `platforms;android-37.0`、`build-tools;36.0.0` 和 platform-tools；不需要为此安装或升级 NDK。矩阵记录的是测试基线，不代表所有更新版本都已通过。

本机 2026-10-08：Emulator 36.5.11、adb/platform-tools 37.0.0、command-line tools 20.0。API 31 Google APIs arm64 rev 11、API 36 Google Play arm64 rev 7、API 36 Wear signed arm64 rev 1。前两种镜像声明的 Emulator 最低版本分别是 31.2.7、35.4.9；Wear 包未声明最低版本，以运行验证为准。

## 准备

Android 官方支持分别指定 SDK 与 AVD 目录；SDK 包通过 SDK Manager 管理。当前官网推荐新 Android CLI，并保留 sdkmanager/avdmanager 文档。这里沿用已有工具，不进行全局安装。脚本化环境应固定 command-line tools 版本，不能把目录名 `latest` 当成版本保证。

```sh
export ANDROID_HOME="$HOME/Library/Android/sdk"
export ANDROID_AVD_HOME="$HOME/Library/Android/avd/Octoooo"
SDKMANAGER="$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager"
AVDMANAGER="$ANDROID_HOME/cmdline-tools/latest/bin/avdmanager"
# 先检查本地安装；缺包才安装，避免 --update 扩大影响。
"$SDKMANAGER" --sdk_root="$ANDROID_HOME" --list_installed
"$AVDMANAGER" list avd
# 按缺失项选用，已有镜像应先复用完整包并核对哈希与包识别。
"$SDKMANAGER" --sdk_root="$ANDROID_HOME" \
  'platforms;android-37.0' 'build-tools;36.0.0' \
  'system-images;android-31;google_apis;arm64-v8a' \
  'system-images;android-36;google_apis_playstore;arm64-v8a' \
  'system-images;android-36;android-wear-signed;arm64-v8a'
```

上述 package ID 固定 API/variant/ABI，不能通过 sdkmanager 固定镜像 revision；需要精确复现时使用已核对的完整包备份，并检查 `source.properties` / `package.xml` 与矩阵。不要把下载到的更新 revision 当作既有基线已通过。

新机器或新增设备可使用 Device Manager，或按矩阵创建。已有同名 AVD **不得覆盖**、wipe 或重建：

```sh
mkdir -p "$ANDROID_AVD_HOME"
# 示例；其余设备按 devices.json 的 avd/profile/image 创建，省略 --force。
printf 'no\n' | "$AVDMANAGER" create avd \
  --name OctooooR6Phone01a095b3 --device pixel_9 \
  --package 'system-images;android-36;google_apis_playstore;arm64-v8a' \
  --path "$ANDROID_AVD_HOME/OctooooR6Phone01a095b3"
```

通过 Device Manager 把内存设为矩阵值（手机/平板 2048 MiB，Wear 512 MiB），SD 卡 512 MiB；现有设备保留原始完整配置。arm64 镜像适用于本次 Apple Silicon 主机，其他主机应单独声明、验证 ABI，不直接宣称已覆盖。

Android Studio 打开本工程时可在项目的未跟踪 `local.properties` 中记录所选 `sdk.dir`。CLI 可以只使用 `ANDROID_HOME`；构建入口会拒绝 `local.properties` 与所选 SDK 不一致，避免覆盖参数被 Gradle 静默忽略。不要修改其他项目的 IDE 配置或全局 shell。

## 入口与覆盖参数

```sh
python3 surfaces/scripts/android-ui-run.py --check
python3 surfaces/scripts/android-build-run.py
python3 surfaces/scripts/android-ui-run.py --phone
python3 surfaces/scripts/android-ui-run.py --tablet
python3 surfaces/scripts/android-ui-run.py --android12
python3 surfaces/scripts/android-ui-run.py --wear
python3 surfaces/scripts/android-ui-run.py --display
```

无设备参数时依次运行手机、API 36 平板。只读测试实例使用 `-read-only -no-snapshot`，测试中的应用清理、授权和安装不写回 AVD 持久数据；日常手工调试可正常启动持久设备。共享数据也不意味着可以同时迁移正在使用的 AVD。

| 参数 | 作用 |
|---|---|
| `ANYVIA_TEST_ANDROID_SDK` | SDK 优先覆盖，之后依次读取 `ANDROID_HOME`、`ANDROID_SDK_ROOT`、平台默认值 |
| `ANYVIA_TEST_EMULATOR_SDK` | 独立 Emulator 安装根；默认使用 SDK |
| `ANYVIA_TEST_AVD_HOME` | AVD 根；其次读取 `ANDROID_AVD_HOME` |
| `ANYVIA_TEST_ANDROID_USER_HOME` | 工具用户目录；其次读取 `ANDROID_USER_HOME`、默认 `~/.android`。改变它可能改变调试签名 |
| `ANYVIA_TEST_OUTPUT` | 每次运行的全新证据目录 |
| `ANYVIA_TEST_ADB_PORT` | 独立 adb server 端口；省略时选空闲端口，退出仅停止自己的服务 |
| `ANYVIA_TEST_EMULATOR_PORT` | 偶数 console 端口，默认 5576；第二个设备加 2，占用则拒绝启动 |
| `OCTOOOO_CORE_CANDIDATE` | 合成 gateway 的源码与已准备依赖；默认本 checkout |

合成网关使用既有 19341/19342 端口；占用会导致测试失败，不能杀掉已有服务腾端口。共享 SDK 内的工具更新、AVD 迁移都应先核对运行进程。

## USB 真机验证

手机、平板和折叠屏安装 `companion`，包名 `org.octoooo.r6.android`。先用 `adb devices -l` 明确目标、检查目标是否已有该应用；已有日用配对或草稿时不能套用模拟器脚本中的 `pm clear`，也不能直接运行会清理 `CredentialVault` 的用例。应先隔离测试身份和应用数据。真机安装应从本轮源码重新构建，分别记录源码提交/未提交文件、APK SHA256、调试或正式签名、安装及启动结果；静态 `versionName` 不能证明源码新旧。

`SurfaceUiTest` 和 `SurfaceLifecycleTest` 接受 `nativeGatewayUrl`、`nativeControlUrl` instrumentation 参数；默认仍为模拟器的 `10.0.2.2`。USB 测试使用两个明确归属本轮的 reverse 端口，不需要开放局域网监听或放宽产品鉴权：

```sh
# 使用项目要求的 Node；独立终端启动，确认两端口未被其他进程占用。
node --import tsx scripts/native-mock-gateway.ts --fault-proxy
# 下列 <serial> 必须替换为已经核实的目标；不得使用另一台设备的身份。
adb -s <serial> reverse tcp:19341 tcp:19341
adb -s <serial> reverse tcp:19342 tcp:19342
adb -s <serial> shell am start -W -n org.octoooo.r6.android/org.octoooo.r6.MainActivity
adb -s <serial> shell am instrument -w -r \
  -e nativeGatewayUrl http://127.0.0.1:19341 \
  -e nativeControlUrl http://127.0.0.1:19342 \
  -e class 'org.octoooo.r6.SurfaceLifecycleTest#networkLossClearsContentAndReconnectsWithoutNewPairing' \
  org.octoooo.r6.android.test/androidx.test.runner.AndroidJUnitRunner
```

合成网关使用临时数据库和合成事项，没有真实模型、账号或 Agent 验收含义。`SurfaceLifecycleTest` 验证真实传输中断时清空内容、恢复后复用配对，以及前后台/Activity 重建。`MicrophoneHardwareTest` 的两个方法须分别在拒绝、授予 `RECORD_AUDIO` 权限时执行；只在内存采集并销毁 PCM，不保存或上传音频，测试后恢复原权限。实际 STT、TTS 内容和 FCM 到达各自需要配置与独立证据。

2026-10-30 的 vivo Android 17 真机中，连续多用例运行曾停在下一次 ActivityScenario 启动处。逐用例独立运行、每次先用 shell 将目标 Activity 启到前台后，通过相同业务断言；原中断记录保留，未将主动停止测试产生的 `Process crashed` 当作产品崩溃。此观察不代表已确定系统根因或所有 Android 17 设备都需要该方式。

折叠屏须记录实际 `cmd device_state print-state`、`dumpsys device_state` 中的 base state、屏幕尺寸及切换前后界面/服务端已读计数。`wm size` 或 device-state override 只能证明模拟尺寸/状态，不能记作物理折叠通过。测试结束只移除自己新建的 reverse，停止自己的合成网关，恢复旋转、USB 常亮和权限；保留应用安装及失败/未运行证据。

## 本次验证与恢复

2026-10-08 整理在隔离候选中验证后同步到主仓工作文件，尚未 commit/push。最终 10 项 Android 构建/单测/lint/测试 APK 任务通过；手机、API 36 平板、API 31 平板各 9/9，Wear 与 display 各 1/1 instrumentation 通过。验证期间旧 r6 SDK/AVD 路径被隔离，四种设备均完成独立 adb 连接、APK 安装、Activity 启动及进程检查。

此前平板失败来自自动化对独立设置窗口的键盘/点击区域处理：键盘和 inset 变化后按钮可能被裁剪到空区域；默认 Compose 点击还出现误点。网关地址输入框现在提供明确的 IME 完成动作，在设置窗口内部清除焦点、收起键盘，避免延迟键盘请求重新打开。测试使用完成动作并断言编辑焦点已清除，等待按钮可见且位置稳定，再通过系统注入真实触摸；保留原有配对、分页、已读、撤权等断言，没有改变配对鉴权逻辑或跳过测试。最终全矩阵通过后还重复通过一次 API 36 平板全套测试。依据见 [Compose 同步说明](https://developer.android.com/develop/ui/compose/testing/synchronization)。

重复的 API 31 / Wear 镜像包从旧 SDK 卸载，完整字节保留于共享 SDK，39 文件 SHA256 一致。旧 r6 路径兼容链接不再用于运行。`~/Library/Android/legacy/Octoooo-r6-20261008/sdk` 仅保存完整的不同版本工具包（Emulator 37.1.11、platform-tools 37.0.1、CLI tools 23.0、许可证），没有拆拼工具文件；没有发现必须隔离这些版本才能运行的兼容性理由，它们是恢复用的唯一版本副本，不是默认运行环境。

原 AVD 的 25 个数据镜像、所有配置及潜在状态保留在同目录的 `avd` 下；不把 AVD 数据当缓存删除。备份注册路径改为用户目录，系统镜像使用共享 SDK。可通过 `ANYVIA_TEST_EMULATOR_SDK`、`ANYVIA_TEST_AVD_HOME` 显式选择恢复工具和备份设备。默认不会写回备份数据。

恢复完整旧 SDK 时，将保留的工具目录复制到新目录，再从共享 SDK 复制两个完整镜像包并核对原 SHA256；不用下载或覆盖现有目录。该流程已演练，SDK Manager 20 能识别重建包，37.1.11 能运行。旧 CLI tools 23 的 sdkmanager 是 Android CLI 引导器，会展开/下载用户工具；恢复与包管理沿用共享 SDK 中的既有 CLI tools 20，避免隐式安装。

本次没有覆盖所有未来工具版本、真机或快照恢复。不要把目录 `du` 的缩减直接当作 APFS 物理释放；完整包与数据克隆共享底层块。

官方依据：[环境变量](https://developer.android.com/tools/variables)、[SDK Manager](https://developer.android.com/tools/sdkmanager)、[AVD 管理](https://developer.android.com/tools/avdmanager)、[模拟器命令行](https://developer.android.com/studio/run/emulator-commandline)、[完整 Emulator 版本归档](https://developer.android.com/studio/emulator_archive)。
