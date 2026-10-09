# Windows 本机 C sanitizer 工具链

范围：补足 `firmware-text` 与 `firmware-assistant-client` 主机回归的 `cc ENOENT`。不修改生产、测试、sanitizer flags、根依赖、系统 PATH 或日用数据，不使用管理员权限。此检查不代表真实固件设备验收。

2026-10-09 本机只读检查：PATH 无 cc/gcc/clang；VS 2022 BuildTools 现有 LLVM 目录仅 clang-format/clang-tidy（含多架构），没有 clang 编译器。Windows SDK Lib 10.0.26100.0 已存在。

## 便携来源与完整性

- 官方发行页：https://github.com/llvm/llvm-project/releases/tag/llvmorg-23.1.2
- 官方资产元数据：https://api.github.com/repos/llvm/llvm-project/releases/tags/llvmorg-23.1.2
- 资产 `clang+llvm-23.1.2-x86_64-pc-windows-msvc.tar.xz`，901325176 bytes。
- 官方 API digest 与本机下载 SHA256 一致：`8fb91cdc44fcbbdcf6b3ffd0a1f9859abd14a3c3aae4423c2b6d4a4f90bf0095`。
- 仅解压到 `artifacts/complete-upgrade-toolchain/c-native/`；未执行安装器。官方元数据、归档、摘要保留在该目录。SHA256 校验不声称独立发行者签名验证。

## 复跑与证据

隔离脚本 `artifacts/complete-upgrade-toolchain/c-native/run-native.py` 将显式 CC 指向便携 clang；只改变子进程环境。先编译并执行刻意堆越界和有符号溢出探针，要求非零退出及相应 sanitizer 报错，之后用源 Node 22.23.2 / pnpm 环境运行原有两组测试。所有编译保留 `-fsanitize=address,undefined`，UBSan 设置 halt_on_error 使问题不能仅打印后继续通过。

结果：两种故障探针均被检测并 exit 1；原有两组测试 **2 files / 3 tests passed**，exit 0。`firmware-assistant-client` 包括 C 自检及真实网关协议交互，STT 仍是该既有测试明确声明的替身，不代表真实 STT/硬件验收。

业务证据：`test-results/complete-upgrade/20261009T113219074943Z-firmware-native-sanitizers/`，sourceChangedDuringCheck=false、artifactChangedDuringCheck=false。脚本各步骤日志与 SHA256 位于 c-native/results.json。

补充绑定（隔离 artifacts 不属于主 runner source 指纹）：

- run-native.py SHA256：`959fd57d2eb4f93e9d4a349515d14e9e5a3b3b62f57202f797e93d596f3ba167`
- results.json SHA256：`8ada495aa600c875a5adf640fa049c6842e6c38a17dfe2cf9253d5b81c2ecee7`
- clang.exe SHA256：`86d0fe0705bc5edbd223fba597b461dedf840a48bb3c59f0a4312a9df4e2d5bd`

复跑：`python artifacts/complete-upgrade-toolchain/c-native/run-native.py`。若整合父回归，子进程 CC 必须显式设为 `C:\WorkSpace\Octoooo\artifacts\complete-upgrade-toolchain\c-native\clang+llvm-23.1.2-x86_64-pc-windows-msvc\bin\clang.exe`，子进程 PATH 加入该 bin 及同 LLVM 根下 `lib\clang\23\lib\windows`；保留原 Node 22 与 Git usr/bin。ASAN_OPTIONS=`halt_on_error=1`，UBSAN_OPTIONS=`halt_on_error=1:print_stacktrace=1`。这些只属于当前进程环境，不要写系统 PATH。
