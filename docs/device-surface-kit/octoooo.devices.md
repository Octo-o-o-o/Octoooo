# Octoooo 设备清单

> 可搜后缀：`*.devices.md`  
> 地位：落地前的覆盖收集，**不是** `docs/02-inventory.md` 的机读投影，也不是 `devices.yaml`。不宣称已持有、已接入或已实测。  
> 日期：2026-09-07。规格来自公开资料 + 本仓已有锚点；未真机量到的 CSS viewport 标 **待核**。  
> 只维护本目录文件，不改产品代码。

配套：[octoooo.layouts.md](octoooo.layouts.md) · [octoooo.fit-priority.md](octoooo.fit-priority.md) · [octoooo.scenarios.md](octoooo.scenarios.md) · [html/index.html](html/index.html)

## 0. 怎么读

- **组**不是 SKU。十分雷同合成一组；几何、输入骨架或刷新物理不同则分开。晚些再决定合并。
- **P0** = 本仓或姊妹仓**已接入 / 已有实验 / owner 盘点已点名且会先落地**。仅出现在参考输入（`docs/00-inputs`）不算 P0。同一盘点 id 尺码未写死时，只给**一组** P0，其余标待核。  
- **P1** = 首期落地很可能碰到。**P2** = 同交互类或家中常见。**P3** = 要覆盖但可后置。**P4** = 考古 / 封闭 / 远期。
- **S0–S4** 是日用适合度，与 P 分开读。人与场景见 [octoooo.scenarios.md](octoooo.scenarios.md)；数字表见 [octoooo.fit-priority.md](octoooo.fit-priority.md)。
- **角色**是呈现用法，不是 `DeviceRole`：`M` monitor · `A` approver（弱端只能 draft）· `I` inputter。
- **布局**指向 `Lxx` 族。多台设备可共用一族；一张 HTML 用 variant / state 表现差异。
- **逻辑点**是 CSS 布局宽，不是物理像素。Android / Harmony / Fire / Windows 未测真机处写待核。

## 1. 角色 × 输入（所有布局共用）

| 角色组合 | 屏上必须有 | 禁止 |
|---|---|---|
| M | 状态、新鲜度、1 条摘要；可有无副作用 ack | 批准钮、自由输入 |
| M+A | 上栏 + 2–3 个大选择 | 把点选写成已执行；弱通道 `side_effect_allowed=true` |
| M+A+I | 上栏 + 选择 + 输入位 | 无输入空间时硬塞键盘 |

| 输入 | 空间代价 | 典型设备 |
|---|---|---|
| none | 0 | 无头、云、纯副屏、LED |
| voice | 中央/底部 PTT，不占打字行 | 手表、圆屏、音箱、跑步中口袋 |
| keyboard | 底栏输入行或实体键 | 电脑、Cardputer、KEY2 |
| voice+keyboard | PTT + 输入行，二者互斥占高 | 手机、Tab5、Desk 平板 |
| camera | 扫码/拍照入口，常叠在 I 上 | 手机、Tab5、CoreS3 |
| file | 附件入口 | 电脑、平板、部分手机 |
| remote | 焦点块，无指针 | TV / 盒子 |
| crown / encoder | 滚动/旋选，少点按 | Apple Watch / M5 Dial |
| keys | 侧键/翻页/BOOT | Oasis、Stick、Cardputer |

## 2. 设备组总表

| id | 组 | 代表 | 平台 | 对角 | 分辨率 | 逻辑/CSS | 比例 | 形状 | 输入 | 建议角色 | 布局 | P |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| C-MBP | MacBook Pro 14/16 | 主力本 | macOS | 14.2/16.2″ | 3024×1964 / 3456×2234 | 1512×982 / 1728×1117 @2x | ~16:10 | 开合横屏 | 键+板+语音+摄 | MAI | L01 | P0 |
| C-MBA | MacBook Air 13/15 | Air | macOS | 13.6/15.3″ | 2560×1664 / 2880×1864 | 13″ 默认约 1470×956；整数 2x=1280×832 | ~16:10 | 同左 | 同左 | MAI | L01 | P2 |
| C-MB13 | 旧 13″ 16:10 | 2016–22 Pro/Air | macOS | 13.3″ | 2560×1600 | 1280×800 @2x | 16:10 | 同左 | 键+板 | MAI | L01 | P2 |
| C-IMAC | iMac 24 | 一体机 | macOS | 24″ | 4480×2520 | 2240×1260 @2x | 16:9 | 固定桌面 | 键+可选板+摄 | MAI / 无人时 M | L01 | P2 |
| C-STUDIO | Studio Display 27 5K | 外接 | 随主机 | 27″ | 5120×2880 | 2560×1440 @2x | 16:9 | 横矩形 | 屏无键；有摄麦 | 随主机；无人 M | L01 | P1 |
| C-27-1440 | 27″ 1440p | 常见外接 | 随主机 | 27″ | 2560×1440 | 常 1x=2560×1440 | 16:9 | 横 | 无 | M | L01 | P1 |
| C-27-4K | 27″ 4K | 外接 | 随主机 | 27″ | 3840×2160 | 2x=1920 或 Looks like 2560 | 16:9 | 横 | 无 | M | L01 | P1 |
| C-32-4K | 32″ 4K | 外接 | 随主机 | 32″ | 3840×2160 | 125–200% 不等 | 16:9 | 更大更远 | 无 | M | L01 | P1 |
| C-XDR | Pro Display XDR 32 6K | 稀有 | macOS | 32″ | 6016×3384 | 3008×1692 @2x | 16:9 | 横 | 无摄无喇叭 | M | L01 | P3 |
| C-UW21 | 34″ 21:9 | 3440×1440 | 随主机 | 34″ | 3440×1440 | 常 1x | ~21.5:9 | 横条/常曲面 | 无 | M 或左工右扫 | L02 | P2 |
| C-UW32 | 49″ 32:9 | 5120×1440 | 随主机 | 49″ | 5120×1440 | 常 1x | 32:9 | 两块 27″ 横拼 | 无 | 双栏 | L02 | P2 |
| C-PORT | 竖屏 27″ | 旋转 1440p/4K | 随主机 | 27″ | 1440×2560 等 | 同物理或缩放 | 9:16 柱 | 竖 | 无 | M | L03 | P1 |
| C-DUAL | 双显示器 | 主工作+副屏常亮 | 配置态 | — | 两套视口 | 各随屏 | — | 两块 | 键鼠在主屏 | 主 MAI / 副 M | L04 | P1 |
| C-SIDE | Sidecar | iPad Pro 当副屏 | iPadOS+macOS | 11/13″ | 见平板 | 横约 1210×834 / 1376×1032 | 4:3 | 平板 | 触+笔；键来自 Mac | 副屏 M，触=draft | L04+L05 | P1 |
| C-MINI-A | Mac mini 无 UI | 家中核 | macOS | 无 | 无 | 无 | — | 盒子 | none | 无 Surface | L39 | P0 |
| C-MINI-B | Mac mini + 外接有人 | 同宿主 | macOS | 随屏 | 随屏 | 随屏 | 随屏 | 外接 | 外接键鼠待核 | MAI | L01 | P1 |
| C-MINI-C | Mac mini + 外接无人常亮 | 同宿主 | macOS | 随屏 | 随屏 | 随屏 | 随屏 | 外接 | 物理可碰、认证弱 | 只 M | L01/L05 | P1 |
| C-WIN1080 | Windows 桌面+1080p | 家中主机 | Windows | 21.5–24″ | 1920×1080 | 100%=1920×1080 | 16:9 | 办公横屏 | 键+鼠；摄待核 | 有人 MAI | L01 | P0 |
| C-FW14 | Framework/14″ Win 本 | 3:2 或 16:10 | Windows | 13.5–14″ | 2256×1504 等 | 150–200% 待核 | 3:2/16:10 | 笔电 | 键+板 | MAI | L01 | P2 |
| C-CLOUD | 云服务器 | ×N | Linux 等 | 无 | 无 | 无 | — | 无 | none | 无 Surface | L39 | P0 |
| C-CLI | SSH/CLI | 已有 pair approve | 字符 | 无像素 | 80×24 起 | 列×行 | 网格 | 终端窗 | 只键盘 | I + A | L34 | P0 |
| I-WEB | 已接入 web-surface | 浏览器挂各宿主 | 随宿主 | — | 随宿主 | 产品 CSS：≤820 底栏 / ≥821 侧栏 | — | 窗 | 随宿主 | 随宿主 | L01/L08（**≠** kit L06/L05） | P0 通道 |

