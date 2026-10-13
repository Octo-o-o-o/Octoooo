# Oracle 通道恢复记录

依用户授权修复，未改安全设置、关闭他人浏览器或重置账号额度。

故障一：Chrome 持久日志追加多次调试端口，启动器取旧端口且连接探测无短超时。本地 hook 改为只读本次新增日志，并增加 3 秒端口连接超时。带旧端口的独立临时 profile 冷启动测试通过，实际端口与 DevToolsActivePort 一致。

故障二：WSL 路径直接交给 Windows Chrome。对已授权冻结附件按内容哈希复制至 Windows 专用缓存，核对字节后上传，保留原名。

安装位置：WSL `~/.octoworkflow/local/oracle-launcher-fix.mjs`，用户 shim `~/.local/bin/oracle` 通过 NODE_OPTIONS --import 加载。原 shim 备份 `~/.octoworkflow/local/oracle-shim-before-20261012.txt`。未修改 npm 源码。

可用性证据：账号 a verify 成功，logged_in=true、light_effort_verified=true；两轮消息实际进入原 Pro 会话，返回设计图和完整 HTML/ZIP；本地取得 PNG、248179 字节原 HTML 与 ZIP 并解包。会话：（原会话定位保留在本机恢复副本中） 。

自动化边界：严格发送后回执对通用图片卡、碰撞后改名卡误判。已补充名称规范化、图片 SHA256 和 User attachment 识别；但两次提交不能改写为全自动核验成功。本轮通过原用户消息 UUID、资源卡和图片 SHA256 的只读核对恢复账本，再下载原会话结果。未来新提交的自动回执仍需实测，不能承诺完全无人值守。

有效轮次 2/5：anyvia-multidevic-design-r1-retry3、anyvia-multidevic-html-r2。当前仅配置 a 账号，不是双账号独立验证。早期取消与超时审计保留在 `~/tasks/anyvia-pro-design-20261012`；没有重复发送已确认消息。
