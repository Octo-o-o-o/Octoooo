# Octoooo AI Passport

> 2026-12-19 公开仓库整理：原历史调试阶段使用的第三方角色插画、个人预览截图及个人微信二维码已从仓库移除，改为原创 Brand01 几何底图 `assets/anyvia-badge.png` 与公开占位二维码并重新生成 `main/passport_badge_image.c`、`main/passport_qr_images.c`；界面默认文字已改为中性标识（`Anyvia` / `Owner`）。下文带日期的历史阶段记录仍保留其原始时间点边界，不代表本轮已重新烧录实机。

> 2026-09-13 主线整合增量：独立网络编译单元与授权失效缓存清理已通过 C3 构建和生产 LVGL UI 回归，本次整合未烧录。下方实机/“正式版”记录只对应其当时已刷制品，不能代替当前 main 增量的实机证据。

FoloToy AI Passport 独立 ESP32-C3 固件。BSP 从 [FoloToy 官方仓库](https://github.com/FoloToy/ai-passport) 固定版本引入，来源 SHA 在 `components/bsp/UPSTREAM`，保留 MIT 许可。实际构建使用本项目已有 ESP-IDF 5.5.5；上游参考为 5.5.3，组件声明兼容 5.5.x。

## 实现范围

- 官方 BSP 的 240×320 ST7789P3、三按键 ADC、原生 Wi-Fi，未启用 BLE。
- 编译自身 `main/octo_network.c`，保留现有配对、token、Activity、quota 与回复协议；`OCTO_NATIVE_WIFI` 选择 C3 Wi-Fi 与本机动作确认，C3 NVS 初始化异常时也不会自动擦除出厂 NVS。
- 独立小屏界面：配对、用量窗口、事项、可滚动详情、操作确认、已读/关闭/固定回复。
- 未知用量、过期窗口、离线和等待采样状态保留；同一网关的固定回复仅到测试收件箱。
- 上下键切换用量窗口或事项，确定进入；长按确定返回。详情上下滚动、确定进入操作菜单，再次确认才提交。
- 详情超过本地文本容量时禁用操作并要求电脑完整查看，避免在不完整内容上确认。

配对等待时按上键取消；取消后按中键重新连接。设备保存凭据并认证成功后显示“配对成功”，
按中键进入首页。若取消与电脑批准同时发生，请在电脑上核对授权状态，已保存的凭据不会因
取消被静默删除。上述配对交互增量目前只做了主机模拟检查，真机验证仍待执行。

此版本未实现语音、文本键盘、SD 音乐/照片、圆屏交互。C3 无 PSRAM，不能照搬 Tab5 的 480 KB PCM 缓存；语音需要另行设计有背压的流式录音与上传。用量最多 8 个账号、每账号 6 个窗口，事项缓存沿用网络层的 16 条与 32 KB WS 帧上限；大规模数据需要进一步做网关分页/设备资源预算，不能视为无限容量终端。

## 本次实物与恢复

2026-09-12 枚举并通过 esptool 确认：ESP32-C3 revision 1.1、8 MB XMC Flash，序列号 `<redacted-passport-serial>`。当时端口 `/dev/cu.usbmodem101`；每次都须重新按序列号确认，不能认端口名。`usbmodem1101` 是运行金庸游戏的 Tab5，本次未刷写它。

原完整 Flash 在仓库本机忽略目录 `backups/ai-passport-20260912/original-8MB.bin`，8,388,608 bytes，SHA-256：

`502ab032298a2001dd4852fe400f3d5accb358e4be515a32a257d5821dd16eff`

备份可能包含出厂身份与个人配置，仅本机保存。`partitions.csv` 与该备份的完整分区表逐项一致。保护 `cardid@0x356000 + 0x4000`，保留全部出厂资源分区。本次更新应**只写 app@0x10000**，不写 bootloader/table/NVS/资源，不执行 `erase-flash`。

## 构建

在本目录执行，避免 `idf.py -C` 与相对 `-B` 产生错误构建目录：

```sh
export IDF_PYTHON_ENV_PATH="$HOME/.espressif/python_env/idf5.5_py3.12_env"
source "$HOME/.espressif/esp-idf-v5.5.5/export.sh"
idf.py -B build-device -D SDKCONFIG=build-device/sdkconfig \
  -D 'SDKCONFIG_DEFAULTS=sdkconfig.defaults;build-device/device.defaults' build
```

设备 Wi-Fi、网关 URL、唯一 device id 在忽略的 `build-device/device.defaults` 中准备，勿提交。新设备请用自己的配置。`dependencies.lock` 固定本次实际解析版本。默认配置不带凭据。

构建后在仓库根目录验证针对本机备份的应用和分区：

```sh
python3 firmware/ai-passport/tools/check_image.py \
  --build-dir firmware/ai-passport/build-device \
  --backup backups/ai-passport-20260912/original-8MB.bin \
  --backup-sha256 502ab032298a2001dd4852fe400f3d5accb358e4be515a32a257d5821dd16eff
```

## 前版状态与验收（2026-09-12 19:21，已由下方多表盘版替代）

已完成 app-only 刷入与正式网关配对。首次实物反馈“很多框框、UI 不完善”后，修正两项直接原因：LVGL 内置精简字库缺字；默认卡片样式将正文设成深色，导致深色背景上难以辨认。新增 OFL Noto 16px / 2bpp 字库，逐字核验 7,543 字符、0 缺字。

同步改进：大号配对码与用量数字、用量条、长账号名单行滚动、明确离线/未知状态、固定底部提示、操作逐行高亮、二次确认与取消、详情滚动及超长内容禁用操作。配对页、事项、用量、操作、确认、断网和各空态共 17 个状态由同一份生产 `octo_ui.c` + 相同 LVGL/字库进行 host 离屏渲染与检查。离屏图为合成数据，不是实机照片。

- 最终 C3 构建 PASS；app 2,004,368 bytes，SHA-256 `1087883883fed69600c6e2db555146473fe1d45d63232a5e499ac7ea4c5fbdcc`。
- 应用写入 `0x10000..0x1f9590`，esptool exit 0，`Hash of data verified`。未写 bootloader、分区表、NVS 或出厂资源。
- 再次读回身份分区，SHA 与原始备份完全一致。
- 实机启动日志：显示/按键初始化成功；Wi-Fi 成功；约 5 秒后凭保存的 NVS token 自动认证成功；收到 4 个账号的真实 quota，事项同步 0 条。
- 连续观察 120.04 秒：仅本次打开 USB 产生的一个初始复位标记，无额外复位、panic、abort、stack overflow 或内存分配失败标记。网络启动时 free heap 63,344 bytes，非运行全程最低余量。
- Tab5 兼容构建 PASS，网关/契约/用量 121/121 PASS，沿用本次相同共享网络候选的结果；未刷写 Tab5。
- Host 检查 PASS：7,543 字形、二次确认之前不提交、取消不提交、远端移除使详情退出、超长内容禁用操作、底部提示边界；17 页已渲染查看。

本地证据：`backups/ai-passport-20260912/flash-ui-fixed.{log,json}`、`ui-fixed-runtime.{log,json}`，固件构建 `build-device/ui-final.{log,json}`，离屏图 `build-ui/contact-sheet.png`。证据日志和含 NVS 的备份只在本地忽略目录保存。

尚未验证：修正版肉眼观感与面板颜色、真实三按键短/长按及滚动手感、由实物按键提交已读/关闭/回复的端到端结果、长期运行与大规模数据内存预算。用户已外出，不将 host 模拟按键结果冒充物理体验通过。语音未适配。

本次用 `.env.ai-passport`（本地忽略、0600）启动原 Octoooo 数据库的网关，端口 8788；健康检查 200。运行身份在 `logs/ai-passport-gateway-20260912.session.json`。8787 是 YoUsage；原 `.env` 未改。服务保留供设备使用。

## 重跑 UI 检查

先完成一次 IDF 依赖解析，在本目录执行：

```sh
cmake -S tests -B build-ui -DCMAKE_BUILD_TYPE=Debug
cmake --build build-ui -j 8
(cd build-ui && ./ui_check)
```

Host 用真实 LVGL/生产界面代码，BSP/队列替身仅用于确定性输入与离屏绘图；不包含实际 ADC、电气或面板验证。测试输出 PPM 图，可用 Pillow 转为 PNG。Release 构建不应被用于本检查，断言必须启用。

本次未 commit/push；其他任务既有改动保留。

## 多来源用量首页设计与实机验证（2026-09-12 20:49）

目标：让 240×320 工牌成为一眼可读的口袋用量仪表。首页一屏最多四个来源，降低标题、连接提示和操作说明的视觉权重，保留真实数据与未知/过期状态。详细信息通过确定键进入，事项移到长按确定。

设计约束：黑石灰 `#11151B` 为底、雾白 `#E6E9EE` 为字、青瓷 `#79D6C0`、鸢尾 `#AAA0ED`、杏黄 `#E8BC78`、湖蓝 `#78B8E6` 表示不同来源。Noto 16px 负责来源名/中文，Montserrat 20/32px 负责环内数字。四个表盘直接排在屏面，去掉重复卡片和大段说明；只对选中来源给轻微背景提示。颜色编码固定，不用于伪造健康或完成状态。

每个账号保留独立一项；概览取该账号当前已知且未过期窗口中已用比例最高的一项，并标实际窗口时长，点击后看完整窗口。没有可靠值显示 `--`，旧值明确标旧且降饱和。不把不同周期合并求和，不绘制没有历史数据支撑的趋势。

布局比较：四行条目便于精确阅读，但视觉更像缩小的管理后台；四表盘更契合透明工牌作为随身小物件的趣味。采用四表盘，控制装饰，避免把表盘再套进四个厚边框卡片。只有一到两个来源时放大/居中，三到四个为紧凑阵列，超过四个分屏。


交互：上下键选择来源，确定进入该账号窗口详情，详情内上下切换窗口，确定返回概览；长按确定切换事项。相同 provider 的多个账号保留独立表盘并编号。12px 小字库负责辅助信息，未知值显示 `--`，过期值标“旧”。

最终验证：

- Host：25 个生产 LVGL 界面状态检查通过，覆盖 0/1/2/3/4/8 来源、第二屏、移除来源、窗口选择、确认/取消、字体和边界；7,543 个主字库字形无缺字。最终四来源离屏预览：`build-ui/four-sources-final.png`（合成数据，并非实机照片）。
- 首次多表盘真机候选暴露 `sys_evt` 栈保护重启，故障地址解码为 `snprintf` / `_svfprintf_r`。修正为网络回调只在 BSP 锁内更新状态，50ms LVGL timer 消费刷新标志，避免在小栈系统事件线程排版。故障日志保留在 `backups/ai-passport-20260912/dials-runtime.log`。
- 修正版构建与 app-only 写入通过，写入 Hash verified；app 2,035,328 bytes，SHA-256 `02a99f8042390af2f5a8e51df1e52ff89d6483105a0013ac14fea8c11d01ffbc`。只写应用，读回 cardid SHA 与原始备份一致。
- 真机连续观察 120.17 秒：只有打开 USB 的初始复位，无额外复位、panic 或分配失败标记；4.731 秒自动认证，4.745 秒收到真实 quota 4 账号。网络启动 free heap 63,140 bytes，不代表全程最低余量。
- 证据：`build-device/dials-deferred-build.{log,json}`、仓库 `backups/ai-passport-20260912/flash-dials-deferred.{log,json}`、`dials-deferred-runtime.{log,json}`。

仍待用户实物确认面板观感、真实按键手感；长期稳定性与实际事项提交未在此次两分钟观察中验证。本次未 commit/push。


## 轨道仪设计候选（2026-09-12）

第二次实物反馈后，首页改为一体化同心轨道仪。色板：深空 #070B12、冰白 #EAF7FF、离子青 #52E5EA、紫晶 #B69AFF、琥珀 #FFCB70、玫红 #FF84B5。四条轨道分别对应下方四行来源，颜色和顺序一一匹配；百分比和周期同屏保留。Montserrat 数字、Noto 来源名和说明。标题与辅助信息左对齐，轨道共用中心，来源左/数字右对齐。相比四卡片，视觉重心统一。不使用随机波形或假趋势；在线灯慢呼吸，数据环保持静止。

轨道仪候选已完成 app-only 刷入与真机观察。最终 app SHA-256 `ef9205ce3ef7a1dc5a34ab765afb3545e08b7827bd8e7c2b74fa5610911b00d6`；Host 25 状态、主字库 7,543 字形和来源文字/数字边界检查通过。实机观察 120.12 秒，无额外重启或错误标记，自动认证并收到真实 4 账号 quota；cardid 读回与原始备份一致。在线指示灯采用 3.2 秒呼吸周期，数据环不随动画变化；选中环加粗并对应左侧索引标记。证据：`build-device/orbit-build.{log,json}`、仓库 `backups/ai-passport-20260912/flash-orbit.{log,json}`、`orbit-runtime.{log,json}`。仍未验证实物按键手感和长期稳定性；未 commit/push。

## 三面板交互（2026-09-12）

首页去掉品牌、在线灯与常驻操作说明，扩大轨道和来源索引。主面板顺序为关于/时间 → 用量（默认）→ 事项；短按上下切换，到两端停止，确定进入详情或从关于返回用量。用量详情上下遍历账号的全部窗口，确定回用量；事项详情上下切换事项，确定回事项，长按上下滚动长文，长按确定进入操作菜单，操作仍需二次确认。

网络层仅投影 unread 事项。通过比较新列表 ID 识别新未读；只在主面板自动切到事项，重复同步不抢焦点，详情及确认过程不打断。关于面板显示品牌、连接状态、日期时间，明确北京时间 UTC+8，未取得有效时间时显示等待校时，不显示 1970 年。日期时钟每分钟刷新。

三面板最终候选构建/刷入通过，app SHA-256 `b08cbb780167fbe5b215b1af5d8bee8ea84cd6c4c1a060c80eda23d77705869c`。Host 27 个界面渲染以及面板端点、详情返回/切换、新未读识别、重复同步抑制、阅读保护、操作确认检查通过。实机观察 120.19 秒，无额外重启/崩溃，自动认证并同步 4 账号用量；身份分区校验一致。日志：`build-device/panels-build.{log,json}`、`backups/ai-passport-20260912/flash-panels.{log,json}`、`panels-runtime.{log,json}`。真实未读到达及物理按键仍未端到端验证，时钟界面仅 host 渲染验证；不把合成测试当实物验收。未 commit/push。

## WangYixiao 个人名牌（2026-09-12）

新增全屏 BADGE 面板，顺序为关于/时间 → 个人名牌 → 用量（默认）→ 事项。用量按上一次进入名牌；名牌确定或向下返回用量，向上进入关于。新未读在名牌上同样触发事项切换。无自动轮播，保持佩戴展示。

视觉采用用户指定《全职猎人》奇犽主题：银发、冰蓝眼神、电光、深蓝底，底部仅放用户提供的昵称 WangYixiao，不添加虚构身份或签名。原始生成插画在 `assets/killua-badge.png`，生产 LVGL 离屏预览在 `assets/wangyixiao-badge-preview.png`。`tools/generate_badge.py` 仅缩放/转换为 240×320 RGB565 C 常量，153,600 字节图像驻留 flash，不在 RAM 中解码整张 PNG；重跑依赖 Pillow。设计原图和预览不作为字体许可证内容。

## 个人卡片第二版（2026-09-12，替代独立关于页）

按实物反馈去掉满版电光，角色缩小并右置，左侧/底部留白；昵称使用 16px 左对齐署名，时间使用 20px，日期和页脚使用 12px。名牌与关于合并为单页，主导航是个人卡片 → 用量（默认）→ 事项。卡片上键停留，下键或确定回用量。时间/日期采用北京时间，校时前显示等待校时；底部 4px 状态点青灰表示连接、琥珀表示离线，无按钮和常驻提示。新未读切换行为保持。

第二版原画 `assets/killua-badge-v2.png`、生产代码离屏预览 `assets/wangyixiao-badge-v2-preview.png`。保留第一版素材，转换脚本当前使用第二版。没有新增个人身份字段或虚构签名。

第二版最终构建与 app-only 刷入通过，app SHA-256 `fb6f6270432cf95aa092d292a9da748148ea01ef19f5177dfadf2454e78f90fd`；28 个 host 界面渲染及导航、文字边界检查通过。实机观察 120.08 秒，无额外重启/崩溃，自动认证并同步 4 账号用量；身份分区保持一致。证据：`build-device/badge-v2-build.{log,json}`、`backups/ai-passport-20260912/flash-badge-v2.{log,json}`、`badge-v2-runtime.{log,json}`。用户确认第一版图片能够实物展示；第二版观感仍以实物为准。未 commit/push。

第三版细调：时间前使用项目 `web/favicon.svg` 同心圆/四向短线几何的 18px 品牌图标；底部 `Octoooo / UTC+8` 替换为用户指定个人描述 `Just AI`，内部北京时间逻辑保持。预览 `assets/wangyixiao-badge-v3-preview.png`。构建和 28 状态 host 检查通过，app-only 写入 hash verified；真机观察 60.04 秒，自动认证、4 账号 quota，无额外重启或崩溃；cardid 不变。app SHA-256 `cea7a2005f44f0aff452078a0d74ba9e6213fc1ac491bb61bf041f88711ed6d3`。证据文件前缀 `badge-v3-build`、`flash-badge-v3`、`badge-v3-runtime`。未 commit/push。

## 等待反馈（2026-09-12）

真实等待超过 300ms 才显示细线短轨道，约 1.8 秒一圈。本地切页/缓存详情不加人为延迟。首次连接或首次 quota 同步用居中小提示；15 秒仍未完成则停止转动，保留切页能力。后台 quota 采用推送，没有客户端等待请求，因此不编造采样进度。

用户提交后保留事项内容，底部显示等待网关确认，隐藏重复状态文字与操作说明。12 秒未确认或连接中断时停止动画并提示“尚未确认”，允许返回浏览，但不重复提交。队列满/未认证/明确未发送可再次操作；传输结果未知时保留未确认状态，不自动重试。已读/关闭以对应事项的服务端状态变化确认；固定回复新增 request_id，必须与 reply.accepted 中的 request_id 和 activity_id 一致才结束等待。确认提示约 1.8 秒后收起，不显示虚构百分比。

新增 Passport 专用 `octo_wait.h` 回调，共享网络代码通过 OCTO_NATIVE_WIFI 条件编译接入。没有改动 Tab5 UI。Host 35 个渲染状态与延迟、超时、错误确认、重复提交保护、明确未发送恢复检查通过；Passport 与 Tab5 构建通过；gateway/contracts/quota 121 项测试通过。等待画面 `build-ui/waiting-contact.png` 使用合成事项；未把模拟 ACK 当成实物提交验收。

等待反馈候选最终 app SHA-256 `e127080418310f26263d33a934c7c5f025c93f223033e4ad80a31439c1dada09`；app-only 写入 hash verified，身份分区一致。真机连续观察 120.3 秒，无额外重启/崩溃，自动认证及 4 账号 quota 同步通过。证据：`build-device/wait-build.{log,json}`、仓库 `backups/ai-passport-20260912/flash-wait.{log,json}`、`wait-runtime.{log,json}`。真实事项提交、超时与恢复仍仅 host 模拟覆盖，未声称物理端到端通过。未 commit/push。


## 等待画面卡死修正（2026-09-12，覆盖上一节运行结论）

用户实物指出 loading 静止。重新检查 `wait-runtime.log` 发现反复 task_wdt，PC 解码为 `lv_draw_sw_mask.c:1096` 的 `LV_ASSERT_MALLOC(cir_x)`，24KB LVGL 独立池耗尽后断言停留。上一轮摘要过滤漏掉 watchdog，因此“无异常”结论撤回；原始日志保持，纠正记录为 `backups/ai-passport-20260912/wait-runtime-review.json`。网络连通不代表显示正常。

修正采用 LVGL 支持的 CONFIG_LV_USE_CLIB_MALLOC，直接由 ESP-IDF 系统堆分配，不再保留不足的独立池。主机默认渲染检查同样使用 C allocator；额外受限池重现模式 PASSPORT_MEMORY_CHECK / PASSPORT_MEMORY_KB=24 和 40 均触发分配断言（主机 64 位对象成本不等同 C3，不能用其绝对值替代设备预算）。测试模式的断言会 abort，避免静默死循环。

真机新增 LVGL timer 心跳、REFR_READY 计数和 loading 角度日志；观察脚本同时判定 watchdog、动画角度变化、刷新计数变化和 loading 退出。修正后连续 120.08 秒：spinner 143/286/66/215/357 度、refreshes 8/22/36/50/64；4.667 秒取得 4 账号 quota，后续 wait=0；110 秒再次 quota 更新 refreshes 从 76 到 77。无看门狗/额外重启；运行 free heap 约 75.6KB、最大连续块 55,296 bytes。名牌/其他事项的大规模内存仍不以该空事项运行替代。

最终 app SHA-256 `2d954c1a0242980ad9e31d6340afcf2b41a2c0d388a51576abfddad073c8bee2`，app-only 刷入 hash verified，身份分区一致。证据前缀 `wait-heap-final-build`、`flash-wait-heap`、`wait-heap-runtime`；35 状态 host 检查通过。未 commit/push。


## 全页视觉整理（2026-09-12）

逐页覆盖用量概览/详情、名牌、事项/空态/长文、操作/确认、配对、等待/超时/失败。轨道圆心下移到 y=130，外围刻度顶部约 22px；多屏页码移入中心留白。其余主标题统一 x=18/y=20，正文 x=18/w=204；去掉详情页大块卡片底色，已连接状态不重复占一行，离线/错误保留。用量详情明确来源/账号、数字、细用量条、周期/重置说明层级；动作选中以细侧线和低亮底色表示。名牌图和 Just AI 保留。

辅助字体统一 12px，两行说明保持底部安全距离。12px 字库补齐到与 16px 相同的 7,543 字符，修复动态账号小字缺字；长标题单行省略、账号可滚动。确认页保持取消路径、超时提示仍明确未确认。用户按键后收起旧成功提示，避免覆盖下一步说明。

Host 38 个生产代码渲染通过，全部已视查；新增轨道顶距、用量数字/条/说明不重叠、提示框文本不越界、页脚边界，以及无窗口/极长来源/长确认标题检查。两套字体各 7,543 字符无缺字。渲染图 `build-ui/polish-all.png` 覆盖首 35 页，`build-ui/polish-edge.png` 为新增 3 个边界态。Host 不替代面板肉眼和真实按键。固件 app 2,562,032 bytes，仍在 3MB 应用分区内。

全页整理版最终 app SHA-256 `a31fafd6a07111e0e69a9b1853dcb2677e2dd75fcabc96cb6a464a04c4569c95`。app-only 写入及身份分区核验通过；真机连续观察 120.15 秒，spinner 角度/刷新计数推进，真实 4 账号 quota 到达后 wait=0，UI 心跳持续，无 watchdog/额外重启。构建日志 `build-device/polish-build.{log,json}`，运行证据为仓库 `backups/ai-passport-20260912/flash-polish.{log,json}` 与 `polish-runtime.{log,json}`。未把全部页的 host 渲染当成全部页的真机按键验收。未 commit/push。


### 2026-09-12 自动息屏与语音核查

当前已刷入待机候选，应用 SHA-256 `03516c9e23cf37bfd34b8572bd03d0e9fedf1326cd5c6467fbcbae2555fd6ea3`。仅写入 0x10000 应用分区；旧应用全分区备份 `backups/ai-passport-20260912/before-idle-app-partition.bin`，cardid 回读保持原校验和。未 commit。

- 个人卡片在线小点每 4 秒一次 1 秒局部呼吸；离线保持静态。
- 无按键 30 秒，背光在 800ms 内由 65% 降到 12%，停止装饰动画；90 秒背光为 0，暂停 LVGL display refresh timer，延后界面排版，继续接收并缓存网关更新。
- 任意按键 PRESS 立即唤醒，恢复并刷新页面后点亮；该手势的 click/long/double 被消费，避免顺带执行操作。渐暗状态下按键正常导航并恢复亮度。
- 这是联网息屏，不是 MCU deep sleep；按键轮询和网络仍运行。未测量电流或续航增幅。现有 BSP 仅提供电量/电压，没有可靠插电状态接口，因此插电和电池供电均使用同一超时策略。
- 息屏时新事项不自动切走个人/用量页面；原详情被远端移除等必要状态修正仍保留。

验证：`build-device/idle-build.{log,json}` 构建与 38 个 LVGL 渲染检查通过；新增超时、渐暗、暂停刷新、睡眠期缓存更新、首次唤醒、长按/双击防误操作、tick 回绕检查通过。`backups/ai-passport-20260912/observe-idle.log` 记录真机 165.23 秒：30.742 秒 idle=1、90.701 秒 idle=2，之后至 161 秒 refreshes 恒为 80，无崩溃、watchdog 或重复启动。实体按键唤醒在此段观察中未发生，尚待人工确认。

项目语音状态（本次源码及配置核查）：Tab5 有 16kHz/16bit 单声道录音、分片上传和识别草稿 UI；网关支持 audio.begin/chunk/end 与外部 `OCTO_STT_COMMAND` 转写。`tests/audio.test.ts` 7 项通过，使用测试识别命令，不代表真实 ASR 服务验收。当前 `.env` 和 `.env.ai-passport` 均未配置 STT。Tab5 有提示音和 WAV 音乐播放，未发现文字转语音/助手回复播报链路。Passport 仍编译 `octo_audio_unavailable.c`，语音输入和播放未接入；本轮没有扩展音频功能。Tab5 录音缓冲依赖 PSRAM，不能直接搬到无 PSRAM 的 C3。


### 2026-09-13 个人卡片电量

已刷入应用 SHA-256 `e1c34c86795a9c913cc9e3b7d054ce93cc1be5490e90091b8ecf3693f876a5e1`，2,582,416 bytes。个人/关于卡片右上角显示 12px 百分比与 18×10px 细线电池，常态灰蓝、<=20% 琥珀色，0% 与未知 `--` 分开显示，无充电标记。

`main/octo_power.c` 在独立 4096-byte 栈任务中复用 BSP I2C 总线，每 30 秒读取 CW2017 工作状态和 SOC；只读已有 profile，不执行驱动中的 profile 重写。休眠或读取错误显示未知。UI 回调只缓存更新，息屏不恢复刷新。

`build-device/battery-build.{log,json}` 构建通过；保留 38 个页面渲染及待机检查，新增 100/58/20/0/-1/255 电量场景，已视觉检查 `build-ui/battery-review.png`。`backups/ai-passport-20260912/observe-battery.log` 真机连续 120.21 秒读到 93/94/95/95%，30.747 秒渐暗、90.748 秒息屏后 refreshes 保持 80，无 watchdog/崩溃。实机串口验证的是电量读取和运行，不替代个人页照片与实体按键验收。cardid 回读校验未变，前版应用备份 `before-battery-app-partition.bin`。未 commit。

音频容量核查：8MB 总 Flash 不等于可直接填满音乐；当前 `audio` 分区为 0x80000（512KiB），现有资源未覆盖。按纯数据计算，16kHz/16bit 单声道 PCM 为 32,000 bytes/s，512KiB 约 16.4 秒；32/64 kbit/s 压缩音频约 131/65.5 秒，尚未扣除封装及文件系统开销。MIDI 存音符事件，需要软件合成器和音色；适合简易 chiptune/八音盒短旋律，不是现成音频解码器可直接播放的格式。Passport 此轮只新增电量，未实现音乐播放器。


### 2026-09-13 电量内置、页面动效与唤醒八音盒

当前正式应用 SHA-256 `c4393be52c29d46b71f5eab3b2686fec3f365caabe071f98665ddbb15553fd46`，2,741,376 bytes；3MiB 应用分区仍有 404,352 bytes。只刷应用，cardid 校验未变。前版应用分区备份 `backups/ai-passport-20260912/before-motion-app-partition.bin`。未 commit。

- 电池扩大为 36×20px，12px 百分比在内部居中，低透明度填充保证 100%/0%/未知均可读。
- 个人卡片六处稀疏漂浮星光，姓名平移入场；用量环按来源依次扫入并保留真实文字值，光点沿 250 度可视轨道运行，避开下方文字；事项三点交替，配对两点汇合；详情游走细线；操作选中下划线；确认琥珀细线呼吸。入场位移 480ms，装饰更新约每 80ms，避免整屏透明层。
- 渐暗后装饰停止并避免重复写相同样式；90 秒暂停显示刷新。唤醒手势被消费，刷新原页后播放一次音效；下一次按键 PRESS 停止音乐。开机不播放。
- 当前音效是 12 秒原创八音盒 `Blue Hour`，**不是坂本龙一作品**。推荐候选为《Merry Christmas Mr. Lawrence》八音盒版，但尚无用户指定音频文件，未将平台预览当作可嵌入素材。生成源为 `tools/generate_wake_music.py`；生产素材 `assets/wake_musicbox.adpcm` 为 96,000 bytes 的 IMA ADPCM（初始 predictor/index=0，低 nibble 在前）。试听为 `assets/wake_musicbox-preview.wav`。原始 PCM 192,000 样本，重建 SNR 31.4dB。
- 音频独立任务以 1KiB PCM 缓冲输出，播放时优先级 6，避免动画抢占导致供数延迟；结束关闭 codec/I2S，首次播放后保留驱动资源以便再次打开。录音/STT/TTS 仍未接入 Passport。BSP 本地补丁见 `components/bsp/LOCAL_CHANGES.md`。

验证：`build-device/motion-release-build.{log,json}` 通过全部原有界面/待机检查，并新增八页各四个动画时点、电量文字在图标内、渐暗不刷新、唤醒只播一次及再次按键停止、C 解码器 192,000 样本逐一对照。视觉图 `build-ui/motion-pages.png`。

真机诊断 `OCTO_PASSPORT_SELFTEST=ON` 仅在临时固件启用，自动切换八页，不发送事项操作。初版基本运行通过，但 12 秒音频被动画拖到约 15 秒、渐暗仍重复刷新；已修正。`observe-motion-diag2.log` 连续 150 秒：完整播放 96,000 bytes、11,987ms；重新打开 codec 后取消于 16,128 bytes、2,014ms；两次 ESP_OK；渐暗后 refreshes 1292 保持不变；无崩溃/看门狗。该测试验证供数、驱动状态和并发运行，听感及实体按键唤醒仍待用户确认。

随后 `OCTO_PASSPORT_SELFTEST=OFF` 重新构建，nm 确认两个诊断入口未链接，刷入正式版。`observe-motion.log` 连续 120.07 秒：真实电量 97%，5.343 秒四账号同步，约 30 秒渐暗后 refreshes 608 不变，90 秒息屏，无诊断日志、开机音效、崩溃或 watchdog。正式版此轮无实体唤醒事件，不把诊断触发声称为实键验收。


### 2026-09-13 动效收敛与数值同步（当前）

当前正式应用 SHA-256 `e7a859c513479587a4a1e129c012a6b9c5c118d08139f5a6601c0a4cd6657415`，2,741,104 bytes。上版保存在 `backups/ai-passport-20260912/before-refined-app-partition.bin`，仍仅写应用分区并回读校验 cardid。未 commit。

个人卡片改为 11×11px 十字星芒、入场一次亮起，随后在固定位置缓慢明暗变化，不再漂移。用量主页底轨先显示，彩环按每条 110ms 错峰、650ms cubic ease-out 展开，约 980ms 后全部静止，移除轨道光点。用量详情数字和进度条共享 900ms cubic ease-out，从 0.0%/空条增长到真实目标；进入同一详情页下的另一个账号或窗口也重播。后台普通数据更新不从零重启；未知值保持 `--`，动画完成后准确显示一位小数。取消账号名自动循环滚动、正文平移，以及其他页面的游走/呼吸装饰，保留必要的连接 loading。

验证：新增单调增长、数字/条同步、准确终值、同页窗口切换重播、未知值保持、主页/详情入场后无持续刷新检查；原有界面、字体、待机和音频解码检查均通过。视觉图 `build-ui/refined-motion.png`，详情 35.8→57.5→73.4% 时点已检查。真机诊断 `observe-refined-diag.log` 连续 150 秒通过八页、音频并发、再次播放/停止及待机，完整音效 11,988ms。随后关闭诊断选项重新构建，nm 确认诊断入口不存在，刷入正式版；`observe-refined.log` 再观察 120 秒通过用量同步、渐暗和息屏，无崩溃/watchdog/开机音效。实体按键手感和听感仍以用户体验为准。


### 2026-09-13 阅读微光、个人页默认入场与六秒音效（替代上一版）

正式应用 SHA-256 `6df7fbaa33429348cbf9e22464f10d6508c502fdc54e14e8e2f986c627981a2b`。仍仅刷应用分区，cardid 回读一致；前版备份 `backups/ai-passport-20260912/before-calm-app-partition.bin`。未 commit/push。

开机默认个人页，背光以 1.2 秒 ease-out 从 0 渐亮到 65%；首次事项同步不抢走个人页，后续新事项保留原有行为。息屏唤醒保留原页，以 600ms 渐亮。阅读用量时固定环和详情进度条以六秒周期轻微明暗变化，位置、文字和真实读数不动；详情仍先完成 900ms 数字与条同步入场。渐暗后停止装饰变化。

原创 Blue Hour 缩为六秒并重新收尾，音源峰值 11,000→14,000，codec 音量设置 38→55；48,000 bytes ADPCM 解码为 96,000 样本，SNR 31.9dB。仍不是坂本龙一作品。开机静音，唤醒播放，下一次按键停止。

Host 界面/待机检查、首次个人页与渐亮、阅读微光不改读数、未知值保持及全部解码样本对照通过；正式构建关闭 selftest，nm 确认诊断入口未链接。`build-device/calm-{diag,release}-build.{log,json}` 保存构建证据。真机诊断 `backups/ai-passport-20260912/observe-calm-diag.log` 连续 150.18 秒通过八页切换、完整音效 5,986ms、重开 codec 后取消 2,013ms，两次 ESP_OK。正式版 `observe-calm.log` 连续 120.06 秒，确认个人页渐亮、四账号同步、30 秒渐暗、90 秒息屏，无额外复位、崩溃或 watchdog。此轮未观察到实体唤醒按键，音量听感仍需实物判断。

替换音乐可先用 [yt-dlp](https://github.com/yt-dlp/yt-dlp#usage-and-options) 提取所选视频音轨，再截取六秒。以下第 30 秒只是示例起点，按目标旋律调整；想要八音盒音色应选择八音盒演奏版本，普通截取不会把钢琴转换成八音盒。

```sh
brew install yt-dlp ffmpeg
yt-dlp --no-playlist -x --audio-format wav -o 'source.%(ext)s' 'VIDEO_URL'
ffmpeg -ss 00:00:30 -i source.wav -t 6 -af 'afade=t=in:d=0.15,afade=t=out:st=5:d=1' -ar 16000 -ac 1 -c:a pcm_s16le wake.wav
```

`wake.wav` 是待编码/嵌入的输入文件，以上命令不会自动替换设备固件。此次未执行视频下载或安装上述工具。


### 2026-09-13 酷拉皮卡、慢速动效与 45 秒录音（当前正式版）

已刷入 SHA-256 `f46af8512dfbec79106a7d71c44bddba83ff1ec6eb9244324daff3430f706c6b`，3,005,776 bytes；3MiB 应用分区剩余 139,952 bytes（约 137KiB）。仍仅写 app，cardid 回读一致，不改工厂资源。前次正式版应用分区备份 `backups/ai-passport-20260912/before-youtube-app-partition.bin`；本次刷写前的临时诊断备份为 `before-kurapika-app-partition.bin`。未 commit/push。

个人页换成新生成的酷拉皮卡西装插画，金发、火红眼和右手锁链；沿用原留白与信息布局。造型方向参考王位继承战篇；[集英社第 39 卷说明](https://www.shueisha.co.jp/books/items/contents.html?isbn=978-4-08-885174-7) 确认当前船内继承战情节，插画为新创作，不宣称复刻最新一话。原画 `assets/kurapika-badge.png`，生产代码离屏图 `assets/kurapika-device-preview.png`；图像仍占 153,600 bytes RGB565，没有扩大运行时图像内存。

所有视觉动画速度约减半，业务超时及按键响应不变：星芒周期 9s，用量微光 12s，环每条 220ms 错峰/1.3s 展开，详情数字和条 1.8s 同步入场；开机渐亮 2.4s、唤醒 1.2s、渐暗 1.6s；姓名入场、连接状态灯和 loading 旋转也放慢。30 秒进入渐暗、90 秒息屏不变。

音乐采用用户指定视频的原曲 00:45–01:30，45 秒，修正原命令在第 6 秒后静音的问题，改为末尾两秒淡出。普通录音直接转换为设备格式，不做八音盒音色处理。详见 `assets/WAKE_MUSIC.md`。

验证：Host 构建与实际 LVGL 页面/边界/待机/渐亮检查通过，720,000 个解码样本逐个对照通过；检查生产离屏个人页的眼睛、锁链、姓名和状态栏。首次 host 检查发现测试仍按旧 800ms 渐暗判断，已改为新的 1600ms 并通过重跑。`build-device/kurapika-diag-build2.{log,json}` 与 `kurapika-release-build.log` 是构建证据。真机诊断 `backups/ai-passport-20260912/observe-kurapika-diag.log` 175.17 秒，完整播放 360,000 bytes / 44,984ms、重开 codec 后取消 16,128 bytes / 2,012ms，两次 ESP_OK；八页、并发、渐暗和息屏通过。关闭 selftest 后重新构建，nm 确认无诊断入口，再刷正式版；`observe-kurapika.log` 120.26 秒通过个人页渐亮、真实四账号同步、待机和电量，无额外重启、崩溃/watchdog 或开机音效。此轮未观察到实体唤醒按键，自动诊断不替代实体按键与听感判断。总体 runner `build-device/kurapika-delivery.{log,json}` 退出 0。

语音容量判断：当前 Passport 尚未接入语音输入。16kHz/16bit mono PCM 每秒 32,000 bytes，流式上传可按 4–8KiB 分块和有界队列设计，通常无需把整段录音存 Flash；需要计入 DMA、任务栈、网络背压/重试和新增代码。Tab5 当前整段缓存依赖 PSRAM，不能直接移植。正式版日志采样 free heap 约 60KB、largest block 40KiB；诊断播放时 free heap 约 46.7KB、largest block 34KiB，均不是全程最低值或语音余量保证。保留约 137KiB 代码空间可作为起点；未来若不够，应在备份并核查资源分区后调整音乐位置/长度，不能把未验证工厂音频分区当空闲覆盖。本轮未实现语音或改分区。


### 2026-09-13 音乐不中断导航修复

移除普通 PRESS 停止音乐的处理。唤醒后上下切页、确定进入用量详情均继续播放；双击确定键停止且不导航；播完或息屏仍停止。此前章节中的“下一次按键停止”由本节替代。新增实际 UI 按键队列回归：唤醒→个人页→用量→详情不中断、不重播，双击确定仅停止且保持页面，原有待机和 720,000 样本解码检查通过。

`build-device/music-nav-build.log` 正式构建通过，诊断入口未链接；仅刷应用，刷前备份 `backups/ai-passport-20260912/before-music-nav-app-partition.bin`，cardid 校验一致。`build-device/music-nav-delivery.json` runner 退出 0，`backups/ai-passport-20260912/observe-music-nav.log` 记录正式版 120 秒联网/同步/待机检查通过。导航音频行为由 host 按键回归验证，此段串口观察未发生实体唤醒，不声称完成实体按键复现。未 commit/push。


### 2026-09-13 柔和亮屏与延迟音乐（当前）

开机和唤醒统一使用 1800ms smoothstep S 曲线背光，从零缓起、平顺收尾；导航不再强制取消渐亮并跳到 65%。只调整背光，不增加全屏透明缓冲。唤醒后的音乐延迟 500ms 调用播放器（实际听到还含 codec 启动时间与音频淡入），开机仍静音。双击确定可取消待播音乐或停止正在播放的音乐；息屏清理待播状态。

Host 实际 UI 队列检查通过：499ms 未调用播放、500ms 调用一次，导航保留当前亮度与渐亮状态，双击取消待播后不会补播，曲线单调并准确结束于 65%；原有回归及全音频解码检查通过。`build-device/soft-wake-build.log`、`soft-wake-delivery.json` runner 退出 0。仅刷应用，刷前备份 `backups/ai-passport-20260912/before-soft-wake-app-partition.bin`，cardid 校验一致；正式版 `observe-soft-wake.log` 120 秒联网/同步/渐亮/待机检查通过。实体唤醒手感及实际声响延迟未由此串口观察验证。未 commit/push。


### 2026-09-13 主线整合

Tab5 r6 已切换 `/v2/sync/snapshot` 分页与观察投影；Passport 保留自身网络实现及既有 WS 协议，避免引入其尚未实现的分页 UI/HTTP 依赖。共享类型头仍来自 Tab5，两个固件分别构建验证。本文此前实机与制品记录均为历史证据，不等于此次合并后的重新刷机验收。


### 2026-09-13 流水光泽与音乐完成后渐暗（当前正式版）

已刷入 SHA-256 `23818a0cc9c35cba5f79ce264a6229ce36172493bb570b6d436dca98d14606c6`，3,007,712 bytes，应用分区余 138,016 bytes。仅写应用，cardid 校验一致，前版备份 `backups/ai-passport-20260912/before-flow-app-partition.bin`。未 commit/push。

入场统一使用 smoothstep 曲线，个人页姓名下方和事项标题下方新增两条浅色流线；用量环与详情条沿真实已填充范围呈现 12 秒周期细微流光。人物、文字与终值稳定；星芒降低亮度，移除初入场强亮。渐暗停止装饰刷新，不新增全屏透明缓冲。离屏视觉核对 `build-ui/flow-review.png`。

唤醒后保留 500ms 延迟音乐。无操作时等当前一遍自然完成，再完整播放一遍，然后渐暗；其后 60 秒息屏。通过播放器成功完整播放计数判定，不按固定 90 秒猜测。播放过程中操作会从当前一遍重新计数；双击确定取消待播或停止音乐，并恢复无音乐的 30 秒渐暗/90 秒息屏。冷启动仍静音并使用无音乐超时。播放失败不会无限重试最后一遍。

Host 回归通过入场、流光范围、准确数值、字体/布局、停止装饰、延迟音乐、导航不中断、双击取消及完整音频解码；新增完成事件驱动的两遍等待、第二遍中操作重新计数、渐暗后息屏检查。旧测试直接跳转待机时间的 fixture 已明确置于无音乐状态，音乐等待单独验证。`build-device/flow-host3.{log,json}`、`flow-diag-build.log`、`flow-release-build.log` 保存证据。

诊断固件用注入按键通过实际 UI 队列模拟唤醒（不是用户实体按键），真实 codec 完整播放两遍，八页切换无业务提交。`backups/ai-passport-20260912/observe-flow-diag.log`：两遍各 44,988ms / 360,000 bytes / ESP_OK；第二遍结束于 102,582ms，102,602ms 渐暗，162,643ms 息屏。观察脚本中的 physical_wake_observed=True 只表示匹配到 wake=key 日志，本轮来源是诊断注入，不能作为实体按键证据。随后关闭诊断重建，nm 检查诊断入口未链接，刷正式版；`observe-flow.log` 120 秒联网、真实用量/电量、静音开机、渐暗与息屏通过，无额外复位或崩溃。`build-device/flow-delivery.json` runner 退出 0。视觉舒适度仍需实物体验确认。


### 2026-09-13 语音模拟交互正式刷入

当前应用 SHA-256 `e56e6e033f5e8beee823cdc9b001e0d3befba0ca49ead41eb6870b432f7fc364`。基于其他会话已整合的 `16f1856` 重新构建，保留其文字显示修正。正式版关闭全部诊断入口，仅写应用，cardid 读回一致；刷前应用备份 `backups/ai-passport-20260912/before-voice-resume-app-partition.bin`。本次未新增 commit。

个人页长按确定进入并开始模拟聆听，松开后思考约 1.6 秒，展示示例转写约 2.8 秒，再逐字显示三页示例回复。回复自动翻页；上下键手动翻页会暂停自动翻页，长按下键恢复；按住确定可继续下一轮，长按上键返回个人页。短于 350ms 提示重试，最多按住 15 秒。新增 BSP 松开事件；唤醒手势仍被消费，不会顺带进入语音。进入模拟聆听时停止音乐，取消待播和音乐待机计数。

这是明确标注的本地模拟：不采集麦克风、不做真实 STT、没有文本键盘、不提交或发送真实事项。现有 ES8311 BSP 提供录音读取接口，但 Passport 尚未接入有界流式上传，原 Tab5 录音缓存依赖 PSRAM；核查时网关 .env/.env.ai-passport 未配置 STT。因此按用户授权交付完整模拟交互，不声称真实识别或助手回复。

`build-device/voice-resume-build.{log,json}` 当前源码 Host 界面/分页/多轮/短按/超时/退出和原有回归通过，正式构建退出 0、nm 确认诊断符号不存在。此前 `backups/ai-passport-20260912/observe-voice-diag.log` 160 秒以注入按键在真实硬件验证聆听、松开、思考、转写、自动/手动翻页、继续回复、退出和待机；不等于实体按键或真实麦克风验收。最终 `observe-voice-resume.log` 正式版连续 120 秒运行、认证/用量、电量和待机检查通过，无诊断自运行或额外重启/崩溃。`build-device/voice-resume-flash.json` runner 退出 0。实体按住/松开手感仍需用户体验确认。


### 2026-09-13 录屏预演：全页语音、真实音量、HITL 与历史返回（当前）

正式应用 SHA-256 `f23e40f5a4d7a679e5e5645d030042b697fe84002b20aeb2e52e2b11ffe08938` 已 app-only 刷入，cardid 回读一致。当前应用刷前备份 `backups/ai-passport-20260912/before-history-app-partition.bin`。保留其他会话整合代码，本轮未 commit/push。

全部业务页面长按确定进入语音，松开后继续；语音页继续提问也使用长按，HITL 的短按确定仅确认选择，不触发录音。息屏唤醒手势仍被消费，需要亮屏后再次长按。原事项详情的操作菜单改为双击确定进入，菜单内双击确定返回。语音长按上返回进入前的原页面。

聆听时实际读取 ES8311 麦克风 PCM，按去直流后的平均绝对幅度计算音量并平滑驱动波纹。由已有音频 worker 串行处理音乐/麦克风，取消音乐后才打开麦克风；每块 512 样本，最长约 16 秒保护，不保存、不上传音频。松开、退出均停止采样。麦克风错误有明确提示，不伪造幅度。真实转写和任务查询仍未接通，内容是用户指定录屏剧本，画面保留低调“交互预演”标记。

首轮文字为“请你帮我查看当前正在进行中的任务有哪些”。思考、转写后进入人工确认：全部进行中／需要我处理／最近更新；上下选择，短按确定后继续对应的三页回复。逐字显示、自动翻页、手动上下翻页、长按下恢复自动及继续追问均保留。

任务页没有真实未读时展示三条预设历史任务；有真实未读时长按下进入历史。历史详情上下查看，确定或长按上返回任务页。从历史进入语音后长按上返回原历史详情。预设任务不写入真实事项列表，不发送业务动作。视觉走查图 `assets/recording-walkthrough.png`。

验证：Host 全八个原业务页面的长按入口、麦克风幅度注入、HITL 三选项切换/短按确认、翻页/继续、历史浏览与准确返回、真实业务操作隔离通过；逐页渲染检查文字边界。`build-device/history-host.{log,json}`、`history-diag-build.log`、`history-release-build.log` 为本地证据。真机诊断通过注入按键走查聆听→松开→思考→HITL→确认→翻页→继续→退出，以及任务→历史→语音→返回历史→任务→个人页。三次真实麦克风读取 23,040 / 33,792 / 31,232 样本，均 ESP_OK，音量范围各 1–100；此证据证明采样和幅度变化，不等于人声识别或实体按键手感验收。诊断后关闭所有 selftest 入口重建并刷正式版，`observe-history.log` 连续 120 秒联网/真实用量、电量、待机通过，无自运行诊断、额外复位或崩溃；`build-device/history-delivery.json` runner 退出 0。录屏美感不作“完美”保证，用户实物操作仍是最终体验确认。


### 2026-09-13 隐去预演字样、退出语音恢复音乐

按用户录屏要求，移除设备界面全部“预演”标记，任务/回复仍为预设内容，不代表真实查询或转写；麦克风仍只用于本地音量波纹。长按上返回原页面后，延迟 500ms 从头恢复音乐，同时重新设置音乐待机计数；当前一遍结束后再播一遍才渐暗，延续既定规则。再次进入语音会取消待播音乐并停止播放。

正式应用 SHA-256 `9193c4d09ace108379537523144ec2848945e494dd32efe8293c1bcd7a6e666f`，已 app-only 刷入，cardid 校验一致；刷前备份 `backups/ai-passport-20260912/before-resume-music-app-partition.bin`。Host 新增退出后 499/500ms 与快速重入取消检查，原有导航/HITL/历史/音频回归通过。真机诊断确认退出后恢复、完整播放两遍（44,986ms / 44,985ms），第二遍结束后进入渐暗；诊断按键为程序注入。正式版关闭诊断重建后再刷入，`observe-resume-music.log` 120 秒运行与待机检查通过。`build-device/resume-music-delivery.json` runner 退出 0。未 commit/push。

### 2026-09-13 个人页参考布局

- 原酷拉皮卡图片和 RGB565 资源逐字节保持不变；时间改为左上 32px，日期包含星期，右上电量图标与百分比独立排列。
- 底部姓名、Personal AI Passport、双股流光、长按说话及翻页提示分层排列；星光峰值透明度由 100 增至 210，保持 9 秒缓慢周期。
- 实际 LVGL 渲染见 `assets/personal-layout-preview.png`；主机交互回归、正式固件编译通过。仅更新 app 分区，刷写前保留原 app 备份，cardid 校验不变；120 秒串口观察通过连接、用量同步、电量、界面心跳和渐暗/息屏检查。
- 固件 SHA256：`41926bb2061bc2ecc8a9558b98a7960870d7c7a677641d8b72b5e0feb19ada8f`。真机视觉舒适度仍待用户体验；未 commit。

### 2026-09-13 夜海背景与中心揭幕评估

- 图片背景替换为夜海，保留人物形象和构图；原始 `kurapika-badge.png` 保留，新资源 `kurapika-night-sea.png` 经原转换脚本生成相同大小 153600 字节 RGB565。生成式编辑为视觉保持，不承诺人物像素完全一致。实际 UI 见 `assets/night-sea-preview.png`。
- 实测圆形柔边遮罩：逐行版本 1800ms 仅 6 次刷新；改为 4 行条带后仅 7 次刷新，完成耗时约 2069ms。未达到自然流畅要求，已移除该实验并重新刷入原有 1800ms 柔和淡入版本，音乐仍延迟 500ms。此结论针对已测试方案。
- 最终版本主机交互回归、正式固件编译、120 秒设备连接/电量/待机检查通过；app-only 写入，身份区校验不变。固件 SHA256：`66bfbccd871eb2d2a006caae662e460e4dca90eff941453a24773cf8e26b1894`；未 commit。

### 2026-09-13 安静停留

- 根据实体屏幕反馈去除个人页双线流光、星光闪烁及连接点呼吸；用量总览和详情取消循环扫光/透明度变化，保留首次进度增长与亮屏淡入。任务页和语音交互动效保持原行为。
- 原有主机交互回归通过；新增个人页 16 秒停留无动画重绘断言，用量总览入场后停止重绘断言通过。实际 LVGL 渲染见 `assets/quiet-pages-preview.png`。
- app-only 更新且身份区校验不变；正式固件 120 秒串口观察通过连接、用量同步、电量、界面心跳及渐暗/息屏，无崩溃。审美取舍是去除不理想的循环，并非证明硬件不能实现任何优雅循环。
- SHA256：`91ae04f74a8a6b44eeec3cdc14d6d63b1721636a4380a0471d770a7d0783b4ff`；未 commit。

### 2026-09-13 首次开机自动音乐

- 首次开机也安排亮屏 500ms 后播放；音频任务在 UI 初始化之前建立，避免延迟播放请求早于工作任务。沿用当前播放加一遍完整重播后渐暗的空闲规则。
- 主机回归检查开机 499ms 不播放、500ms 单次触发、不重复请求、两遍完成后渐暗；原有语音退出恢复音乐、导航和待机检查通过。
- 正式固件 app-only 更新，身份区校验不变。175 秒串口观察通过：复位启动后无按键自动完整播放两遍，每遍 360000 字节、ESP_OK，随后渐暗与息屏。该证据为刷写复位启动，物理断电重开及主观听感仍由用户体验确认。
- SHA256：`536524664e545ad7a544c96fb83b4abd4d43a4697acd5564e5128171c1c8fc8f`；未 commit。

### 2026-09-14 多皮肤、设置/关于与开发者二维码（当前正式版）

正式应用 SHA-256 `6fff41b7c5c899a359fad12e0c027657e116debfa00a93744a628d7c00047577`，3,121,056 bytes；3MiB 应用分区余 24,672 bytes（约 24KiB，分区预算已临界）。仍仅写 app@0x10000，cardid 刷前/刷后回读 SHA 均为 `a99791b9…4a84`，与出厂备份一致；刷前应用分区备份 `backups/ai-passport-20260914/before-skins-app-partition.bin`。未 commit/push。

- 顶层导航变为个人卡片 → 用量 → 任务 → 设置循环（个人卡片上键仍停留；既有 host 断言中“任务页下键停留”相应更新为进入设置）。设置四行：皮肤（A 夜海星轨 / B 晨雾纸感 / C 点阵独白循环，立即生效）、休眠时间（30/60/90 秒/常亮，渐暗 T、息屏 3T、常亮关闭定时，唤醒手势语义不变）、唤醒音乐（开/关，gate 全部待播与待机重播路径，打开时试听一次）、关于。
- 关于页含设备信息（任意键返回）与开发者介绍。开发者页：WangYixiao / @octoooo、固定个人介绍、确定键循环 微信→GitHub→官网 二维码、底部 GitHub/官网两行小字；长按上逐级返回。
- 皮肤系统是单一 `theme_t` 常量表（底色/文字/来源色板/行卡片/动效开关），换肤只重设既有控件样式并重渲染，不复制控件树。A 逐色保持原视觉；B 纸白底 + 白圆角行卡片 + 低饱和来源色；C 纯黑底 + 白字 + 单一红色强调，`hard` 皮肤下视觉入场缓动直接到位（背光渐亮不属于视觉动效，三肤一致）。
- 名牌页在三套皮肤下仍共用夜海照片底图（无浅色替代插画，已知取舍）；C 皮肤下 LVGL 9 无点阵字体，用红黑配色 + 硬切近似。
- 皮肤/休眠/音乐三项持久化到独立 NVS 命名空间 `octocfg`（`cfg_load/cfg_save`，UI 先于网络层启动故自行幂等 `nvs_flash_init`；布局异常不擦除，恢复策略仍归网络层），绝不触碰 cardid 与 `octoooo` token 命名空间。
- QR 资源：`tools/generate_qr_firmware.py` 从 `assets/qr/*-styled.png` 提取三肤一致的 384px 白底方卡区域，缩放为 128×128 RGB565，三张共 98,304 bytes 驻留 flash（`main/passport_qr_images.c`）；外框圆角/描边按皮肤用 LVGL 样式绘制。微信码保留彩色点阵原样，白底黑码可扫性由生成脚本的白底占比断言保护。
- 新增字符串全部落在既有 GB2312 字符集内，字库文件未变；font_check 两套字体各 7,543 字符 0 缺字。

验证：

- Host（本机 Xcode CLT 缺席，`tests` 改用 pip 版 zig cc 在 `build-ui-zig` 构建；原 `build-ui` 缓存保留）：`ui_check` 全部既有断言通过，并新增顶层循环导航、皮肤 A→B→C→A 即时重渲染与持久化计数、C 硬切弧值即到位、休眠 30/60/90 秒 T/3T 边界与常亮、音乐开关 gate（关闭时唤醒静音、打开试听）、关于两级菜单、设备信息任意键返回、开发者 QR 三向循环与页脚边界断言；14 个新页面渲染拼图 `assets/skins-contact.png`（合成数据，非实机照片）已逐页视查无溢出无遮挡。
- 构建：`build-device/skins-build.log`（正式版，`nm` 确认无 selftest 符号）、`skins-diag-build.log`、`skins-build.json`（check_image 分区表与出厂逐项一致）。
- 真机诊断（注入按键，非实体按键）：设置页走查、皮肤 A→B→C→A 实际写入并恢复、关于/开发者页与 QR 循环完成，日志 `backups/ai-passport-20260914/skins-diag-runtime.{log,json}`，150 秒无崩溃/watchdog，开发者页渲染时 free heap 约 22KB。
- 正式版 `backups/ai-passport-20260914/skins-runtime.{log,json}` 连续 175 秒（RTS 复位完整开机）：boot 时 `config loaded skin=0 sleep=0 music=1`（NVS 持久化读回生效）、约 5.1 秒自动认证、5 账号 quota 两次同步、开机音乐两遍各约 45 秒 ESP_OK 后进入渐暗、继而息屏；无额外复位/崩溃/watchdog。运行 free heap 约 27.5KB、最大连续块 7,680 bytes（较上一正式版约 37KB 下降，无分配失败；后续功能需先评估堆预算）。
- 刷写证据：`backups/ai-passport-20260914/flash-skins.log`（首刷）、`flash-skins-diag.log`、`flash-skins-final.log` 均 Hash verified 且只写 0x10000；cardid 回读 `cardid-{before,after,final}-skins.bin` 三份一致。

未验证/已知取舍：实体按键手感与换肤实物观感（含二维码实机扫码）未由本轮断言；设置项在 NVS 的跨重启保持由 boot 日志 `config loaded` 间接验证（诊断轮写入、正式轮读出）；B/C 皮肤下名牌照片底未换；息屏唤醒的实体按键操作本轮未发生。

### 2026-09-14 完整皮肤布局候选（尚未更新真机）

按 `web/design-demos/passport/passport-unified.html` 完善皮肤切换。此前的正式版仅替换色板、共用人物背景与几何布局；本候选增加 `main/passport_skin_layout.h`，共用业务状态和既有控件，独立配置三套布局：

- A 夜海：保留酷拉皮卡背景，环形用量中显示当前所选来源与实际百分比，深色操作面板、环形聆听和思考动画。
- B 晨雾：浅色个人卡、圆形 W 头像、横向用量卡片、白色任务和回复卡片；语音柱状幅度、胶囊 HITL 选项；确认页上下选择“取消／确认”，短按确定才执行选中项。
- C 点阵：点阵时间与电量、文字个人页、点阵用量环与分段进度、反白任务行、编号操作和红色语音强调；入场直接到位。

用量／任务页上下先选择条目，到列表边界再切换顶层页面；详情上下滚动，长按上逐级返回。任务双击确定先读取对应详情，再显示操作菜单，不自动提交业务动作；截断内容保留禁止操作的限制。音乐、休眠配置和原有语音返回行为继续复用；皮肤选择仍在原 `octocfg` 保存。语音文本与 HITL 回复仍是既有预设流程，真实麦克风只用于本地幅度，不表示接通语音识别。

适配取舍：不移植浏览器大面积模糊和持续全屏动画，保留此前取消个人／用量停留循环的选择；用量数字来自实际数据，不照搬示例中的随机跳数。B/C 个人页采用参考中的头像／文字构图，A 保留人物。新增控件只创建一次，切肤复用；实际堆余量及流畅度待真机验证。

验证：`build-device/skin-layout-release-final.{log,json}` 为主机断言与正式固件构建结果。主机直接运行 LVGL，覆盖 A→B→C→A 的 13 个页面、6 个语音阶段、每套 3 选项×3 页完整回复，以及列表选择、详情滚动、异步读取后操作菜单、B 取消不提交、渐暗后 C 分段进度不退回实心条。既有音乐延迟、待机、设置、字体、ADPCM 与业务操作回归同时运行。实际渲染对照图 `assets/skin-layout-preview.png` 使用合成测试数据，不是真机照片。正式构建关闭 SELFTEST；分区／尺寸检查结果见 `build-device/skin-layout-image-check.json`。

设备验证未完成：预期 Passport USB 序列号为 `<redacted-passport-serial>`，本轮准备刷写时仅发现另一台 ESP32 `<redacted-tab5-serial>`。设备身份检查在读写前停止，没有刷入任何固件，也没有改动设备配置。`tests/device_exercise.c` 已准备三皮肤 36 场景与麦克风／HITL／返回走查，仅显式 SELFTEST 构建启用；它临时切肤后恢复原选择，不写 NVS。连接正确设备后仍需运行真机诊断，再刷入关闭诊断的正式应用；实体按键手感、视觉和跨重启切肤保持尚未验收。未 commit/push。

### 2026-09-14 完整皮肤真机交付补验

用户重新连接原 Passport 后，USB 序列号 `<redacted-passport-serial>` 核对通过，上述候选现已完成 app-only 真机更新。刷前应用备份 `backups/ai-passport-20260914/before-skin-layout-diag-app-partition.bin`；诊断与正式版均仅写 `0x10000`，写入校验通过，cardid 回读 SHA 均与原备份一致。

- 诊断：`skin-layout-diag-runtime.{log,json}`（备份目录）记录三肤 36 个页面场景、3 次聆听／HITL／翻页／返回；真实麦克风读取 22,528 / 21,504 / 21,504 样本，均 ESP_OK。110 秒无崩溃、watchdog 或分配失败；诊断临时切肤后恢复原 B 皮肤，不写 NVS。按键是程序注入，页面完成日志不代替实物视觉验收。
- 正式版：关闭 SELFTEST 后重新构建，主机回归通过且无诊断符号。固件 SHA256 `dd4f2eeb6d1b0583ff4b1727d29a4b27cf00b077adc3a1bfd57b43023a1bbf34`，3,129,232 bytes。`skin-connected-final-deliver.json` runner 退出 0；`skin-layout-final-runtime.{log,json}` 连续 175 秒通过联网、用量同步与 UI 心跳检查，无诊断、自发复位或崩溃。
- 启动读取 `skin=1 sleep=1 music=1`，保留用户配置；无需按键，音乐完整播放两遍，分别 45,003 / 44,988ms、360000 bytes、ESP_OK。正式运行 free heap 约 23.9–24.3KB，最大连续块 7680 bytes。该观察证明复位开机播放，未代替物理断电重开测试或长期内存稳定性测试。

实体按键手感、三肤实物观感和扫码仍由用户体验确认；没有声称自动走查构成独立验收。未 commit/push。

### 2026-09-14 三肤逐页视觉精修

逐一查看三套皮肤的 13 个页面、6 个语音阶段及每套 9 个回复页面的实际 LVGL 渲染，截图使用主机合成数据，不是真机抓屏。图集 `assets/skin-polish/{0,1,2}-{0,1,2,3}.png`；个人页对照 `assets/skin-polish/personal.png`。

晨雾改为统一纸面：去掉个人页外卡、头像圆底和提示胶囊，W、姓名、说明左对齐；用量、任务、设置、操作菜单仅选中项保留淡绿底，详情与语音正文移除白色外卡并恢复阅读宽度。加深晨雾辅助文字与来源色；点阵辅助字提亮，个人页提示改为中文。三肤设置值保留右侧内边距，任务详情标题不再与正文重复；两处预设回复改写换行以避免句号孤行。保留夜海人物、原交互、待机和音乐策略，不增加循环装饰动画。

主机原有回归、逐页边界、A→B→C→A 样式恢复均通过；新增晨雾头像／提示无底色检查。诊断程序在原设备完成三肤 36 场景及三次麦克风／HITL／返回，未发现崩溃；该轮因没有收到 quota sync 日志，runner 退出 1（`skin-polish-diag-deliver.json`），不能称整轮通过。Wi-Fi 与认证成功，UI 诊断完成；漏同步原因未确定。

关闭诊断后正式构建通过，app-only 刷入，身份区回读 SHA 不变，备份 `backups/ai-passport-20260914/before-skin-polish-diag-app-partition.bin`。正式观察 175 秒认证、用量同步、心跳通过，无诊断、自发复位或崩溃；`skin-polish-final-deliver.json` 退出 0。开机音乐两遍分别 44,986 / 44,988ms，ESP_OK；保持 `skin=1 sleep=1 music=1`，free heap 约 24.1–24.3KB、最大块 7680。固件 SHA256 `74c7aa217cbb7396862a41c0736c626c39695062b33512a6a99b61adfa20346d`。实际视觉舒适度、实体按键和长期稳定性仍以用户体验为准；未 commit/push。

### 2026-09-14 用量合并、设置扁平化与音乐整倍数休眠

三肤用量统一为每屏四个 agent，每项名称下并列两个窗口的周期、百分比和独立进度，保留 stale／未知提示，不合并不同账号或相加百分比。超过两个窗口显示 `+`，其余窗口仍可在详情查看；A/B 为横向条、C 为点阵。重新从个人／任务页进入用量复位到首个 agent，详情返回保留当前选择。实际 LVGL 合成数据渲染见 `assets/quota-settings/`。

屏幕根层显式清除圆角和边线。用户实拍的全屏外沿圆角未在软件绘制中找到对应项，可能属于屏幕开口／面板边缘；不声称固件移除了实体边框。

设置一页五项：皮肤、休眠、音乐、设备信息、开发者介绍；取消可达的“关于”中间菜单，隐藏设置与信息页底部操作说明。开发者固定一页微信码和原 GitHub／官网文字，任意短按或长按返回设置；不再翻二维码。旧 ABOUT 枚举仅为内部兼容诊断场景保留。

休眠索引保持 0/1/2/3，含义改为 45/90/180 秒/常亮。有音乐时当前遍计入 1/2/4 遍，用户操作重新开始计数，目标遍数播完渐暗；常亮持续重播。无音乐按 T 渐暗，沿用 3T 息屏。新增对应档位完成数、常亮、重入用量首项、平铺设置与介绍任意键返回断言；原有语音、业务、字体和音频回归通过。

诊断版完成 36 场景、三次麦克风／HITL／返回，无崩溃，但未收到用量日志，`quota-settings-diag-deliver.json` 退出 1；这一未明原因保留。关闭诊断的正式版 app-only 更新、身份区校验一致；备份 `backups/ai-passport-20260914/before-quota-settings-diag-app-partition.bin`。正式观察 175 秒收到两次 5-agent 同步，无崩溃／诊断自运行，`quota-settings-final-deliver.json` 退出 0。读取用户原配置 `skin=0 sleep=1 music=1`，两遍音乐 45,015 / 44,988ms 完成后渐暗，free heap 约 23.5KB。45/180/常亮未逐档做完整时长真机观察，相关计数仅主机断言。

正式固件 SHA256 `48202caa8b4ee4d3d88e39b1e993449a966badc106c83a6d59cdcb0ee66393ef`。未 commit/push。

### 2026-09-14 真实语音助手：边录边传与网关识别

本节取代上文“语音模拟”“录屏预演”中预设转写与回复的描述；按键手势、音量波纹、退出恢复音乐、三肤与休眠规则不变。协议见 `docs/contracts/voice-assistant.md`，新设备接入见 `docs/profiles/voice-assistant-onboarding.md`。

- 链路：长按确定开始，ES8311 以 16kHz/16bit 单声道采集，写入 8KB 静态 StreamBuffer；网络任务每 1600 字节 PCM 编成一帧（静态 2400 字节帧缓冲）经 WebSocket `audio.begin/chunk/end` 边录边传，不在 RAM 中保存整段 WAV/base64。松开结束，网关识别后回 `audio.result` 与 `assistant.reply`，屏幕按真实转写和回复分页。长按上取消：发送 `audio.cancel`/`assistant.cancel`，返回原页面并恢复音乐。按住不足 350ms 显示“太短”，不上传。
- 共享 C 适配层 `firmware/shared/octo_assistant/` 负责 conversation/turn 关联、帧构造和迟到结果丢弃；设备只做按键、采集、显示和音频互斥。需要确认的动作（如标为已读）显示目标与选项，默认停在“取消”，短按确定才提交，结果以服务端 `assistant.action_result` 为准。等待超过 45 秒按超时失败。
- 资源：用量缓存降为 8 个账号（`OCTO_QUOTA_MAX_ACCOUNTS=8`），每份快照从 19,176 降到 9,672 字节。采集缓冲 16KB、帧 4KB 的首版曾导致 free heap 最低约 1KB、TCP 写入 EAGAIN 和断线，已按上述尺寸收紧。codec 打开后丢弃前 128ms（4 块），实测建立瞬态约 80ms、接近满幅；不丢弃时静音判定失效，whisper 会输出幻觉文字。
- 转写只在显式 SELFTEST 构建中以 `voice text=` 输出；正式版不打印转写，网关日志只记录字节数、时长、状态和耗时。本次诊断日志中的转写已脱敏。

验证（app-only，每次刷写前核对 MAC `<redacted-passport-serial>`，cardid 回读 SHA 前后一致，esptool hash 校验通过；回滚源 `backups/ai-passport-20260914/before-voice-diag-app-partition.bin`）：

- 主机：`ui_check` 18 项 PASS（含语音多轮、短按、取消、确认默认值、迟到结果、三肤文字边界）；网关与共享适配层合约测试随全量 vitest 通过。
- 诊断 #1：暴露上述堆耗尽问题。诊断 #2：3 轮采集字节数等于上传字节数，无溢出，识别耗时 336–1242ms，但转写为提示词回显或字幕署名幻觉。诊断 #3：临时抓取网关收到的 WAV 做客观分析（分析后已删除），格式、字节数与时长一致；除开头瞬态外只有约 100 RMS 的底噪，没有语音能量。当时 Mac 输出音量为 6/100，`say` 播放的测试语音基本传不到麦克风，所以自动 TTS 回合不能代替真人语音验收。
- 诊断 #4（镜像 `662b3d1e25715140b36c4e92a4a38eceeeca744356b314067bd12bb56f98c286`，含瞬态丢弃，网关已加幻觉拦截）：
  - 音量峰值由 100 降为 40（语音轮）和 16（静音轮）；
  - 上传 209,920 / 209,920 / 80,896 字节，均等于采集量，无溢出；
  - 语音轮 0 和静音轮按 `empty_transcript` 如实失败，语音轮 1 识别出不清晰的 4 字文本，回复“没听懂”，短按显示“太短”；
  - 流式期间 free 约 37.5–38.2KB，最大块 18,432，历史最低 21,804；
  - 用量同步 5 个 agent，无 panic、watchdog 或分配失败。
- 正式版：关闭 SELFTEST 的镜像 SHA256 `a2dcdabc4263ede5453d99815ea7e854ec09ffc4e35d52ec84b03b719395047e`，3,141,664 字节，nm 中 selftest 符号为 0；app 分区 0x300000 仅剩约 4KB，后续新增功能要先做资源或分区评估。
  - 已 app-only 刷入，MAC 核对通过，cardid 前后一致，hash 校验通过。
  - 连续观察 175 秒：认证成功，收到语音能力状态，用量同步 2 次（5 个 agent），开机音乐两遍 45,003 / 44,987ms 均为 ESP_OK。
  - 日志中没有诊断自运行、转写输出、panic 或 watchdog；free heap 约 47.2–47.7KB，最大块 21,504。
  - 证据：`backups/ai-passport-20260914/voice-release-runtime.{log,json}`、`flash-voice-release.log`。

尚未验收：
- 真人语音的识别准确度与验收问句；
- 真实来源任务查询：当前设备为 legacy 查询授权，库中也没有来源任务观测，“进行中任务”会如实回答未授权；
- 真机上对真实事项的确认/取消；
- 实体按键手感。

未 commit/push。

### 2026-09-14 真实任务查询与网关重启后重连

- 发现并修复重连缺陷：`esp_websocket_client` 1.8 默认在 WebSocket 正常关闭握手后退出任务、永不重连；网关 17:40 正常重启后，原 `a2dcdabc…` 能 ping 通但数分钟不回连。源码现设 `.enable_close_reconnect = true`，并把 `WEBSOCKET_EVENT_CLOSED` 按断线处理（清认证、投影与语音轮次）。当前源码主机 `ui_check` 全部 PASS（该检查不编译网络层）。
- 已 app-only 刷入正式版 SHA256 `88aaaab15a5fc8d8915e74f6cbcf78f13eebf1f161ac553f7b25081efa19ff63`（3,141,680 bytes，分区余 4,048 bytes，check_image 与出厂布局一致，selftest 符号 0）：刷前 MAC 核对 `<redacted-passport-serial>`，刷前应用分区备份 `backups/ai-passport-20260914/before-reconnect-app-partition.bin`，写入 hash verified，cardid 刷前/刷后 SHA 均为 `a99791b9…4a84`。日志 `flash-reconnect-release.log`、`reconnect-release-runtime.{log,json}`。
- 真机验证（串口打开会复位设备，以下均发生在复位后的同一次运行内）：连接中网关 SIGTERM 正常关闭 → 设备 `网关断开，正在重连`、`Reconnect after 2000 ms` → 约 2 秒后 `已安全连接`，其间无重启标记；owner 替换授权使会话失效同样 2 秒内重连，并收到 `quota sync accounts=5`。180 秒观察无 panic/watchdog/分配失败、无 selftest，空闲堆约 47.3–47.9KB，最大块 17–28KB。
- 网关：`source_keys` 可写来源身份 key，覆盖授权后才出现的 Claude Code 会话；已授权但来源从未上报时回复“无法确认”，不再可能被读成“没有任务”；新增 `octo sources list`、`octo devices query-grant`（先预览再 `--apply`）。8788 网关 17:40 以新代码重启，重启前备份 `backups/20260914T094041323Z-b681cc65`。
- owner 同意后（18:15–18:25）：本机全局 Claude Code 设置追加 async 观测 hook（UserPromptSubmit/PermissionRequest/Stop/StopFailure/SessionEnd，固定来源主机名），只对之后新开的会话生效；Passport 改为显式授权 = 本机 Claude Code 来源身份 key + 当前 15 个用量窗口 key + `webhook` 之后的新事项 + 3 条现有未读事项（供真机确认测试）。首次授权漏写用量 key，设备用量一度变为 0 个账号，已补回并在真机确认 5 个账号。之后新增的用量账号或窗口需要再授权。


### 2026-09-23 可选网关 TTS（未上板）

reply/action_result 已接入共享 presentation HTTP/PCM 播放器，仍受网关默认关闭的偏好和授权控制。录音、断线、投影失效取消当前与待播作业；HITL 尚未接入，无新增形象 renderer。完整路径已在 ESP-IDF5.5.5 链接并通过原分区/cardid 边界检查，尚无板上内存、音质和取消时延证据。

旧 build-device/sdkconfig 保持原样，可能仍为 DEBUG 优化并导致 factory 超限。先激活 ESP-IDF 环境，再执行 `./build-presentation.sh`（可选参数指定独立构建目录）；脚本复制已有配置到0600文件，仅切 SIZE 优化，关闭旧 HTTP init 探针，不烧录。不要为了旧 debug 构建超限先改分区。复核尺寸和原厂备份用 tools/check_image.py；本轮最终证据见仓库 artifacts/tts-avatar-takeover-20260923/passport-image-check.json。

### 2026-09-24 语音页项目/会话目标与自动提交

- 语音页（长按确定进入）新增目标循环：UP/DOWN 短按在「通用助手 → 已授权项目 → 已绑定会话」间切换；目录来自 `GET /v2/agent-input/catalog`，进语音页时拉取一次。
- 项目/会话目标下，按住确定录音走转写轮（`oac_begin_transcribe_turn`，只回文字不产生助手回复），松开后自动 `POST /v2/agent-input/requests`；项目目标附带 `workspace_revision`。通用助手目标仍走原有语音轮次与回复/确认流。
- 新增相位 V_SEND（正在提交）与 V_QUEUED（已排队，4s 轮询请求状态，终态停止，`delivery_unknown` 如实显示不自动重发）。提交失败后长按确定重试复用同一 `request_id`；长按上退出语音页。pending 请求仅存内存，断电后按送达未知处理。
- 体积：新增 esp_http_client/tcp_transport 与项目模式代码后，factory 分区（0x300000，含 cardid 持久区不可挪）曾超限约 68KB。已将 `CONFIG_LOG_DEFAULT_LEVEL` 降为 WARN（INFO 及以下日志字符串不进镜像，约省 190KB），最终镜像 0x2e2580，余 0x1da80（4%）。代价是调试期看不到 INFO 日志，需要时临时改回 INFO 构建诊断版。
- 未上板验证：本机没有连接 AI Passport 实物，以上仅编译与分区检查证据；三键手感与真实麦克风轮次待设备接入后走查。