| id | 组 | 代表 | 平台 | 对角 | 分辨率 | 逻辑/CSS | 比例 | 形状 | 输入 | 建议角色 | 布局 | P |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| P-MINI | iPhone mini | 13 mini（Pocket 举例，未持有） | iOS | 5.4″ | 2340×1080 | 375×812 pt @3x | ~19.5:9 | 圆角+刘海 | 单手触+语音+摄 | MAI | L08 compact | P1 |
| P-SE47 | iPhone SE 4.7 | SE 2/3 | iOS | 4.7″ | 1334×750 | 375×667 @2x | 16:9 | Home 键 | 单手 | MAI | L08 se | P1 |
| P-SE40 | iPhone 4″ 遗存 | SE1/5s | iOS | 4.0″ | 1136×640 | 320×568 @2x | 16:9 | Home | 单手 | M/MA | L08 | P4 |
| P-61-NOTCH | iPhone 6.1 刘海 | 12/13/14/16e | iOS | 6.1″ | 2532×1170 | 390×844 @3x | ~19.5:9 | 刘海 | 单手偏 | MAI | L08 notch | P1 |
| P-61-ISLAND | iPhone 6.1 岛 | 15/16 | iOS | 6.1″ | 2556×1179 | 393×852 @3x | ~19.5:9 | 灵动岛 | 同左 | MAI | L08 + L21 | P1 |
| P-63 | iPhone 6.3 | 16/17 Pro | iOS | 6.3″ | 2622×1206 | 402×874 @3x | ~19.5:9 | 岛+常亮 | 单手边缘 | MAI | L08 | P1 |
| P-65-AIR | iPhone Air 6.5 | Air | iOS | 6.5″ | 2736×1260 | 420×912 @3x | ~19.5:9 | 岛 | 偏大 | MAI | L08 large | P2 |
| P-67 | iPhone Plus 6.7 | 16 Plus | iOS | 6.7″ | 2796×1290 | 430×932 @3x | ~19.5:9 | 岛 | 双手 | MAI | L08 large | P2 |
| P-69 | iPhone Max 6.9 | 16/17 Pro Max | iOS | 6.9″ | 2868×1320 | 440×956 @3x | ~19.5:9 | 岛+常亮 | 双手 | MAI | L08 large | P2 |
| P-55PLUS | 旧 Plus 5.5 16:9 | 8 Plus | iOS | 5.5″ | 1920×1080 | 414×736 @3x | 16:9 | Home | 双手 | MAI | L08 | P4 |
| P-AND-NARROW | Android 21:9 窄 | Xperia 10 VI | Android | 6.1″ | 2520×1080 | ~360×840 待核 | 21:9 | 打孔/窄额 | 单手 | MAI | L08 compact | P1 |
| P-AND-STD | Android 20:9 标准 | Pixel 9 | Android | 6.3″ | 1080×2424 | ~412×915 待核 | 20:9 | 打孔 | 单手 | MAI | L08 compact 孔 | P1 |
| P-AND-POCKET | android-tbd 手机桶 | yaml `kind:mobile` | Android | 待核 | 待核 | 待核 | 长条 | 打孔 | 触+语音 | MAI | L08 | P1 |
| P-AND-BIG | Android 6.7–6.9 | Pixel XL / S Ultra | Android | 6.7–6.9″ | 1344×2992 等 | 384–448 待核 | 20:9 | 打孔/微曲 | 双手 | MAI | L08 large | P2 |
| P-AND-OLD-C | 历史 4.6 Compact | Z5 Compact | Android | 4.6″ | 1280×720 | ~360×640 待核 | 16:9 | 大边框 | 单手 | M | L08 | P4 |
| P-KEY2 | BlackBerry KEY2 | 输入文档点名 | Android 8.1 | 4.5″ | 1620×1080 | ~360×540 待核 | 3:2 | 矩形+实体 QWERTY | **实体键一等** | MAI（少虚拟键） | L09 | P3 |

