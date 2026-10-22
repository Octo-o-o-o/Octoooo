# Anyvia · Waveshare ESP32-S3-Touch-AMOLED-1.75C

生产适配候选；未完成真机验收前不可标记交付。

2026-10-20 已刷入并完成电池／链路标识的真机验收，记录见 [网关与双设备验收](../../docs/implementation/2026-10-20-gateway-round-status-live.md)。此记录不代表未执行的语音发送或所有电池边界状态均已实测。

所有页面默认常驻融合标识：外圈读板载 AXP2101 的电池百分比与实际充电状态，中心插头反映当前 USB／网关陪伴链路。30% 电量与充电已实测；无电池、异常百分比或采样超过 15 秒均显示未知态。读取不改动电源轨、充电和电量计配置。状态位不会授权录音或发送；没有新有效帧时按原有最长 15 秒租约断连并清空内容。状态位在资料隐藏、录音提示与连接丢失页继续绘制。

标识为圆内右上角 48px 区域，中心 `(355,84)`；业务标题和公共待机编辑器均保留安全区。摘要资料库锁定时只隐藏个人摘要，提醒和用量按各自已有许可继续读取；摘要页会提示在可信设备解锁。`ready.status` 及陪伴进程的 `device_status` 日志可核对真实电池、充电和链路状态。显式诊断帧标志 `0x80` 只返回当前有效帧及原生叠层的 CRC 校验快照，不持久化内容，也不授予业务动作。

`voice_companion.py` 已合并语音、个人摘要、HITL 提醒及用量。空闲时轻点左右翻页并切换功能；录音与待确认转写保持当前流程。提醒全文核对到最后一页才出现“标记已读”，按显示帧的序号和隐私代次绑定原提醒；该动作不会批准工具或发送 Agent 请求。默认打开公共待机页（`--view ambient`）；可用 `--view personal|attention|usage` 直接打开现有只读页面，或用 `--view voice` 进入语音验收。

圆屏支持两种明确选择的 USB 陪伴模式。摘要模式用独立配对身份取得本人共享的事项摘要，轻点左右半屏翻页、长按清空隐藏，点击恢复。长标题分段保留全文，每页显示原事项版本；摘要页面不派发任务。

项目语音模式用板载 ES7210 麦克风录音：按住下方按钮，松开转写；逐页核对文字后轻点“确认发送”，才向该设备明确获准的项目提交。录音时冻结接收方和完整项目版本，回复按原请求回执显示。此模式通过同一个设备身份使用网关 STT 和本机 Agent，不含 Owner 权限；项目授权仍须由本人端单独授予。

固件不保存 Gateway 凭据或正文，没有板端 Wi-Fi HTTP、云 STT 或本机 TTS。USB RGB565 帧有尺寸和 CRC 验证；最长 15 秒无新帧清空内容。语音模式长按上半屏隐藏并取消未发送录音，下方按钮仅按有效帧的许可录音或确认。录音为 16 kHz、16-bit 单声道，最多 180 秒，边录边通过 USB 传到本机，板端只保留 1024 字节 PCM。分片序号、长度及 CRC 全部核对后才可转写；内存录音在完成或取消后清零。设备端音量条直接根据麦克风采样每 50ms 更新，静音时保持低幅度。

主机侧 `host/companion.py` 只 GET `/v3/device/personal/catalog` 和 `summary`，使用系统 TLS 校验或显式 CA，不跟随重定向。读取失败立即发送匿名状态，固件租约兜底。配对与摘要分享是两个独立步骤。

## 构建与运行

IDF 5.5.5、ESP32-S3、32MB flash / 8MB octal PSRAM，`idf.py build`。分区表与旧 buddy 固件不同；先核实板卡 MAC 和制品，再按授权替换。不要对其他串口刷机。

在用户私有目录保存独立的 identity JSON（`gateway`, `deviceId`, `token`）。`node host/pair.mjs --gateway https://node.example --identity PRIVATE_PATH --device-id round-175c-DEVICE_MAC` 只打印配对码，由本人端批准；随后在本人端为此设备共享具体事项摘要。该脚本不会创建 Owner 权限。

主机使用独立 Python 环境安装 `Pillow` 和 `pyserial`，运行 `python host/companion.py --identity PRIVATE_PATH --port COM6 --font C:/Windows/Fonts/msyh.ttc`。串口名称必须现场复查。可选 `--ca PATH` 指定可信节点 CA。生产安装必须将身份目录 ACL 限定当前用户，不把 token 写入仓库、日志或截图。

语音模式另外需要本仓库的 Node.js `ws` 依赖，运行 `python host/voice_companion.py --identity PRIVATE_PATH --port COM6 --font C:/Windows/Fonts/msyh.ttc --ca CA_PATH --agent-project PROJECT_UUID --node NODE_EXECUTABLE`。每个串口只能运行一个陪伴进程。主机只读取该设备获准的项目目录，转写不会自动提交；确认只 POST 一次，断线或回执丢失后按原 UUID 查询，不自动重发。确认后的原请求写在身份文件旁的 `.voice-request.json`，因此该目录必须保持私有；重启会先核对该请求。可选 `--evidence PRIVATE_OUTPUT_DIR` 仅用于用户授权的实机验收，会保存转写、回复和已发送画面，日常使用不启用。

## 继承代码

用户从 MacBook Pro 提供的 round-A 显示驱动及 USB 帧解析器按 Apache-2.0 保留，见 LICENSE / THIRD_PARTY.md。历史圆屏 UI、语音服务和云代理没有直接作为新版交付。

USB v2 帧为 32 字节头，附 privacy_epoch 和板端单调时钟 deadline_ms。ready 每秒提供时钟/代次，主机用早于授权核对的板端时刻加剩余许可时间，传输不会延长授权。渲染后再次核对过期；固件拒收过期/旧代次帧，期限届满清屏，最长 15 秒。此协议与旧 v1 不兼容。


## 全天待机与布局编辑

`voice_companion.py` 默认打开公共待机页（也可用 `--view ambient`）。显示按主机本地时间变化的天空、时钟和日期（圆屏不再显示太阳或月亮）；无个人投影、无录音/发送许可。左右轻点切换语音和其他功能，60秒空闲后返回待机；转写、草稿和待核对提交不被自动切走。长按隐藏仍有效，ready 心跳新增 `private` 状态，主机重启不会误认为隐藏页面已经恢复。该圆屏仍需要 USB 陪伴进程持续运行。

圆屏布局保存在 identity 同目录同文件名前缀的 `.ambient.json`。例如 `device.json` 对应 `device.ambient.json`。本机编辑器支持添加/隐藏时钟与日期、拖动、调整大小、保存后下一帧更新；几何约束保留圆形安全区，拒绝重叠和越界。小屏本版不承载天气等更多组件。

```sh
python host/ambient.py --layout PRIVATE_DIRECTORY/device.ambient.json --font FONT_FILE
```

编辑器使用 Tkinter 和 Pillow，不读取身份凭据。Mac 使用本机字体路径；Windows 可使用 `C:/Windows/Fonts/msyh.ttc`。关闭编辑器不影响串口进程。`python -m unittest discover -s tests -p 'test_ambient.py'` 验证布局边界、保存/损坏回退、昼夜渲染和全天文字对比。
