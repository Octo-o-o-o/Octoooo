# 2026-10-13 真机安装与授权验收

四设备安装完成；完整功能验收未完成。安装成功、USB 回执和主机生成图片不等同于用户在实体屏幕上看到并完成全部交互。

| 设备 | 实际安装 | 已验证 | 待完成 |
|---|---|---|---|
| GM800 Linux | `ffa1359`，SHA256 `932782ffd53c8d7b185b9d0b209e1c83efbdb44350b840194013651dedc6d24b` | 原生 Qt 服务运行、进程二进制一致；真实屏幕截图为新版匿名待机及个人界面；evdev 进入个人界面 | `4280b1c` 标签修订尚未重新安装；实际事项输入、Agent、ASR/TTS 全链路未通过 |
| Tab5 / COM5 | `f3bb915`，SHA256 `c7bdda7c4f64cebd7c4dfa15bc85b7ab348df0b568062e9c4d90e421209ee329` | app 写入及回读；LVGL 真机截图显示新意图首页；内存/任务诊断 | 实体触摸、麦克风、授权音频、v3 事项功能 |
| AI Passport / COM8 | `f3bb915`，SHA256 `2484f7b8facf70be26630c5e57289dafe96b3d5330e8f678aef13fe096d16044` | app 写入及回读；工厂 cardid 前后 hash 一致；启动加载新 app | 运行日志出现 oversized/malformed WebSocket frame，尚未定位；实体键、屏幕及语音完整验收 |
| Waveshare 1.75C / COM6 | `f3bb915`，app SHA256 `50ed28c2461f4dc34821e2a93badd2072b7284a1e393071604a0348df5eac274` | bootloader/table/app 写入回读；新 USB 协议 ready；有效帧 accepted=true、过期及旧隐私代次 accepted=false；Mac Owner 自动配对成功 | 当前为只读摘要；无独立派发和音频；用户轻点退出隐私隐藏后，隔离节点授权显示帧及撤权清空帧均被实体板接受；仍缺面板照片和实体翻页验收 |

## 自动授权结果

用户明确允许本地启动或 MacBook Pro 批准。圆屏通过 Mac 的 Owner 配对接口成功取得 `activity:view`；凭据仅保存在用户私有目录，无 Owner token 下发。配对不产生事项、成果或输入许可。

Mac 日常节点的个人库实查 `initialized:false`、`state:locked`，系统解锁 `enabled:false`。没有初始化或改动该日常库。GM800 已有身份的个人输入目录返回 200 / 空许可，成果接口返回 423。

独立 Windows 验收节点使用随机 Owner/source 凭据、私有目录、合成事项和两分钟摘要许可。真实 Owner API 已完成初始化、建事项、配对及摘要 grant；生产 companion 成功读取一个显式摘要。第一次向实体圆屏发送时因隐私隐藏返回 accepted=false。用户轻点后重测：授权时 summaryCount=1、USB accepted=true；Owner 撤权后原摘要请求 403、summaryCount=0、清空帧 USB accepted=true。该范围的真机授权/撤权链路 PASS；没有面板照片，不能据此宣称完整 UI 验收。节点已停止；日常 companion 已恢复。旧测试 helper 在 Windows 创建的临时目录权限不符合生产要求，改用生产私有目录创建接口，未放松权限校验。

## LAN 与源码门禁

- `4280b1c` 的 LAN TLS 精确路由规则已安装在 Mac 隔离 clone，通过 launchd 启动；Owner 路由仍不可从设备入口访问。未覆盖原 Mac 工作区。
- `f49e107` 更新两份生成的浏览器客户端。`cf135f8` 消除个人输入/成果模块与主客户端的类型依赖环，保持 DeviceClient 负责凭据和传输。
- Linux 全量 Node 初跑 325 文件通过、3 文件失败；补齐构建产物和 HTTP golden fixtures 后，3 个失败文件 70 测试通过。生产 build、lint、typecheck 通过；最新生成文件、架构边界、升级追踪、模型价格证据检查通过。尚未重跑最终全量发布门禁。

## 原始日志索引

日志位于本机 WSL `/tmp`；截图及脚本在候选 clone 的 `test-results/ai-native-delivery`。凭据不纳入 Git。

| 检查 | 日志 | SHA256 |
|---|---|---|
| 三板写入及回读 | `/tmp/anyvia-flash-f3bb915-02.log` | `3661a58af45e67592f0fc4c8bb3568275d993fc1d1c402c28452b48374d41556` |
| GM800 安装 | `/tmp/anyvia-install-gm800-ffa1359-01.log` | `02ad96c32f11f106ebc3c0c4ff307a1ef2b52c8439d549a31df885a9081d1ba6` |
| 圆屏 USB 有效/过期/旧代次 | `/tmp/anyvia-round-hardware-01.log` | `f1f47b21dc21571281604e35f5259e132add9813658222816da5a2da97dd100e` |
| 最新 Linux 结构门禁 | `/tmp/anyvia-linux-remaining-03.log` | `a1b03e8f5dd6652882075835d37f02b0ae0c8c0094250cb56d396e3abb0f2427` |
| 独立节点授权到圆屏：失败 | `/tmp/anyvia-round-private-node-01.log` | `44063b1e4a46983e5c81bbf4ed42aa0d14302be0026fac8b633d3d1ecdc0c778` |

| 独立节点授权到圆屏：用户退出隐藏后 PASS | `/tmp/anyvia-round-private-node-02.log` | `b31bd531e8dadc99f578f1a4373d48d9eb7ef79eeb5e76c00fe10b2bd41de5ae` |
| 客户端 6 测试、全项目 typecheck PASS | `/tmp/anyvia-client-transport-01.log` | `d82c0aea294b096424d0ca2d2d90ffd4cf610bdd5fb2b6acffab87eadd4d167b` |

未完成项继续以 PLAN 和 README 的能力边界为准；本记录不能作为完整产品发布批准。