| id | 组 | 代表 | 平台 | 对角 | 分辨率 | 逻辑/CSS | 比例 | 形状 | 输入 | 建议角色 | 布局 | P |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| T-IPAD2 | iPad 2 @1x | 已有实验 | iOS 9.3 | 9.7″ | 1024×768 | 1024×768 @1x | 4:3 | 直角+Home | 触弱、无笔 | M（弱 Web） | L07 | P0 |
| T-IPAD97 | 9.7 Retina | iPad 5/6/Air2 | iPadOS | 9.7″ | 2048×1536 | 768×1024 @2x | 4:3 | Home | 触 | M/MA | L07 布局、新运行时 | P2 |
| T-IPAD102 | iPad 10.2 | iPad 9 | iPadOS | 10.2″ | 2160×1620 | 810×1080 @2x | 4:3 | Home | 触 | MA | L05 | P2 |
| T-MINI79 | 旧 mini 7.9 | mini 2–5 | iPadOS | 7.9″ | 2048×1536 | 768×1024 @2x | 4:3 | Home | 单手偏 | MAI | L06 | P2 |
| T-MINI83 | iPad mini 8.3 | mini 6/7 | iPadOS | 8.3″ | 2266×1488 | 744×1133 @2x | ~3:2 | 圆角 | 触+笔 | MAI | L06 | P1 |
| T-IPAD11 | iPad 10/11 + Air 11 | 10.9–11″ | iPadOS | 11″ | 2360×1640 | 820×1180 @2x | ~4:3 | 圆角+长边前摄 | 触+键+笔 | MAI / Desk | L05 | P1 |
| T-PRO11 | iPad Pro 11 | owner 点名 | iPadOS | 11″ | 2420×1668 | 834×1210 @2x | ~4:3 | 窄边+Face ID | 键+板+笔 | MAI | L05 | P0 |
| T-AIR13 | Air 13 / 旧 Pro 12.9 | 12.9–13″ | iPadOS | 13″ | 2732×2048 | 1024×1366 @2x | 4:3 | 圆角 | 键+笔 | MAI Desk | L05 | P1 |
| T-PRO13 | iPad Pro 13 M4+ | 尺码待核 | iPadOS | 13″ | 2752×2064 | 1032×1376 @2x | 4:3 | 圆角 OLED | 键+板+笔 | MAI Desk | L05 | P1 |
| T-MATEMINI | MatePad Mini 8.8 | owner 点名 | HarmonyOS | 8.8″ | 2560×1600 | vp **待核** | 16:10 | 圆角+打孔 | 触+笔+语音 | MAI 手持 | L06 | P0 |
| T-MATESTD | MatePad 11.5–12.2 | 鸿蒙平板 | HarmonyOS | 11.5–12.2″ | 2200×1440 / 2800×1840 | 待核 | 16:10 / 3:2 | 打孔 | 键+笔 | MAI Desk | L05 | P2 |
| T-AND-SML | Android 7–8.7 Pad | Tab A9 | Android | 8.7″ | 1340×800 | ~1000×600 待核 | ~15:9 | 大边框+打孔 | 触 | M/MA | L06 | P2 |
| T-AND-DESK | Android 10–11 Desk | Pixel Tablet / Tab S | Android | 10.9–11.2″ | 2560×1600 或 3:2 | ~1280×800 待核 | 16:10/3:2 | 圆角+打孔 | 触+键+笔 | Desk M 或 MAI | L05 | P1 |
| T-AND-12 | Android 12–13 Pad | Tab S10+ | Android | 12.4″ | 2800×1752 | ~1400 待核 | 16:10 | 打孔 | 键+笔 | MAI | L05 | P2 |
| T-AND-14 | Android 14.5+ | Tab Ultra | Android | 14.6″ | 2960×1848 | 待核 | 16:10 | 便携大屏 | 键+笔 | 远距 M/MAI | L01/L05 | P3 |
| T-FIRE7 | Fire 7 | Silk | Fire OS | 7″ | 1024×600 | ~1024×600 待核 | ~17:10 | 大边框 | 触弱 | M | L05 窄 | P3 |
| T-FIRE8 | Fire HD 8 | Silk | Fire OS | 8″ | 1280×800 | ~960×600 待核 | 16:10 | 廉价 Desk | 触 | M | L05 | P2 |
| T-FIRE10 | Fire HD 10 / Max 11 | Silk | Fire OS | 10–11″ | 1920×1200 / 2000×1200 | ~1280 待核 | 16:10 | 廉价 Desk | 触+部分笔 | M | L05 | P2 |
| T-CHROME | ChromeOS Duet | 键鼠窗 | ChromeOS | 11″ | 1920×1200 | 1280 或 1920 待核 | 16:10 | 平板+磁吸键 | 键+板+触 | MAI 窗口 | L01/L05 | P3 |
| T-SURF | Surface Pro 13 | 二合一 | Windows | 13″ | 2880×1920 | 150–200% 待核 | 3:2 | 支架平板 | 键+触+笔 | MAI | L05/L01 | P2 |
| T-360 | 360° 翻转本 | Yoga / Spectre | Windows | 14″ | 2880×1800 | 150–200% | 16:10 | 四态 | 键/帐篷/触 | 态变 | L01/L05 | P3 |

| id | 组 | 代表 | 平台 | 外屏 | 内屏 | 比例要点 | 输入 | 建议角色 | 布局 | P |
|---|---|---|---|---|---|---|---|---|---|---|
| F-FOLD7 | Z Fold 书本折 | Fold7 | Android | 6.5″ 2520×1080 21:9 | 8.0″ 2184×1968 ~10:9 | 内外两套 | 外单手/内双手 | 外 L08 / 内 L10 | L08+L10 | P2 |
| F-FOLD-OLD | 旧 Fold 窄外屏 | Fold3–6 | Android | ~6.2″ 更窄 23:9+ | 近方 | 外屏几乎只能封面 | 外弱 | 外 L11 类 / 内 L10 | L11+L10 | P3 |
| F-FLIP | Z Flip | Flip7 | Android | 4.1″ 1048×948 近方 | 6.9″ 2520×1080 21:9 | 外屏不是完整 Web | 合盖扫视 | 外 L11 / 内 L08 | L11+L08 | P2 |
| F-P9F | Pixel 9 Pro Fold | 9 Pro Fold | Android | 6.3″=Pixel9 | 8.0″ 2076×2152 ~1:1 | 内更方 | 同 Fold | L08+L10 | L08+L10 | P2 |
| F-PF1 | Pixel Fold 初代 | 2023 | Android | 5.8″ 17.4:9 | 7.6″ 6:5 | 外屏不像手机 | 外弱 | L11+L10 | L11+L10 | P3 |
| F-X6 | Mate X6 内折 | 华为 | HarmonyOS | 6.45″ 2440×1080 | 7.93″ 2440×2240 | 近 1.09:1 | 鸿蒙平行视界 | L08+L10 | L08+L10 | P2 |
| F-XS | Mate Xs 外折 | Xs2 | HarmonyOS | 同一块裁切 | 7.8″ 展开 | 无独立 cover | 折=手机 开=近方 | L08+L10 | L08+L10 | P3 |
| F-XT | Mate XT 三折 | XT | HarmonyOS | 三态 6.4/7.9/10.2 | 2232×1008 / 2048 / 3184 | **三套断点** | 少见 | 三套 | L08+L10+L05 | P4 |
| F-DUO | Surface Duo | Duo1/2 | Android | 两块独立屏+铰链缝 | Duo1 单 5.6″ 4:3 | 不是柔性一块 | 书本/帐篷 | 每屏独立 | L40 | P2 |

