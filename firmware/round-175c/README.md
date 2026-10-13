# Anyvia · Waveshare ESP32-S3-Touch-AMOLED-1.75C

生产适配候选；未完成真机验收前不可标记交付。

圆屏是 USB 陪伴屏：同一配对设备身份单独取得本人共享的事项摘要，圆心显示一件事，轻点左右半屏翻页，长按清空并隐藏，点击主动恢复。长标题分段保留全文；每页显示原事项版本。页面不是执行结果，不批准、不派发任务，完整处理回可信设备。音频/麦克风尚未实现，不能作为 D/E/F 完整能力交付。

固件不保存 Gateway 凭据或正文，没有 Wi-Fi HTTP、云 STT 或本机 TTS。USB RGB565 帧有尺寸和 CRC 验证；15 秒无新帧清空内容，长按隐藏时拒绝新画面，断开主机不会永久停留个人内容。

主机侧 `host/companion.py` 只 GET `/v3/device/personal/catalog` 和 `summary`，使用系统 TLS 校验或显式 CA，不跟随重定向。读取失败立即发送匿名状态，固件租约兜底。配对与摘要分享是两个独立步骤。

## 构建与运行

IDF 5.5.5、ESP32-S3、32MB flash / 8MB octal PSRAM，`idf.py build`。分区表与旧 buddy 固件不同；先核实板卡 MAC 和制品，再按授权替换。不要对其他串口刷机。

在用户私有目录保存独立的 identity JSON（`gateway`, `deviceId`, `token`）。`node host/pair.mjs --gateway https://node.example --identity PRIVATE_PATH --device-id round-175c-DEVICE_MAC` 只打印配对码，由本人端批准；随后在本人端为此设备共享具体事项摘要。该脚本不会创建 Owner 权限。

主机使用独立 Python 环境安装 `Pillow` 和 `pyserial`，运行 `python host/companion.py --identity PRIVATE_PATH --port COM6 --font C:/Windows/Fonts/msyh.ttc`。串口名称必须现场复查。可选 `--ca PATH` 指定可信节点 CA。生产安装必须将身份目录 ACL 限定当前用户，不把 token 写入仓库、日志或截图。

## 继承代码

用户从 MacBook Pro 提供的 round-A 显示驱动及 USB 帧解析器按 Apache-2.0 保留，见 LICENSE / THIRD_PARTY.md。历史圆屏 UI、语音服务和云代理没有直接作为新版交付。

USB v2 帧为 32 字节头，附 privacy_epoch 和板端单调时钟 deadline_ms。ready 每秒提供时钟/代次，主机用早于授权核对的板端时刻加剩余许可时间，传输不会延长授权。渲染后再次核对过期；固件拒收过期/旧代次帧，期限届满清屏，最长 15 秒。此协议与旧 v1 不兼容。
