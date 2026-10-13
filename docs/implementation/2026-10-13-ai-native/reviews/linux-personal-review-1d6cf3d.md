# Linux personal input incremental acceptance — 1d6cf3d

结论：RED。固定候选 `1d6cf3db`，增量 `c249a3f..1d6cf3d`。本报告不覆盖后续修复提交，不代表完整 PLAN 或硬件部署验收。

## 方法与证据

- fresh 只读评审；使用 `git show 1d6cf3d:<path>` 和该固定 diff 核对五个增量文件。未修改产品文件、远端 checkout 或设备状态；唯一新增文件为本报告。
- 覆盖 PersonalInputContract.h、GatewaySession.cpp/.h、main.cpp、test_presentation.cpp；为证伪路由/权限绕过，补读同候选的 gateway personal-device-input HTTP、permission、submission 和 voice service 实现。
- 独立读取 WSL `/tmp/anyvia-linux-personal-01.log`，SHA256 实测为 `fb01a5a9ac6fd594c80a4a56b81a8931266c057b56b8123d94a5a122b4c80032`，与给定值一致。日志显示 HEAD 为 1d6cf3db，核心 CTest 1/1、ReconnectTest 10、SpeechOutputTest 15、TtsTest 8 全通过，motion handler 测试通过。
- 以上为作者运行证据的独立核验，不是评审者重新运行测试。新增个人测试仅覆盖 contract、持久 opaque identity/损坏阻断和识别后不派发；没有覆盖下面 ShellWindow 路径。评审者没有运行麦克风/物理键/目标设备测试。

## 阻塞发现

### [P1] 个人选择器允许在本地录音期间替换本次接收目标

定位：`surfaces/linux/display/src/app/main.cpp:3095-3105`；关联 `trigger_voice`（773 起）、`start_talk`（3255 起）、`capture_target`（3221 起）；`GatewaySession.cpp:958-969`、`:704-708`。

具体路径：选择个人许可 A → 打开目标选择器，等待目录读取完成 → 按硬件语音键。`trigger_voice()` 无条件把 `voice_open_` 设为 true 并调用 `start_talk()`，后者可开始 A 的录音，但没有清除 `focus_select_target_`。此时仍绘制个人 picker；picker 的 hit 分支没有 recording/busy 锁。点许可 B 会进入 `select_personal_input(B)`，其中仅 `cancel_voice()`，不会停止 ShellWindow 的 `capture_` 或清除 `recording_`，然后将 `personal_permission_` 改为 B。结束录音时 `upload_voice()` 依据当前个人许可 B 选择路径，显式提交也取当前 B。草稿确认页面只说接收方保持为录音时目标，没有展示 B 的精确身份，导致原录音与接收目标脱钩。录音期间点「原生会话 v2」也能离开个人许可，而麦克风仍在录制。

证伪检查：普通 v2 picker 的 `target_locked` 确实检查 recording_，但个人 picker 提前 return，绕过该保护；session 的 cancel_voice 只取消已上传音频/assistant，不持有本地 AlsaCapture；个人录音 capture_target 直接 return true，没有保存许可快照。B 仍须是合法许可，因此本发现不是伪造服务端权限，而是用户本次录音意图与目标绑定失败。此路径经固定源码逐步核实，尚未做物理麦克风运行复现；应通过真实 ShellWindow 测试及录音状态锁定修复后复核。

### [P2] 从主界面开始个人语音时，新目录请求必然挡住同次录音

定位：`surfaces/linux/display/src/app/main.cpp:721-722`；关联 `GatewaySession.cpp:947-955`、`:1014`，以及 `main.cpp:3259`。

个人许可已选且 voice_open_=false 时，点主界面的「说一句」进入 `open_focus_voice()`。它先无条件 `refresh_personal_inputs()`，同步设 personal_busy_=true，再立刻 `start_talk()`；personal_can_input 因 busy 返回 false，录音不会开始。异步目录返回不会恢复这次动作。比如取消文字草稿回主界面或从菜单回主界面后均可触发。目录返回后再点第二次（现在位于 voice_open 分支）能录音，故不是永久失效，但常规入口首击必失败，且错误被 personal_notice 的显示路径掩盖。静态调用顺序可确定；未单独执行 UI 运行复现。

### [P2] 个人选择器缺少立即返回公共待机的触摸出口

定位：`surfaces/linux/display/src/app/main.cpp:2825-2857`、`:3095-3109`。

新 picker 绘制许可名称、事项和 host 后提前 return，仅提供刷新/v2/翻页/选项；其 hit 分支也提前 return，无法处理公共退出或一般 close。待核对请求存在时，选择与 v2 返回又都被禁止，因此触摸用户无法立即遮蔽此页个人信息。普通页面的 public 按钮不在本分支绘制或处理。

证伪检查：物理电源键 `toggle_panel()` 和 30–300 秒隐私 idle 仍调用 return_to_public，未宣称隐私遮罩整体失效；非 pending 用户也可绕道 v2 关闭。问题是新增个人页缺失直接可用的触摸退出，pending 时尤其明显。该路径经源码核实，无硬件运行证据。

## 已核实的安全边界与未升级项

- 个人许可选择无默认降级；验证 case revision/control generation/hard constraints、connection revision/epoch、provider 和费用约束；提交绑定 permissionId、hostId、connectionId 与 expected boundary。服务端 assertCurrent/prepare 再核验许可与当前 case/connection，未发现客户端少传 case metadata 能绕过服务端边界。
- 个人语音发送 `audio.begin` + `submit:false`，识别后强制 Draft；个人 send 必须走显式 submit，重复识别通过清 audio_id 失效。服务端 voice service 支持此转写模式。
- submit 前先原子保存 opaque request/submission/permission identity 和 expected，不持久化草稿、模型、token；绑定 hash 含 endpoint/device/token。未知或不匹配回执保留原 ID，仅 status 查询；切换/新发被 pending 阻止；损坏/身份变化 fail closed。成功终态仍明确 execution not_attested。
- 隐私遮罩递增 generation，清个人选项/许可/草稿/显示文本；HTTP callback 核对 generation、epoch、authenticated，旧响应无法重新填充已遮蔽视图。auth loss 的 ShellWindow signal 路径回公共待机。没有发现过期回调重新显示个人信息的证据。
- `allowedParts` 的 `transcript` 与协议 `transcription` 拼写不一致；但当前 gateway grant 仅生成 text 或 text+image，故不能证明当前实际输入路径受阻，未升级为 blocker。
- `cancel_voice()` 单独不清 transcript；个人新文字草稿和隐私退出会清理，未发现该残留绕过显式发送或重新显示给另一许可的普通路径。未将仅内存残留误报为已证实泄露。

## 验收边界

本轮没有真实网关/受管模型请求、真实麦克风、设备物理键或目标 Linux 安装验证；没有重跑全套测试；未审后续修复。以上 RED 保留，后续修复需针对固定新候选 fresh 复核，尤其是录音中 picker 的目标锁与取消行为。