| id | 组 | 代表 | 平台 | 对角 | 分辨率 | 色彩/刷新 | 形状/键 | 建议角色 | 布局 | P |
|---|---|---|---|---|---|---|---|---|---|---|
| E-K6-167K | Kindle 6″ 167 键盘 | K2/Keyboard | Kindle | 6″ | 600×800 | 灰、慢 | 全键盘 | 博物馆 | L12 不可共用键 | P3 |
| E-K6-167T | Kindle 6″ 167 触 | Touch/Basic 旧 | Kindle | 6″ | 600×800 | 灰 | 无键 | M | L12 低密 | P3 |
| E-K6-212 | PW1/2 | Kindle | 6″ | 758×1024 | 灰 | 触 | M | L12 | P3 |
| E-K6-300 | 6″ 300ppi 对称 | PW3/4、Basic 新 | Kindle | 6″ | 1072×1448 | 灰 | 无侧键 | M | L12 r6 | P1 |
| E-OASIS1 | Oasis 1 键几何 | 姊妹仓有 | Kindle | 6″ | 1072×1448 | 灰 | **右侧厚握+可旋转** | M（键=切页） | L13 弱 Web | P1 |
| E-OASIS-LOCK | Oasis 锁屏 PNG | Aindle 主路径 | Kindle | 6″ | 1072×1448 | 灰 FBInk | 右侧键只切页 | **只 M** | **L43** | P0 |
| E-VOYAGE | Voyage | Kindle | 6″ | 1072×1448 | 灰 | PagePress | M | L13 变体 | P3 |
| E-PW5 | PW5 6.8″ | Kindle | 6.8″ | 1236×1648 | 灰 | 无键 | M | L12 | P2 |
| E-OASIS7 | Oasis 2/3 | 7″ 有侧键 | Kindle | 7″ | 1264×1680 | 灰 | 侧键+旋转 | M | L13 | P2 |
| E-PW7 | PW6 | 7″ 无键 | Kindle | 7″ | 1264×1680 | 灰 | 无键 | M | L12 r7 | P2 |
| E-COLOR | Colorsoft | Kindle | 7″ | 灰 1264×1680 / 彩半分辨率 | Kaleido | 无键 | M 色点慎用 | L12 | P2 |
| E-DX | Kindle DX | Kindle | 9.7″ | 824×1200 | 灰很慢 | 键+无触 | M | L15 低密 | P3 |
| E-SCRIBE10 | Scribe 10.2 | Kindle | 10.2″ | 1860×2480 | 灰+笔 | 触+笔 | M / 手写 I | L15 | P2 |
| E-SCRIBE11 | Scribe 11 2025 | Kindle | 11″ | ~1980×2640 待核 | 灰/彩 | 笔 | M | L15 | P3 |
| E-PALMA | Boox Palma / Hisense A9 | 1:2 墨水口袋（含蜂窝手机） | Android | 6.13″ | 824×1648 | 灰/Kaleido | **1:2 竖条** | MAI 开放 | L14 | P2 |
| E-B6 | 开放 6″ 300ppi | Boox Go6 等 | Android | 6″ | 1072×1448 | 灰快刷 | 触 | M/MA | L12 | P2 |
| E-B7 | 开放 7″ 300 | Boox Go7 / Leaf | Android | 7″ | 1264×1680 | 灰 | 部分侧键 | M/MA | L12 | P1 |
| E-B7C | 7″ Kaleido | Go Color7 / Libra C | 各 | 7″ | 彩 150ppi | CFA | 触 | M | L12 | P2 |
| E-78 | 7.8″ A6 | SuperNote Nomad | 各 | 7.8″ | 1404×1872 | 灰 | 笔 | M / 笔记 I | L15 | P2 |
| E-MOVE | rM Move 16:9 | reMarkable | Codex | 7.3″ | 1696×954 | Gallery 彩 | 横条+笔 | 手写 I | L15 横 | P2 |
| E-103-227 | 10.3″ 227ppi | rM2 | Codex | 10.3″ | 1872×1404 | 灰无前光 | 笔、弱浏览器 | M | L15 | P2 |
| E-103-300 | 10.3″ 300 | Boox Go 10.3 | Android | 10.3″ | 2480×1860 | 灰 | 触+笔 | MA | L15 | P2 |
| E-103-C | 10.3″ Kaleido | Note Air C | Android | 10.3″ | 彩半分辨率 | Kaleido | 笔 | M | L15 | P2 |
| E-107 | 10.7″ 1920×2560 | SuperNote Manta | 各 | 10.7″ | 1920×2560 | 灰 | 笔 | M | L15 | P2 |
| E-133 | 13.3″ A4 | Note Max | Android | 13.3″ | 3200×2400 | 灰/彩 | 笔 | Desk M | L15 | P3 |
| E-RMPP | Paper Pro 11.8 | reMarkable | Codex | 11.8″ | 2160×1620 | Gallery 满彩 | 笔 | M | L15 | P3 |
| E-DAY | Daylight DC-1 | **非电泳** | 自有 | 10.5″ | 1600×1200 | RLCD 60Hz | 触+笔 | MAI 类纸 | L05 策略≠墨水 | P2 |
| E-MOD154 | 1.54″ 墨水模块 | 200×200 | MCU | 1.54″ | 200×200 | 1bit/三色 秒级 | 无触 | M 徽章 | L16 近方 | P1 |
| E-MOD213 | 2.13″ 徽章 | 250×122 | MCU | 2.13″ | 250×122 | 1bit | 无触 | M 一行 | L16 | P1 |
| E-MOD29 | 2.9″ 卡片 | 296×128 | MCU | 2.9″ | 296×128 | 1bit | 无触 | M | L16 | P2 |
| E-MOD42 | 4.2″ 桌牌 | 400×300 | MCU | 4.2″ | 400×300 | 1bit ~5s 全刷 | 无触 | M | L17 | P1 |
| E-MOD75 | 7.5″ 墙挂 | 800×480 | MCU/Pi | 7.5″ | 800×480 | 1bit 数秒 | 无触 | M | L17 放大 | P2 |
| E-MOD73C | 7.3″ Spectra6 | 800×480 六色 | MCU | 7.3″ | 800×480 | 更慢 | 无触 | M 海报 | L17 | P3 |
| E-MOD103 | 10.3″ HAT | 1872×1404 | Pi | 10.3″ | 1872×1404 | 灰 | 可选触 | M | L15 | P2 |

| id | 组 | 代表 | 屏 | 输入 | 建议角色 | 布局 | P |
|---|---|---|---|---|---|---|---|
| W-AW41 | Apple Watch 41 | S9 小 variant | 352×430 圆角方 326ppi | 表冠+侧键+触+Siri；S9 无 Action Button | M；v1.5 轻 I；点选 draft A | L18 | P0 一组 S9 |
| W-AW45 | Apple Watch 45 | S9 大（默认） | 396×484 | 同左 | 同左 | L18 | 同组尺码 |
| W-AW49 | Ultra 49 | Ultra | 410×502；Ultra3 422×514 | +Action Button | 同左 | L18 u49 | P2 |
| W-AW40 | 旧 40/44 | S4–SE | 324×394 / 368×448 | 同族缩放 | M | L18 | P2 |
| W-AW-SURF | 同一块表的四面 | 通知 Short/Long、App、Complication、Smart Stack | 空间从十余像素到全屏 | 系统模板为主 | 四面布局不同 | L18 + L21 | 跟 W-AW41 / N-WATCH，不独立 P0 |
| W-WEAR | Wear OS 圆（无表圈） | Pixel Watch / GW7 默认 | 432–480 圆 | 触+表冠+语音 | M / draft A | L19 | P1 |
| W-WEAR-BEZEL | Wear Classic 表圈 | Galaxy Watch Classic | 同圆 | **物理表圈** | M | L19 + encoder | P2 |
| W-HUAWEI-R | 华为圆 | GT | 1.43″ 466×466 | 表冠+触+自家语音；非 Wear | M | L19 | P2 |
| W-XIAOMI-R | 小米圆 | S4 | 466×466 | 同左 | M | L19 | P2 |
| W-OPPO-R | OPPO 圆 | Watch X | 466×466 | 同左 | M | L19 | P2 |
| W-VIVO-R | vivo 圆 | Watch 3 | 466×466 | 同左 | M | L19 | P2 |
| W-FIT | 跑道表 | 华为 FIT 4 | 1.82″ 480×408 | 触 | M | L20 | P3 |
| W-OPPO-SQ | 竖向圆角矩 | OPPO Watch 4 Pro | 1.91″ 378×496 | 触 | M | L18 竖矩 | P3 |
| W-GAR | Garmin 圆 | Fenix / FR | 416–454 圆 | 五键偏多 | 运动 M | L19 弱通道 | P4 |
| W-FITBIT | Fitbit 方 | Versa 4 | 336×336 | 触+一键 | M | L18 更小 | P4 |

