# Octoooo 布局族清单

> 可搜后缀：`*.layouts.md`  
> 每族一张 HTML。设备再多，也先问「是否已有可复用族」。  
> 线框目标：看出分区、安全区、输入占位、多状态；不是视觉定稿。

索引：[html/index.html](html/index.html) · 设备：[octoooo.devices.md](octoooo.devices.md)

## 0. 共用状态（每张 HTML 顶栏可切）

| state | 含义 | 屏上 |
|---|---|---|
| pairing | 未配对 | 大码 / 扫 / 等批准 |
| idle | 已连、无事项 | 时钟+网关+空态，不假装 0 额度 |
| monitor | 新鲜扫视 | 1 条主状态，无动作或仅 ack |
| unread | 有未读 | 未读条/角标，M 也能看 |
| approval | 需要拍板 | 2–3 大选择；弱端标 draft |
| composing | 正在输入 | PTT 或键盘；互斥 |
| stale | 主机旧 | 保留上帧 +「旧」；禁动作 |
| offline | 断线 | 上帧或大破折号；禁动作 |

角色：`M` / `MA` / `MAI`。输入：`none` `voice` `keyboard` `voice-keyboard` `camera` `file` `remote` `crown` `encoder` `keys`。

## 1. 族表

| id | 文件 | 画布意图 | 主分区 | 复用谁 / 为何独立 | 设备 |
|---|---|---|---|---|---|
| L01 | [L01-workstation.html](html/L01-workstation.html) | ≥1280 近距键鼠，16:9/16:10 | 侧栏导航 + 主列 + 可选详情；窄窗收侧栏 | 宽/窄一个文件切 variant | C-MBP 等电脑 |
| L02 | [L02-ultrawide.html](html/L02-ultrawide.html) | 21:9 / 32:9 | 左工作右扫视；32:9 当两栏 | 不是 16:9 拉宽 | C-UW21/32 |
| L03 | [L03-portrait-monitor.html](html/L03-portrait-monitor.html) | 竖柱 1440 宽 | 列表优先、少多列 | 不是 Desk 平板竖 | C-PORT |
| L04 | [L04-dual-desk.html](html/L04-dual-desk.html) | 两块视口 | 主=L01 缩；副=只 M Desk | 配置态，必须独立 | C-DUAL/SIDE/MINI-C |
| L05 | [L05-desk-tablet.html](html/L05-desk-tablet.html) | 10–13″ 横/竖常亮 | 远距大字 widget；横侧栏/竖底栏 | 手持 mini 不走这 | T-AND-DESK, iPad Pro |
| L06 | [L06-hand-tablet-mini.html](html/L06-hand-tablet-mini.html) | 8–9″ 16:10 或 3:2 | 单手热区；横竖两套 | 比 Desk 近、比手机宽 | MatePad Mini, iPad mini |
| L07 | [L07-legacy-ipad2.html](html/L07-legacy-ipad2.html) | 1024×768 @1x 4:3 | 单列大字、无 ES 假设、Home 键 | 逻辑可像旧 9.7，运行时不能 | iPad 2 |
| L08 | [L08-pocket-phone.html](html/L08-pocket-phone.html) | 375–440 宽长条 | 底栏 4 项 + 单列；刘海/岛/打孔 | compact/se/standard/large | 直板手机 |
| L09 | [L09-blackberry-key.html](html/L09-blackberry-key.html) | 3:2 极矮 + 实体键 | 底栏让给实体键；少虚拟键盘 | 不是矮版 L08 | KEY2 |
| L10 | [L10-fold-inner.html](html/L10-fold-inner.html) | 近 1:1 内屏 | 双列或上内容下键；避开折痕 | 不是 16:10 Pad | Fold 内屏 |
| L11 | [L11-fold-cover.html](html/L11-fold-cover.html) | Flip/窄外屏 | 时钟+1 句+1 钮 | 不是完整 Web | Flip 外、旧 Fold 外 |
| L12 | [L12-eink-reader.html](html/L12-eink-reader.html) | 6/7″ 3:4 墨水 | 黑白粗线、一臂字、分页 | r6/r7/r7l | PW / 开放 6–7″ |
| L13 | [L13-eink-oasis-keys.html](html/L13-eink-oasis-keys.html) | 同 6″ 像素+右侧键 | 弱 Web + 横竖握 | 锁屏走 L43 | Oasis 弱 Web / Oasis 2/3 |
| L14 | [L14-eink-palma.html](html/L14-eink-palma.html) | 1:2 竖条 | 单列极窄 | 含 Hisense A9，不是 20:9 | Palma / A9 |
| L15 | [L15-eink-large.html](html/L15-eink-large.html) | 10″+ 笔记墨水 | 分栏或笔区；刷新慢 | 含横 16:9 Move | Scribe/rM/10.3 |
| L16 | [L16-eink-badge.html](html/L16-eink-badge.html) | 250×122 条 | 一行身份+一句 | 秒级刷新 | 2.13/2.9 |
| L17 | [L17-eink-deskcard.html](html/L17-eink-deskcard.html) | 400×300 | 大字+时间戳 | 桌牌 | 4.2/7.5 模块 |
| L18 | [L18-watch-squircle.html](html/L18-watch-squircle.html) | AW 圆角方 | App / 通知 / Stack 三态 | 41/45/49 只缩放 | Apple Watch |
| L19 | [L19-watch-round.html](html/L19-watch-round.html) | 466 正圆 | 安全圆内一页一事；表冠或 C 切口 PWR/BOOT | 同画布不同壳；PTT=BOOT 长按 | Wear/国产圆/1.75C |
| L20 | [L20-watch-pill.html](html/L20-watch-pill.html) | 跑道 | 横条状态，不套圆控件 | OPPO 竖矩走 L18 | FIT / 手环条变体 |
| L21 | [L21-notify-channels.html](html/L21-notify-channels.html) | 条/胶囊/角标 | 系统模板字数 | 不是收件箱卡片 | ntfy/Mac/岛/complication |
| L22 | [L22-round-dial.html](html/L22-round-dial.html) | 240 圆+编码器 | 旋选为主，少点按 | 不套 466 皮肤 | Dial / 1.28 |
| L23 | [L23-mcu-bar.html](html/L23-mcu-bar.html) | TFT 条屏 | ticker / 侧栏 | 短/长 variant；墨水条走 L47 | T-Display / HDMI 条 |
| L24 | [L24-mcu-square.html](html/L24-mcu-square.html) | 240 方 | 四角可放状态点 | 不是圆 | 1.54 / SenseCAP |
| L25 | [L25-tab5.html](html/L25-tab5.html) | 5″ 1280×720 横 | 列表+底动作+可选 PTT | 5″ 最高密 MCU | Tab5 |
| L26 | [L26-mcu-portrait.html](html/L26-mcu-portrait.html) | 5–7″ 720×1280 竖 | 远距竖 MCU | **不是** Tab5 竖屏 | Pi TD2 |
| L27 | [L27-mcu-hmi.html](html/L27-mcu-hmi.html) | 800×480 或更矮 | 墙挂大钮 | 含 480×272 | CrowPanel |
| L28 | [L28-cardputer.html](html/L28-cardputer.html) | 短屏+全键盘 | 屏只显示，键输入 | T-Deck 手持档，非同一 SKU | Cardputer / T-Deck |
| L29 | [L29-tv-10foot.html](html/L29-tv-10foot.html) | 1920×1080 远 | 焦点块、少字 | 禁止放大 Pocket | Apple TV 等 |
| L30 | [L30-car-wide.html](html/L30-car-wide.html) | 8:3 扫视 | 一眼+语音；驾驶无 A | Tesla 作宽变体 | CarPlay/AA |
| L31 | [L31-speaker-voice.html](html/L31-speaker-voice.html) | 无像素 | 话术状态机 | 不要视觉稿当产品 | HomePod/Echo |
| L32 | [L32-speaker-show5.html](html/L32-speaker-show5.html) | 2:1 矮 | 一行正文+两大钮 | 不是 Hub | Show 5 |
| L33 | [L33-speaker-hub.html](html/L33-speaker-hub.html) | 7–10″ 厨台 | 语音优先、手湿 | 不是 Desk 平板 | Hub/Show8 |
| L34 | [L34-cli.html](html/L34-cli.html) | 字符网格 | 命令+回显 | 已是批准通道 | SSH |
| L35 | [L35-led.html](html/L35-led.html) | 8×8 / 64×64 | 点阵字/箭头 | 两套扫描模型 | LED |
| L36 | [L36-glasses.html](html/L36-glasses.html) | HUD 小视场 | 余光一行 | 并通知语义 | 眼镜/HUD |
| L37 | [L37-spatial.html](html/L37-spatial.html) | 空间窗 | 浮窗+手势 | 不是 2D 断点 | Vision/Quest |
| L38 | [L38-handheld-deck.html](html/L38-handheld-deck.html) | 7″ 握持 1280 | 双手柄位，弱键 | ≠笔记本 1280 | Deck/Ally |
| L39 | [L39-headless.html](html/L39-headless.html) | 无屏 | 只标「不是 Surface」 | mini 无 UI / 云 | C-MINI-A, cloud |
| L40 | [L40-duo-hinge.html](html/L40-duo-hinge.html) | 两块独立屏+缝 | 左看右控；禁跨缝满宽 | 不是 Fold 柔性 | Surface Duo |
| L41 | [L41-m5-stick.html](html/L41-m5-stick.html) | 竖条+3 键 | 键切页，屏状态 | ≠ Cardputer | Stick |
| L42 | [L42-m5-paper.html](html/L42-m5-paper.html) | 960×540 墨水 MCU | 横墨水+拨轮 | ≠ 400×300 桌牌 | M5 Paper |
| L43 | [L43-eink-lock.html](html/L43-eink-lock.html) | 锁屏 PNG 1072×1448 | 本机/进行中/中转；无钮 | **不是**活 Web | Oasis 锁屏 / PW 锁屏变体 |
| L44 | [L44-personal-voice.html](html/L44-personal-voice.html) | 随身无像素 | 话术状态机 | ≠ 房间 L31 | 快捷指令 / AirPods / 口袋 |
| L45 | [L45-phone-stand.html](html/L45-phone-stand.html) | 竖支架 / 横 StandBy | 远距大字 | ≠ L08 底栏 ≠ L05 | 旧手机 Desk / MagSafe |
| L46 | [L46-stream-deck.html](html/L46-stream-deck.html) | 每键小 LCD | 一键一事 | ≠ L35 点阵 ≠ L28 | Stream Deck |
| L47 | [L47-eink-bar.html](html/L47-eink-bar.html) | 792×272 墨水条 | 静态一句+限额 | ≠ L23 TFT | 5.79″ 电泳条 |
| L48 | [L48-duo-laptop.html](html/L48-duo-laptop.html) | 上下两块 14″ | 上 M / 下 MAI | ≠ L04 左右 ≠ L40 手机 | Zenbook Duo |
| L49 | [L49-android-smart-display.html](html/L49-android-smart-display.html) | 桌面智慧屏 1280×800 | 大字扫视；弱端无批准 | ≠ L05 Pad ≠ L33 厨台语音 | GM800 / 带屏音箱 |

