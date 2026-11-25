(() => {
  'use strict';

  /* ========================================================================
     1. I18N DICTIONARY (zh / en)
     ======================================================================== */
  const I18N = {
    zh: {
      skip: '跳到正文',
      'brand.sub': '手边',
      'demo.pill': 'REDESIGN DEMO',
      'nav.agents': '已有 Agent',
      'nav.theatre': '路由与已读',
      'nav.atlas': '设备图谱',
      'nav.sovereignty': '主权与边界',
      'nav.start': '本地部署',

      'hero.eyebrowRight': '单人尺度 · 自托管',
      'hero.title': '你的 AI，<br><em>就在手边。</em>',
      'hero.slogan': '任何设备，触达你的 Agent。',
      'hero.lead': 'Anyvia 不是又一个聊天壳子，而是你已有 Agent 的注意力分发层。任一设备作输入口，回应只落到当下最合适的那块屏；一条事项在所有设备间共享唯一权威已读状态，记忆与日志留在本地节点。',
      'hero.ctaPrimary': '试玩多端路由剧场',
      'hero.ctaSecondary': '3 分钟本地跑起来',
      'hero.fact1': '127.0.0.1 本地优先 · SQLite WAL + JSONL',
      'hero.fact2': '读没读，全设备只记一次',
      'hero.fact3': '弱认证回发只进 test-inbox',
      'hero.stageInterfaces': '1. 手边设备 · INTERFACE ⇄',
      'hero.stageAgents': '2. 已有 AGENT ⇄',
      'hero.surfPassport': '点击模拟语音口述 · 草稿入 test-inbox',
      'hero.surfWatch': '点击核对续问 · 外出时接收主路由',
      'hero.surfMacName': 'Mac / 本地收件箱',
      'hero.surfInbox': '本机派发 · 专注时静默留存 SQLite',
      'hero.srcClaude': '测试通过 · 等待你确认合并',
      'hero.srcCodex': '补丁已就绪 · 14 项检查通过',
      'hero.srcAgy': '架构评审完成 · 有 2 处决策待定',
      'hero.srcOcto': '报价单核对完毕 · 外发需本人同意',
      'hero.markRead': '标为已读',
      'hero.standby': '点击从本设备发起 · 暂不在主路由',
      'hero.logged': '点击从本机派发 · 专注时静默留存',

      'ctx.home': '桌前',
      'ctx.away': '路上',
      'ctx.dnd': '专注',

      'agents.note': '保留原有的大脑、账户与习惯，只补上最后一米。',
      'agents.title': '不重造大脑。<br><em>接续你已在用的 Agent。</em>',
      'agents.lead': '你的订阅、上下文、项目规则和历史会话已经分散在多个专业 Agent 里。Anyvia 用薄核心契约与适配器把它们织成一张网，通过官方只读通道、Hook 与 MCP / ACP / A2A 协议协作——做事仍交给最擅长的 Agent，到达与已读交给 Anyvia。',
      'agents.claude': '只读钥匙串与官方用量接口，任务结束或需确认时自动推送至手边屏。',
      'agents.codex': '支持登记专属实例与项目授权，经确认后可同会话续问、queue 与 promote。',
      'agents.agy': '本地只读采样多模型配额池，配套任务进展与提问提醒 Hook。',
      'agents.others': '与千手 OctoDesk、OpenCode、Cursor、DeepSeek Harness、Kimi Code、SayDo 协同。',
      'agents.c1t': '原账户与额度',
      'agents.c1d': '不代管密码，不抓浏览器 Cookie',
      'agents.c2t': '显式授权接续',
      'agents.c2d': '绝不暗中接管未授权的桌面终端',
      'agents.c3t': '原处可查记录',
      'agents.c3d': '原生会话留原工具，代表记录留本机',

      'quota.title': '真实口径配额投影',
      'quota.inspect': '查看契约边界',
      'quota.inspectBack': '返回投影视图',
      'quota.sub': '直接读取本机官方客户端状态，只在内存中投影，断线或撤销即清除。单一铜色表达，未知从不画成 0%。',
      'quota.srcClaude': '来源：官方 OAuth usage · 2 分钟前采样',
      'quota.srcCodex': '来源：codex app-server 只读 · 3 分钟前采样',
      'quota.srcAgy': '来源：agy --print /usage · 1 分钟前采样',
      'quota.srcDevin': '停用浏览器 Cookie 抓取 · 历史快照保留不伪造 0%',
      'quota.nearCap': '接近上限',
      'quota.unknown': '用量未知 (null)',
      'quota.legend': '遵循 docs/brand/chart-style.md · 示例投影数据',

      'theatre.note': '暗色精密演示台 · 本地沙盒数据，不连接真实设备。',
      'theatre.title': '恰好抵达。<br><em>一处已读，处处归寂。</em>',
      'theatre.lead': '切换你的生活情境，发射一条新事项，然后试着在桌面小屏、手机或手表上任意一处标为已读——感受单人织网应有的安静秩序。',
      'theatre.tabRouting': 'A · 多端路由与唯一已读',
      'theatre.tabLedger': 'B · 分身委托与四步档案',

      'sim.context': '当前情境 CONTEXT',
      'sim.ctxHome': 'HOME · 在桌前',
      'sim.ctxAway': 'AWAY · 外出路上',
      'sim.ctxDnd': 'DND · 深度专注',
      'sim.event': '模拟来件 EVENT',
      'sim.kindConfirm': '等待你确认',
      'sim.kindProgress': '阶段进展',
      'sim.dispatch': '发射新事项 ↗',
      'sim.markRead': '全端标为已读',

      'hw.read': '标为已读',
      'hw.readDone': '已读',
      'hw.draft': '草稿回复',
      'hw.waitConfirm': '等待你确认',
      'hw.watchRead': '已读',
      'passport.idle': '安静待机 · 仅录音时亮起铜色音量条',
      'passport.listening': '聆听中 · 真实振幅映射（模拟）',
      'passport.transcribing': '转写草稿中 · 仅写入 test-inbox...',
      'passport.done': '草稿已入 test-inbox · side_effect=false',
      'passport.ptt': '模拟语音草稿 (test-inbox)',
      'passport.stop': '停止录音并转写',

      'ledger.commissionLabel': '你交给个人节点的一件事',
      'ledger.commissionText': '“准备两个方向，预算 ¥5,000 内。格式按我的习惯，外发前必须问我。”',
      'ledger.s0t': '按你的偏好，回答格式问题',
      'ledger.s0tag': '已代答',
      'ledger.s1t': '在获准形式中，选了简版 PDF',
      'ledger.s1tag': '已代选',
      'ledger.s2t': '报价还没齐，向工作方补问',
      'ledger.s2tag': '待对方',
      'ledger.s3t': '准备对外发送，等你决定',
      'ledger.s3tag': '需要你',

      'tier.real': '真机链路记录',
      'tier.sim': '软件或模拟器',
      'tier.future': '未来方向',

      'atlas.note': '源码存在 ≠ 构建通过 ≠ 真机验收。逐台如实分级。',
      'atlas.title': '任何手边的屏。<br><em>边界写清楚。</em>',
      'atlas.lead': '我们不写“全平台支持”。每台设备独立身份、独立权限，并按真实工程状态分为三级：真机链路记录、软件或模拟器、未来方向。',
      'atlas.fAll': '全部 (8)',
      'atlas.tab5': '第一块点亮的桌边常驻屏。两阶段固件，大字号呈现当前事项，支持统一语音草稿回复。',
      'atlas.passport': '随身低打扰语音入口。支持最长 180 秒真实音量条录音，静默时彻底安静。',
      'atlas.desktopName': 'macOS / Windows 桌面端',
      'atlas.desktop': '菜单栏 / 托盘常驻网关宿主。Apple Silicon DMG 已公证；Windows 支持 PerMonitorV2 与单行页头。',
      'atlas.web': 'Device 入口（/）与 Owner 管理台（/owner）严格分离；含三皮肤、用量投影与离线反馈。',
      'atlas.iphoneName': 'iPhone（开发签名）',
      'atlas.iphone': '单列克制阅读流与 Apple Speech 听写草稿。明确接收方与发送确认，零红点焦虑。',
      'atlas.android': '直连网关、固定响应式设置页与统一用量卡片；语音使用网关 STT，与 iOS 分别验收。',
      'atlas.watchName': '手表（抬腕一瞥）',
      'atlas.watch': '一屏只放一条事项、来源与时间，点勾即全端已读。绝不在表盘塞复杂列表。',
      'atlas.einkName': '墨伴 / 电子墨水与圆屏',
      'atlas.eink': '按需主动拉取、常显缓存时间与隐私遮挡；绝不把拉取当作已读，不做高频耗电轮询。',

      'sov.note': '架构上写死的红线，而不是隐私政策里的口头承诺。',
      'sov.title': '单人主权。<br><em>安全不变量写进协议里。</em>',
      'sov.l1t': '手边设备表面',
      'sov.l1d': '每台设备独立 Token Hash + 最小 Scope，随时单台吊销。',
      'sov.l2t': '本地网关 + 唯一状态库',
      'sov.l2d': 'SQLite (WAL) + append-only JSONL；数据与记忆留在本机，直连不经云端中转。',
      'sov.l3t': '严格信任防火墙',
      'sov.l3d': '弱认证回发仅写 test-inbox (side_effect_allowed=false)，绝不直通 shell 或文件。',
      'sov.i1t': '不是 SaaS，没有多租户',
      'sov.i1d': 'Owner 只有你一个人。默认监听本机与局域网，跨地连接由你自己选家庭 VPN 或受保护隧道；真实凭据永远留在 gitignored 私有层。',
      'sov.i2t': '弱设备绝不裸奔接 Shell',
      'sov.i2d': '小屏、徽章等弱认证表面的回复与语音转写只进内置 test-inbox，side_effect_allowed=false。音频只留内存与 0600 临时文件，识别完即销毁。',
      'sov.i3t': '六位码显式批准，无静默扩权',
      'sov.i3d': '新设备首连核对 6 位配对码，权限逐项勾选（quota:view 默认关闭）。旧设备升级权限须撤销重配并留痕，不做后台静默放权。',

      'start.note': '从一台旧电脑或日常 Mac、一个熟悉的 Agent 开始。',
      'start.title': '给你的织网，<br><em>一个本地住所。</em>',
      'start.lead': '需要 Node 22 与 pnpm；无需注册任何账号、无需云端数据库。三分钟内把网关跑在本机 127.0.0.1:8787，然后配对你的第一块手边屏。',
      'start.s1t': '在本机启动个人网关',
      'start.s1d': '初始化隔离的 .env 与 SQLite WAL，监听 127.0.0.1:8787。',
      'start.s2t': '发出第一条真实事项',
      'start.s2d': '用 CLI 或 Claude Code SessionEnd Hook 推送一条活动事件。',
      'start.s3t': '核对 6 位码，点亮第一块屏',
      'start.s3d': '打开 Web、手机或 Tab5，Owner 批准最小权限，立即可用。',
      'start.tabSource': '源码运行 (Node 22)',
      'start.tabPair': '发消息与配对',
      'start.tabMac': 'Mac 菜单栏 App',
      'start.hintSource': 'Node 22.23.4 · pnpm 11 · 开源自托管',
      'start.copy': '复制命令',
      'start.copied': '已复制 ✓',

      'faq.title': '把边界先讲清楚',
      'faq.lead': '不回避限制，也不把规划说成现货。',
      'faq.q1': '和官方的 Claude Code Remote Control / Codex 手机端有什么区别？',
      'faq.a1': '官方远程控制服务自家单一 Agent 且集中在手机。Anyvia 是 Agent 无关、多物理表面（桌面小屏 Tab5、语音徽章、手表、墨水屏）、单人自托管的注意力分发层——核心解决“该出现在哪块屏、什么时候打扰、跨设备唯一已读状态”。',
      'faq.q2': '为什么弱认证设备不能直接操控我的电脑或 Agent？',
      'faq.a2': '这是刻意设计的安全红线：小屏和随身语音徽章的回发只能进入 test-inbox（side_effect_allowed=false），绝不直通 shell、文件或外部工具。只有经 Owner 显式登记专属实例、项目及独立控制 grant，且经过草稿核对确认后，才允许按范围投递。',
      'faq.q3': '原 Agent 的订阅、API 计费与历史记录怎么处理？',
      'faq.a3': '优先连接你已有的本机客户端账户，沿用适用额度；原生会话记录留在原工具，Anyvia 只记录路由、代表行为与已读状态。消费订阅不自动覆盖 API 费用，只读、导入与原生接续分别明确标注，绝不混淆。',
      'faq.q4': '如果承载网关的电脑休眠或断网了，手机上会怎样？',
      'faq.a4': '节点与目标执行环境在线时才能持续处理。节点离线时，各个手边表面会如实展示断连或缓存时间戳，绝不把“手机有网”伪装成“本地执行端在线”，也不会在收到回执前谎称已提交。',

      'footer.sig': '任何来路，通向你。',
      'footer.runbook': '运行手册 ↗',
      'footer.demoNote': '关于此重构 Demo',
      'footer.copy': '千手实验室（OctoLab）· Anyvia 手边官网重构概念 Demo',

      'dialog.title': '关于本重构概念 Demo',
      'dialog.p1': '本页面为 Anyvia（手边）官网的全权重构交互原型。严格遵守仓库 Brand01 批准的 A-mark 几何、ui-palette.json 正式浅深色阶、chart-style.md 单强调色图表规范与三级设备诚实分级。',
      'dialog.p2': '页面中所有信号路由、多端已读同步、语音草稿音量条、配额投影与四步委托记录均为浏览器本地沙盒演示数据，不连接真实网关、不访问麦克风，也不触发外部 Agent 动作。'
    },
    en: {
      skip: 'Skip to content',
      'brand.sub': 'Within reach',
      'demo.pill': 'REDESIGN DEMO',
      'nav.agents': 'Agents',
      'nav.theatre': 'Live Theatre',
      'nav.atlas': 'Surface Atlas',
      'nav.sovereignty': 'Security',
      'nav.start': 'Self-Host',

      'hero.eyebrowRight': 'SINGLE-OWNER · SELF-HOSTED',
      'hero.title': 'Your AI.<br><em>Within reach.</em>',
      'hero.slogan': 'Reach your agents. Any device.',
      'hero.lead': 'Anyvia is not another chatbot shell — it is the personal attention & routing layer for the AI agents you already use. Any surface can send input; responses land only on the right screen for the moment, sharing one authoritative read state locally on 127.0.0.1.',
      'hero.ctaPrimary': 'Try the routing theatre',
      'hero.ctaSecondary': 'Run locally in 3 min',
      'hero.fact1': '127.0.0.1 Local-first · SQLite WAL + JSONL',
      'hero.fact2': 'One authoritative read state across screens',
      'hero.fact3': 'Weak-surface replies isolated in test-inbox',
      'hero.stageInterfaces': '1. DEVICES · INTERFACE ⇄',
      'hero.stageAgents': '2. EXISTING AGENTS ⇄',
      'hero.surfPassport': 'Click to dictate · draft into test-inbox',
      'hero.surfWatch': 'Click to follow up · primary when away',
      'hero.surfMacName': 'Mac / Local Inbox',
      'hero.surfInbox': 'Local dispatch · silent SQLite on DND',
      'hero.srcClaude': 'Tests green · waiting to confirm merge',
      'hero.srcCodex': 'Patch ready · 14 checks passed',
      'hero.srcAgy': 'Design review ready · 2 open choices',
      'hero.srcOcto': 'Quote verified · needs approval to send',
      'hero.markRead': 'Mark read',
      'hero.standby': 'Click to send from here · quiet standby',
      'hero.logged': 'Click to dispatch · archived quietly',

      'ctx.home': 'Desk',
      'ctx.away': 'Away',
      'ctx.dnd': 'Focus',

      'agents.note': 'Keep your existing brains, accounts, and habits — add the last meter.',
      'agents.title': 'No new brain.<br><em>Continuity for your agents.</em>',
      'agents.lead': 'Your subscriptions, context, and working threads already live across specialist agents. Anyvia weaves them through thin contracts, official read-only channels, hooks, and MCP / ACP / A2A — letting specialists do the work while Anyvia owns delivery and read state.',
      'agents.claude': 'Read-only keychain/OAuth usage and SessionEnd hooks routed straight to your nearby screen.',
      'agents.codex': 'Explicitly registered instance & project grants for verified follow-ups, queue, and promote.',
      'agents.agy': 'Local read-only multi-model quota sampling via agy CLI with live task & prompt hooks.',
      'agents.others': 'Works alongside OctoDesk, OpenCode, Cursor, DeepSeek Harness, Kimi Code, and SayDo.',
      'agents.c1t': 'Your Own Accounts',
      'agents.c1d': 'No password custody, no browser cookie scraping',
      'agents.c2t': 'Explicit Grants Only',
      'agents.c2d': 'Never hijacks arbitrary desktop TUI sessions',
      'agents.c3t': 'Auditable Continuity',
      'agents.c3d': 'Native history stays native; delegation logs stay local',

      'quota.title': 'Honest Quota Projection',
      'quota.inspect': 'Inspect Contract',
      'quota.inspectBack': 'Visual View',
      'quota.sub': 'Sampled read-only from official local clients, kept in memory only, cleared on disconnect. Single copper accent — unknown is never drawn as 0%.',
      'quota.srcClaude': 'Source: Official OAuth usage · 2m ago',
      'quota.srcCodex': 'Source: codex app-server read-only · 3m ago',
      'quota.srcAgy': 'Source: agy --print /usage · 1m ago',
      'quota.srcDevin': 'Cookie scraping retired · kept hatched, never 0%',
      'quota.nearCap': 'Near limit',
      'quota.unknown': 'Unknown (null)',
      'quota.legend': 'Per docs/brand/chart-style.md · local mock projection',

      'theatre.note': 'Embedded dark instrument panel · local sandbox data, no live devices.',
      'theatre.title': 'Arrive once.<br><em>Read once, quiet everywhere.</em>',
      'theatre.lead': 'Switch your context, dispatch an activity, and tap Mark Read on any single screen — watch the copper unread pip extinguish across every paired surface in unison.',
      'theatre.tabRouting': 'A · Multi-Surface & Read State',
      'theatre.tabLedger': 'B · Delegated 4-Step Audit Ledger',

      'sim.context': 'CURRENT CONTEXT',
      'sim.ctxHome': 'HOME · At Desk',
      'sim.ctxAway': 'AWAY · Mobile',
      'sim.ctxDnd': 'DND · Deep Focus',
      'sim.event': 'SIMULATED ACTIVITY',
      'sim.kindConfirm': 'Needs Confirmation',
      'sim.kindProgress': 'Progress Update',
      'sim.dispatch': 'Dispatch Event ↗',
      'sim.markRead': 'Mark All Read',

      'hw.read': 'Mark read',
      'hw.readDone': 'Read',
      'hw.draft': 'Reply draft',
      'hw.waitConfirm': 'Needs you',
      'hw.watchRead': 'Read',
      'passport.idle': 'Quiet standby · copper meter lights only while recording',
      'passport.listening': 'Listening · real-amplitude meter (simulated)',
      'passport.transcribing': 'Transcribing draft · routing to test-inbox...',
      'passport.done': 'Draft saved to test-inbox · side_effect=false',
      'passport.ptt': 'Simulate Voice Draft (test-inbox)',
      'passport.stop': 'Stop & Transcribe',

      'ledger.commissionLabel': 'One task delegated to your personal node',
      'ledger.commissionText': '“Prepare two options under ¥5,000. Follow my writing format, and ask me before sending externally.”',
      'ledger.s0t': 'Answered format question from preference',
      'ledger.s0tag': 'Answered',
      'ledger.s1t': 'Picked concise PDF within approved forms',
      'ledger.s1tag': 'Chosen',
      'ledger.s2t': 'Followed up on missing venue quote',
      'ledger.s2tag': 'Pending',
      'ledger.s3t': 'Ready to send externally — awaits you',
      'ledger.s3tag': 'Needs you',

      'tier.real': 'Physical Device Path',
      'tier.sim': 'Software / Simulator',
      'tier.future': 'Future Direction',

      'atlas.note': 'Source ≠ build ≠ signed ≠ real hardware. Every tier stated plainly.',
      'atlas.title': 'Every screen within reach.<br><em>Honest tiers only.</em>',
      'atlas.lead': 'We never claim “all platforms supported.” Each device holds an independent identity and least-privilege scopes, grouped strictly into three honest verification tiers.',
      'atlas.fAll': 'All (8)',
      'atlas.tab5': 'First dedicated desk screen. Two-stage firmware, large-type current activity, unified voice draft.',
      'atlas.passport': 'Pocket low-distraction voice badge. Up to 180s real-amplitude metering, totally silent when idle.',
      'atlas.desktopName': 'macOS / Windows Desktop',
      'atlas.desktop': 'Menu bar / tray gateway host. Apple Silicon DMG notarized; Windows PerMonitorV2 single-row header.',
      'atlas.web': 'Device view (/) strictly separated from Owner console (/owner), with themes and quota projection.',
      'atlas.iphoneName': 'iPhone (Dev Signed)',
      'atlas.iphone': 'Calm single-column feed with Apple Speech draft dictation and explicit confirmation — zero badge pileups.',
      'atlas.android': 'Direct gateway + FCM candidate, responsive settings page, and gateway-side STT.',
      'atlas.watchName': 'Watch (Glanceable)',
      'atlas.watch': 'One activity per screen with source, time, and a single checkmark to sync read state everywhere.',
      'atlas.einkName': 'E-Ink / Round 1.75C Companion',
      'atlas.eink': 'On-demand pull with persistent cache timestamp and privacy mask — never counts a fetch as read.',

      'sov.note': 'Architectural invariants enforced in code, not marketing promises.',
      'sov.title': 'Single-owner sovereignty.<br><em>Invariants in the protocol.</em>',
      'sov.l1t': 'Edge Surfaces',
      'sov.l1d': 'Per-device token hash & least-privilege scopes; revoke any screen individually.',
      'sov.l2t': 'Local Gateway & Authority',
      'sov.l2d': 'SQLite (WAL) + append-only JSONL on your own hardware; direct private connection.',
      'sov.l3t': 'Strict Trust Firewall',
      'sov.l3d': 'Weak-surface replies write only to test-inbox (side_effect_allowed=false) — never shell or files.',
      'sov.i1t': 'Not SaaS. Zero Multi-Tenancy.',
      'sov.i1d': 'There is only one owner: you. Listens on localhost / LAN by default; remote reach uses your own VPN or private tunnel while credentials stay gitignored.',
      'sov.i2t': 'Weak Surfaces Never Touch Shell',
      'sov.i2d': 'Replies and voice transcripts from weak surfaces enter test-inbox with side_effect_allowed=false. Audio stays in RAM / 0600 temp files and is deleted immediately.',
      'sov.i3t': '6-Digit Explicit Pairing',
      'sov.i3d': 'Every new surface verifies a 6-digit code and receives explicit scopes (quota:view off by default). Expanding scopes requires revoking and re-approving with an audit event.',

      'start.note': 'Start with one local machine and one agent you already run.',
      'start.title': 'Give your fabric<br><em>a home of its own.</em>',
      'start.lead': 'Just Node 22 and pnpm — no accounts, no hosted cloud required. Boot the gateway on 127.0.0.1:8787 in three minutes and pair your first surface.',
      'start.s1t': 'Start your personal gateway',
      'start.s1d': 'Initialize .env safely and launch SQLite WAL on 127.0.0.1:8787.',
      'start.s2t': 'Send your first real activity',
      'start.s2d': 'Dispatch via CLI or a Claude Code SessionEnd source hook.',
      'start.s3t': 'Approve the 6-digit code',
      'start.s3d': 'Open Web, phone, or Tab5 and grant least-privilege scopes.',
      'start.tabSource': 'From Source (Node 22)',
      'start.tabPair': 'Send & Pair',
      'start.tabMac': 'Mac Menu Bar App',
      'start.hintSource': 'Node 22.23.4 · pnpm 11 · Open-source self-hosted',
      'start.copy': 'Copy',
      'start.copied': 'Copied ✓',

      'faq.title': 'Boundaries stated upfront',
      'faq.lead': 'Clear limits, zero inflated claims.',
      'faq.q1': 'How is this different from Claude Code Remote Control or Codex mobile?',
      'faq.a1': 'Official remote controls serve a single vendor agent on a phone. Anyvia is agent-agnostic, multi-surface (Tab5 desk screen, voice badge, watch, e-ink), single-owner, and self-hosted — focused on which screen should speak, when, and one authoritative read state.',
      'faq.q2': 'Why can’t weak surfaces directly run commands on my Mac or agents?',
      'faq.a2': 'By design: weak-auth replies only enter test-inbox (side_effect_allowed=false) with no route to shell, files, or external tools. Dedicated project follow-ups require explicit owner instance registration, project control grants, and draft confirmation.',
      'faq.q3': 'What happens to my existing agent subscriptions and native history?',
      'faq.a3': 'Anyvia connects to your existing official local clients and leaves native history in the original tool. Consumer plans do not automatically cover API billing, and read-only vs native continuation are always kept distinct.',
      'faq.q4': 'What if the host computer sleeps or goes offline?',
      'faq.a4': 'Surfaces honestly display disconnection or cache timestamps. Anyvia never pretends a phone being online means your execution host is reachable, nor claims submission before an acknowledgement arrives.',

      'footer.sig': 'Every way, back to you.',
      'footer.runbook': 'Runbook ↗',
      'footer.demoNote': 'About this Demo',
      'footer.copy': 'OctoLab · Anyvia Website Redesign Concept Demo',

      'dialog.title': 'About this Redesign Concept Demo',
      'dialog.p1': 'An interactive concept redesign for Anyvia (手边), strictly faithful to Brand01 A-mark geometry, ui-palette.json tokens, single-accent chart rules, and honest 3-tier hardware verification labels.',
      'dialog.p2': 'All routing paths, read-state syncs, voice draft meters, quota projections, and 4-step records run purely in browser memory using mock data. No gateway, microphone, or external agent is contacted.'
    }
  };

  let currentLang = document.documentElement.dataset.lang === 'en' ? 'en' : 'zh';

  function t(key) {
    return (I18N[currentLang] && I18N[currentLang][key]) || I18N.zh[key] || key;
  }

  function applyI18n() {
    document.documentElement.dataset.lang = currentLang;
    document.documentElement.lang = currentLang === 'en' ? 'en' : 'zh-CN';
    document.title = currentLang === 'en'
      ? 'Anyvia — Your AI. Within reach.'
      : 'Anyvia 手边 — 你的 AI，就在手边';

    document.querySelectorAll('[data-i18n]').forEach(el => {
      const key = el.getAttribute('data-i18n');
      if (I18N[currentLang][key] !== undefined) {
        el.textContent = I18N[currentLang][key];
      }
    });
    document.querySelectorAll('[data-i18n-html]').forEach(el => {
      const key = el.getAttribute('data-i18n-html');
      if (I18N[currentLang][key] !== undefined) {
        el.innerHTML = I18N[currentLang][key];
      }
    });

    // Sync accessible aria-labels across languages
    const ariaMap = currentLang === 'en' ? {
      '#main-nav': 'Main navigation',
      '#lang-toggle': 'Switch language',
      '#theme-toggle': 'Toggle color theme',
      '#menu-btn': 'Toggle menu',
      '#close-dialog': 'Close dialog'
    } : {
      '#main-nav': '主导航',
      '#lang-toggle': '切换中英文',
      '#theme-toggle': '切换深浅主题',
      '#menu-btn': '打开菜单',
      '#close-dialog': '关闭'
    };
    Object.entries(ariaMap).forEach(([sel, label]) => {
      const node = document.querySelector(sel);
      if (node) node.setAttribute('aria-label', label);
    });

    // Re-render dynamic widgets in current language
    renderHeroTopology(false);
    renderSimView();
    renderLedger(ledgerIndex);
    renderTermTab(currentTermTab);
    updateQuotaToggleLabel();
  }

  /* ========================================================================
     2. THEME & LANGUAGE & MOBILE NAV
     ======================================================================== */
  const themeBtn = document.getElementById('theme-toggle');
  const langBtn = document.getElementById('lang-toggle');
  const menuBtn = document.getElementById('menu-btn');
  const mainNav = document.getElementById('main-nav');

  function syncThemeAria() {
    const isDark = document.documentElement.dataset.theme === 'dark';
    themeBtn.setAttribute('aria-pressed', String(isDark));
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = isDark ? '#171C18' : '#F7F5F0';
  }
  syncThemeAria();

  themeBtn.addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('anyvia-redesign-theme', next); } catch { /* ignore storage restrictions */ }
    syncThemeAria();
  });

  langBtn.addEventListener('click', () => {
    currentLang = currentLang === 'zh' ? 'en' : 'zh';
    try { localStorage.setItem('anyvia-redesign-lang', currentLang); } catch { /* ignore storage restrictions */ }
    applyI18n();
  });

  menuBtn.addEventListener('click', () => {
    const open = mainNav.classList.toggle('is-open');
    menuBtn.setAttribute('aria-expanded', String(open));
  });
  mainNav.querySelectorAll('a').forEach(a => {
    a.addEventListener('click', () => {
      mainNav.classList.remove('is-open');
      menuBtn.setAttribute('aria-expanded', 'false');
    });
  });

  /* ========================================================================
     3. HERO BIDIRECTIONAL LIVE TOPOLOGY (INTERFACES LEFT ⇄ AGENTS RIGHT)
     ======================================================================== */
  const LEFT_Y = { tab5: 44, passport: 133, watch: 223, inbox: 312 };
  const RIGHT_Y = { claude: 44, codex: 133, antigravity: 223, octodesk: 312 };

  const HERO_AGENTS = {
    claude: {
      zh: '来自 Claude Code · 测试通过，等待确认合并',
      en: 'From Claude Code · Tests passed, awaiting merge confirmation'
    },
    codex: {
      zh: '来自 Codex · 补丁已就绪，14 项门禁检查通过',
      en: 'From Codex · Patch ready, 14 gate checks passed'
    },
    antigravity: {
      zh: '来自 Antigravity · 架构评审完成，2 处决策待定',
      en: 'From Antigravity · Design review done, 2 decisions open'
    },
    octodesk: {
      zh: '来自 OctoDesk · 报价已比对，外发前需本人确认',
      en: 'From OctoDesk · Quote verified, requires approval to send'
    }
  };

  // Inbound (Agent -> Surface) routing per context
  const HERO_INBOUND_ROUTES = {
    home: {
      target: 'tab5',
      whyZh: 'Agent → Interface · context=home → 桌面常驻屏 Tab5 优先级最高，其余屏幕保持安静。',
      whyEn: 'Agent → Interface · context=home → desk screen Tab5 ranked #1; other screens stay quiet.'
    },
    away: {
      target: 'watch',
      whyZh: 'Agent → Interface · context=away → 路由至随身 iPhone + Watch，抬腕一瞥即可标已读。',
      whyEn: 'Agent → Interface · context=away → routed to iPhone + Watch for a single-glance read.'
    },
    dnd: {
      target: 'inbox',
      whyZh: 'Agent → Interface · context=dnd → 专注模式拦截打扰，仅静默写入本地 SQLite 收件箱。',
      whyEn: 'Agent → Interface · context=dnd → focus active; all alerts suppressed, stored in local SQLite.'
    }
  };

  // Outbound (Surface -> Agent) triggers respecting strict security boundaries
  const HERO_OUTBOUND_TRIGGERS = {
    tab5: {
      targetAgent: 'codex',
      guarded: false,
      dirLabel: '→ GRANTED',
      msgZh: '已核对草稿 · 经项目控制 grant 续问 Codex',
      msgEn: 'Draft confirmed · follow-up sent via project grant to Codex',
      agentState: 'RECEIVED · →',
      whyZh: 'Interface → Agent · Tab5 经转写草稿确认 + 显式项目 grant，同会话续问专属 Codex 实例。',
      whyEn: 'Interface → Agent · Tab5 confirmed draft + explicit project grant → continued bound Codex session.'
    },
    passport: {
      targetAgent: 'octodesk',
      guarded: true,
      dirLabel: '→ INBOX',
      msgZh: '16kHz 语音转写 → 隔离落入 test-inbox（不直通执行）',
      msgEn: '16kHz voice draft → isolated in test-inbox (no side effect)',
      agentState: 'GATED · DRAFT',
      whyZh: 'Interface → test-inbox · 弱认证语音徽章严守安全不变量：side_effect_allowed=false，绝不直通外部执行。',
      whyEn: 'Interface → test-inbox · Weak voice badge enforces side_effect_allowed=false; never triggers shell or tools.'
    },
    watch: {
      targetAgent: 'claude',
      guarded: false,
      dirLabel: '→ SENT',
      msgZh: '已选定接收方并确认 · 回传 Claude Code',
      msgEn: 'Recipient verified & confirmed · dispatched to Claude Code',
      agentState: 'RECEIVED · →',
      whyZh: 'Interface → Agent · iPhone + Watch 显式核对接收方后回发，原生会话在 Claude Code 接续。',
      whyEn: 'Interface → Agent · Explicit confirmation on iPhone + Watch routed back to Claude Code.'
    },
    inbox: {
      targetAgent: 'antigravity',
      guarded: false,
      dirLabel: '→ OWNER',
      msgZh: 'Owner 本机直接派发 · 交由 Antigravity 执行',
      msgEn: 'Owner local dispatch · handed to Antigravity',
      agentState: 'RECEIVED · →',
      whyZh: 'Interface → Agent · Mac / Owner 本地节点直接发起任务，沿用本机凭据与 ACP / Hook 通道。',
      whyEn: 'Interface → Agent · Dispatched from local Owner host using native credentials & ACP / Hook.'
    }
  };

  let heroMode = 'agent-to-surface'; // 'agent-to-surface' | 'surface-to-agent'
  let heroCtx = 'home';
  let heroAgent = 'claude';
  let heroSurface = 'tab5';
  let heroRead = false;

  const heroSeg1 = document.getElementById('hero-seg-1');
  const heroSeg2 = document.getElementById('hero-seg-2');
  const heroCore = document.getElementById('hero-gw-core');
  const heroGwDir = document.getElementById('hero-gw-dir');
  const heroWhyCmd = document.getElementById('hero-why-cmd');
  const heroWhy = document.getElementById('hero-why-text');
  const heroFlowBadge = document.getElementById('hero-flow-badge');

  function fireBidirectionalAnim() {
    heroSeg1.classList.remove('is-firing-1');
    heroSeg2.classList.remove('is-firing-2');
    void heroSeg1.getBoundingClientRect();
    heroSeg1.classList.add('is-firing-1');
    heroSeg2.classList.add('is-firing-2');

    heroCore.classList.remove('is-pulsing');
    void heroCore.getBoundingClientRect();
    heroCore.classList.add('is-pulsing');
  }

  function renderHeroTopology(animate = true) {
    // Context switch state
    document.querySelectorAll('[data-hero-ctx]').forEach(btn => {
      const active = btn.dataset.heroCtx === heroCtx;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });

    const surfaceKeys = ['tab5', 'passport', 'watch', 'inbox'];
    const agentKeys = ['claude', 'codex', 'antigravity', 'octodesk'];

    if (heroMode === 'agent-to-surface') {
      const route = HERO_INBOUND_ROUTES[heroCtx];
      const agent = HERO_AGENTS[heroAgent];
      const ry = RIGHT_Y[heroAgent];
      const ly = LEFT_Y[route.target];

      // Draw RIGHT (Agent) -> CENTER -> LEFT (Interface)
      heroSeg1.setAttribute('d', `M 180 ${ry} C 136 ${ry}, 128 178, 90 178`);
      heroSeg2.setAttribute('d', `M 90 178 C 52 178, 44 ${ly}, 4 ${ly}`);
      heroSeg2.classList.remove('is-guarded');

      heroGwDir.textContent = heroRead ? 'READ · 1/1' : '← ARRIVED';
      heroFlowBadge.textContent = currentLang === 'en'
        ? '← AGENT → INTERFACE · 127.0.0.1:8787'
        : '← AGENT 触发 · 到达唯一设备';
      heroWhyCmd.textContent = '$ octo why --last';

      // Left surfaces
      surfaceKeys.forEach(key => {
        const card = document.querySelector(`[data-hero-surface="${key}"]`);
        const msgEl = document.getElementById(`hero-msg-${key}`);
        const stateEl = document.querySelector(`[data-surface-state="${key}"]`);
        const readBtn = document.querySelector(`[data-hero-mark-read="${key}"]`);
        const isTarget = key === route.target;

        card.classList.remove('is-origin');
        card.classList.toggle('is-active', isTarget);
        card.classList.toggle('is-read', isTarget && heroRead);
        card.classList.toggle('is-dimmed', !isTarget);

        if (isTarget) {
          msgEl.textContent = currentLang === 'en' ? agent.en : agent.zh;
          if (heroRead) {
            stateEl.textContent = 'READ · AUTHORITATIVE (1/1)';
            readBtn.hidden = true;
          } else {
            stateEl.textContent = key === 'inbox' ? 'QUEUED · SILENT' : 'UNREAD · ARRIVED';
            readBtn.hidden = false;
            readBtn.textContent = t('hero.markRead');
          }
        } else {
          if (key === 'passport') {
            msgEl.textContent = t('hero.surfPassport');
            stateEl.textContent = 'INPUT READY';
          } else if (key === 'inbox') {
            msgEl.textContent = t('hero.logged');
            stateEl.textContent = 'LOGGED';
          } else {
            msgEl.textContent = t('hero.standby');
            stateEl.textContent = 'STANDBY';
          }
          readBtn.hidden = true;
        }
      });

      // Right agents
      agentKeys.forEach(key => {
        const card = document.querySelector(`[data-hero-agent="${key}"]`);
        const stateEl = document.querySelector(`[data-agent-state="${key}"]`);
        const isOrigin = key === heroAgent;
        card.classList.remove('is-active', 'is-read');
        card.classList.toggle('is-origin', isOrigin);
        card.classList.toggle('is-dimmed', !isOrigin);
        stateEl.textContent = isOrigin ? 'TRIGGERED · ←' : 'CLICK TO TRIGGER';
      });

      heroWhy.textContent = heroRead
        ? (currentLang === 'en'
          ? `activity.read confirmed on ${route.target} → authoritative read state synced; all other surfaces quiet.`
          : `已在 ${route.target} 标为已读 → 网关写下唯一权威已读状态，其余屏幕同步熄灭，不再重复提醒。`)
        : (currentLang === 'en' ? route.whyEn : route.whyZh);
    } else {
      // OUTBOUND: LEFT (Interface) -> CENTER -> RIGHT (Agent or test-inbox gate)
      const trig = HERO_OUTBOUND_TRIGGERS[heroSurface];
      const ly = LEFT_Y[heroSurface];
      const ry = RIGHT_Y[trig.targetAgent];

      heroSeg1.setAttribute('d', `M 0 ${ly} C 44 ${ly}, 52 178, 90 178`);
      heroSeg2.setAttribute('d', `M 90 178 C 128 178, 136 ${ry}, 176 ${ry}`);
      heroSeg2.classList.toggle('is-guarded', Boolean(trig.guarded));

      heroGwDir.textContent = trig.dirLabel;
      heroFlowBadge.textContent = currentLang === 'en'
        ? '→ INTERFACE → AGENT · 127.0.0.1:8787'
        : '→ 设备主动发起 · 触达 Agent';
      heroWhyCmd.textContent = trig.guarded ? '$ octo guard --boundary' : '$ octo route --outbound';

      // Left surfaces
      surfaceKeys.forEach(key => {
        const card = document.querySelector(`[data-hero-surface="${key}"]`);
        const msgEl = document.getElementById(`hero-msg-${key}`);
        const stateEl = document.querySelector(`[data-surface-state="${key}"]`);
        const readBtn = document.querySelector(`[data-hero-mark-read="${key}"]`);
        const isOrigin = key === heroSurface;

        card.classList.remove('is-active', 'is-read');
        card.classList.toggle('is-origin', isOrigin);
        card.classList.toggle('is-dimmed', !isOrigin);
        readBtn.hidden = true;

        if (isOrigin) {
          msgEl.textContent = currentLang === 'en' ? trig.msgEn : trig.msgZh;
          stateEl.textContent = trig.guarded ? 'DRAFT → TEST-INBOX' : 'TRIGGERED · →';
        } else {
          if (key === 'passport') {
            msgEl.textContent = t('hero.surfPassport');
            stateEl.textContent = 'INPUT READY';
          } else if (key === 'inbox') {
            msgEl.textContent = t('hero.surfInbox');
            stateEl.textContent = 'READY';
          } else if (key === 'watch') {
            msgEl.textContent = t('hero.surfWatch');
            stateEl.textContent = 'READY';
          } else {
            msgEl.textContent = t('hero.standby');
            stateEl.textContent = 'READY';
          }
        }
      });

      // Right agents
      agentKeys.forEach(key => {
        const card = document.querySelector(`[data-hero-agent="${key}"]`);
        const stateEl = document.querySelector(`[data-agent-state="${key}"]`);
        const isTarget = key === trig.targetAgent;
        card.classList.remove('is-origin', 'is-read');
        card.classList.toggle('is-active', isTarget);
        card.classList.toggle('is-dimmed', !isTarget);
        stateEl.textContent = isTarget ? trig.agentState : 'CLICK TO TRIGGER';
      });

      heroWhy.textContent = currentLang === 'en' ? trig.whyEn : trig.whyZh;
    }

    if (animate) fireBidirectionalAnim();
  }

  // Context switch always demonstrates Agent -> Interface routing for that context
  document.querySelectorAll('[data-hero-ctx]').forEach(btn => {
    btn.addEventListener('click', () => {
      heroCtx = btn.dataset.heroCtx;
      heroMode = 'agent-to-surface';
      heroRead = false;
      renderHeroTopology(true);
    });
  });

  // Clicking any RIGHT Agent card triggers Agent -> Interface
  document.querySelectorAll('[data-hero-agent]').forEach(btn => {
    btn.addEventListener('click', () => {
      heroAgent = btn.dataset.heroAgent;
      heroMode = 'agent-to-surface';
      heroRead = false;
      renderHeroTopology(true);
    });
  });

  // Clicking any LEFT Interface card triggers Interface -> Agent (or test-inbox guard)
  document.querySelectorAll('[data-hero-surface]').forEach(card => {
    const activateSurface = () => {
      heroSurface = card.dataset.heroSurface;
      heroMode = 'surface-to-agent';
      heroRead = false;
      renderHeroTopology(true);
    };
    card.addEventListener('click', e => {
      if (e.target.closest('[data-hero-mark-read]')) return;
      activateSurface();
    });
    card.addEventListener('keydown', e => {
      if (e.target.closest('[data-hero-mark-read]')) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        activateSurface();
      }
    });
  });

  // Mark-read button inside left surface card
  document.querySelectorAll('[data-hero-mark-read]').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      heroRead = true;
      renderHeroTopology(false);
    });
  });

  /* ========================================================================
     4. QUOTA CONTRACT TOGGLE
     ======================================================================== */
  const quotaBtn = document.getElementById('quota-mode-btn');
  const quotaBarsView = document.getElementById('quota-bars-view');
  const quotaContractView = document.getElementById('quota-contract-view');

  function updateQuotaToggleLabel() {
    const inspecting = quotaBtn.getAttribute('aria-pressed') === 'true';
    quotaBtn.textContent = inspecting ? t('quota.inspectBack') : t('quota.inspect');
  }

  quotaBtn.addEventListener('click', () => {
    const inspecting = quotaBtn.getAttribute('aria-pressed') !== 'true';
    quotaBtn.setAttribute('aria-pressed', String(inspecting));
    quotaBarsView.hidden = inspecting;
    quotaContractView.hidden = !inspecting;
    updateQuotaToggleLabel();
  });

  /* ========================================================================
     5. THEATRE TAB SWITCHING
     ======================================================================== */
  const tabRouting = document.getElementById('tab-routing');
  const tabLedger = document.getElementById('tab-ledger');
  const panelRouting = document.getElementById('panel-routing');
  const panelLedger = document.getElementById('panel-ledger');

  function selectTheatreTab(which) {
    const isRouting = which === 'routing';
    tabRouting.classList.toggle('is-active', isRouting);
    tabRouting.setAttribute('aria-selected', String(isRouting));
    tabLedger.classList.toggle('is-active', !isRouting);
    tabLedger.setAttribute('aria-selected', String(!isRouting));
    panelRouting.hidden = !isRouting;
    panelLedger.hidden = isRouting;
  }
  tabRouting.addEventListener('click', () => selectTheatreTab('routing'));
  tabLedger.addEventListener('click', () => selectTheatreTab('ledger'));

  /* ========================================================================
     6. THEATRE PANEL A — MULTI-SURFACE ROUTING & SINGLE READ STATE
     ======================================================================== */
  const SIM_POOL = {
    confirm: [
      {
        src: 'Claude Code',
        zh: 'PR #214 测试全部通过，等待你确认合并。',
        en: 'PR #214 tests all green. Awaiting merge confirmation.',
        watchZh: 'PR #214 等待确认',
        watchEn: 'Confirm PR #214'
      },
      {
        src: 'OctoDesk',
        zh: '合作方案 PDF 已生成，外发前需本人确认。',
        en: 'Proposal PDF ready. Needs approval before sending.',
        watchZh: '外发需确认',
        watchEn: 'Approve Send'
      },
      {
        src: 'Antigravity',
        zh: '数据库迁移方案有 2 处分歧，等你拍板。',
        en: 'Migration plan has 2 trade-offs waiting for you.',
        watchZh: '迁移方案待定',
        watchEn: '2 Plan Choices'
      }
    ],
    progress: [
      {
        src: 'Codex',
        zh: '固件夜间构建已完成，日志已归档。',
        en: 'Nightly firmware build finished and archived.',
        watchZh: '构建已完成',
        watchEn: 'Build Complete'
      },
      {
        src: 'Claude Code',
        zh: '已完成 18 份契约 SHA256 校验，全部一致。',
        en: 'Verified 18 contract SHA256 digests — all matched.',
        watchZh: '契约校验通过',
        watchEn: '18 Contracts OK'
      }
    ]
  };

  let simCtx = 'home';
  let simKind = 'confirm';
  let simSeq = 0;
  let simUnread = true;
  let simCurrent = SIM_POOL.confirm[0];

  const jsonlLog = document.getElementById('jsonl-log');
  const simAuthState = document.getElementById('sim-auth-state');

  function nowTime() {
    const d = new Date();
    return d.toTimeString().slice(0, 8);
  }

  function appendLog(evName, detail) {
    const li = document.createElement('li');
    li.innerHTML = `<span class="ts">${nowTime()}</span> <span class="ev">${evName}</span> ${detail}`;
    jsonlLog.appendChild(li);
    jsonlLog.scrollTop = jsonlLog.scrollHeight;
  }

  function routedSurfacesFor(ctx) {
    if (ctx === 'home') return ['tab5'];
    if (ctx === 'away') return ['phone', 'watch'];
    return []; // dnd suppresses all active interruptions
  }

  function renderSimView() {
    const routed = routedSurfacesFor(simCtx);

    document.querySelectorAll('[data-sim-ctx]').forEach(btn => {
      const active = btn.dataset.simCtx === simCtx;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
    document.querySelectorAll('[data-sim-kind]').forEach(btn => {
      const active = btn.dataset.simKind === simKind;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });

    // Update each hardware card highlight
    document.querySelectorAll('[data-hw]').forEach(card => {
      const id = card.dataset.hw;
      if (id === 'passport') return; // always ready for input
      const isRouted = routed.includes(id);
      card.classList.toggle('is-routed', isRouted && simUnread);
      card.classList.toggle('is-suppressed', !isRouted);
    });

    const prefix = currentLang === 'en' ? 'From ' : '来自 ';
    const titleText = currentLang === 'en' ? simCurrent.en : simCurrent.zh;
    const watchText = currentLang === 'en' ? simCurrent.watchEn : simCurrent.watchZh;
    const timeShort = nowTime().slice(0, 5);

    // Sources & Titles
    document.querySelector('[data-hw-source="tab5"]').textContent = `${prefix}${simCurrent.src} · ${timeShort}`;
    document.querySelector('[data-hw-title="tab5"]').textContent = titleText;
    document.querySelector('[data-hw-source="phone"]').textContent = `${prefix}${simCurrent.src}`;
    document.querySelector('[data-hw-title="phone"]').textContent = titleText;
    document.querySelector('[data-hw-source="watch"]').textContent = simCurrent.src;
    document.querySelector('[data-hw-title="watch"]').textContent = watchText;

    // Unread dots & read buttons
    document.querySelectorAll('[data-hw-dot]').forEach(dot => {
      dot.classList.toggle('is-cleared', !simUnread);
    });
    document.querySelectorAll('[data-hw-read]').forEach(btn => {
      const isWatch = btn.dataset.hwRead === 'watch';
      if (isWatch) {
        btn.classList.toggle('is-read', !simUnread);
        btn.querySelector('span').textContent = simUnread ? t('hw.watchRead') : '✓';
      } else {
        btn.textContent = simUnread ? t('hw.read') : `${t('hw.readDone')} ✓`;
        btn.disabled = !simUnread;
        btn.style.opacity = simUnread ? '1' : '0.55';
      }
    });

    const phonePill = document.querySelector('[data-hw-pill="phone"]');
    phonePill.classList.toggle('is-read', !simUnread);
    if (!simUnread) {
      phonePill.textContent = t('hw.readDone');
    } else {
      phonePill.textContent = simKind === 'confirm' ? t('hw.waitConfirm') : (currentLang === 'en' ? 'Progress' : '进展');
    }

    simAuthState.textContent = simUnread
      ? `AUTHORITY: GATEWAY · STATE: UNREAD · CONTEXT=${simCtx.toUpperCase()}`
      : `AUTHORITY: GATEWAY · STATE: READ (SYNCED 4/4)`;
  }

  function dispatchSimEvent() {
    const list = SIM_POOL[simKind];
    simSeq = (simSeq + 1) % list.length;
    simCurrent = list[simSeq];
    simUnread = true;
    const id = `act_${Math.floor(1000 + Math.random() * 9000)}`;
    const routed = routedSurfacesFor(simCtx);
    const targetStr = routed.length ? routed.join('+') : 'inbox-only(dnd)';
    appendLog('activity.created', `id="${id}" source="${simCurrent.src.toLowerCase()}" kind="${simKind}"`);
    appendLog('route.decided', `context="${simCtx}" targets="${targetStr}" authority="gateway"`);
    renderSimView();
  }

  function markSimRead(bySurface) {
    if (!simUnread) return;
    simUnread = false;
    appendLog('activity.read', `by="${bySurface}" authority="gateway" propagated_to="all_4_surfaces"`);
    renderSimView();
  }

  document.querySelectorAll('[data-sim-ctx]').forEach(btn => {
    btn.addEventListener('click', () => {
      simCtx = btn.dataset.simCtx;
      const routed = routedSurfacesFor(simCtx);
      appendLog('context.changed', `context="${simCtx}" active_route="${routed.join('+') || 'none(dnd)'}"`);
      renderSimView();
    });
  });

  document.querySelectorAll('[data-sim-kind]').forEach(btn => {
    btn.addEventListener('click', () => {
      simKind = btn.dataset.simKind;
      dispatchSimEvent();
    });
  });

  document.getElementById('sim-dispatch').addEventListener('click', dispatchSimEvent);
  document.getElementById('sim-read-all').addEventListener('click', () => markSimRead('owner-console'));

  document.querySelectorAll('[data-hw-read]').forEach(btn => {
    btn.addEventListener('click', () => markSimRead(btn.dataset.hwRead));
  });

  document.querySelector('[data-hw-reply="tab5"]').addEventListener('click', () => {
    appendLog('reply.draft', `surface="tab5" submit=false target="test-inbox" side_effect_allowed=false`);
  });

  /* AI Passport Voice Draft Simulator (Per 2026-10-19 Recording Spec) */
  const pttBtn = document.getElementById('passport-ptt');
  const passportBars = document.getElementById('passport-bars');
  const passportStatus = document.getElementById('passport-status');
  const passportTimer = document.getElementById('passport-timer');
  let pttInterval = null;
  let pttSec = 0;

  function stopPassportSim(cancelled = false) {
    if (pttInterval) clearInterval(pttInterval);
    pttInterval = null;
    passportBars.classList.remove('is-listening');
    passportBars.querySelectorAll('span').forEach(s => { s.style.height = '6px'; });
    pttBtn.classList.remove('is-active');
    pttBtn.querySelector('span').textContent = t('passport.ptt');

    if (!cancelled) {
      passportStatus.textContent = t('passport.transcribing');
      appendLog('audio.end', `surface="ai-passport" duration=${pttSec}s wav="tmp_0600_deleted"`);
      setTimeout(() => {
        passportStatus.textContent = t('passport.done');
        appendLog('reply.received', `dest="test-inbox" side_effect_allowed=false draft="先按简版方案推进"`);
      }, 650);
    } else {
      passportStatus.textContent = t('passport.idle');
    }
  }

  pttBtn.addEventListener('click', () => {
    if (pttInterval) {
      stopPassportSim(false);
      return;
    }
    pttSec = 0;
    passportTimer.textContent = '00:00 / 03:00';
    passportBars.classList.add('is-listening');
    pttBtn.classList.add('is-active');
    pttBtn.querySelector('span').textContent = t('passport.stop');
    passportStatus.textContent = t('passport.listening');
    appendLog('audio.begin', `surface="ai-passport" format="pcm-s16le" max_sec=180 submit=false`);

    let ticks = 0;
    pttInterval = setInterval(() => {
      ticks += 1;
      // Smooth dynamic amplitude bars (simulated real-time 100ms update)
      passportBars.querySelectorAll('span').forEach((bar, idx) => {
        const energy = 10 + Math.round(Math.random() * 22 * (idx === 3 ? 1.1 : 0.85));
        bar.style.height = `${Math.min(34, energy)}px`;
      });
      if (ticks % 10 === 0) {
        pttSec += 1;
        passportTimer.textContent = `00:0${pttSec} / 03:00`;
        if (pttSec >= 3) stopPassportSim(false);
      }
    }, 100);
  });

  /* ========================================================================
     7. THEATRE PANEL B — DELEGATED 4-STAGE AUDIT LEDGER
     ======================================================================== */
  const LEDGER_DATA = {
    zh: [
      {
        actor: 'Anyvia 代表 · 本地示例',
        title: '“先结论，再给依据。”',
        body: '工作方追问提案格式。个人节点依据你已确认的写作偏好，在授权范围内作了回应。',
        facts: [
          ['用到的记忆', '写作偏好 v3 · 本人明确表达'],
          ['依据的授权', '本次可代答格式与已知背景'],
          ['留下的记录', '原问题、答复与工作方受理回执']
        ],
        feedback: '在授权内完成，不需要打断你再答一次。'
      },
      {
        actor: 'Anyvia 代表 · 本地示例',
        title: '选简版 PDF，先把方向说清。',
        body: '在工作方提供的两种获准交付形式中，按你约定的简洁优先原则作选择。',
        facts: [
          ['可选的形式', '简版 PDF / 长版文档'],
          ['依据的授权', '允许选择本次交付形式'],
          ['留下的记录', '清晰标注为代表选择，不冒充本人现场批准']
        ],
        feedback: '仅选择交付形式，绝不包含付费、外发或扩大预算。'
      },
      {
        actor: 'Anyvia 代表 → 外部 Agent',
        title: '缺的那份报价，仍记挂着。',
        body: '提案还缺场地报价。节点按委托补问一次，并将事项保留在未结清单中等待回复。',
        facts: [
          ['发现的缺项', '场地报价与来源尚未补齐'],
          ['依据的授权', '允许就缺项补问一次'],
          ['下一责任方', '外部 Agent · 未结事项保留']
        ],
        feedback: '已经发出追问，不等于已经取得答案。'
      },
      {
        actor: '需要本人决定',
        title: '这次外发，留给你拍板。',
        body: '工作方申请把提案 v1 外发给协作者 A。对外发送超出分身授权，当前保持拦截状态。',
        facts: [
          ['请求的范围', '仅本次提案 PDF，不附带个人资料库'],
          ['需要注意', '场地报价仍未补齐，预算条件尚未核实'],
          ['你的控制权', '同意本次、拒绝或要求补齐后再审']
        ],
        feedback: '以下按钮仅做本地交互演示，不产生真实授权或外发。',
        decision: true
      }
    ],
    en: [
      {
        actor: 'Anyvia Delegate · Mock',
        title: '“Conclusion first, evidence second.”',
        body: 'The working agent asked about proposal format. Your node replied within granted scope using your verified writing preference.',
        facts: [
          ['Memory used', 'Writing preference v3 · explicitly confirmed'],
          ['Grant basis', 'May answer format & known background'],
          ['Audit trail', 'Prompt, reply, and peer acknowledgement']
        ],
        feedback: 'Handled within scope — no interruption needed.'
      },
      {
        actor: 'Anyvia Delegate · Mock',
        title: 'Selected concise PDF to align direction first.',
        body: 'Picked the concise format among two pre-approved deliverable types.',
        facts: [
          ['Options', 'Concise PDF / Full report'],
          ['Grant basis', 'Allowed to pick deliverable form'],
          ['Audit trail', 'Recorded as delegated choice, never impersonating live approval']
        ],
        feedback: 'Format choice only — never covers spending, external sending, or scope expansion.'
      },
      {
        actor: 'Anyvia Delegate → External Agent',
        title: 'Still tracking the missing venue quote.',
        body: 'Noticed the venue quote was omitted, sent one follow-up, and kept the item open.',
        facts: [
          ['Missing item', 'Venue quote & source citation'],
          ['Grant basis', 'Allowed one follow-up on missing inputs'],
          ['Next owner', 'External agent · open item retained']
        ],
        feedback: 'Sending a follow-up does not equal having an answer.'
      },
      {
        actor: 'Owner Decision Required',
        title: 'External send waits for your call.',
        body: 'Peer requested sending Proposal v1 to Collaborator A. External delivery exceeds delegated scope and remains held.',
        facts: [
          ['Requested payload', 'Proposal PDF only — never your personal vault'],
          ['Caveat', 'Venue quote is still missing; ¥5,000 cap unverified'],
          ['Your options', 'Approve once, reject, or request revision']
        ],
        feedback: 'Buttons below are local UI demos only — nothing is sent.',
        decision: true
      }
    ]
  };

  let ledgerIndex = 0;
  const ledgerRef = document.getElementById('ledger-ref');
  const ledgerActor = document.getElementById('ledger-actor');
  const ledgerTitle = document.getElementById('ledger-title');
  const ledgerBody = document.getElementById('ledger-body');
  const ledgerFacts = document.getElementById('ledger-facts');
  const ledgerActions = document.getElementById('ledger-actions');
  const ledgerFeedback = document.getElementById('ledger-feedback');

  function renderLedger(idx) {
    ledgerIndex = idx;
    const item = LEDGER_DATA[currentLang][idx];
    document.querySelectorAll('[data-ledger]').forEach(btn => {
      const active = Number(btn.dataset.ledger) === idx;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
    ledgerRef.textContent = `RECORD / 00${idx + 1}`;
    ledgerActor.textContent = item.actor;
    ledgerTitle.textContent = item.title;
    ledgerBody.textContent = item.body;
    ledgerFacts.innerHTML = item.facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');
    ledgerFeedback.textContent = item.feedback;

    if (item.decision) {
      ledgerActions.hidden = false;
      ledgerActions.innerHTML = currentLang === 'en'
        ? `<button type="button" data-dec="agree">Demo: Approve once</button><button type="button" data-dec="reject">Reject</button><button type="button" data-dec="modify">Request quote first</button>`
        : `<button type="button" data-dec="agree">演示：同意本次外发</button><button type="button" data-dec="reject">拒绝</button><button type="button" data-dec="modify">补齐报价后再审</button>`;
    } else {
      ledgerActions.hidden = true;
      ledgerActions.innerHTML = '';
    }
  }

  document.querySelectorAll('[data-ledger]').forEach(btn => {
    btn.addEventListener('click', () => renderLedger(Number(btn.dataset.ledger)));
    btn.addEventListener('keydown', e => {
      const idx = Number(btn.dataset.ledger);
      let next = null;
      if (e.key === 'ArrowDown' || e.key === 'ArrowRight') next = (idx + 1) % 4;
      else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') next = (idx + 3) % 4;
      else if (e.key === 'Home') next = 0;
      else if (e.key === 'End') next = 3;
      if (next !== null) {
        e.preventDefault();
        renderLedger(next);
        document.querySelector(`[data-ledger="${next}"]`).focus();
      }
    });
  });

  ledgerActions.addEventListener('click', e => {
    const b = e.target.closest('[data-dec]');
    if (!b) return;
    const msgs = currentLang === 'en' ? {
      agree: 'Simulated approval logged locally; real execution still requires peer receipt. Nothing sent.',
      reject: 'Simulated rejection logged locally. No response dispatched.',
      modify: 'Simulated note: complete the venue quote before asking again. Nothing sent.'
    } : {
      agree: '模拟同意已记入本地演示；真实外发仍需源端受理与执行回执。本页未发送。',
      reject: '模拟：已拒绝本次外发。本页未向工作方发送回应。',
      modify: '模拟：请先补齐场地报价并核实预算，再请我确认。本页未发送。'
    };
    ledgerFeedback.textContent = msgs[b.dataset.dec];
  });

  /* ========================================================================
     8. SURFACE ATLAS FILTERING
     ======================================================================== */
  document.querySelectorAll('[data-filter]').forEach(btn => {
    btn.addEventListener('click', () => {
      const tier = btn.dataset.filter;
      document.querySelectorAll('[data-filter]').forEach(b => {
        const active = b.dataset.filter === tier;
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-pressed', String(active));
      });
      document.querySelectorAll('.atlas-card').forEach(card => {
        card.hidden = tier !== 'all' && card.dataset.tier !== tier;
      });
    });
  });

  /* ========================================================================
     9. SELF-HOSTING TERMINAL TABS & COPY
     ======================================================================== */
  const TERM_SNIPPETS = {
    source: {
      code: `# 1. 安装依赖并补齐本地环境（不覆盖已有 .env）\npnpm install --frozen-lockfile\npnpm env:init -- --env-file .env\n\n# 2. 启动本机网关（默认 127.0.0.1:8787）\npnpm dev`,
      codeEn: `# 1. Install deps & initialize .env safely (never overwrites)\npnpm install --frozen-lockfile\npnpm env:init -- --env-file .env\n\n# 2. Start personal gateway (default 127.0.0.1:8787)\npnpm dev`,
      hintZh: 'Node 22.23.4 · pnpm 11 · 开源自托管',
      hintEn: 'Node 22.23.4 · pnpm 11 · Open-source self-hosted'
    },
    pair: {
      code: `# 1. 检查网关健康并发出第一条事项\ncurl --fail --silent http://127.0.0.1:8787/health\npnpm exec tsx src/cli.ts send "hello from local cli"\n\n# 2. 浏览器打开 http://127.0.0.1:8787/ 核对 6 位码并显式授权\npnpm exec tsx src/cli.ts pair approve <code> \\\n  --target web-surface \\\n  --scopes activity:view,activity:read,reply:create`,
      codeEn: `# 1. Verify health and dispatch your first activity\ncurl --fail --silent http://127.0.0.1:8787/health\npnpm exec tsx src/cli.ts send "hello from local cli"\n\n# 2. Open http://127.0.0.1:8787/ and approve the 6-digit code\npnpm exec tsx src/cli.ts pair approve <code> \\\n  --target web-surface \\\n  --scopes activity:view,activity:read,reply:create`,
      hintZh: 'quota:view 默认关闭 · 需显式添加才会开启配额投影',
      hintEn: 'quota:view is off by default · grant explicitly when needed'
    },
    mac: {
      code: `# 普通 Mac 用户：Apple Silicon 菜单栏 App / DMG\n# 内置 Node 与本地网关，点击图标打开完整管理面板。\n#\n# 当前诚实边界：\n# - Developer ID 签名与 Apple 公证已通过\n# - 尚未公开发布正式 Release，可从仓库本地构建：\npnpm run build:desktop`,
      codeEn: `# For macOS users: Apple Silicon Menu Bar App / DMG\n# Bundles Node & local gateway; click tray icon for full console.\n#\n# Honest status:\n# - Developer ID signed & Apple notarized\n# - Not yet publicly released; build locally from repo:\npnpm run build:desktop`,
      hintZh: '详见 docs/architecture-delivery.md',
      hintEn: 'See docs/architecture-delivery.md for details'
    }
  };

  let currentTermTab = 'source';
  const termCode = document.getElementById('term-code');
  const termHint = document.getElementById('term-hint');
  const copyBtn = document.getElementById('copy-cmd');

  function renderTermTab(tab) {
    currentTermTab = tab;
    const data = TERM_SNIPPETS[tab];
    document.querySelectorAll('[data-term]').forEach(btn => {
      const active = btn.dataset.term === tab;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    termCode.querySelector('code').textContent = currentLang === 'en' ? data.codeEn : data.code;
    termHint.textContent = currentLang === 'en' ? data.hintEn : data.hintZh;
  }

  document.querySelectorAll('[data-term]').forEach(btn => {
    btn.addEventListener('click', () => renderTermTab(btn.dataset.term));
  });

  copyBtn.addEventListener('click', async () => {
    const text = termCode.textContent;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    const span = copyBtn.querySelector('span');
    span.textContent = t('start.copied');
    setTimeout(() => { span.textContent = t('start.copy'); }, 1500);
  });

  /* ========================================================================
     10. HONESTY DIALOG
     ======================================================================== */
  const dialog = document.getElementById('demo-dialog');
  document.getElementById('open-note').addEventListener('click', () => {
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
  });
  document.getElementById('close-dialog').addEventListener('click', () => {
    if (typeof dialog.close === 'function') dialog.close();
    else dialog.removeAttribute('open');
  });
  dialog.addEventListener('click', e => {
    if (e.target === dialog) dialog.close();
  });

  /* ========================================================================
     INIT
     ======================================================================== */
  applyI18n();
})();