| id | 组 | 代表 | 屏 | 输入 | 建议角色 | 布局 | P |
|---|---|---|---|---|---|---|---|
| M-TAB5 | M5Stack Tab5 | **首个目标** | 面板 720×1280 竖，固件转 90° → **1280×720 横**；有 2MP 摄（docs/15「无摄」作废） | 触+双麦+摄+CardKB（固件主路径未用摄） | MAI | L25 | P0 |
| M-175C | Waveshare 1.75C | **已有圆屏** | 466×466 圆 AMOLED；安全圆 r≈194 | 触+双麦+喇叭+BOOT/PWR；无摄 | M / 语音 I / DEMO A | L19 c466 | P0 |
| M-143 | 1.43″ 同像素圆 | 更高 PPI | 466×466 | 常无双麦 | 像素同 1.75C，毫米不同 | L19 | P2 |
| M-128 | 1.28″ 240 圆 / Dial | GC9A01 | 240×240 圆 | Dial=编码器+RFID | M / 旋选 A | L22 | P1 |
| M-21R | 2.1″ 480 圆 | Waveshare LCD | 480×480 | 触 | M | L19 不可套 466 遮罩 | P2 |
| M-147 | 1.47″ 胶囊 | 常被误叫圆 | 172×320 圆角条 | 可选触 | M | L23 | P2 |
| M-169 | 1.69″ 近方 | 240×280 | 圆角矩 | 触 | M | L24 | P2 |
| M-154SQ | 1.54″ 方 TFT | 240×240 | 四角可用 | 触；T-Watch +麦马达 | M | L24 | P1 |
| M-CORES3 | CoreS3 | 2.0″ 320×240 | 4:3 | 触+摄+双麦 | 最小视听 MAI | L27 缩小 | P1 |
| M-096 | 0.96 OLED | 128×64 | 1bit | 1–2 键 | 一行 M | L23 极简 | P2 |
| M-STICK | M5 Stick | 135×240 竖条 | 3 键+麦 | 钥匙扣 M / 语音 I | L41 | P2 |
| M-CARD | Cardputer | 240×135 + 56 键 | 键+麦 | 口袋 CLI MAI | L28 | P2 |
| M-TDISP | T-Display-S3 | 170×320 或 536×240 | 侧键 | 侧条 M | L23 | P1 |
| M-TDLONG | T-Display Long | 180×640 | 触 | ticker M | L23 long | P2 |
| M-BAR79 | 7.9″ 条 | 400×1280 | HDMI/DSI | 侧屏 M | L23 long | P2 |
| M-BAR119 | 11.9″ 条 | 320×1480 | HDMI | 更瘦 | L23 | P3 |
| M-24 | 2.4″ 240×320 | CYD | 阻/容触 | M | L27 小 | P2 |
| M-TDECK | T-Deck | 2.8″ 320×240 + QWERTY | 键+轨迹球 | 手持 CLI MAI | L28 手持档 | P2 |
| M-35 | 3.5″ 320×480 | 模块 | 触 | M | L27 | P2 |
| M-43B | 4.3″ 480×272 | Basic 矮 16:9 | 电阻 | M | L27 矮 | P2 |
| M-HMI | CrowPanel 800×480 | 4.3A/5/7 | 电容 | 墙挂 M/MA | L27 | P1 |
| M-SENSE | SenseCAP 480×480 | 3.95″ 方 | 触 | 仪表 M | L24 大 | P2 |
| M-PAPER | M5 Paper/S3 | 4.7″ 960×540 16 灰 | Paper 有拨轮 | MCU 墨水 M | L42 | P1 |
| M-LED8 | 8×8 MAX7219 | 8×8 可级联 | 无触 | 点/箭头 M | L35 m8 | P1 |
| M-LED64 | 64×64 HUB75 | 须持续扫描 | 无触 | 房间 ambient M | L35 m64 | P2 |
| M-PI7V1 | Pi 官方 7″ v1 | 800×480 横 DSI | 10 点 | Linux Desk M | L27 | P2 |
| M-PITD25 | Pi TD2 5″ | **720×1280 竖** | 5 点 | 竖平板 | L26 | P1 |
| M-PITD27 | Pi TD2 7″ | 720×1280 竖 | 5 点 | 竖桌面 | L26 | P1 |
| M-PITD10 | Pi TD2 10″ | 1200×1920 竖 | 10 点 | 大竖 | L26 | P3 |
| M-HDMI | HDMI 小屏 | 1024×600 等 | USB 触 | 通用 Linux | L05/L27 | P2 |

| id | 组 | 代表 | 屏/距离 | 输入 | 建议角色 | 布局 | P |
|---|---|---|---|---|---|---|---|
| V-ATV | Apple TV | 接 43–75″ 1080p/4K；8–10 英尺 | Siri Remote 焦点+PTT | M + 弱语音 I；远距不 A | L29 | P1 |
| V-GTV | Google TV / Streamer | 同十英尺 | 方向键+Assistant PTT | M | L29 | P2 |
| V-FIRE | Fire TV Stick | 同 | Alexa PTT | M | L29 | P2 |
| V-BOX | 国内 Android 盒 | 同 | 方向键 | M | L29 | P2 |
| V-PROJ | 家用投影 80–120″ | PPI 极低 | 同盒子 | M | L29 | P3 |
| V-CARPLAY | CarPlay | 800×480–1920×720 8:3 | 触≥76dp + Siri | 只 M；驾驶不 A/I | L30 | P2 |
| V-AA | Android Auto | 按 dp 断点 | 触+旋钮+语音 | M | L30 | P2 |
| V-IVI | 传统中控 8–17″ | 1920×720/1080 | 触 | 封闭，难接 | L30 | P3 |
| V-TESLA | Tesla 中置超宽 | 15.4–18.5″ ~1920×1200+ | 触+滚轮+语音；无 CP/AA | M | L30 独立档 | P3 |
| V-HP | HomePod / mini | **无内容屏** | Siri+触顶 | 语音 I + 播报 M | L31 | P1 |
| V-ECHO | Echo / Nest Audio | 无屏 | Alexa/Gemini | 同左 | L31 | P2 |
| V-XIAOI | 小爱 / 华为 Sound | 无屏 | 各家语音 | 同左 | L31 | P2 |
| V-SHOW5 | Echo Show 5 | 5.5″ **960×480 2:1** | 触+Alexa | M / 轻 I | L32 | P2 |
| V-SHOW8 | Show 8 / 10 | 8–10″ 1280×800 | 触+语音 | M | L33 | P2 |
| V-HUB | Nest Hub / Max | 7″ 1024×600 / 10″ 1280×800 | 触+语音；Hub 无摄 | M | L33 | P2 |
| V-XIAOI8 | 小爱触屏 8 | 1280×800 | 触+小爱 | M | L33 | P2 |
| V-GM800 | 国美云 GM800 桌面智慧屏 | 8″ 1280×800@160dpi；DC 插电固定 | 触（语音后置） | M；弱端无批准/回发 | **L49** | P0 |
| V-SHOW15 | Show 15/21 | 1920×1080 墙挂 | 触 | 弱十英尺 M | L29/L33 | P3 |
| V-VISION | Vision Pro | 空间窗；~34 PPD 待核 | 眼+手+Siri | 短戴 M | L37 | P4 |
| V-QUEST | Quest 3 | 2064×2208/眼 | 手柄+手+语音 | M | L37 | P4 |
| V-XREAL | XREAL 类虚拟大屏 | 1080/眼 远虚像 | 依赖手机/电脑 | M | L29 便携 | P4 |
| V-RAY | Ray-Ban Meta / Display | 无屏或单目小 HUD | 语音+腕带 | 通知 M | L36 / L21 | P4 |
| V-HUD | 车载 HUD | 光学无穷远 | 几乎无 | 一眼 M | L36 | P4 |

