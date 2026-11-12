# 小智墨伴：公开硬件与固件证据

- 日期：2026-11-12；Anyvia 候选基线：`ac80fcf2`（主会话提供，本报告未独立核验）。
- 状态：公开资料研究完成；硬件适配实现未开始，构建、烧录、真机、真实服务均 `NOT_RUN`。
- 本次仅查询公开厂商文档、官方源码与 Espressif 文档；未安装工具、未打开串口、未读取设备日志/Flash、未修改固件或上传私人数据。
- 主会话此前 Windows 枚举得到 COM7 / VID `303A` / PID `1001` / USB JTAG/serial：**只证明观察到 Espressif USB 接口，不能据此确认设备型号、硬件修订、Flash 容量或在机固件。** 下文是目标产品资料，不是该实物验收结果。

## 1. 精简证据表

源码证据固定在 M5Stack 官方仓库提交 [`3884c8075c4edcf50cbe24deb8b3490364e9da00`](https://github.com/m5stack/XiaoZhi-Card/commit/3884c8075c4edcf50cbe24deb8b3490364e9da00)。其 [CMakeLists.txt:7](https://github.com/m5stack/XiaoZhi-Card/blob/3884c8075c4edcf50cbe24deb8b3490364e9da00/CMakeLists.txt#L7) 标记 `PROJECT_VER=1.8.5`；不代表手中设备已安装该版本。

| 项目 | 核实的公开事实 | 精确证据与边界 |
|---|---|---|
| 产品身份 | 小智墨伴 = Xiaozhi Card Kit，SKU K146；卡片主机 + 磁吸底座，主机 84×54×8 mm | [官方产品页](https://docs.m5stack.com/zh_CN/core/Xiaozhi_Card_Kit)；尚需外观/背标确认实物，USB ID 不唯一 |
| SoC / 存储 | ESP32-S3-PICO-1-N8R8，双核 LX7 240MHz；8MB Flash、8MB PSRAM；另有 64MB SD NAND | [官方规格](https://docs.m5stack.com/zh_CN/core/Xiaozhi_Card_Kit)；[板级 config.json](https://github.com/m5stack/XiaoZhi-Card/blob/3884c8075c4edcf50cbe24deb8b3490364e9da00/main/boards/xiaozhi-card/config.json) 为 esp32s3 / 8MB；[sdkconfig:1041](https://github.com/m5stack/XiaoZhi-Card/blob/3884c8075c4edcf50cbe24deb8b3490364e9da00/main/boards/xiaozhi-card/sdkconfig#L1041)、[Octal 配置:2117](https://github.com/m5stack/XiaoZhi-Card/blob/3884c8075c4edcf50cbe24deb8b3490364e9da00/main/boards/xiaozhi-card/sdkconfig#L2117)。[构造函数:912](https://github.com/m5stack/XiaoZhi-Card/blob/3884c8075c4edcf50cbe24deb8b3490364e9da00/main/boards/xiaozhi-card/xiaozhi-card.cc#L912) 注释掉 SD 初始化，不能把物理 NAND 当现成可用存储 |
| 屏幕 / 触摸 | GDEY027T91，2.7英寸，176×264，1-bit 黑白；FT6336U 电容触摸 | [官方规格及引脚表](https://docs.m5stack.com/zh_CN/core/Xiaozhi_Card_Kit)；[config.h:43–64](https://github.com/m5stack/XiaoZhi-Card/blob/3884c8075c4edcf50cbe24deb8b3490364e9da00/main/boards/xiaozhi-card/config.h#L43-L64)。源码使用 FT5x06 系列驱动，不是另一个屏幕型号的证明 |
| 按键 / 音频 | 背部用户键 GPIO21，触摸中断 GPIO16；麦克风、扬声器、ES8311 编解码、AW8737A 功放；源码输入/输出采样率均 24kHz | [config.h:27–40、79–83](https://github.com/m5stack/XiaoZhi-Card/blob/3884c8075c4edcf50cbe24deb8b3490364e9da00/main/boards/xiaozhi-card/config.h#L27-L83)；[按键回调:363–384](https://github.com/m5stack/XiaoZhi-Card/blob/3884c8075c4edcf50cbe24deb8b3490364e9da00/main/boards/xiaozhi-card/xiaozhi-card.cc#L363-L384) 单击切换对话、双击关机；音频协议/实际声学效果未测 |
| Wi-Fi / 蜂窝 | 仅 2.4GHz Wi-Fi；ML307R-DL LTE Cat.1，nano SIM；支持移动/联通/电信，FDD B1/3/5/8，TDD B34/38/39/40/41 | [官方联网教程](https://docs.m5stack.com/zh_CN/guide/xiaozhi_card_kit/xiaozhi_voice_assistant)、[官方规格/SIM章节](https://docs.m5stack.com/zh_CN/core/Xiaozhi_Card_Kit)；[模组 GPIO 定义:66–75](https://github.com/m5stack/XiaoZhi-Card/blob/3884c8075c4edcf50cbe24deb8b3490364e9da00/main/boards/xiaozhi-card/config.h#L66-L75)。[网络切换源码](https://github.com/m5stack/XiaoZhi-Card/blob/3884c8075c4edcf50cbe24deb8b3490364e9da00/main/boards/common/dual_network_board.cc#L45-L57) 保存模式并重启，不是无缝双链路 |
| 电源 | 300mAh@3.7V；AW32001 充电管理、BQ27220 电量计；Pogo Pin 底座 USB-C 供电/通信，充电中不可关机 | [官方规格/充电说明](https://docs.m5stack.com/zh_CN/core/Xiaozhi_Card_Kit)。官方联网待机测试为 Wi-Fi 3h15min / 4G 3h18min，4G休眠电流46.28mA@4.27V；不是 Anyvia 使用续航，不能从“墨水屏”推断数周续航 |
| 唤醒 / 可达性 | 常态支持语音、按键、触摸；约3分钟无对话自动休眠；休眠禁用唤醒词、关闭音频，light sleep；5分钟定时醒只查电池后再睡，按键/触摸为显式唤醒源 | [官方使用教程 §3](https://docs.m5stack.com/zh_CN/guide/xiaozhi_card_kit/xiaozhi_voice_assistant)；[Sleep():651–724](https://github.com/m5stack/XiaoZhi-Card/blob/3884c8075c4edcf50cbe24deb8b3490364e9da00/main/boards/xiaozhi-card/xiaozhi-card.cc#L651-L724)、[唤醒源:939–941](https://github.com/m5stack/XiaoZhi-Card/blob/3884c8075c4edcf50cbe24deb8b3490364e9da00/main/boards/xiaozhi-card/xiaozhi-card.cc#L939-L941)。不能承诺休眠中的网络推送/语音即时唤醒 |
| USB / 日志 | 主机经 Pogo 引出 USB D+/D−、BOOT、RESET；源码 GPIO15 控制 USB 通路；配置启用 USB Serial/JTAG 辅助控制台 | [官方引脚表](https://docs.m5stack.com/zh_CN/core/Xiaozhi_Card_Kit)、[config.h:82](https://github.com/m5stack/XiaoZhi-Card/blob/3884c8075c4edcf50cbe24deb8b3490364e9da00/main/boards/xiaozhi-card/config.h#L82)、[sdkconfig:2285–2307](https://github.com/m5stack/XiaoZhi-Card/blob/3884c8075c4edcf50cbe24deb8b3490364e9da00/main/boards/xiaozhi-card/sdkconfig#L2285-L2307)。这支持“可能有日志”，不保证手中固件及端口状态 |

硬件图纸入口：[主机原理图](https://m5stack-doc.oss-cn-shenzhen.aliyuncs.com/1157/Xiaozhi_Card_Schematics.pdf)、[底座原理图](https://m5stack-doc.oss-cn-shenzhen.aliyuncs.com/1157/Xiaozhi_Card_Base_Schematics.pdf)。已核实它们是官方产品页链接，本轮未逐页审阅 PDF，不把推测电路当已核验事实。

## 2. 必须区分的产品、版本和资料冲突

- **不是 PaperS3 / Paper。** [PaperS3 官方页](https://docs.m5stack.com/zh_CN/core/PaperS3) 为 SKU C139、4.7英寸960×540/16级灰度、GT911、16MB Flash、8MB PSRAM、1800mAh、电池RTC、蜂鸣器；不能挪用这些参数给小智墨伴。该页另区分旧 Paper 的 ESP32-D0WDQ6-V3 / IT8951 / CH9102。
- PaperS3 v1.0 与 v1.1/v1.2 的充电注意事项属于 PaperS3；不能据其倒推 K146 存在同名修订或相同问题。本轮未找到可据以识别手中 K146 修订的官方版本矩阵。
- **不要用通用默认配置判成16MB。** [通用 esp32s3 默认配置](https://github.com/m5stack/XiaoZhi-Card/blob/3884c8075c4edcf50cbe24deb8b3490364e9da00/sdkconfig.defaults.esp32s3) 含16MB，而板级配置和产品页为8MB。
- **分区文件名不一致。** [板级 config.json](https://github.com/m5stack/XiaoZhi-Card/blob/3884c8075c4edcf50cbe24deb8b3490364e9da00/main/boards/xiaozhi-card/config.json) 写 `partitions_8M.csv`；[板级 sdkconfig:1074](https://github.com/m5stack/XiaoZhi-Card/blob/3884c8075c4edcf50cbe24deb8b3490364e9da00/main/boards/xiaozhi-card/sdkconfig#L1074) 实际指定 `partitions/v1/8m.csv`。这是构建前待核项，不宣称官方源码可直接构建成功。
- **操作描述冲突。** [产品页](https://docs.m5stack.com/zh_CN/core/Xiaozhi_Card_Kit) 写长按2秒开机、底座绿灯进入下载；[快速上手](https://docs.m5stack.com/zh_CN/guide/xiaozhi_card_kit/xiaozhi_voice_assistant) 与[板级 README](https://github.com/m5stack/XiaoZhi-Card/blob/3884c8075c4edcf50cbe24deb8b3490364e9da00/main/boards/xiaozhi-card/README.md) 写单击开机；[恢复教程](https://docs.m5stack.com/zh_CN/guide/xiaozhi_card_kit/restore_factory) 写约2秒到内部红灯。应先确认实物/版本与厂商说明，不能照混合步骤操作。
- 源码有 BMI270 地址/IMU GPIO 常量，不足以证明产品实装 IMU；本报告不计为已确认硬件能力。

## 3. SIM、原厂账号与独立固件

**附送 SIM 不能作为 Anyvia 任意联网通道。** [官方 SIM 说明](https://docs.m5stack.com/zh_CN/core/Xiaozhi_Card_Kit) 明确：移动物联网卡、每月1GB小智定向流量、首次入网起一年，仅本产品使用；用于其他设备/其他用途可能锁卡。即使卡仍在原设备，也不能把“可用4G”推导成允许访问自建 Anyvia。独立客户端优先使用授权的2.4GHz Wi-Fi；若以后评估蜂窝，须另核普通 nano SIM、资费/APN、覆盖及运营商条款，不在本次测试附送卡目的域名。

**原厂云绑定不是硬件开发许可证。** [官方上手教程](https://docs.m5stack.com/zh_CN/guide/xiaozhi_card_kit/xiaozhi_voice_assistant) 要求注册登录小智 AI、创建智能体、输入设备验证码；这是原厂服务流程。[官方仓库 MIT 许可证](https://github.com/m5stack/XiaoZhi-Card/blob/3884c8075c4edcf50cbe24deb8b3490364e9da00/LICENSE) 允许在保留许可声明等条件下修改源码，但不授予云账号/定向SIM额外权限，也不代表各依赖许可已逐一审计。

源码能证明服务绑定在固件层实现，而非单凭 USB 接口：

- [sdkconfig:1086](https://github.com/m5stack/XiaoZhi-Card/blob/3884c8075c4edcf50cbe24deb8b3490364e9da00/main/boards/xiaozhi-card/sdkconfig#L1086) 指定原厂公开 OTA 服务；[ota.cc:43–70](https://github.com/m5stack/XiaoZhi-Card/blob/3884c8075c4edcf50cbe24deb8b3490364e9da00/main/ota.cc#L43-L70) 可读取持久化 `ota_url`，并发送设备标识；后续解析激活、MQTT、WebSocket 配置。
- [WebSocket 连接:83–109](https://github.com/m5stack/XiaoZhi-Card/blob/3884c8075c4edcf50cbe24deb8b3490364e9da00/main/protocols/websocket_protocol.cc#L83-L109) 从设置读取服务 URL/token，设置认证和小智协议头。**不是现成 Anyvia 客户端，也不是只改一个域名就兼容 HTTP-only。**
- [ota.cc:405–438](https://github.com/m5stack/XiaoZhi-Card/blob/3884c8075c4edcf50cbe24deb8b3490364e9da00/main/ota.cc#L405-L438) 有使用 eFuse HMAC_KEY0 的激活流程，并可能打印激活 payload；[board.cc:13–21](https://github.com/m5stack/XiaoZhi-Card/blob/3884c8075c4edcf50cbe24deb8b3490364e9da00/main/boards/common/board.cc#L13-L21) 持久化/打印 UUID。日志及备份必须按敏感材料处理，不能上传未经脱敏原文。

独立 Anyvia 固件在设计上可以不走原厂云，前提是实现自己的身份、网络、协议与硬件驱动；**本轮未证明这台实物允许任意重刷或重刷后原厂绑定一定可恢复**。不能以开源仓库中的安全配置代替读取实物安全状态。

## 4. 三条适配路径（分析，不是已批准实施）

| 路径 | 能复用什么 | 主要边界 / 结论 |
|---|---|---|
| A. 保留原厂固件，经原厂服务/小智协议桥接 | 保留现成语音、UI、原厂账号流程 | 必须核实云端工具/协议能力和条款；板级 [InitializeTools():429–436](https://github.com/m5stack/XiaoZhi-Card/blob/3884c8075c4edcf50cbe24deb8b3490364e9da00/main/boards/xiaozhi-card/xiaozhi-card.cc#L429-L436) 仍是TODO，不能把宣传“MCP终端”当任意主动交互已开放；不能绕开休眠可达性，也不能假定兼容 Anyvia HTTP-only |
| B. 基于官方 K146 固件分支，实现 Anyvia 客户端 | 可复用显示/触摸/音频/电源驱动和板级定义 | 替换服务/身份/交互逻辑，审查原厂 OTA/激活路径；适合随后评估 HTTP-only 按需请求，但仍需单独构建、功耗、恢复、真机验收；不是直接改URL |
| C. 独立精简固件，复用经过审查的硬件驱动 | 以按钮/触摸唤醒、文本页、短连接拉取/回应为最小范围，语音/蜂窝后置 | 网络与数据流更易独立，但驱动、电源/刷新策略、升级恢复工作最多；不能把现有 Web 模拟器通过当硬件已接入 |

当前可做的无硬件风险步骤是 HTTP-only 合同与 Web 模拟验证；选择 B/C 前再做授权、备份、构建及设备识别。按需客户端不等于常驻可达客户端：唤醒后拉取与休眠中被网络叫醒应是不同能力，不应混为验收项。任何弱认证设备回发仍须服从 Anyvia 的 `test-inbox` / `side_effect_allowed=false` 安全边界，不直接进入真实 Agent 工具执行链。

## 5. USB、读取日志、备份和恢复前置

Espressif CLI 文档已先通过 Context7 `/espressif/esptool` 查询；本轮未运行 CLI。

1. **“只读日志”不保证零副作用。** [esptool Reset Modes 官方源码文档](https://github.com/espressif/esptool/blob/master/docs/en/esptool/advanced-options.rst) 说明默认连接会用 DTR/RTS 尝试进入下载模式；USB Serial/JTAG 外设可将 RTS 解释为内核复位。[Boot Mode Selection](https://github.com/espressif/esptool/blob/master/docs/en/advanced-topics/boot-mode-selection.rst) 说明部分 OS/驱动/终端开串口时会改变控制线。因此未核终端行为前，不承诺“打开COM7被动看一下绝不重启”。`no-reset` 也不等于被动旁路，仍可能发同步命令。
2. **读取 Flash 不是“无交互观察”。** 它通常需要下载模式/协议通信，可能加载RAM stub并重启；必须另得授权。不能因命令名字含 read 就绕过本次“不访问串口”要求。
3. **先确认恢复来源与适配范围。** [M5Stack 恢复教程](https://docs.m5stack.com/zh_CN/guide/xiaozhi_card_kit/restore_factory) 给出 M5Burner 烧录原厂固件路径，但未保证恢复当前设备全部用户状态、账号绑定或同版本镜像。未来应先确认型号/修订、当前固件版本、官方镜像版本及哈希、供电/数据线、正确下载模式；本次未安装或下载烧录工具。
4. **先核安全状态，再谈可恢复性。** [板级 sdkconfig:915–917](https://github.com/m5stack/XiaoZhi-Card/blob/3884c8075c4edcf50cbe24deb8b3490364e9da00/main/boards/xiaozhi-card/sdkconfig#L915-L917) 未启用 Secure Boot/Flash Encryption，仅证明该源码配置。实物 eFuse、Secure Boot、Flash Encryption、Secure Download 状态均未知。[Espressif 串口协议](https://github.com/espressif/esptool/blob/master/docs/en/advanced-topics/serial-protocol.rst) 说明 Secure Download 仅允许有限命令，不能假定全量读回总是可用；不得强制绕过安全检查或烧写 eFuse。
5. **备份必须覆盖真实状态且只保存在私有位置。** 在以后获得硬件操作授权且安全状态允许后，才考虑识别实际主Flash容量、完整读回并校验长度/哈希、保存分区信息及恢复说明。[公开8MB分区表](https://github.com/m5stack/XiaoZhi-Card/blob/3884c8075c4edcf50cbe24deb8b3490364e9da00/partitions/v1/8m.csv) 含 NVS、otadata、phy_init、model、ota_0、ota_1；不要只保存应用分区。这个布局不能替代实物分区核验。
6. **“全Flash备份”也不是整机克隆。** 主Flash读回不自动包含独立64MB SD NAND、蜂窝模组内部状态、SIM、云端绑定或eFuse密钥。密钥可能不可读，禁止尝试复制或改写；恢复应限于同设备、同安全状态并采用经验证流程。[esptool 基本命令/加密保护](https://github.com/espressif/esptool/blob/master/docs/en/esptool/basic-commands.rst) 警告加密设备写入不匹配镜像可能变砖，不能靠 `force` 抹平风险。
7. **破坏性动作明确排除。** 本次不按复位/下载键，不改变Wi-Fi/蜂窝配置（官方配置及网络切换会重启），不擦除、不刷写、不升级、不注销云账号、不试验SIM用途。备份文件、原始日志、标识及凭据不进入本报告/公开仓库/外部服务。

## 6. 仍未确定

- COM7 对应实物是否确为 K146，硬件修订、在机版本/分区、可用Flash与PSRAM、安全熔丝状态。
- 原厂账号绑定和身份材料在各种擦除/恢复路径下的具体行为；官方恢复工具是否覆盖NVS、当前可供镜像版本及完整性。
- 附送SIM可访问域名范围、任何自建服务许可；其它SIM实际APN/可达性。不能用“4G支持”替代验证。
- 休眠网络状态、网络可唤醒性、重连延迟、低电量和充电状态的实际行为；主动展示/提示的可靠性与耗电。
- 墨水屏刷新延迟/残影、触控手势与文本长度、麦克风/扬声器实际效果、屏幕朝向；所有数值是文档/源码而非本机实测。
- 固定源码及子模块能否在指定SDK复现构建。板级 README 声明 ESP-IDF `v6.0-dev-1489-g4e036983a7`，本次未装SDK、未构建，不能写成构建通过。

**结论：** 公开资料足以把小智墨伴列为“可研究的按需交互硬件目标”，不足以宣称“COM7已识别为该型号”或“Anyvia已接入”。优先验证唤醒后 HTTP 拉取/回应的产品语义；原厂云、独立固件、SIM限制、睡眠可达性和恢复路径分别处理。
