# Linux personal input incremental acceptance — bcda976

结论：范围内通过（bounded PASS），未发现本轮增量的阻塞缺陷。固定候选为 `bcda97695f94ec5c31c686096490a45066f59dec`，范围为 `c249a3f..bcda976` 的 Linux display 个人输入与 `1d6cf3d` 报告所列修复。此结论不代表完整 PLAN、Gateway 系统验收或目标 Linux 硬件通过。

## 方法和实际证据

- fresh、只读复评；以 `git show bcda976:<path>` / 固定提交 diff 核对源代码，不依赖正在变化的工作区。旧报告仅作为待证伪假设，逐一重新检查其触发链。未修改产品、远端 checkout 或设备，唯一新增文件为本报告。
- 阅读 main.cpp、GatewaySession.cpp/.h、PersonalInputContract.h、test_motion.cpp、test_presentation.cpp 和 run-isolated.sh；补读同候选 Gateway personal-device-input HTTP 与 service，核对客户端 submit/status 语义。没有将补读解释为完整服务端审计。
- 独立读取 WSL `/tmp/anyvia-linux-personal-05.log`，实测 SHA256 为 `f506b2a14d0ef7f9dfd378985073bfeebbbb339f884a2b42dd206cf9420fef2c`，与给定值一致。日志开头明确 `HEAD is now at bcda9769`；记录 Qt 5.15.8 / Debian 12，完整 display 编译、安装资源比对、CTest 1/1、ReconnectTest 10、SpeechOutputTest 16、TtsTest 8 通过，consumption 程序继续成功退出，motion 程序输出通过并继续生成预览。脚本使用 `set -eu`，任一构建/套件失败都会中止后续流程。
- 以上为作者运行证据的独立读取核验，并非评审者重新构建或重新执行这些测试。

## 原阻塞项与修复核对

1. **录音目标冻结：已消除旧触发链。** `main.cpp:3277` 在 picker 打开时拒绝进入 capture；`main.cpp:3109-3111` 在选项/v2/翻页处理之前检查本地 recording 和上传/识别/处理状态，公共退出仍可优先执行。正常 focus 页本就禁止 recording/busy 时打开目标选择器；Draft 走单独审核分支。`GatewaySession.cpp:985` 还阻止上传、识别、处理及草稿阶段更换许可。`test_motion.cpp:164-171` 执行实际 ShellWindow 方法，验证 picker 中物理语音触发不启动录音，并注入 recording=true 验证不能改许可或切 v2。该用例没有真实 ALSA 采集，不宣称硬件录音完成验收。

2. **主界面个人语音首击：旧的必然 busy 已移除。** `main.cpp:728-732` 仅在需要选择目标时刷新目录；选好个人许可后 `focus_target_label_` 非空且 choose_target=false，因此直接进入 start_talk，不会由本次点击同步设置 personal_busy。目录正在请求、许可过期等真实前置条件仍会阻止输入。本项按真实调用顺序静态核实；现有 motion 测试未专门覆盖从主界面首击成功启动实际麦克风。

3. **个人 picker 公共出口：已存在且不受 pending/busy 阻断。** `main.cpp:2839-2840` 绘制返回公共待机按钮；`main.cpp:3109` 在所有录音/请求锁之前处理其命中。`return_to_public`（604 起）取消 capture、清 recording/草稿/展示缓存、调用 clear_personal_view 并切公共画面。pending 不影响该出口。已有运行测试覆盖 return_to_public 清空个人草稿/选择；picker 按钮命中顺序是源码核验，未单独模拟触摸设备。

## 网络、隐私与原请求约束

- `GatewaySession.cpp:810-826` 先递增视图 generation，再 abort 当前 personal_http，再清个人目录/许可/草稿/内存回执并取消 voice；finished 回调同时校验 generation、epoch、authenticated，旧响应不能重新填充当前视图。opaque 原请求仍在磁盘，重新进入或查询时恢复，不因遮罩直接产生第二次提交。
- `OnceUploadBody`（36-58）是不可 reset 的 sequential QIODevice；POST（1034-1039）设置 DoNotBufferUploadData 和明确 Content-Length。没有 QByteArray 可重放请求体路径，redirect 为 Manual；丢失回执后仅保留原 request/submission/permission identity，显式 send 被 pending 阻止。
- `personalTlsLostReceiptRestartAndPrivacy` 使用真实 QSslSocket 服务端与 QNetworkAccessManager，非 mocked 请求计数：catalog 后接受一次 submit 并断开，待 client busy=false 后断言总请求数为 2；重新创建 client 后总数为 3，最后一次必须为原 requestId 的 status。该用例在上述日志中 PASS，提供本 Qt5 构建下无静默第二次 submit 的实证。随后延迟 catalog 并调用 clear_personal_view，验证旧目录/notice 不回填。测试并未独立断言服务端观察到 TCP abort，abort 调用本身由源码核对。
- 客户端发送前保存原请求，无法保存则不发；恢复记录校验身份 binding 和结构；回执需匹配 requestId/submissionId/permissionId，execution 必须为 not_attested。服务端 submit 从 permission 读取当前 case/connection，status 为观察路径。未发现本次增量绕过精确许可或将转写自动派发的路径。

## 边界

没有运行真实 Gateway/受管模型调用、物理麦克风或按键、目标 Linux 安装/升级验收；没有复审其他平台或后续提交。UI 首击与公共按钮的具体修复有确定的源码调用链证据，但现有 runtime 用例覆盖强度不同，已在上文逐项说明。此前 `1d6cf3d` 的 RED 原稿保留；本报告只对固定新候选中原问题的修复作有界接受，不覆盖旧报告或扩大为整项交付 GREEN。