| id | 组 | 代表 | 「屏」 | 输入 | 角色 | 布局 | P |
|---|---|---|---|---|---|---|---|
| N-NTFY | ntfy 手机 | 已接入 | 系统横幅/锁屏 | 最多 3 action；无 text-input | M；ack≠read | L21 | P0 |
| N-MAC | Mac 通知 | 已接入 | 系统横幅 | 点、有限钮 | M | L21 | P0 |
| N-WATCH | Watch 镜像通知 | S9 | Short/Long Look | 点选；**ntfy 无 text-input** | M / draft | L18+L21 | P1 待测 |
| N-ISLAND | 灵动岛 | 14 Pro+ | 紧凑/展开胶囊 | 长按展开 | M | L21 | P3 |
| N-LOCKWG | 锁屏小组件 | iOS | 圆/矩/行内 | 一点开 App | M | L21 | P3 |
| N-COMPL | Complication | 表盘 | 角/圆/行内 | 一点 | M | L21 | P1 |
| N-STACK | Smart Stack | 表 | 跑道卡片 | 上滑 | M | L18 | P1 |

| id | 组 | 代表 | 屏 | 输入 | 角色 | 布局 | P |
|---|---|---|---|---|---|---|---|
| G-DECK | Steam Deck | 7/7.4″ 1280×800 16:10 | 触+板+键；无实体键盘 | 弱 M | L38 | P2 |
| G-ALLY | ROG Ally | 7″ 1920×1080；100% 会误判大屏 | 触+手柄；可外接键 | 弱 I，不宜 A | L38 | P2 |
| G-NS | Switch / OLED / 2 | 720/1080 掌机或底座 TV | 触+Joy-Con | **当前无通道** | 不做面 | P3 |

## 3. 项目锚点对照

| 仓内已写 | 本组 | 布局 | 现状 |
|---|---|---|---|
| `macbook-pro` | C-MBP | L01 | 盘点；未当独立 Surface 验收 |
| `mac-mini` | C-MINI-A/B/C | L39 / L01 / L01或L05 | 三态必须拆；仅 A 为 P0 |
| `win-desktop` | C-WIN1080 | L01 | 屏规格待核 |
| `cloud-*` | C-CLOUD | L39 | 台数待核 |
| `ipad-pro` | T-PRO11（一组） | L05 | 13 尺码待核，不双 P0 |
| `matepad-mini` | T-MATEMINI | L06 | CSS vp 待核；笔未在 02 点名 |
| `android-tbd` `kind:mobile` | P-AND-POCKET | L08 | **不是** Desk Pad，也**不是**智慧屏；T-AND-DESK 是规划中的可移动 Pad |
| `gm800-smart-display` `kind:ambient` | V-GM800 | **L49** | 桌面智慧屏；独立 APK，不要映射进 android-tbd / T-AND-* |
| `gm800-smart-display-linux` `kind:ambient` | V-GM800 | **L49** | 同机 Ubuntu 弱屏；独立 `display-*`；2026-09-21 LinuxFB 已出图，能力门未整体过 |
| `iphone-pocket`（02 规划） | 通用 Pocket，不是 P-MINI | L08 | 13 mini 未持有 |
| KEY2（仅 00-inputs） | P-KEY2 | L09 | **P3** |
| `experiments/ipad2-monitor` | T-IPAD2 | L07 | 假数据轮询 |
| `apple-watch` / Watch Lite | W-AW* 一组 S9 | L18+L21 | 通知待测；Lite App 已有实验 |
| `tab5-desk` | M-TAB5 | L25 | 固件有、实机 ⚠️；原生竖、产品横 |
| 1.75C 实验仓（仓外） | M-175C | L19 mcu175 | 圆+语音；Flash 32MB |
| Oasis 1（Aindle） | E-OASIS-LOCK | **L43** | 锁屏 PNG；弱 Web 另档 |
| `web-surface` | 已接入通道 | L01/L08… | 物理机挂各 C/P/T |
| `apple-tv` | V-ATV | L29 | 未接入；弱语音 I |
| `speaker-*` | V-HP 默认 | L31 | 品牌 TBD |
| `ntfy-mobile` / `mac-notification` | N-* | L21 | 已接入；无 text-input |
| CLI `pair approve` | C-CLI | L34 | 已有 |

## 4. 不要合并（最容易错的）

| 别并 | 原因 |
|---|---|
| GM800 智慧屏与 T-AND-DESK / android-tbd | 固定电器 vs 可移动 Pad/手机；身份是 ambient+fixed，不是 mobile/tablet |
| 掌机 1280 与旧 13″ 1280 | 距离/握持/输入完全不同 |
| Ally 1920 CSS 与 24″ 1080p | 一个在手里，一个在桌上 |
| Mac mini 三态 | 无 UI / 有人外接 / 无人常亮 |
| 副屏与主屏 | 已读与批准不能混 |
| 6″ Kindle 三套像素 | 600×800 / 758×1024 / 1072×1448 |
| Oasis 与同像素 PW | 侧键+旋转安全区 |
| Palma 与 Kindle 6″ | 1:2 vs 3:4 |
| 10.3″ 四套画布 | 1872×1404 / 1860×2480 / 2480×1860 / 1920×2560 |
| Daylight 与电泳 | 60Hz vs 秒级闪白 |
| 1.47/1.69 与圆屏 | 条 / 近方，不是圆 |
| 240 圆与 240 方 | 四角死区 |
| 466 圆与 480 圆 | 遮罩不能互套 |
| Tab5 / CrowPanel 5″ / Pi TD2 5″ | 1280×720 横 / 800×480 / 720×1280 竖 |
| Cardputer 与 Stick | 同 1.14 像素，输入物种不同 |
| Dial 与裸 1.28 | 编码器主路径 |
| 8×8 与 64×64 | 写后遗忘 vs 强制扫描 |
| 电视放大 Pocket 卡片 | 十英尺要焦点块 |
| 圆表缩 Web 列表 | 一屏一事 |
| 文石/掌阅/汉王按品牌 | 只按像素+OS 开放度 |
| ntfy 与 Watch App | 通道 vs 全屏 |
| Oasis 2/3 与 PW6（同 1264） | 侧键+旋转 vs 无键；拆 E-OASIS7 / E-PW7 |
| 1.75C 桌面圆 与 腕上圆表 | 同 466 画布，距离/BOOT vs 表冠不同；L19 用 variant，不要当手表缩放 |
| Cardputer 与 T-Deck | 口袋短屏 vs 2.8″ 手持+轨迹球 |
| 0.96″ ticker 与 7.9″ HDMI 条 | 距离差两档；L23 用 short/long，不要当一组 SKU |
| Kindle 锁屏 PNG 与 Kindle 浏览器 | Aindle 主路径 vs 弱 Web；见 L43 / E-KINDLE-WEB |
| 国产圆表按品牌 | 466 可共用 L19，组必须拆，镜像机制逐家立证 |