## 2. 复用规则（设计新设备时先走）

1. 先对 **形状**（横矩 / 竖矩 / 近方 / 圆 / 条 / 无屏 / 双屏）。  
2. 再对 **阅读距离**（腕 / 掌 / 桌 50cm / 厨台 1m / 十英尺 / 车内扫视）。  
3. 再对 **刷新**（60Hz / 墨水秒级 / LED 扫描）。  
4. 再对 **输入骨架**（触 / 键 / 语音 / 旋 / 遥控 / 无）。  
5. 四项都落在已有族 → **不要新 HTML**，只在设备表加一行并指定 variant。  
6. 只有尺寸差 → 同一 HTML 的 variant，不新族。

## 3. 角色在各族怎么掉级

| 族 | M | MA | MAI | 说明 |
|---|---|---|---|---|
| L01/L02/L05 | Desk 扫视 | 详情里批准 | 完整 composer | 强设备才真批准 |
| L08/L06 | 单列看 | 底栏两大钮 | PTT 或键 | 弱 token 仍 draft |
| L12–L17 | 主路径 | 物理键 ack 或「去电脑」 | 仅开放 Android 墨水 | 封闭 Kindle 不当 I |
| L18–L20 | 主路径 | 通知 action draft | 听写/PTT | 一屏一事；无键盘行 |
| L21 | 唯一合理 | 最多 3 action | **无** | 点≠已读；ntfy 无 text-input |
| L43 | 唯一合理 | 无 | 无 | 锁屏帧，键只切页 |
| L44 | 播报 | 口头后到电脑 | 主路径 | 随身，不是房间 |
| L45 | 主路径 | 去电脑 | 仅语音一句 | 远距 |
| L46 | 键状态 | draft 预置 | 无自由文本 | 每键 LCD |
| L47 | 主路径 | 去电脑 | 无 | 秒级闪白 |
| L48 | 上屏 | 下屏 | 下屏 | 已读同一会话 |
| L49 | 主路径 | 已读可点；批准去电脑 | 无回发 | 固定电器，不是平板 |
| L19/L22/L25 | 圆/5″ 扫视 | 1–2 大钮 | PTT | 1.75C 真动作仅 DEMO |
| L29/L30 | 主路径 | 不推荐 | 语音一句 | 远/驾驶 |
| L31 | 播报 | 口头确认后仍到强设备 | 主路径 | 无视觉 |
| L34 | TUI 少用 | **已有** | 命令 | 不是 Desk |
| L39 | 无 | 无 | 无 | 算力不是面 |

## 4. 与现有产品面的关系

| 已有 | 对应族 | 关系 |
|---|---|---|
| `web/` 断点 Pocket/手持/平板/桌面 | L08 / **仍是底栏至 820** / 侧栏 821–1280 / L01 | 产品「手持」≠ L06 MatePad；「平板」≠ L05 Desk widget。本目录是线框，不改 web |
| `web/design-demos/terminals-mock.html` | 部分终端 mock | 参考，不复用其产品皮肤到本 kit |
| Aindle Oasis 锁屏 | **L43** | PNG+FBInk；黑白、无动画、新鲜度；L13 只是侧键弱 Web |
| 1.75C 三页 | L19 mcu175 | 左右切页、上下切条、安全圆、BOOT 长按 PTT |
| Tab5 固件 | L25 | 列表/详情/配对；产品横 |
| Watch Lite | L18 | 只读额度/任务，不是通知镜像 |
| iPad2 实验 | L07 | ES5、15s 快照 |
| Android 智慧屏 APK | **L49** | `org.octoooo.r6.display`；`form_factor=ambient` `mobility=fixed`；不要装 companion 手机/平板壳 |
