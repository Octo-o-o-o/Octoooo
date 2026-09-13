# Octoooo AI Passport

> 2026-09-13 主线整合增量：独立网络编译单元与授权失效缓存清理已通过 C3 构建和生产 LVGL UI 回归，本次整合未烧录。下方实机/“正式版”记录只对应其当时已刷制品，不能代替当前 main 增量的实机证据。

FoloToy AI Passport 独立 ESP32-C3 固件。BSP 从 [FoloToy 官方仓库](https://github.com/FoloToy/ai-passport) 固定版本引入，来源 SHA 在 `components/bsp/UPSTREAM`，保留 MIT 许可。实际构建使用本项目已有 ESP-IDF 5.5.5；上游参考为 5.5.3，组件声明兼容 5.5.x。

## 实现范围

- 官方 BSP 的 240×320 ST7789P3、三按键 ADC、原生 Wi-Fi，未启用 BLE。
- 编译自身 `main/octo_network.c`，保留现有配对、token、Activity、quota 与回复协议；`OCTO_NATIVE_WIFI` 选择 C3 Wi-Fi 与本机动作确认，C3 NVS 初始化异常时也不会自动擦除出厂 NVS。
- 独立小屏界面：配对、用量窗口、事项、可滚动详情、操作确认、已读/关闭/固定回复。
- 未知用量、过期窗口、离线和等待采样状态保留；同一网关的固定回复仅到测试收件箱。
- 上下键切换用量窗口或事项，确定进入；长按确定返回。详情上下滚动、确定进入操作菜单，再次确认才提交。
- 详情超过本地文本容量时禁用操作并要求电脑完整查看，避免在不完整内容上确认。

此版本未实现语音、文本键盘、SD 音乐/照片、圆屏交互。C3 无 PSRAM，不能照搬 Tab5 的 480 KB PCM 缓存；语音需要另行设计有背压的流式录音与上传。用量最多 8 个账号、每账号 6 个窗口，事项缓存沿用网络层的 16 条与 32 KB WS 帧上限；大规模数据需要进一步做网关分页/设备资源预算，不能视为无限容量终端。

## 本次实物与恢复

2026-09-12 枚举并通过 esptool 确认：ESP32-C3 revision 1.1、8 MB XMC Flash，序列号 `4C:11:AE:30:B8:70`。当时端口 `/dev/cu.usbmodem101`；每次都须重新按序列号确认，不能认端口名。`usbmodem1101` 是运行金庸游戏的 Tab5，本次未刷写它。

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