## 5. 待核（真机量一次再升档）

1. owner MBP 14 还是 16、默认 Looks like。  
2. Mac mini 外接什么屏、是否常亮、有无键鼠。  
3. Windows 主机对角、能否唤醒、有无摄像头。  
4. 云 × N 与 SSH 跳板。  
5. iPad Pro 11 还是 13。  
6. MatePad Mini `innerWidth` / Harmony 是否认 `safe-area`。  
7. Desk 用哪台 Android Pad。  
8. KEY2 是否仍要支持、360×540 是否属实。  
9. S9 上 ntfy action 是否可见。  
10. 国产表通知镜像机制（型号+手机 OS+管理 App）。  
11. 1.75C 文档 16MB vs 实机 32MB（实验仓已测 32MB）。  
12. Scribe 2025 精确像素。  
13. Fold 内外屏真实 CSS。  
14. 家中有无 21:9 / 竖屏 / Studio / 车机 / 带屏音箱。

## 6. 证据档位

本组全部默认 `[存在]` 或 `[上游声明支持]`。`[本项目实机构建通过]` / `[端到端通过]` 只属于对应实验仓或 `docs/02`，不因写入本清单升档。

## 7. 审查补遗（2026-09-07，R1–R15）

上一轮审查后补的组。有区别先分开；布局能复用的不新开 HTML。

### 7.1 拆开的旧行

| id | 从哪拆 | 布局 | P | 说明 |
|---|---|---|---|---|
| E-OASIS7 | E-K7 | L13 | P2 | Oasis 2/3：1264×1680 + 侧键 |
| E-PW7 | E-K7 | L12 r7 | P2 | PW6：同像素无键 |
| E-OASIS-LOCK | E-OASIS1 | **L43** | P0 | Aindle 主路径：锁屏 PNG + FBInk，翻页键切页；不是活 Web |
| E-KINDLE-WEB | E-OASIS1 | L12 弱 Web / 近 L07 | P1 | 实验浏览器，无 kiosk，Home/休眠会盖页 |
| W-HUAWEI-R | W-CN-R | L19 | P2 | 华为圆；镜像待核 |
| W-XIAOMI-R | W-CN-R | L19 | P2 | 小米圆 |
| W-OPPO-R | W-CN-R | L19 | P2 | OPPO 圆 |
| W-VIVO-R | W-CN-R | L19 | P2 | vivo 圆 |
| W-WEAR-BEZEL | W-WEAR | L19 + encoder | P2 | Galaxy Classic 物理表圈 |
| M-TDECK-SOLO | M-TDECK 原并 L28 | L28 手持档或 L27+键 | P2 | 2.8″ + 轨迹球，不是 Cardputer 口袋 |

### 7.2 新开组（几何或姿态不同）

| id | 组 | 为何不能并 | 布局 | P |
|---|---|---|---|---|
| I-SHORTCUT | watchOS/iOS 快捷指令听写 | 无主 UI；不是 L18 App 也不是 L21 横幅 | **L44** | P1（docs/16 点名未测） |
| I-AIRPODS | 入耳/耳机个人语音 | 随身无屏，不是厨台 L31 | L44 | P1 |
| I-VOICE-BG | 口袋/跑步只说话 | 看不见 L08 底栏 | L44 | P1 |
| P-STAND | 支架旧手机当 Desk | 5–7″ 长条常亮，不是 Pocket 底栏也不是 11″ Desk | **L45** | P1 |
| P-STANDBY | iPhone StandBy / MagSafe 横置 | ~2:1 床头；不是 L08 竖 App | L45 / L32 | P2 |
| P-HARM | HarmonyOS 直板 | 几何≈Android，OS/vp/safe-area 不同 | L08 | P1 |
| P-AND-POCKET | android-* 手机桶 | yaml `kind:mobile` 不能只映射 Pad | L08 | P1 |
| P-EINK-PHONE | （撤销）Hisense A9 | **824×1648 = Palma 画布**，不是 20:9 | **并入 E-PALMA / L14** | — |
| C-LINUX | Linux 有 GUI 桌面 | 已按 OS 拆 Mac/Win | L01 | P1 |
| C-DEX | DeX / 手机当桌面 | CSS 像桌面，输入来自手机 | L01 独立档 | P3 |
| C-DUO-LAP | Zenbook Duo 等双屏本 | 上下两块 14″，不是 L04 外接也不是 L40 手机铰链 | **L48** | P2 |
| C-EINK-MON | Dasung / Mira 电泳显示器 | 工作站距离 + 秒级闪白 | L01+eink 或 L15 远 | P3 |
| I-MACRO | Stream Deck 键阵列 | 每键小 LCD，不是 LED 点阵 | **L46** | P3 |
| I-BRAILLE | 盲文显示器 | 触觉一行，非视觉画布 | L34 语义，不新线框 | P3 |
| P-KAIOS | KaiOS 功能机 | 240×320 + D-pad | 近 L27 矮 + 键 | P4 |
| V-MOTO | 摩托/电动车仪表 | 2–5″ 方/条 + 手套，不是 8:3 中控 | L30 策略 / L24 | P3 |
| C-PI-HEAD | 树莓派无屏 | 不是 M-HDMI | L39 | P2 |
| M-ATOM | Atom / 无屏立方 MCU | 一键/传感器 | L39 | P2 |
| I-BADGE-VOICE | 工牌：有麦、几乎无屏 | 佩戴 + BLE 配网 | L16 + L44 | P2 |
| T-CLAM | iPad + Magic Keyboard 开合 | 近距键鼠 = L01，不是 Desk 大字 | L01 | P1 |
| T-TENT | 360° / 折叠帐篷 | 半屏远距 | L05 tent | P3 |
| N-LIVE | Live Activity 锁屏实况 | 常驻条 ≠ 横幅 | L21 variant | P2 |
| N-BARK | Bark / APNs 类 | action 上限待核，勿默认套 ntfy | L21 | P2 |
| W-TILE | Wear Tile / 华为卡片 | 不是 AW Smart Stack | L19/L21 | P2 |
| V-CAR-VOICE | 无 CP/AA 的方向盘语音 | 无 8:3 触屏 | L44 车内档 | P2 |
| G-GPD | GPD Win 键掌机 | 7″ + 实体键 + 手柄；≠ Deck 无键、≠ 桌面 1280 | L38+键 | P3 |

### 7.3 优先级回写（只改赋值，不删组）

