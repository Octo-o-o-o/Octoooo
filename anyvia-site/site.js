(() => {
  'use strict';

  /* ========================================================================
     1. CONCISE PRODUCTION I18N (zh / en)
     ======================================================================== */
  const I18N = {
    zh: {
      skip: '跳到正文',
      'brand.sub': '手边',
      'nav.agents': '已有 Agent',
      'nav.theatre': '路由与已读',
      'nav.atlas': '设备图谱',
      'nav.sovereignty': '主权边界',
      'nav.guide': '接入指南',

      'hero.eyebrowRight': '单人尺度 · 自托管',
      'hero.title': '你的 AI，<br><em>就在手边。</em>',
      'hero.slogan': '任何设备，触达你的 Agent。',
      'hero.lead': '你已有 Agent 的注意力层。任一设备输入，回应只落当下最合适的一块屏；一处已读，全端熄灭，记忆留在本机。',
      'hero.ctaPrimary': '试玩多端路由',
      'hero.ctaSecondary': '本地跑起来',
      'hero.fact1': '127.0.0.1 · SQLite + JSONL',
      'hero.fact2': '读没读，全设备只记一次',
      'hero.fact3': '弱回发止于 test-inbox',
      'hero.stageInterfaces': '1. 手边设备 · INTERFACE ⇄',
      'hero.stageAgents': '2. 已有 AGENT ⇄',
      'hero.ifDesktop': '电脑',
      'hero.ifPhone': '手机',
      'hero.ifWatch': '手表',
      'hero.ifCar': '车机',
      'hero.ifSmart': '智能设备',
      'hero.ifLowpower': '低功耗设备',
      'hero.surfDesktop': '本机直连 · 桌前主路由',
      'hero.surfPhone': '随身查看 · 外出主路由',
      'hero.surfWatch': '抬腕一瞥 · 点勾全端已读',
      'hero.surfCar': '路上口述 · 语音草稿入收件箱',
      'hero.surfSmart': '桌边屏与语音徽章 · 草稿隔离',
      'hero.surfLowpower': '按需拉取 · 专注时静默留存',
      'hero.srcClaude': '测试通过 · 等你确认合并',
      'hero.srcCodex': '补丁就绪 · 14 项检查通过',
      'hero.srcAgy': '评审完成 · 2 处决策待定',
      'hero.srcOcto': '报价核对完 · 外发需确认',
      'hero.markRead': '标为已读',

      'ctx.home': '桌前',
      'ctx.away': '路上',
      'ctx.dnd': '专注',

      'agents.note': '保留原有大脑，只补最后一米。',
      'agents.title': '不造新大脑。<br><em>接续你已在用的 Agent。</em>',
      'agents.lead': '保留原有账户、上下文与会话。经官方只读接口、Hook 与 MCP / ACP / A2A 织网——做事交给原 Agent，到达与已读交给 Anyvia。',
      'agents.claude': '只读官方额度，SessionEnd 自动推屏。',
      'agents.codex': '显式登记实例与项目 grant，同会话续问。',
      'agents.agy': '本地只读多模型配额池与任务提醒 Hook。',
      'agents.others': '协作 OctoDesk、OpenCode、Cursor、SayDo。',
      'agents.c1t': '原账户与额度',
      'agents.c1d': '不抓浏览器 Cookie',
      'agents.c2t': '显式授权接续',
      'agents.c2d': '不暗中接管终端',
      'agents.c3t': '原处可查',
      'agents.c3d': '原生会话留原工具',

      'quota.title': '真实口径配额投影',
      'quota.inspect': '查看契约',
      'quota.inspectBack': '返回投影',
      'quota.sub': '直读本机官方客户端，仅驻内存。单一铜色，未知不画 0%。',
      'quota.srcClaude': '官方 OAuth usage · 2 分钟前',
      'quota.srcCodex': 'codex app-server 只读 · 3 分钟前',
      'quota.srcAgy': 'agy --print /usage · 1 分钟前',
      'quota.srcDevin': '停用 Cookie 抓取 · 绝不伪造 0%',
      'quota.nearCap': '接近上限',
      'quota.unknown': '用量未知 (null)',
      'quota.legend': '示例投影 · 断线即清',

      'theatre.note': '本地沙盒演示 · 不接真实设备。',
      'theatre.title': '恰好抵达。<br><em>一处已读，处处归寂。</em>',
      'theatre.lead': '切情境、发事项、任选一屏标已读——感受单人织网的安静秩序。',
      'theatre.tabRouting': 'A · 多端路由与已读',
      'theatre.tabLedger': 'B · 分身四步档案',

      'sim.context': '情境 CONTEXT',
      'sim.ctxHome': 'HOME · 桌前',
      'sim.ctxAway': 'AWAY · 路上',
      'sim.ctxDnd': 'DND · 专注',
      'sim.event': '来件 EVENT',
      'sim.kindConfirm': '等待确认',
      'sim.kindProgress': '阶段进展',
      'sim.dispatch': '发射新事项 ↗',
      'sim.markRead': '全端已读',

      'hw.capDesk': '01 · 桌面 / TAB5',
      'hw.capPhone': '02 · 手机 IPHONE',
      'hw.capWatch': '03 · 手表 WATCH',
      'hw.capBadge': '04 · 智能徽章 PASSPORT',
      'hw.read': '标为已读',
      'hw.readDone': '已读',
      'hw.draft': '草稿回复',
      'hw.draftSaved': '已入 test-inbox ✓',
      'hw.waitConfirm': '等待确认',
      'hw.watchRead': '已读',
      'passport.idle': '待机静默 · 录音时亮铜色音量条',
      'passport.listening': '聆听中 · 音量映射（模拟）',
      'passport.transcribing': '转写中 · 写入 test-inbox...',
      'passport.done': '已入 test-inbox · side_effect=false',
      'passport.ptt': '模拟语音草稿',
      'passport.stop': '停止并转写',

      'ledger.commissionLabel': '委托条件',
      'ledger.commissionText': '“预算 ¥5,000 内，按我的格式习惯；外发前必须问我。”',
      'ledger.s0t': '按偏好回答格式问题',
      'ledger.s0tag': '已代答',
      'ledger.s1t': '获准范围内选简版 PDF',
      'ledger.s1tag': '已代选',
      'ledger.s2t': '报价未齐，已发补问',
      'ledger.s2tag': '待对方',
      'ledger.s3t': '申请外发，等你拍板',
      'ledger.s3tag': '需要你',

      'tier.real': '真机链路记录',
      'tier.sim': '软件或模拟器',
      'tier.future': '未来方向',

      'atlas.note': '源码存在 ≠ 构建通过 ≠ 真机验收。',
      'atlas.title': '手边的每块屏。<br><em>按真实验收分级。</em>',
      'atlas.lead': '不写“全平台支持”。独立身份、最小权限，状态如实分三级。',
      'atlas.fAll': '全部 (8)',
      'atlas.fReal': '真机链路 (4)',
      'atlas.fSim': '软件 / 模拟 (2)',
      'atlas.fFuture': '未来方向 (2)',
      'atlas.desktopName': '电脑（macOS / Windows）',
      'atlas.desktop': '菜单栏与托盘网关宿主，内置管理台与配对。',
      'atlas.webName': '浏览器（Web Surface）',
      'atlas.web': '设备端（/）与管理端（/owner）隔离，含用量投影。',
      'atlas.iphoneName': '手机（iPhone 开发签名）',
      'atlas.iphone': '单列克制阅读流与语音草稿，确认后发送。',
      'atlas.androidName': '手机 / 屏（Android · GM800）',
      'atlas.android': '直连网关与 FCM 候选，网关侧 STT 听写。',
      'atlas.watchName': '手表（抬腕一瞥）',
      'atlas.watch': '一屏一条事项，抬腕点勾即全端已读。',
      'atlas.carName': '车机（车载语音入口）',
      'atlas.car': '通勤口述交代与语音播报，回发隔离于收件箱。',
      'atlas.smartName': '智能设备（Tab5 · AI Passport）',
      'atlas.smart': '桌边常驻屏与 180 秒真实音量条语音徽章。',
      'atlas.einkName': '低功耗设备（墨伴 / 墨水屏）',
      'atlas.eink': '按需拉取、常显缓存时间，拉取不冒充已读。',

      'sov.note': '写进协议的架构红线。',
      'sov.title': '单人主权。<br><em>不变量写进协议里。</em>',
      'sov.l1t': '手边设备表面',
      'sov.l1d': '独立 Token Hash + 最小 Scope，可单台吊销。',
      'sov.l2t': '本机网关与唯一状态库',
      'sov.l2d': 'SQLite WAL + append-only JSONL 留本机，私有直连不经云端。',
      'sov.l3t': '弱回发隔离墙',
      'sov.l3d': '弱认证回发仅入 <code>test-inbox</code> (<code>side_effect_allowed=false</code>)。',
      'sov.i1t': '单人自托管，非 SaaS',
      'sov.i1d': '默认监听本机与局域网；跨地使用你自己的 VPN 或私有隧道，凭据留在 gitignored 私有层。',
      'sov.i2t': '弱设备绝不直通 Shell',
      'sov.i2d': '小屏与语音徽章回发止步 <code>test-inbox</code>；临时音频仅留内存/0600 临时目录，转写完即删。',
      'sov.i3t': '六位码批准，无静默扩权',
      'sov.i3d': '首连核对 6 位码并逐项授权（<code>quota:view</code> 默认关）；扩权须撤销重配并留痕。',

      'start.note': '从一台本机与一个熟悉 Agent 开始。',
      'start.title': '给你的织网，<br><em>一个本地住所。</em>',
      'start.lead': 'Node 22 + pnpm，零云端账号，三分钟跑在 127.0.0.1:8787。',
      'start.s1t': '启动本机网关',
      'start.s1d': '初始化 .env 与 SQLite WAL，监听 127.0.0.1:8787。',
      'start.s2t': '发出第一条事项',
      'start.s2d': '经 CLI 或 Claude Code Hook 推送真实活动。',
      'start.s3t': '核对 6 位码点亮首屏',
      'start.s3d': '打开 Web、手机或 Tab5，按最小权限批准。',
      'start.guideLink': '完整接入指南 ↗',
      'start.runbookLink': '运行手册 ↗',
      'start.tabSource': '源码运行 (Node 22)',
      'start.tabPair': '发消息与配对',
      'start.tabMac': 'Mac 菜单栏 App',
      'start.hintSource': 'Node 22.23.4 · pnpm 11 · 开源自托管',
      'start.copy': '复制',
      'start.copied': '已复制 ✓',

      'faq.title': '把边界讲清楚',
      'faq.lead': '不回避限制，不把规划当现货。',
      'faq.q1': '和官方远程控制（Claude / Codex 手机端）有什么区别？',
      'faq.a1': '官方工具只管自家 Agent 且仅限手机。Anyvia 是 Agent 无关、多物理表面（Tab5 桌屏、语音徽章、手表、墨水屏）、自托管的注意力层——只解决“落哪块屏、何时打扰、唯一已读”。',
      'faq.q2': '为什么弱认证设备不能直接操作电脑？',
      'faq.a2': '刻意写死的安全边界：小屏与语音徽章回发止于 test-inbox（side_effect_allowed=false）。项目续问需 Owner 显式登记实例与 grant，并经草稿确认。',
      'faq.q3': '订阅、API 计费与历史记录怎样处理？',
      'faq.a3': '优先连接已有本机客户端，原生历史留在原工具。消费订阅不自动覆盖 API 费用；只读、导入与原生接续明确区分。',
      'faq.q4': '承载网关的电脑离线或休眠时会怎样？',
      'faq.a4': '手边表面会如实显示断连或缓存时间，绝不把手机在线伪装成执行端在线，也不在收到回执前声称已提交。',

      'footer.sig': '任何来路，通向你。',
      'footer.guide': '接入指南 ↗',
      'footer.octodesk': '千手 OctoDesk ↗',
      'footer.note': '站点说明',
      'footer.copy': '千手实验室（OctoLab）出品 · 单人尺度设备 × AI 织网',

      'dialog.title': '关于 Anyvia 与本页说明',
      'dialog.p1': 'Anyvia（手边）是单人尺度的本地设备 × AI 织网，将你手边的设备与已有的 Agent 连接起来，共享唯一权威已读状态。',
      'dialog.p2': '本页的双向拓扑、多端路由、语音草稿、配额投影与四步档案均为本地沙盒演示，不连接真实网关、不访问麦克风、不触发外部动作。',
      'dialog.p3': '第三方图标与名称仅用于识别对应工具，不代表商业合作背书。'
    },
    en: {
      skip: 'Skip to content',
      'brand.sub': 'Within reach',
      'nav.agents': 'Agents',
      'nav.theatre': 'Live Theatre',
      'nav.atlas': 'Surface Atlas',
      'nav.sovereignty': 'Security',
      'nav.guide': 'Guide',

      'hero.eyebrowRight': 'SINGLE-OWNER · SELF-HOSTED',
      'hero.title': 'Your AI.<br><em>Within reach.</em>',
      'hero.slogan': 'Reach your agents. Any device.',
      'hero.lead': 'The personal attention layer for your existing agents. Input from any surface, arrive on the right screen once, read once everywhere — local on 127.0.0.1.',
      'hero.ctaPrimary': 'Try routing theatre',
      'hero.ctaSecondary': 'Self-host locally',
      'hero.fact1': 'Local 127.0.0.1 · SQLite + JSONL',
      'hero.fact2': 'One read state across every screen',
      'hero.fact3': 'Weak replies isolated in test-inbox',
      'hero.stageInterfaces': '1. DEVICES · INTERFACE ⇄',
      'hero.stageAgents': '2. EXISTING AGENTS ⇄',
      'hero.ifDesktop': 'Desktop',
      'hero.ifPhone': 'Phone',
      'hero.ifWatch': 'Watch',
      'hero.ifCar': 'Car',
      'hero.ifSmart': 'Smart Devices',
      'hero.ifLowpower': 'Low-Power',
      'hero.surfDesktop': 'Local host · primary at desk',
      'hero.surfPhone': 'Mobile view · primary when away',
      'hero.surfWatch': 'One-glance · tap to read everywhere',
      'hero.surfCar': 'Commute voice · draft to test-inbox',
      'hero.surfSmart': 'Tab5 desk screen & Passport badge',
      'hero.surfLowpower': 'On-demand pull · quiet on DND',
      'hero.srcClaude': 'Tests green · confirm merge',
      'hero.srcCodex': 'Patch ready · 14 checks passed',
      'hero.srcAgy': 'Review ready · 2 choices open',
      'hero.srcOcto': 'Quote verified · confirm send',
      'hero.markRead': 'Mark read',

      'ctx.home': 'Desk',
      'ctx.away': 'Away',
      'ctx.dnd': 'Focus',

      'agents.note': 'Keep your existing brains. Add the last meter.',
      'agents.title': 'No new brain.<br><em>Keep your existing agents.</em>',
      'agents.lead': 'Keep your accounts, context, and threads. Connect via official read-only APIs, hooks, and MCP / ACP / A2A.',
      'agents.claude': 'Read-only official usage & SessionEnd hooks.',
      'agents.codex': 'Explicit instance & project grants for follow-ups.',
      'agents.agy': 'Local multi-model quota sampling & task hooks.',
      'agents.others': 'Works with OctoDesk, OpenCode, Cursor, SayDo.',
      'agents.c1t': 'Your Accounts',
      'agents.c1d': 'No browser cookie scraping',
      'agents.c2t': 'Explicit Grants',
      'agents.c2d': 'No silent terminal hijack',
      'agents.c3t': 'Native History',
      'agents.c3d': 'Threads stay in original tools',

      'quota.title': 'Honest Quota Projection',
      'quota.inspect': 'Contract',
      'quota.inspectBack': 'Bars View',
      'quota.sub': 'Read-only from official local clients, memory-only. Single copper accent; unknown never drawn as 0%.',
      'quota.srcClaude': 'Official OAuth usage · 2m ago',
      'quota.srcCodex': 'codex app-server read-only · 3m ago',
      'quota.srcAgy': 'agy --print /usage · 1m ago',
      'quota.srcDevin': 'Cookie scraping retired · never 0%',
      'quota.nearCap': 'Near limit',
      'quota.unknown': 'Unknown (null)',
      'quota.legend': 'Mock projection · cleared on disconnect',

      'theatre.note': 'Local sandbox · no real devices connected.',
      'theatre.title': 'Arrive once.<br><em>Read once, quiet everywhere.</em>',
      'theatre.lead': 'Switch context, dispatch an event, and mark read on any screen.',
      'theatre.tabRouting': 'A · Multi-Surface & Read State',
      'theatre.tabLedger': 'B · 4-Step Audit Ledger',

      'sim.context': 'CONTEXT',
      'sim.ctxHome': 'HOME · Desk',
      'sim.ctxAway': 'AWAY · Mobile',
      'sim.ctxDnd': 'DND · Focus',
      'sim.event': 'EVENT',
      'sim.kindConfirm': 'Confirm',
      'sim.kindProgress': 'Progress',
      'sim.dispatch': 'Dispatch ↗',
      'sim.markRead': 'Read All',

      'hw.capDesk': '01 · DESK / TAB5',
      'hw.capPhone': '02 · PHONE IPHONE',
      'hw.capWatch': '03 · WATCH',
      'hw.capBadge': '04 · BADGE PASSPORT',
      'hw.read': 'Mark read',
      'hw.readDone': 'Read',
      'hw.draft': 'Reply draft',
      'hw.draftSaved': 'In test-inbox ✓',
      'hw.waitConfirm': 'Needs you',
      'hw.watchRead': 'Read',
      'passport.idle': 'Silent · copper meter only while recording',
      'passport.listening': 'Listening · amplitude meter (mock)',
      'passport.transcribing': 'Transcribing → test-inbox...',
      'passport.done': 'Saved in test-inbox · side_effect=false',
      'passport.ptt': 'Simulate Voice Draft',
      'passport.stop': 'Stop & Transcribe',

      'ledger.commissionLabel': 'Delegation scope',
      'ledger.commissionText': '“Under ¥5,000, use my format; ask me before sending externally.”',
      'ledger.s0t': 'Answered format from preference',
      'ledger.s0tag': 'Answered',
      'ledger.s1t': 'Picked concise PDF within scope',
      'ledger.s1tag': 'Chosen',
      'ledger.s2t': 'Followed up on missing quote',
      'ledger.s2tag': 'Pending',
      'ledger.s3t': 'External send awaits your call',
      'ledger.s3tag': 'Needs you',

      'tier.real': 'Physical Device Path',
      'tier.sim': 'Software / Simulator',
      'tier.future': 'Future Direction',

      'atlas.note': 'Source ≠ build ≠ signed ≠ real hardware.',
      'atlas.title': 'Every nearby screen.<br><em>Honest tiers only.</em>',
      'atlas.lead': 'No “all platforms supported” hype. Independent identity, least privilege, three real tiers.',
      'atlas.fAll': 'All (8)',
      'atlas.fReal': 'Physical (4)',
      'atlas.fSim': 'Simulator (2)',
      'atlas.fFuture': 'Direction (2)',
      'atlas.desktopName': 'Desktop (macOS / Windows)',
      'atlas.desktop': 'Menu bar / tray gateway host & owner console.',
      'atlas.webName': 'Browser (Web Surface)',
      'atlas.web': 'Device (/) isolated from Owner (/owner) + quota view.',
      'atlas.iphoneName': 'Phone (iPhone Dev Signed)',
      'atlas.iphone': 'Calm single-column feed & confirmed dictation.',
      'atlas.androidName': 'Phone / Screen (Android · GM800)',
      'atlas.android': 'Direct + FCM candidate with gateway-side STT.',
      'atlas.watchName': 'Watch (Glanceable)',
      'atlas.watch': 'One item per screen; one tap syncs read everywhere.',
      'atlas.carName': 'Car (In-Vehicle Voice)',
      'atlas.car': 'Commute voice dictation & readout isolated in inbox.',
      'atlas.smartName': 'Smart Devices (Tab5 · Passport)',
      'atlas.smart': 'Dedicated desk screen & 180s voice badge.',
      'atlas.einkName': 'Low-Power (E-Ink Companion)',
      'atlas.eink': 'On-demand pull with cache timestamp; pull ≠ read.',

      'sov.note': 'Protocol invariants enforced in code.',
      'sov.title': 'Single-owner sovereignty.<br><em>Invariants in the protocol.</em>',
      'sov.l1t': 'Edge Surfaces',
      'sov.l1d': 'Per-device token hash & least-privilege scopes.',
      'sov.l2t': 'Local Node & Authority',
      'sov.l2d': 'SQLite WAL + append-only JSONL on your own hardware.',
      'sov.l3t': 'Trust Firewall',
      'sov.l3d': 'Weak replies write only to <code>test-inbox</code> (<code>side_effect_allowed=false</code>).',
      'sov.i1t': 'Single-Owner, Not SaaS',
      'sov.i1d': 'Listens on localhost / LAN by default; remote reach uses your own VPN or private tunnel.',
      'sov.i2t': 'Weak Surfaces Never Touch Shell',
      'sov.i2d': 'Small screen & badge replies stop at <code>test-inbox</code>; temp audio is deleted right after STT.',
      'sov.i3t': '6-Digit Pairing, No Silent Expansion',
      'sov.i3d': 'Every device approves a 6-digit code & explicit scopes (<code>quota:view</code> off by default).',

      'start.note': 'Start with one machine and one agent.',
      'start.title': 'Give your fabric<br><em>a local home.</em>',
      'start.lead': 'Node 22 + pnpm, zero cloud account — boot on 127.0.0.1:8787 in 3 minutes.',
      'start.s1t': 'Start local gateway',
      'start.s1d': 'Init .env & SQLite WAL on 127.0.0.1:8787.',
      'start.s2t': 'Send first activity',
      'start.s2d': 'Dispatch via CLI or a Claude Code hook.',
      'start.s3t': 'Approve 6-digit code',
      'start.s3d': 'Open Web, phone, or Tab5 with least privilege.',
      'start.guideLink': 'Full Connection Guide ↗',
      'start.runbookLink': 'Runbook ↗',
      'start.tabSource': 'From Source (Node 22)',
      'start.tabPair': 'Send & Pair',
      'start.tabMac': 'Mac Menu Bar App',
      'start.hintSource': 'Node 22.23.4 · pnpm 11 · Open-source self-hosted',
      'start.copy': 'Copy',
      'start.copied': 'Copied ✓',

      'faq.title': 'Boundaries stated upfront',
      'faq.lead': 'Clear limits, zero inflated claims.',
      'faq.q1': 'How is this different from Claude Remote Control or Codex mobile?',
      'faq.a1': 'Vendor remotes serve one agent on phones. Anyvia is agent-agnostic, multi-surface (Tab5, voice badge, watch, e-ink), and self-hosted — focused on which screen speaks, when, and one authoritative read state.',
      'faq.q2': 'Why can’t weak surfaces run commands directly?',
      'faq.a2': 'Hard security boundary: weak replies stop at test-inbox (side_effect_allowed=false). Project follow-ups require explicit instance registration, grants, and draft confirmation.',
      'faq.q3': 'How are subscriptions, API billing, and history handled?',
      'faq.a3': 'Connects to existing local clients while keeping native history in original tools. Consumer plans do not cover API billing; read-only vs continuation are kept distinct.',
      'faq.q4': 'What if the host computer sleeps or goes offline?',
      'faq.a4': 'Surfaces honestly display disconnection or cache timestamps — never pretending a phone online means the host is reachable.',

      'footer.sig': 'Every way, back to you.',
      'footer.guide': 'Guide ↗',
      'footer.octodesk': 'OctoDesk ↗',
      'footer.note': 'Site notes',
      'footer.copy': 'OctoLab · Single-owner Device × AI Fabric',

      'dialog.title': 'About Anyvia & This Page',
      'dialog.p1': 'Anyvia is a single-owner local device × AI fabric connecting your nearby surfaces with your existing agents under one authoritative read state.',
      'dialog.p2': 'All interactive routing, voice drafts, quota bars, and 4-step records run purely in browser memory using mock data. No gateway, mic, or external action is triggered.',
      'dialog.p3': 'Third-party names are used solely to identify respective tools and do not imply endorsement.'
    }
  };

  const root = document.documentElement;
  const mq = matchMedia('(prefers-color-scheme: dark)');
  let currentLang = root.dataset.lang === 'en' ? 'en' : 'zh';
  let themePref = root.dataset.themePreference || 'system';

  function t(key) {
    return (I18N[currentLang] && I18N[currentLang][key]) || I18N.zh[key] || key;
  }

  /* ========================================================================
     2. THEME, LANGUAGE, CROSS-TAB SYNC & ACCESSIBLE MENU
     ======================================================================== */
  const themeBtn = document.getElementById('theme-toggle');
  const langBtn = document.getElementById('language');
  const menuBtn = document.getElementById('menu-toggle');
  const siteNav = document.getElementById('site-nav');

  function syncThemeUI() {
    const dark = root.dataset.theme === 'dark';
    const en = currentLang === 'en';
    if (themeBtn) {
      const label = dark
        ? (en ? 'Switch to light mode' : '切换为浅色模式')
        : (en ? 'Switch to dark mode' : '切换为深色模式');
      themeBtn.setAttribute('aria-label', label);
      themeBtn.title = label;
      themeBtn.setAttribute('aria-pressed', String(dark));
    }
    const chrome = document.querySelector('meta[name="theme-color"]');
    if (chrome) chrome.content = dark ? '#262321' : '#FAF9F6';
  }

  function applyTheme(pref, persist = true) {
    themePref = ['light', 'dark', 'system'].includes(pref) ? pref : 'system';
    const resolved = themePref === 'system' ? (mq.matches ? 'dark' : 'light') : themePref;
    root.dataset.theme = resolved;
    root.dataset.themePreference = themePref;
    if (persist) {
      try { localStorage.setItem('anyvia-theme', themePref); } catch { /* ignore storage restrictions */ }
    }
    syncThemeUI();
  }

  if (themeBtn) {
    themeBtn.addEventListener('click', () => {
      applyTheme(root.dataset.theme === 'dark' ? 'light' : 'dark');
    });
  }
  mq.addEventListener('change', () => {
    if (themePref === 'system') applyTheme('system', false);
  });

  function applyI18n() {
    root.dataset.lang = currentLang;
    root.lang = currentLang === 'en' ? 'en' : 'zh-CN';
    document.title = currentLang === 'en'
      ? 'Anyvia — Your AI. Within reach.'
      : 'Anyvia 手边 — 你的 AI，就在手边';

    document.querySelectorAll('[data-i18n]').forEach(el => {
      const key = el.getAttribute('data-i18n');
      if (I18N[currentLang][key] !== undefined) el.textContent = I18N[currentLang][key];
    });
    document.querySelectorAll('[data-i18n-html]').forEach(el => {
      const key = el.getAttribute('data-i18n-html');
      if (I18N[currentLang][key] !== undefined) el.innerHTML = I18N[currentLang][key];
    });

    const ariaMap = currentLang === 'en' ? {
      '#site-nav': 'Main navigation',
      '#language': '切换到中文',
      '#menu-toggle': 'Menu',
      '#close-dialog': 'Close'
    } : {
      '#site-nav': '主导航',
      '#language': 'Switch to English',
      '#menu-toggle': '菜单',
      '#close-dialog': '关闭'
    };
    Object.entries(ariaMap).forEach(([sel, label]) => {
      const node = document.querySelector(sel);
      if (node) node.setAttribute('aria-label', label);
    });

    syncThemeUI();
    renderHeroTopology(false);
    renderSimView();
    renderPassportState();
    renderLedger(ledgerIndex);
    renderTermTab(currentTermTab);
    updateQuotaToggleLabel();
  }

  function setLang(next, persist = true) {
    currentLang = next === 'en' ? 'en' : 'zh';
    if (persist) {
      try { localStorage.setItem('anyvia-lang', currentLang); } catch { /* ignore storage restrictions */ }
    }
    applyI18n();
  }

  if (langBtn) {
    langBtn.addEventListener('click', () => setLang(currentLang === 'en' ? 'zh' : 'en'));
  }

  window.addEventListener('storage', e => {
    if (e.key === 'anyvia-theme') applyTheme(e.newValue || 'system', false);
    if (e.key === 'anyvia-lang' && ['zh', 'en'].includes(e.newValue)) setLang(e.newValue, false);
  });
  window.addEventListener('pageshow', () => {
    try {
      const th = localStorage.getItem('anyvia-theme');
      if (['light', 'dark', 'system'].includes(th)) applyTheme(th, false);
      const lg = localStorage.getItem('anyvia-lang');
      if (['zh', 'en'].includes(lg) && lg !== currentLang) setLang(lg, false);
    } catch { /* ignore storage restrictions */ }
  });

  // Mobile Menu (click outside / Esc / focusout / resize safe)
  if (menuBtn && siteNav) {
    const syncMenu = open => {
      siteNav.dataset.open = String(open);
      menuBtn.setAttribute('aria-expanded', String(open));
      const use = menuBtn.querySelector('use');
      if (use) use.setAttribute('href', open ? '#i-close' : '#i-menu');
    };
    const closeMenu = (restore = false) => {
      const wasOpen = siteNav.dataset.open === 'true';
      syncMenu(false);
      if (wasOpen && restore) menuBtn.focus();
    };
    menuBtn.addEventListener('click', () => syncMenu(siteNav.dataset.open !== 'true'));
    siteNav.addEventListener('click', e => { if (e.target.closest('a')) closeMenu(); });
    document.addEventListener('click', e => {
      if (siteNav.dataset.open === 'true' && !siteNav.contains(e.target) && !menuBtn.contains(e.target)) closeMenu();
    });
    document.addEventListener('focusin', e => {
      if (siteNav.dataset.open === 'true' && !siteNav.contains(e.target) && !e.target.closest('.site-header')) closeMenu();
    });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') closeMenu(true); });
    window.addEventListener('resize', () => { if (window.innerWidth > 960) closeMenu(); });
  }

  // Legacy hash compatibility
  function resolveLegacyHash() {
    const aliases = { top: 'home', idea: 'agents', experience: 'theatre', story: 'theatre', attention: 'sovereignty', memory: 'sovereignty', reach: 'atlas', privacy: 'sovereignty' };
    const key = location.hash.slice(1);
    if (aliases[key]) location.hash = aliases[key];
    if (['#install', '#devices'].includes(location.hash)) location.replace('guide.html' + location.hash);
  }
  window.addEventListener('hashchange', resolveLegacyHash);
  resolveLegacyHash();

  /* ========================================================================
     3. HERO BIDIRECTIONAL 6x4 LIVE TOPOLOGY (INTERFACES LEFT ⇄ AGENTS RIGHT)
     Order: Desktop -> Phone -> Watch -> Car -> Smart Devices -> Low-Power
     ======================================================================== */
  const LEFT_Y = { desktop: 35, phone: 105, watch: 175, car: 245, smart: 315, lowpower: 385 };
  const RIGHT_Y = { claude: 52, codex: 157, antigravity: 263, octodesk: 368 };

  const SURFACE_KEYS = ['desktop', 'phone', 'watch', 'car', 'smart', 'lowpower'];
  const SURFACE_I18N_KEY = {
    desktop: 'hero.ifDesktop',
    phone: 'hero.ifPhone',
    watch: 'hero.ifWatch',
    car: 'hero.ifCar',
    smart: 'hero.ifSmart',
    lowpower: 'hero.ifLowpower'
  };
  const SURFACE_DEFAULT_COPY = {
    desktop: { key: 'hero.surfDesktop', state: 'STANDBY' },
    phone: { key: 'hero.surfPhone', state: 'STANDBY' },
    watch: { key: 'hero.surfWatch', state: 'READY' },
    car: { key: 'hero.surfCar', state: 'VOICE INPUT' },
    smart: { key: 'hero.surfSmart', state: 'READY' },
    lowpower: { key: 'hero.surfLowpower', state: 'ON-DEMAND' }
  };

  const HERO_AGENTS = {
    claude: { zh: '来自 Claude Code · 测试通过，等你确认', en: 'From Claude Code · Tests green, confirm merge' },
    codex: { zh: '来自 Codex · 补丁就绪，14 项检查通过', en: 'From Codex · Patch ready, 14 checks passed' },
    antigravity: { zh: '来自 Antigravity · 评审完成，2 处待定', en: 'From Antigravity · Review done, 2 open choices' },
    octodesk: { zh: '来自 OctoDesk · 报价已核对，外发待确认', en: 'From OctoDesk · Quote verified, confirm send' }
  };

  const HERO_INBOUND = {
    home: {
      target: 'desktop',
      whyZh: 'Agent → Interface · context=home → 电脑端优先呈现，其余设备保持安静。',
      whyEn: 'Agent → Interface · context=home → Desktop ranked #1; other devices stay quiet.'
    },
    away: {
      target: 'phone',
      whyZh: 'Agent → Interface · context=away → 路由至随身手机与手表，任一处点已读全端熄灭。',
      whyEn: 'Agent → Interface · context=away → routed to Phone & Watch; read once to clear everywhere.'
    },
    dnd: {
      target: 'lowpower',
      whyZh: 'Agent → Interface · context=dnd → 阻断打扰，静默留存本地并供低功耗设备按需拉取。',
      whyEn: 'Agent → Interface · context=dnd → alerts suppressed; queued locally for on-demand low-power pull.'
    }
  };

  const HERO_OUTBOUND = {
    desktop: {
      targetAgent: 'claude',
      guarded: false,
      dirLabel: '→ OWNER',
      msgZh: '本机直接派发 · 接续 Claude Code',
      msgEn: 'Owner local dispatch → Claude Code',
      agentState: 'RECEIVED · →',
      whyZh: 'Interface → Agent · 电脑本机直接派发，沿用本机凭据与原生会话。',
      whyEn: 'Interface → Agent · Dispatched locally from Desktop using native credentials.'
    },
    phone: {
      targetAgent: 'codex',
      guarded: false,
      dirLabel: '→ SENT',
      msgZh: '核对接收方并确认 · 经 grant 续问 Codex',
      msgEn: 'Confirmed recipient · sent via grant to Codex',
      agentState: 'RECEIVED · →',
      whyZh: 'Interface → Agent · 手机端核对接收方并确认后，按显式项目 grant 续问 Codex。',
      whyEn: 'Interface → Agent · Confirmed on Phone and routed via explicit project grant to Codex.'
    },
    watch: {
      targetAgent: 'claude',
      guarded: false,
      dirLabel: '→ QUICK',
      msgZh: '抬腕确认 · 轻回复回传 Claude Code',
      msgEn: 'Wrist confirmation → Claude Code',
      agentState: 'RECEIVED · →',
      whyZh: 'Interface → Agent · 手表抬腕确认或语音草稿核对后回传，全端状态即时同步。',
      whyEn: 'Interface → Agent · Quick confirmation from Watch synced back to Claude Code.'
    },
    car: {
      targetAgent: 'octodesk',
      guarded: true,
      dirLabel: '→ INBOX',
      msgZh: '车载语音口述 → 隔离入 test-inbox',
      msgEn: 'In-car voice → isolated in test-inbox',
      agentState: 'GATED · DRAFT',
      whyZh: 'Interface → test-inbox · 车机弱认证语音严守 side_effect_allowed=false，绝不直通执行。',
      whyEn: 'Interface → test-inbox · Car voice enforces side_effect_allowed=false; never triggers tools.'
    },
    smart: {
      targetAgent: 'codex',
      guarded: true,
      dirLabel: '→ INBOX',
      msgZh: 'Tab5 / Passport 草稿 → 入 test-inbox',
      msgEn: 'Tab5 / Passport draft → test-inbox',
      agentState: 'GATED · DRAFT',
      whyZh: 'Interface → test-inbox · 桌屏与语音徽章回发止步 test-inbox，核对确认后才可转发。',
      whyEn: 'Interface → test-inbox · Desk screen & voice badge replies stop at test-inbox until confirmed.'
    },
    lowpower: {
      targetAgent: 'antigravity',
      guarded: false,
      dirLabel: '→ PULL',
      msgZh: '墨水屏按需发起短追问 · 拉取不冒充已读',
      msgEn: 'E-ink on-demand query · pull != read',
      agentState: 'RECEIVED · →',
      whyZh: 'Interface → Agent · 低功耗设备按需发起单条短查询，缓存时间常显，绝不常驻轮询。',
      whyEn: 'Interface → Agent · Low-power surface sends one on-demand query with explicit cache timestamp.'
    }
  };

  let heroMode = 'agent-to-surface';
  let heroCtx = 'home';
  let heroAgent = 'claude';
  let heroSurface = 'desktop';
  let heroRead = false;

  const heroSeg1 = document.getElementById('hero-seg-1');
  const heroSeg2 = document.getElementById('hero-seg-2');
  const heroCore = document.getElementById('hero-gw-core');
  const heroGwDir = document.getElementById('hero-gw-dir');
  const heroMobileDir = document.getElementById('hero-mobile-dir');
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
    document.querySelectorAll('[data-hero-ctx]').forEach(btn => {
      const active = btn.dataset.heroCtx === heroCtx;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });

    const agents = ['claude', 'codex', 'antigravity', 'octodesk'];

    if (heroMode === 'agent-to-surface') {
      const route = HERO_INBOUND[heroCtx];
      const agent = HERO_AGENTS[heroAgent];
      const ry = RIGHT_Y[heroAgent];
      const ly = LEFT_Y[route.target];

      heroSeg1.setAttribute('d', `M 180 ${ry} C 136 ${ry}, 128 210, 90 210`);
      heroSeg2.setAttribute('d', `M 90 210 C 52 210, 44 ${ly}, 4 ${ly}`);
      heroSeg2.classList.remove('is-guarded');

      heroGwDir.textContent = heroRead ? 'READ · 1/1' : '← ARRIVED';
      heroMobileDir.textContent = heroRead
        ? '✓ READ · SYNCED 1/1'
        : (currentLang === 'en' ? '↑ AGENT → DEVICE' : '↑ AGENT 到达唯一设备');
      heroFlowBadge.textContent = currentLang === 'en'
        ? '← AGENT → DEVICE · 127.0.0.1'
        : '← AGENT 到达唯一设备';
      heroWhyCmd.textContent = '$ octo why --last';

      SURFACE_KEYS.forEach(key => {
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
            stateEl.textContent = key === 'lowpower' ? 'QUEUED · SILENT' : 'UNREAD · ARRIVED';
            readBtn.hidden = false;
            readBtn.textContent = t('hero.markRead');
          }
        } else {
          msgEl.textContent = t(SURFACE_DEFAULT_COPY[key].key);
          stateEl.textContent = SURFACE_DEFAULT_COPY[key].state;
          readBtn.hidden = true;
        }
      });

      agents.forEach(key => {
        const card = document.querySelector(`[data-hero-agent="${key}"]`);
        const stateEl = document.querySelector(`[data-agent-state="${key}"]`);
        const isOrigin = key === heroAgent;
        card.classList.remove('is-active', 'is-read');
        card.classList.toggle('is-origin', isOrigin);
        card.classList.toggle('is-dimmed', !isOrigin);
        stateEl.textContent = isOrigin ? 'TRIGGERED · ←' : 'CLICK TO TRIGGER';
      });

      const targetLabel = t(SURFACE_I18N_KEY[route.target]);
      heroWhy.textContent = heroRead
        ? (currentLang === 'en'
          ? `Read on ${targetLabel} → authoritative read state synced; other screens quiet.`
          : `已在 ${targetLabel} 标为已读 → 唯一权威已读状态同步，其余设备熄灭。`)
        : (currentLang === 'en' ? route.whyEn : route.whyZh);
    } else {
      const trig = HERO_OUTBOUND[heroSurface];
      const ly = LEFT_Y[heroSurface];
      const ry = RIGHT_Y[trig.targetAgent];

      heroSeg1.setAttribute('d', `M 0 ${ly} C 44 ${ly}, 52 210, 90 210`);
      heroSeg2.setAttribute('d', `M 90 210 C 128 210, 136 ${ry}, 176 ${ry}`);
      heroSeg2.classList.toggle('is-guarded', Boolean(trig.guarded));

      heroGwDir.textContent = trig.dirLabel;
      heroMobileDir.textContent = trig.guarded
        ? '↓ TEST-INBOX GUARD'
        : (currentLang === 'en' ? '↓ DEVICE → AGENT' : '↓ 设备主动触达 Agent');
      heroFlowBadge.textContent = currentLang === 'en'
        ? '→ DEVICE → AGENT · 127.0.0.1'
        : '→ 设备主动发起 · 触达 Agent';
      heroWhyCmd.textContent = trig.guarded ? '$ octo guard --boundary' : '$ octo route --outbound';

      SURFACE_KEYS.forEach(key => {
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
          msgEl.textContent = t(SURFACE_DEFAULT_COPY[key].key);
          stateEl.textContent = SURFACE_DEFAULT_COPY[key].state;
        }
      });

      agents.forEach(key => {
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

  document.querySelectorAll('[data-hero-ctx]').forEach(btn => {
    btn.addEventListener('click', () => {
      heroCtx = btn.dataset.heroCtx;
      heroMode = 'agent-to-surface';
      heroRead = false;
      renderHeroTopology(true);
    });
  });

  document.querySelectorAll('[data-hero-agent]').forEach(btn => {
    btn.addEventListener('click', () => {
      heroAgent = btn.dataset.heroAgent;
      heroMode = 'agent-to-surface';
      heroRead = false;
      renderHeroTopology(true);
    });
  });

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
    if (!isRouting) stopPassportSim(true);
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
      { src: 'Claude Code', zh: 'PR #214 测试通过，等待确认合并。', en: 'PR #214 tests green. Confirm merge.', watchZh: 'PR #214 等确认', watchEn: 'Confirm PR #214' },
      { src: 'OctoDesk', zh: '合作方案 PDF 已生成，外发需确认。', en: 'Proposal PDF ready. Confirm send.', watchZh: '外发需确认', watchEn: 'Approve Send' },
      { src: 'Antigravity', zh: '迁移方案有 2 处分歧，等你拍板。', en: 'Migration plan has 2 trade-offs.', watchZh: '迁移方案待定', watchEn: '2 Plan Choices' }
    ],
    progress: [
      { src: 'Codex', zh: '固件夜间构建完成，日志已归档。', en: 'Nightly firmware build archived.', watchZh: '构建已完成', watchEn: 'Build Done' },
      { src: 'Claude Code', zh: '18 份契约 SHA256 校验全部一致。', en: '18 contract SHA256 digests matched.', watchZh: '契约校验通过', watchEn: '18 Contracts OK' }
    ]
  };

  let simCtx = 'home';
  let simKind = 'confirm';
  let simSeq = 0;
  let simUnread = true;
  let simCurrent = SIM_POOL.confirm[0];

  const jsonlLog = document.getElementById('jsonl-log');
  const simAuthState = document.getElementById('sim-auth-state');
  const simReadAllBtn = document.getElementById('sim-read-all');

  function nowTime() {
    return new Date().toTimeString().slice(0, 8);
  }

  function appendLog(evName, detail) {
    const li = document.createElement('li');
    li.innerHTML = `<span class="ts">${nowTime()}</span> <span class="ev">${evName}</span> ${detail}`;
    jsonlLog.appendChild(li);
    while (jsonlLog.children.length > 12) jsonlLog.removeChild(jsonlLog.firstChild);
    jsonlLog.scrollTop = jsonlLog.scrollHeight;
  }

  function routedSurfacesFor(ctx) {
    if (ctx === 'home') return ['tab5'];
    if (ctx === 'away') return ['phone', 'watch'];
    return [];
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

    document.querySelectorAll('[data-hw]').forEach(card => {
      const id = card.dataset.hw;
      if (id === 'passport') return;
      const isRouted = routed.includes(id);
      card.classList.toggle('is-routed', isRouted && simUnread);
      card.classList.toggle('is-suppressed', !isRouted);
    });

    const prefix = currentLang === 'en' ? 'From ' : '来自 ';
    const titleText = currentLang === 'en' ? simCurrent.en : simCurrent.zh;
    const watchText = currentLang === 'en' ? simCurrent.watchEn : simCurrent.watchZh;
    const timeShort = nowTime().slice(0, 5);

    document.querySelector('[data-hw-source="tab5"]').textContent = `${prefix}${simCurrent.src} · ${timeShort}`;
    document.querySelector('[data-hw-title="tab5"]').textContent = titleText;
    document.querySelector('[data-hw-source="phone"]').textContent = `${prefix}${simCurrent.src}`;
    document.querySelector('[data-hw-title="phone"]').textContent = titleText;
    document.querySelector('[data-hw-source="watch"]').textContent = simCurrent.src;
    document.querySelector('[data-hw-title="watch"]').textContent = watchText;

    document.querySelectorAll('[data-hw-dot]').forEach(dot => {
      dot.classList.toggle('is-cleared', !simUnread);
    });
    document.querySelectorAll('[data-hw-read]').forEach(btn => {
      const isWatch = btn.dataset.hwRead === 'watch';
      if (isWatch) {
        btn.classList.toggle('is-read', !simUnread);
        btn.disabled = !simUnread;
        btn.querySelector('span').textContent = simUnread ? t('hw.watchRead') : '✓';
      } else {
        btn.textContent = simUnread ? t('hw.read') : `${t('hw.readDone')} ✓`;
        btn.disabled = !simUnread;
      }
    });
    simReadAllBtn.disabled = !simUnread;

    const phonePill = document.querySelector('[data-hw-pill="phone"]');
    phonePill.classList.toggle('is-read', !simUnread);
    if (!simUnread) {
      phonePill.textContent = t('hw.readDone');
    } else if (simCtx === 'dnd') {
      phonePill.textContent = currentLang === 'en' ? 'Silent' : '静默';
    } else {
      phonePill.textContent = simKind === 'confirm' ? t('hw.waitConfirm') : (currentLang === 'en' ? 'Progress' : '进展');
    }

    if (!simUnread) {
      simAuthState.textContent = 'AUTHORITY: GATEWAY · STATE: READ (SYNCED 4/4)';
    } else if (simCtx === 'dnd') {
      simAuthState.textContent = 'AUTHORITY: GATEWAY · DND (INBOX ONLY)';
    } else {
      simAuthState.textContent = `AUTHORITY: GATEWAY · UNREAD · CONTEXT=${simCtx.toUpperCase()}`;
    }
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
    appendLog('route.decided', `context="${simCtx}" targets="${targetStr}"`);
    renderSimView();
  }

  function markSimRead(bySurface) {
    if (!simUnread) return;
    simUnread = false;
    appendLog('activity.read', `by="${bySurface}" authority="gateway" synced="4/4"`);
    renderSimView();
  }

  document.querySelectorAll('[data-sim-ctx]').forEach(btn => {
    btn.addEventListener('click', () => {
      simCtx = btn.dataset.simCtx;
      const routed = routedSurfacesFor(simCtx);
      appendLog('context.changed', `context="${simCtx}" active="${routed.join('+') || 'inbox-only(dnd)'}"`);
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
  simReadAllBtn.addEventListener('click', () => markSimRead('owner-console'));

  document.querySelectorAll('[data-hw-read]').forEach(btn => {
    btn.addEventListener('click', () => markSimRead(btn.dataset.hwRead));
  });

  // Tab5 draft reply feedback (with timer guard)
  const tab5DraftBtn = document.querySelector('[data-hw-reply="tab5"]');
  let draftBtnTimer = null;
  tab5DraftBtn.addEventListener('click', () => {
    appendLog('reply.draft', 'surface="tab5" submit=false dest="test-inbox" side_effect_allowed=false');
    tab5DraftBtn.textContent = t('hw.draftSaved');
    if (draftBtnTimer) clearTimeout(draftBtnTimer);
    draftBtnTimer = setTimeout(() => { tab5DraftBtn.textContent = t('hw.draft'); }, 1500);
  });

  /* AI Passport Voice Draft State Machine */
  const pttBtn = document.getElementById('passport-ptt');
  const passportBars = document.getElementById('passport-bars');
  const passportStatus = document.getElementById('passport-status');
  const passportTimer = document.getElementById('passport-timer');
  let pttInterval = null;
  let pttDoneTimer = null;
  let pttSec = 0;
  let passportPhase = 'idle';

  function renderPassportState() {
    const statusKey = passportPhase === 'listening'
      ? 'passport.listening'
      : passportPhase === 'transcribing'
        ? 'passport.transcribing'
        : passportPhase === 'done'
          ? 'passport.done'
          : 'passport.idle';
    passportStatus.textContent = t(statusKey);
    pttBtn.querySelector('span').textContent = passportPhase === 'listening'
      ? t('passport.stop')
      : t('passport.ptt');
  }

  function stopPassportSim(cancelled = false) {
    if (pttInterval) clearInterval(pttInterval);
    if (pttDoneTimer) clearTimeout(pttDoneTimer);
    pttInterval = null;
    pttDoneTimer = null;
    passportBars.classList.remove('is-listening');
    passportBars.querySelectorAll('span').forEach(s => { s.style.height = '6px'; });
    pttBtn.classList.remove('is-active');

    if (!cancelled) {
      passportPhase = 'transcribing';
      renderPassportState();
      appendLog('audio.end', `surface="ai-passport" duration=${pttSec}s wav="tmp_0600_deleted"`);
      pttDoneTimer = setTimeout(() => {
        passportPhase = 'done';
        renderPassportState();
        appendLog('reply.received', 'dest="test-inbox" side_effect_allowed=false draft="先按简版推进"');
      }, 600);
    } else {
      passportPhase = 'idle';
      passportTimer.textContent = '00:00 / 03:00';
      renderPassportState();
    }
  }

  pttBtn.addEventListener('click', () => {
    if (pttInterval) {
      stopPassportSim(false);
      return;
    }
    if (pttDoneTimer) clearTimeout(pttDoneTimer);
    pttSec = 0;
    passportPhase = 'listening';
    passportTimer.textContent = '00:00 / 03:00';
    passportBars.classList.add('is-listening');
    pttBtn.classList.add('is-active');
    renderPassportState();
    appendLog('audio.begin', 'surface="ai-passport" format="pcm-s16le" max_sec=180 submit=false');

    let ticks = 0;
    pttInterval = setInterval(() => {
      ticks += 1;
      passportBars.querySelectorAll('span').forEach((bar, idx) => {
        const energy = 10 + Math.round(Math.random() * 20 * (idx === 3 ? 1.1 : 0.85));
        bar.style.height = `${Math.min(32, energy)}px`;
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
        actor: 'Anyvia 代表 · 示例',
        title: '“先结论，再给依据。”',
        body: '工作方追问格式。节点依据已确认偏好在授权内回应。',
        facts: [['记忆', '写作偏好 v3 · 本人确认'], ['授权', '可代答格式与背景'], ['记录', '原问题、答复与回执']],
        feedback: '授权内完成，无需打断你。'
      },
      {
        actor: 'Anyvia 代表 · 示例',
        title: '选简版 PDF，先对齐方向。',
        body: '在获准交付形式中，按简洁优先代选。',
        facts: [['选项', '简版 PDF / 长版文档'], ['授权', '允许选择交付形式'], ['记录', '标明代表选择，不冒充本人']],
        feedback: '仅选格式，不含付费或外发。'
      },
      {
        actor: 'Anyvia → 外部 Agent',
        title: '缺的场地报价，已发补问。',
        body: '发现报价缺项，按委托补问一次并保留未结态。',
        facts: [['缺项', '场地报价尚未补齐'], ['授权', '允许就缺项补问一次'], ['责任方', '外部 Agent · 未结']],
        feedback: '发出问题不等于取得答案。'
      },
      {
        actor: '需要本人决定',
        title: '这次外发，等你拍板。',
        body: '工作方申请外发提案 v1。超出分身授权，当前已拦截。',
        facts: [['范围', '仅提案 PDF，不附个人库'], ['风险', '场地报价未齐，预算未核实'], ['决定权', '同意本次 / 拒绝 / 补齐再审']],
        feedback: '本地交互演示，不触发真实外发。',
        decision: true
      }
    ],
    en: [
      {
        actor: 'Anyvia Delegate · Mock',
        title: '“Conclusion first, evidence second.”',
        body: 'Replied to a format question using your confirmed preference.',
        facts: [['Memory', 'Writing pref v3 · confirmed'], ['Grant', 'May answer format & background'], ['Log', 'Prompt, reply & receipt']],
        feedback: 'Handled in scope — no interruption.'
      },
      {
        actor: 'Anyvia Delegate · Mock',
        title: 'Picked concise PDF first.',
        body: 'Selected concise form among pre-approved deliverables.',
        facts: [['Options', 'Concise PDF / Full doc'], ['Grant', 'May select deliverable form'], ['Log', 'Tagged as delegated choice']],
        feedback: 'Format only — never covers spending or sending.'
      },
      {
        actor: 'Anyvia → External Agent',
        title: 'Followed up on missing quote.',
        body: 'Sent one follow-up for the omitted venue quote and kept item open.',
        facts: [['Gap', 'Venue quote missing'], ['Grant', 'One follow-up allowed'], ['Owner', 'External agent · open']],
        feedback: 'Asking does not equal receiving an answer.'
      },
      {
        actor: 'Owner Decision Required',
        title: 'External send awaits your call.',
        body: 'Peer requested sending Proposal v1 externally — held outside scope.',
        facts: [['Payload', 'PDF only — never personal vault'], ['Caveat', 'Quote missing; budget unverified'], ['Options', 'Approve once / Reject / Revise']],
        feedback: 'Local UI demo only — nothing is sent.',
        decision: true
      }
    ]
  };

  const LEDGER_DECISION_MSGS = {
    zh: {
      agree: '模拟同意已记录；真实外发仍需源端回执。本页未发送。',
      reject: '模拟：已拒绝外发。本页未向工作方发送。',
      modify: '模拟：补齐场地报价后再请我确认。本页未发送。'
    },
    en: {
      agree: 'Simulated approval logged; real send still requires peer receipt. Nothing sent.',
      reject: 'Simulated rejection logged. No response dispatched.',
      modify: 'Simulated note: finish venue quote first. Nothing sent.'
    }
  };

  let ledgerIndex = 0;
  let selectedDec = null;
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
    ledgerFeedback.textContent = (item.decision && selectedDec)
      ? LEDGER_DECISION_MSGS[currentLang][selectedDec]
      : item.feedback;

    if (item.decision) {
      ledgerActions.hidden = false;
      ledgerActions.innerHTML = currentLang === 'en'
        ? '<button type="button" data-dec="agree" aria-pressed="false">Demo: Approve once</button><button type="button" data-dec="reject" aria-pressed="false">Reject</button><button type="button" data-dec="modify" aria-pressed="false">Quote first</button>'
        : '<button type="button" data-dec="agree" aria-pressed="false">演示：同意本次</button><button type="button" data-dec="reject" aria-pressed="false">拒绝</button><button type="button" data-dec="modify" aria-pressed="false">补齐再审</button>';
      if (selectedDec) {
        const activeBtn = ledgerActions.querySelector(`[data-dec="${selectedDec}"]`);
        if (activeBtn) activeBtn.setAttribute('aria-pressed', 'true');
      }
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
    selectedDec = b.dataset.dec;
    ledgerActions.querySelectorAll('button').forEach(btn => {
      btn.setAttribute('aria-pressed', String(btn === b));
    });
    ledgerFeedback.textContent = LEDGER_DECISION_MSGS[currentLang][selectedDec];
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
      code: '# 1. 安装依赖并补齐环境（不覆盖已有 .env）\npnpm install --frozen-lockfile\npnpm env:init -- --env-file .env\n\n# 2. 启动本机网关（127.0.0.1:8787）\npnpm dev',
      codeEn: '# 1. Install & init .env safely (never overwrites)\npnpm install --frozen-lockfile\npnpm env:init -- --env-file .env\n\n# 2. Start personal gateway (127.0.0.1:8787)\npnpm dev',
      hintZh: 'Node 22.23.4 · pnpm 11 · 开源自托管',
      hintEn: 'Node 22.23.4 · pnpm 11 · Open-source self-hosted'
    },
    pair: {
      code: '# 1. 校验健康并发出第一条事项\ncurl --fail --silent http://127.0.0.1:8787/health\npnpm exec tsx src/cli.ts send "hello"\n\n# 2. 浏览器打开 http://127.0.0.1:8787/ 核对 6 位码批准\npnpm exec tsx src/cli.ts pair approve <code> \\\n  --target web-surface \\\n  --scopes activity:view,activity:read,reply:create',
      codeEn: '# 1. Verify health & send first activity\ncurl --fail --silent http://127.0.0.1:8787/health\npnpm exec tsx src/cli.ts send "hello"\n\n# 2. Open http://127.0.0.1:8787/ & approve 6-digit code\npnpm exec tsx src/cli.ts pair approve <code> \\\n  --target web-surface \\\n  --scopes activity:view,activity:read,reply:create',
      hintZh: 'quota:view 默认关闭 · 需显式授权',
      hintEn: 'quota:view is off by default · grant explicitly'
    },
    mac: {
      code: '# Apple Silicon 菜单栏 App / DMG（内置 Node 与网关）\n# 边界：Developer ID 签名与 Apple 公证已过，尚未公开发布\npnpm run build:desktop',
      codeEn: '# Apple Silicon Menu Bar App / DMG (bundles Node & gateway)\n# Status: signed & notarized, not yet publicly released\npnpm run build:desktop',
      hintZh: '详见 docs/architecture-delivery.md',
      hintEn: 'See docs/architecture-delivery.md'
    }
  };

  let currentTermTab = 'source';
  const termCode = document.getElementById('term-code');
  const termHint = document.getElementById('term-hint');
  const copyBtn = document.getElementById('copy-cmd');
  let copyResetTimer = null;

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
    let copied = false;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        copied = true;
      }
    } catch { /* fall back to textarea copy */ }
    if (!copied) {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.cssText = 'position:fixed;left:-9999px;opacity:0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      } catch { /* ignore clipboard fallback errors */ }
    }
    const span = copyBtn.querySelector('span');
    span.textContent = t('start.copied');
    if (copyResetTimer) clearTimeout(copyResetTimer);
    copyResetTimer = setTimeout(() => { span.textContent = t('start.copy'); }, 1500);
  });

  /* ========================================================================
     10. SITE NOTES DIALOG
     ======================================================================== */
  const dialog = document.getElementById('site-dialog');
  const openNoteBtn = document.getElementById('open-note');
  const closeDialogBtn = document.getElementById('close-dialog');

  function closeDialog() {
    if (typeof dialog.close === 'function') dialog.close();
    else dialog.removeAttribute('open');
    openNoteBtn.focus();
  }
  openNoteBtn.addEventListener('click', () => {
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
  });
  closeDialogBtn.addEventListener('click', closeDialog);
  dialog.addEventListener('click', e => {
    if (e.target === dialog) closeDialog();
  });

  /* ========================================================================
     INIT
     ======================================================================== */
  applyTheme(themePref, false);
  applyI18n();
})();