| 行 | 原 | 现 | 理由 |
|---|---|---|---|
| P-KEY2 | P0 | **P3** | 仅参考输入点名，不是 02 持有 |
| T-PRO11 与 T-PRO13 | 双 P0 | **T-PRO 一组 P0**，11/13 待核 | 盘点未写死尺寸 |
| C-DUAL | P0 | **P1** | 配置态，02 未点名双屏 |
| W-AW41/45 | 双 P0 | **一组 S9 P0**，尺码 variant | 只点名 S9 |
| E-PALMA / M-CARD / E-MOD* 多数 | P1 | **P2** | 非盘点锚点 |
| I-SHORTCUT | — | **P1** | docs/16 点名但无实验，不能报已交付 |
| E-OASIS-LOCK | — | **P0** | Aindle 主路径；须写清不是 02 持有 |
| N-COMPL | P1 | **P1 实验档** | Watch Lite 有，S9 真机未测 |
| V-ATV / V-HP | P1 | **P1 保持** | docs/11 后置专用硬件；已点名但不等于先落地 |
| N-WATCH text-input | 待核 | **已知无** | docs/16：ntfy 无 text-input |
| V-ATV 角色 | 只 M | **M + 弱语音 I；远距不 A** | yaml 有 voice |
| 墨水段「不当 I」 | 整段 | **只禁封闭 Kindle** | Palma/Boox 开放 Android 可 I |

### 7.4 已有可复用、只加代表型号

TRMNL / Inkplate → E-MOD75；M5 Core2 → M-CORES3；Pixel Tablet Hub → T-AND-DESK+L33 姿态；MacBook 合盖 → C-MINI 三态；Beepy/uConsole → L28；PlayStation Portal → L38；数字相框 → L33/L17；Nest 恒温器圆 → L22；无屏 ESP32 → L39；AirPods 房间播报仍可参考 L31，个人听写走 L44。

### 7.5 可忽略

Touch Bar（已停产，旧 13″ 附属注即可）。Playdate（封闭无通道）。

### 7.6 1.75C 实验仓

圆屏实验在 `~/WorkSpace/esp32/waveshare-ESP32-S3-Touch-AMOLED-1.75C`，不在本仓 `experiments/`。P0 来自该仓实机，不是本仓固件。Flash 以该仓实测 32MB 为准。

## 8. 审查补遗（R16–R18）

### 8.1 再开组（几何或姿态仍不同）

| id | 组 | 为何不能并 | 布局 | P |
|---|---|---|---|---|
| C-PORTABLE | 15.6–18″ 便携屏 | 近、常带触；≠ 27″ 1x 桌面 | L01 portable / L05 | P1 |
| C-IPHONE-MIRROR | iPhone 镜像窗 | 键鼠来自 Mac，握持不是 L08 | L08-in-L01 | P2 |
| F-FLEX | Fold 帐篷 | 只用半屏；≠ 全开 L10 | L10 tent | P2 |
| G-DOCK | 掌机底座 | 近桌或十英尺；≠ 手持 L38 | L01 或 L29 | P2 |
| W-BAND | 手环竖条 | 腕距通知；≠ FIT 跑道、≠ MCU 胶囊 | L20 条 / L23 wrist | P2 |
| V-SPOT | Echo Spot 2024 320×240 4:3 | ≠ Show5 2:1 | L32 4:3 / L27 小 | P2 |
| M-18C | 1.8″ 368×448 AMOLED | 1.75C 仓写明不可套 466 圆 | L24 amoled | P2 |
| M-ATOMS3 | AtomS3 128×128 | §7 M-ATOM 是无屏立方 | L24 nano | P2 |
| M-COREINK | CoreInk 200×200 + 拨轮 | ≠ CoreS3 TFT；≠ 无键模块 | L16+encoder | P2 |
| E-WIDE57 | 5.79″ 792×272 墨水条 | ≠ L23 TFT；≠ L16 徽章 | **L47** | P2 |
| M-SQ4 | 4″ 720×720 | ≠ 480 方 | L24 xl | P2 |
| M-CHAR | 16×2 字符格 | 不是像素画布 | L34 极简 | P2 |
| I-WEB | 已接入 `web-surface` | 通道不是物理机 | 挂 L01/L08… | P0 通道 |
| N-MENUBAR | Mac 菜单栏 | ≠ 系统横幅 N-MAC | L21 窄 | P2 |
| E-KINDLE-DOCK | Kindle 竖底座 | 仍是墨水帧，姿态近 L45 | L43 竖摆 | P2 |
| C-UMPC | GPD Pocket 键本 | ≠ GPD 手柄掌机 | L01 袖珍 | P3 |
| G-WIDE | Legion Go 8.8″ 2560 | ≠ Deck 1280 | L38 wide | P3 |
| C-POS | 收银双面 | 两人各看一面 | L04 双用户 | P3 |
| V-REAR | 车后排 | 乘客可碰 | L05 car-rear | P3 |
| V-SIGN-P | 竖广告机 | ≠ 近距竖显示器 | L29 portrait | P3 |
| I-PEN | 翻译笔 | 扫头一等 | L23+camera | P3 |
| I-DRONE | 无人机遥控 | 双杆+户外 | L38 sticks | P3 |
| I-TYPE-EINK | Freewrite | 墨水+全键无触 | L28+L12 | P3 |
| P-PASS | Passport 1:1 + 键 | ≠ KEY2 3:2 | L09+L10 | P3 |

### 8.2 明确不新开

医疗监护、相机后屏、Playdate、Touch Bar、Hisense A9（=Palma）、TRMNL、无屏 Atom Lite、数字相框、Nest 圆恒温器。

### 8.3 文档矛盾以谁为准

| 题 | 准 |
|---|---|
| Tab5 摄像头 | **有**（04 / yaml / 2MP）。docs/15「无摄」作废 |
| ntfy text-input | **无**（docs/16） |
| Tab5 方向 | 产品面 **横**；面板原生竖、固件旋转 |
| 1.75C Flash | 实验仓实测 **32MB** |
| eink 持有 | 02 尚无；L43 P0 来自 Aindle 姊妹仓 |

## 9. 二十轮审查记录

| 轮 | 做了什么 | 结果 |
|---|---|---|
| R1–R15 | 覆盖缺口、合并错误、HTML 合同 | 见 §7；当时未回写总表 |
| R16 | 品类扫全 | 补便携屏/镜像/帐篷/手环/Spot/1.8″/AtomS3/墨水条等 → §8；A9≠20:9 |
| R17 | 对照 02 / yaml / 实验 | P0 过松；android-tbd 被当成 Desk；Tab5 摄/方向、ntfy text-input 矛盾 |
| R18 | Aindle + 1.75C + Tab5 保真 | 必须 L43；L19 PTT 出圆；L25 应三态；L25/L26 不合并 |
| R19 | 48 族 HTML 合同 | 编号 1–10 过；修 L09/横握 CSS/L16–L17/L20/L28 |
| R20 | P0 与死链终审 | 13 条 P0 keep；W-AW-SURF / I-SHORTCUT 不当独立 P0；I-WEB 回写总表 |

**覆盖：** 作为收集已够，停开新族。第一周施工应只承诺 I-WEB + N-MAC + N-NTFY + C-CLI，并先量 MBP / iPad / MatePad 视口。Tab5 / Oasis / 1.75C / Watch 标实验或未到货，不进本仓第一周 Done。适合度不在本文件改 P。
