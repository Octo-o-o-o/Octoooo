import { AnyviaUiColors } from '../UiPalette.generated';
import { AmbientStandby } from './AmbientStandby';
import { ConsumptionFact, ConsumptionDay, consumptionTokens, consumptionMoney } from '../model/Consumption';
import { SurfaceClient, SurfaceState, ProjectTarget, SessionTarget, QueueMessage, SubmitResult } from '../model/SurfaceClient';
import { VoiceCapture } from '../model/VoiceCapture';
import { VoicePendingStore, PendingVoiceRequest, VoiceRequest } from '../model/VoicePending';
import { copyItem, SyncItem, usageStale } from '../model/SyncCache';
import {
  CardPack, LockTask, SaverRow, UsageCard, UsageRow,
  activityClosed, clockSynced, cycleIdle, folioArtGap, folioTaskWidth, folioUsageWidth, formatPairingCode, headerStatus, idleLabel,
  familyObservedAt, familyStatus, joinMeta, LockBattery, lockBatteryText, lockBatteryTone, lockBatteryVisible, lockMetrics, LockMetrics, lockTasks,
  sourceTaskGroups, SourceTaskGroup,
  nowClock, nowDate, nowLockDate, nowWeekday, packCards, relativeTime, resetCountdown,
  portraitUsageWidth, saverRows, saverTitle, stacksPortraitUsage, taskStatusLabel, usageCards, usageCardValueText, usagePercent, usageValueText, waitingActivityCount, weatherText
} from '../model/DisplayBoard';
import { GT3Bridge } from '../model/GT3Bridge';
import { DisplayLibrary } from '../model/DisplayLibrary';
import { abilityAccessCtrl, common, Permissions } from '@kit.AbilityKit';
import { util } from '@kit.ArkTS';
import { pushService } from '@kit.PushKit';
import { notificationManager } from '@kit.NotificationKit';
import { SurfaceLifecycle } from '../model/SurfaceLifecycle';
import { batteryInfo, deviceInfo } from '@kit.BasicServicesKit';
import { http } from '@kit.NetworkKit';
import { AvatarStage, PresentationPlayback, consumeAssignedSpeech } from '../model/Presentation';
import { SpeechSocketMessage } from '../model/SurfaceClient';
import { window } from '@kit.ArkUI';
import { preferences } from '@kit.ArkData';

const PAGE_LOCK = 0;
const PAGE_USAGE = 1;
const PAGE_INBOX = 2;
const PAGE_CONSUMPTION = 3;
const PAGE_SETTINGS = 4;
const PAGE_VOICE = 5;

// 页面注册表：声明顺序即默认滑动顺序；新增页加一行即可自动进入设置「页面」。
interface PageDef {
  id: string;
  page: number;
  title: string;
  canHide: boolean;
}
const PAGE_DEFS: PageDef[] = [
  { id: 'standby', page: PAGE_LOCK, title: '待机', canHide: true },
  { id: 'usage', page: PAGE_USAGE, title: '用量', canHide: true },
  { id: 'inbox', page: PAGE_INBOX, title: '事项', canHide: true },
  { id: 'voice', page: PAGE_VOICE, title: '语音', canHide: true },
  { id: 'consumption', page: PAGE_CONSUMPTION, title: '消耗', canHide: true },
  { id: 'settings', page: PAGE_SETTINGS, title: '设置', canHide: false },
];
interface PagesConfigShape {
  order?: string[];
  hidden?: string[];
}
interface VoiceLine {
  id: string;
  role: string;
  text: string;
  source: string;
  state: string;
}
interface ActionBody {
  action_id: string;
  request_id: string;
  revision: number;
  action: string;
  expected_turn_id?: string;
}

@Entry
@Component
struct Index {
  @State state: SurfaceState = new SurfaceState();
  @State @Watch('consumptionPageChanged') page: number = PAGE_USAGE;
  @State consumptionDays: number = 30;
  @State consumptionExpanded: string = '';
  private consumptionPageChanged(): void {
    this.collapsedPages = this.collapsedPages.filter((p: number): boolean => p !== this.page);
    this.client?.clearConsumption();
    if (this.page === PAGE_CONSUMPTION) this.client?.refreshConsumption(this.consumptionDays);
    if (this.page === PAGE_VOICE) this.voiceEnter();
    else if (this.voicePhase === 'recording' || this.voicePhase === 'starting') this.voiceCancel();
  }
  @State collapsedPages: number[] = [];
  private usageScroller: Scroller = new Scroller();
  private gatedScroller: Scroller = new Scroller();
  private inboxScroller: Scroller = new Scroller();
  private settingsScroller: Scroller = new Scroller();
  private voiceScroller: Scroller = new Scroller();
  private consumptionScroller: Scroller = new Scroller();
  @State selected: string = '';
  @State address: string = '';
  @State viewportWidth: number = 400;
  @State viewportHeight: number = 0;
  @State skin: string = 'light';
  @State idleSec: number = 0;
  @State clock: string = nowClock();
  @State dateLine: string = nowDate();
  @State ambientEdit: boolean = false;
  @State lockDate: string = nowLockDate();
  @State weekday: string = nowWeekday();
  @State weather: string = '';
  @State lockMinimal: boolean = false;
  @State photosOn: boolean = true;
  @State coverLuma: number = 0.28;
  @State switchingGateway: boolean = false;
  @State confirmDisconnect: boolean = false;
  @State showHistory: boolean = false;
  @State cover: string = '';
  @State musicTrack: string = '';
  @State musicFolder: string = '';
  @State musicStatus: string = '正在查找音乐';
  @State speechStatus: string = '语音默认关闭';
  @State avatarFile: string = '';
  @State avatarOn: boolean = false;
  @State avatarCanConfigure: boolean = false;
  @State avatarNote: string = '形象默认关闭';
  private speechPlayer: PresentationPlayback = new PresentationPlayback();
  private avatar: AvatarStage = new AvatarStage();
  private speechEpoch: number = 0;
  private speechQueue: SpeechSocketMessage[] = [];
  private speechDraining: boolean = false;
  @State musicPlaying: boolean = false;
  @State musicAvailable: boolean = false;
  @State hideBattery: boolean = false;
  @State fontStep: number = 0;
  @State pageOrder: string[] = [];
  @State pageHidden: string[] = [];
  @State battery: LockBattery = new LockBattery();
  private prefStore: preferences.Preferences | null = null;
  @State avoidLeft: number = 0;
  @State avoidTop: number = 0;
  @State avoidRight: number = 0;
  @State avoidBottom: number = 0;
  private avoidWin: window.Window | null = null;
  private pushIntent: number = 0;
  private idleTick: number = 0;
  private clockTimer: number = -1;
  private idleTimer: number = -1;
  private photoTimer: number = -1;
  private library: DisplayLibrary = new DisplayLibrary();
  private client: SurfaceClient | null = null;
  private gt3: GT3Bridge | null = null;
  @State gt3Status: string = '未启用 Wear Engine · 需官方 Lite SDK 与签名';
  @State gt3Peer: string = '';
  @State gt3Bundle: string = '';
  @State gt3Fingerprint: string = '';
  @State voiceTargetId: string = 'anyvia';
  @State voiceTargetLabel: string = '通用助手';
  @State voiceProjects: ProjectTarget[] = [];
  @State voiceSessions: SessionTarget[] = [];
  @State voiceCatalogNote: string = '';
  @State voicePicker: boolean = false;
  @State voicePhase: string = 'ready';
  @State voiceStatus: string = '';
  @State voiceLines: VoiceLine[] = [];
  @State voiceText: string = '';
  @State voiceSession: string = '';
  @State voiceQueue: QueueMessage[] = [];
  @State voiceSteer: boolean = false;
  @State voiceConfirmId: string = '';
  @State voiceConfirmPrompt: string = '';
  @State voiceElapsed: number = 0;
  @State voiceLevel: number = 0;
  @State voiceCancelHint: boolean = false;
  @State voicePendingLabel: string = '';
  private voicePending: VoicePendingStore = new VoicePendingStore();
  private voiceCapture: VoiceCapture = new VoiceCapture();
  private voiceAttempt: string = '';
  private voiceAttemptProject: boolean = false;
  private voiceAttemptCancelled: boolean = false;
  private voiceTurn: string = '';
  private voiceDownY: number = 0;
  private voiceTimer: number = -1;
  private voiceConversation: string = util.generateRandomUUID(true);
  private queueTimer: number = -1;
  private queueEpoch: number = 0;
  private voiceEpoch: number = 0;
  private foreground: boolean = true;
  private invalidateVoice(): void {
    this.voiceEpoch++; this.queueEpoch++; this.voiceAttemptCancelled = true; this.voiceAttempt = ''; this.voiceTurn = '';
    this.voiceCapture.cancel(); clearInterval(this.voiceTimer); this.voiceTimer = -1;
    clearTimeout(this.queueTimer); this.queueTimer = -1;
    this.voiceProjects = []; this.voiceSessions = []; this.voiceQueue = []; this.voiceLines = [];
    this.voiceCatalogNote = ''; this.voiceSession = ''; this.voiceTargetId = 'anyvia'; this.voiceTargetLabel = '通用助手';
    this.voiceConfirmId = ''; this.voiceConfirmPrompt = ''; this.voicePicker = false;
    this.voicePendingLabel = '';
    this.voicePhase = 'ready'; this.voiceElapsed = 0; this.voiceLevel = 0; this.voiceSteer = false;
    // voiceText and the persistent unknown-request ledger are local user work.
  }
  aboutToAppear(): void {
    this.foreground = true;
    if (AppStorage.get<boolean>('r6Fixture') === true) {
      this.address = 'http://127.0.0.1:19341';
      this.page = this.coercePage(PAGE_USAGE);
    }
    this.client = new SurfaceClient((state: SurfaceState): void => { this.state = state; if (!state.connected) { this.invalidateVoice(); this.speechEpoch++; this.speechQueue = []; this.speechPlayer.stop(); this.avatar.clear(); this.avatarFile = ''; this.avatarCanConfigure = false; } }, deviceInfo.deviceType === 'tablet');
    this.client.speechHandler = (message): void => { this.onSpeechMessage(message); };
    this.speechPlayer.onClock = (positionMs: number, playing: boolean): void => {
      const next = this.avatar.clock(positionMs, playing);
      if (next !== this.avatarFile) this.avatarFile = next;
    };
    SurfaceLifecycle.foreground = (): void => { this.foreground = true; this.client?.restoreIfPaired(); this.idleTick = 0; this.reloadAvatar(); };
    SurfaceLifecycle.background = (): void => { this.foreground = false; this.invalidateVoice(); this.speechEpoch++; this.speechQueue = []; this.speechPlayer.stop(); this.avatar.clock(0, false); this.client?.stop(); this.gt3?.stop(); };
    SurfaceLifecycle.notice = (): void => { this.client?.refresh(); };
    if (AppStorage.get<boolean>('r6Fixture') !== true) this.client.restoreIfPaired();
    try {
      const ctx = this.getUIContext().getHostContext() as common.UIAbilityContext;
      this.library.attach(ctx, (): void => { this.syncLibrary(); });
      this.attachAvoid(ctx);
      this.attachPrefs(ctx);
      this.refreshBattery();
    } catch (_) {}
    this.photoTimer = setInterval((): void => { this.library.nextPhoto(); }, 20000);
    this.pullWeather();
    const bootNow = new Date();
    let lastMinuteKey = bootNow.getFullYear() * 1000000 + bootNow.getHours() * 60 + bootNow.getMinutes();
    this.clockTimer = setInterval((): void => {
      const now = new Date();
      const minuteKey = now.getFullYear() * 1000000 + now.getHours() * 60 + now.getMinutes();
      if (minuteKey !== lastMinuteKey) {
        lastMinuteKey = minuteKey;
        this.clock = nowClock(now);
        this.dateLine = nowDate(now);
        this.lockDate = nowLockDate(now);
        this.weekday = nowWeekday(now);
        this.refreshBattery();
        if (this.page === PAGE_CONSUMPTION) this.client?.refreshConsumption(this.consumptionDays);
      }
      if (this.state.connected && this.page !== PAGE_LOCK) this.reloadAvatar();
    }, 10000);
    this.idleTimer = setInterval((): void => {
      if (this.idleSec <= 0 || this.state.mock || this.activeWorkHold()) {
        this.idleTick = 0;
        return;
      }
      this.idleTick += 1;
      if (this.idleTick >= this.idleSec && this.pageIndexOf(PAGE_LOCK) >= 0) this.page = PAGE_LOCK;
    }, 1000);
  }
  private activeWorkHold(): boolean {
    if (this.page === PAGE_LOCK || this.page === PAGE_VOICE || this.ambientEdit) return true;
    if (this.voicePhase !== 'ready' && this.voicePhase !== 'failed') return true;
    if (this.voiceText.trim().length > 0 || this.voiceConfirmId.length > 0 || this.voicePendingLabel.length > 0) return true;
    if (this.state.pairingCode.length > 0 || this.state.linkPhase === 'pairing' || this.state.linkPhase === 'verifying') return true;
    return false;
  }
  aboutToDisappear(): void {
    this.foreground = false; this.invalidateVoice();
    this.speechEpoch++;
    this.voiceCapture.cancel();
    clearInterval(this.voiceTimer);
    clearTimeout(this.queueTimer);
    this.speechPlayer.stop();
    clearInterval(this.clockTimer);
    clearInterval(this.idleTimer);
    clearInterval(this.photoTimer);
    this.client?.stop();
    this.gt3?.stop();
    this.detachAvoid();
    SurfaceLifecycle.foreground = null;
    SurfaceLifecycle.background = null;
    SurfaceLifecycle.notice = null;
  }
  private touch(): void { this.idleTick = 0; }
  private ink(): string {
    if (this.skin === 'light') return AnyviaUiColors.lightText;
    if (this.skin === 'dark') return AnyviaUiColors.darkText;
    if (this.skin === 'night') return '#EAF7FF';
    if (this.skin === 'matrix') return '#F2F2F2';
    return '#1B1E24';
  }
  private secondary(): string {
    if (this.skin === 'light') return AnyviaUiColors.lightText;
    if (this.skin === 'dark') return AnyviaUiColors.darkText;
    if (this.skin === 'night') return '#C5D5E0';
    if (this.skin === 'matrix') return '#C8C8C8';
    return '#3A3F48';
  }
  private meta(): string {
    if (this.skin === 'light') return AnyviaUiColors.lightMuted;
    if (this.skin === 'dark') return AnyviaUiColors.darkMuted;
    if (this.skin === 'night') return '#6A7F8C';
    if (this.skin === 'matrix') return '#6E6E6E';
    return '#6B7078';
  }
  private canvas(): string {
    if (this.skin === 'light') return AnyviaUiColors.lightCanvas;
    if (this.skin === 'dark') return AnyviaUiColors.darkCanvas;
    if (this.skin === 'night') return '#070B12';
    if (this.skin === 'matrix') return '#000000';
    return '#F4F1EA';
  }
  private card(): string {
    if (this.skin === 'light') return AnyviaUiColors.lightSurface;
    if (this.skin === 'dark') return AnyviaUiColors.darkSurface;
    if (this.skin === 'night') return '#0D1520';
    if (this.skin === 'matrix') return '#0A0A0A';
    return '#FFFCF7';
  }
  private line(): string {
    if (this.skin === 'light') return AnyviaUiColors.lightBorder;
    if (this.skin === 'dark') return AnyviaUiColors.darkBorder;
    if (this.skin === 'night') return '#1A2430';
    if (this.skin === 'matrix') return '#2A2A2A';
    return '#E4DFD3';
  }
  private accent(): string {
    if (this.skin === 'light') return AnyviaUiColors.lightAction;
    if (this.skin === 'dark') return AnyviaUiColors.darkAction;
    if (this.skin === 'night') return '#52E5EA';
    if (this.skin === 'matrix') return '#E0332B';
    return '#3AA99F';
  }
  private buttonFill(): string {
    if (this.skin === 'light') return AnyviaUiColors.lightSelection;
    if (this.skin === 'dark') return AnyviaUiColors.darkSelection;
    if (this.skin === 'night') return '#0A2A2E';
    if (this.skin === 'matrix') return '#1A0A0A';
    return '#D5EDE9';
  }
  private buttonText(): string {
    if (this.skin === 'light') return AnyviaUiColors.lightOnSelection;
    if (this.skin === 'dark') return AnyviaUiColors.darkOnSelection;
    return this.accent();
  }
  private radius(): number { return this.skin === 'matrix' ? 4 : 20; }
  private gt3Bridge(): GT3Bridge { if (this.gt3 === null) this.gt3 = new GT3Bridge((status: string): void => { this.gt3Status = status; }); return this.gt3; }
  private async enablePush(): Promise<void> {
    const intent = ++this.pushIntent;
    const client = this.client;
    if (client === null || !(await client.pushAvailable()) || intent !== this.pushIntent) return;
    try {
      const context = this.getUIContext().getHostContext() as common.UIAbilityContext;
      await notificationManager.requestEnableNotification(context);
      if (intent !== this.pushIntent) return;
      if (!(await notificationManager.isNotificationEnabled())) { client.pushStatus('系统通知权限未允许'); return; }
      const token = await pushService.getToken();
      if (intent !== this.pushIntent) return;
      client.enablePushIntent();
      await client.registerPush(token);
    } catch (_) { if (intent === this.pushIntent) client.pushStatus('HarmonyOS 推送不可用，请核对签名与项目配置'); }
  }
  private async disablePush(clearPairing: boolean = false): Promise<void> {
    this.pushIntent++;
    const pending = this.client?.disablePush();
    if (clearPairing) this.client?.disconnect();
    try { await pushService.deleteToken(); } catch (_) {}
    await pending;
  }
  private activities(): SyncItem[] { return this.state.items.filter((item: SyncItem): boolean => item.kind === 'activity'); }
  private usage(): SyncItem[] { return this.state.items.filter((item: SyncItem): boolean => item.kind === 'usage'); }
  private sources(): SyncItem[] { return this.state.items.filter((item: SyncItem): boolean => item.kind === 'source'); }
  private detail(): SyncItem | undefined { return this.activities().find((item: SyncItem): boolean => item.id === this.selected); }
  private scenario(name: string): void { this.client?.mock(name); this.selected = ''; this.page = this.coercePage(PAGE_USAGE); this.touch(); }
  private unread(): SyncItem[] { return this.activities().filter((item: SyncItem): boolean => !activityClosed(item)); }
  private cards(): UsageCard[] { return usageCards(this.usage()); }
  private lockCanvas(): LockMetrics {
    return lockMetrics(this.viewportWidth, this.viewportHeight > 0 ? this.viewportHeight : 1, this.avoidLeft, this.avoidTop, this.avoidRight, this.avoidBottom);
  }
  private isLandscape(): boolean { return this.lockCanvas().landscape; }
  private isPortrait(): boolean { return this.viewportHeight > this.viewportWidth && this.viewportWidth > 0; }
  private isShortWide(): boolean { return this.lockCanvas().wide; }
  private wideShell(): boolean { return this.viewportWidth >= 600; }
  private contentPaneWidth(): number { return this.wideShell() ? Math.max(320, this.viewportWidth - 136) : this.viewportWidth; }
  private usageColumns(): number {
    const w = this.contentPaneWidth();
    if (w < 520) return 1;
    if (w >= 960) return 3;
    return 2;
  }
  private rows(): CardPack[] { return packCards(this.cards(), this.usageColumns()); }
  private rowSpacers(cardCount: number): number[] {
    const missing = Math.max(0, this.usageColumns() - cardCount);
    const out: number[] = [];
    for (let i = 0; i < missing; i++) out.push(i);
    return out;
  }
  private isDarkSkin(): boolean { return this.skin === 'dark' || this.skin === 'night' || this.skin === 'matrix'; }
  private onAccent(): string { return this.isDarkSkin() ? AnyviaUiColors.darkOnAction : AnyviaUiColors.lightOnAction; }
  private currentPageTitle(): string {
    if (this.page === PAGE_USAGE) return '用量';
    if (this.page === PAGE_INBOX) return '事项';
    if (this.page === PAGE_CONSUMPTION) return '消耗';
    if (this.page === PAGE_SETTINGS) return '设置';
    if (this.page === PAGE_VOICE) return '语音';
    return '';
  }
  private isHeaderCollapsed(): boolean { return this.collapsedPages.includes(this.page); }
  private updateScrollCollapse(pageId: number, scroller: Scroller): void {
    let collapsed = false;
    try {
      collapsed = scroller.currentOffset().yOffset >= 34;
    } catch (_) {
      collapsed = false;
    }
    const has = this.collapsedPages.includes(pageId);
    if (collapsed && !has) {
      this.collapsedPages = this.collapsedPages.concat([pageId]);
    } else if (!collapsed && has) {
      this.collapsedPages = this.collapsedPages.filter((p: number): boolean => p !== pageId);
    }
  }
  private lockClock(): number { return Math.round(this.lockCanvas().clock); }
  private lockPad(): number { return Math.round(this.lockCanvas().insetX); }
  private lockPadEnd(): number { return Math.round(this.lockCanvas().insetEnd); }
  private lockPadTop(): number { return Math.round(this.lockCanvas().insetTop); }
  private lockDockBottom(): number { return Math.round(this.lockCanvas().dockBottom); }
  private lockDockHeight(): number { return Math.round(this.lockCanvas().dockHeight); }
  private lockUsageBelow(): boolean {
    return stacksPortraitUsage(this.lockCanvas(), this.lockTaskList().length, this.lockUsage().length);
  }
  private lockUsageWidth(): number {
    if (this.isPortrait()) {
      return Math.round(portraitUsageWidth(this.lockCanvas(), this.lockUsageBelow()));
    }
    return Math.round(this.lockCanvas().usageWidth);
  }
  private lockTimeWidth(): number { return Math.round(this.lockCanvas().timeWidth); }
  private lockDockHit(): number { return this.fs(this.isLandscape() ? 44 : 36); }
  private lockBatteryColor(): string {
    const tone = lockBatteryTone(this.battery);
    if (tone === 'charging') return '#74CBA0';
    if (tone === 'low') return '#F4B96B';
    return this.lockMeta();
  }
  private attachPrefs(ctx: common.UIAbilityContext): void {
    preferences.getPreferences(ctx, 'octoooo').then((store: preferences.Preferences): void => {
      this.prefStore = store;
      try {
        const savedSkin = store.getSync('uiSkin', 'light') as string;
        if (['light', 'dark', 'mist', 'night', 'matrix'].includes(savedSkin)) this.skin = savedSkin;
      } catch (_) {}
      try { this.hideBattery = store.getSync('hideBattery', false) as boolean; } catch (_) {}
      try { this.lockMinimal = store.getSync('lockMinimal', false) as boolean; } catch (_) {}
      try { this.photosOn = store.getSync('photosOn', true) as boolean; } catch (_) {}
      try {
        const savedIdle = store.getSync('idleSec', 0) as number;
        if ([0, 30, 60, 90].includes(savedIdle)) this.idleSec = savedIdle;
      } catch (_) {}
      try {
        const stored = store.getSync('fontStep', 0) as number;
        this.fontStep = stored >= -1 && stored <= 3 ? stored : 0;
      } catch (_) {}
      try {
        const raw = store.getSync('pages', '') as string;
        if (raw.length > 0) {
          const cfg = JSON.parse(raw) as PagesConfigShape;
          this.pageOrder = Array.isArray(cfg.order) ? cfg.order : [];
          this.pageHidden = Array.isArray(cfg.hidden) ? cfg.hidden : [];
          this.page = this.coercePage(this.page);
        }
      } catch (_) {}
    }).catch((): void => {});
  }
  private toggleLockMinimal(): void {
    this.lockMinimal = !this.lockMinimal;
    try {
      this.prefStore?.putSync('lockMinimal', this.lockMinimal);
      this.prefStore?.flush();
    } catch (_) {}
  }
  private togglePhotosOn(): void {
    if (this.library.photos.length === 0) return;
    this.photosOn = !this.photosOn;
    try {
      this.prefStore?.putSync('photosOn', this.photosOn);
      this.prefStore?.flush();
    } catch (_) {}
  }
  private cycleIdlePref(): void {
    this.idleSec = cycleIdle(this.idleSec);
    this.idleTick = 0;
    try {
      this.prefStore?.putSync('idleSec', this.idleSec);
      this.prefStore?.flush();
    } catch (_) {}
  }

  // 生效顺序 = 已存顺序中的合法项在前 + 注册表新增页按声明序补尾。
  private effectivePageDefs(): PageDef[] {
    const out: PageDef[] = [];
    for (const id of this.pageOrder) {
      const def = PAGE_DEFS.find((d: PageDef): boolean => d.id === id);
      if (def !== undefined && !out.includes(def)) out.push(def);
    }
    for (const def of PAGE_DEFS) if (!out.includes(def)) out.push(def);
    return out;
  }
  private visiblePageDefs(): PageDef[] {
    return this.effectivePageDefs().filter((def: PageDef): boolean => !def.canHide || !this.pageHidden.includes(def.id));
  }
  private navPageDefs(): PageDef[] {
    return this.visiblePageDefs().filter((def: PageDef): boolean => def.page !== PAGE_VOICE);
  }
  // 目标页被反选时回落到第一个可见页；设置页恒可见兜底。
  private coercePage(wanted: number): number {
    const visible = this.visiblePageDefs();
    if (visible.length === 0) return PAGE_SETTINGS;
    return visible.some((def: PageDef): boolean => def.page === wanted) ? wanted : visible[0].page;
  }
  // 页面常量在可见列表中的下标（Swiper 下标）；隐藏页返回 -1。
  private pageIndexOf(page: number): number {
    const defs = this.visiblePageDefs();
    for (let i = 0; i < defs.length; i++) if (defs[i].page === page) return i;
    return -1;
  }
  private persistPages(): void {
    try {
      this.prefStore?.putSync('pages', JSON.stringify({ order: this.pageOrder, hidden: this.pageHidden }));
      this.prefStore?.flush();
    } catch (_) {}
  }
  private setPageHidden(id: string, hidden: boolean): void {
    const def = PAGE_DEFS.find((d: PageDef): boolean => d.id === id);
    if (def === undefined || !def.canHide) return;
    this.pageHidden = hidden ? this.pageHidden.concat([id]) : this.pageHidden.filter((x: string): boolean => x !== id);
    this.persistPages();
    this.page = this.coercePage(this.page);
  }
  private movePage(id: string, delta: number): void {
    const ids = this.effectivePageDefs().map((def: PageDef): string => def.id);
    const from = ids.indexOf(id);
    const to = from + delta;
    if (from < 0 || to < 0 || to >= ids.length) return;
    const tmp = ids[from];
    ids[from] = ids[to];
    ids[to] = tmp;
    this.pageOrder = ids;
    this.persistPages();
  }
  private toggleHideBattery(): void {
    this.hideBattery = !this.hideBattery;
    try {
      this.prefStore?.putSync('hideBattery', this.hideBattery);
      this.prefStore?.flush();
    } catch (_) {}
  }
  /* 字体大小档位：-1 紧凑 / 0 默认 / +1~+3 放大；文字与文本相关度量乘同一系数。 */
  private fontScale(): number {
    const table: number[] = [0.87, 1.0, 1.15, 1.3, 1.45];
    const index = this.fontStep + 1;
    return index >= 0 && index < table.length ? table[index] : 1.0;
  }
  private fs(base: number): number { return Math.round(base * this.fontScale()); }
  private rowLimit(base: number): number {
    if (this.fontStep === -1) return base + 1;
    if (this.fontStep <= 0) return base;
    return Math.max(1, base - this.fontStep);
  }
  private fontStepLabel(): string { return this.fontStep > 0 ? `+${this.fontStep}` : `${this.fontStep}`; }
  private cycleFontStep(): void {
    this.fontStep = this.fontStep >= 3 ? -1 : this.fontStep + 1;
    try {
      this.prefStore?.putSync('fontStep', this.fontStep);
      this.prefStore?.flush();
    } catch (_) {}
  }
  private refreshBattery(): void {
    const next = new LockBattery();
    try {
      const soc = Number(batteryInfo.batterySOC);
      const charge = batteryInfo.chargingStatus;
      next.present = true;
      next.known = Number.isFinite(soc) && soc >= 0 && soc <= 100;
      next.percent = next.known ? Math.round(soc) : 0;
      next.charging = charge === batteryInfo.BatteryChargeState.ENABLE || charge === batteryInfo.BatteryChargeState.FULL;
    } catch (_) {
      next.present = true;
      next.known = false;
    }
    this.battery = next;
  }
  private taskPanelWidth(): number { return Math.round(this.lockCanvas().taskWidth); }
  private lockTaskTone(status: string): string {
    if (status === 'needs_attention') return '#F4B96B';
    if (status === 'completed') return this.lockMeta();
    return '#74CBA0';
  }
  private lockTaskLine(task: LockTask): string {
    return joinMeta(task.detail, relativeTime(task.observedAt));
  }
  private lockMark(source: string): string {
    const textValue = source.trim();
    return textValue.length > 0 ? textValue.substring(0, 1).toUpperCase() : '·';
  }
  private attachAvoid(ctx: common.UIAbilityContext): void {
    window.getLastWindow(ctx).then((win: window.Window): void => {
      this.avoidWin = win;
      this.refreshAvoid();
      win.on('avoidAreaChange', (_info: window.AvoidAreaOptions): void => { this.refreshAvoid(); });
    }).catch((): void => {});
  }
  private detachAvoid(): void {
    try { this.avoidWin?.off('avoidAreaChange'); } catch (_) {}
    this.avoidWin = null;
  }
  private refreshAvoid(): void {
    const win = this.avoidWin;
    if (win === null) return;
    const cut = win.getWindowAvoidArea(window.AvoidAreaType.TYPE_CUTOUT);
    const sys = win.getWindowAvoidArea(window.AvoidAreaType.TYPE_SYSTEM);
    let left = Math.max(this.avoidEdge(cut.leftRect, true), this.avoidEdge(sys.leftRect, true));
    let top = Math.max(this.avoidEdge(cut.topRect, false), this.avoidEdge(sys.topRect, false));
    let right = Math.max(this.avoidEdge(cut.rightRect, true), this.avoidEdge(sys.rightRect, true));
    let bottom = Math.max(this.avoidEdge(cut.bottomRect, false), this.avoidEdge(sys.bottomRect, false));
    const screen = win.getWindowProperties().windowRect;
    const mapped = this.mapPunch(cut.topRect, screen.width, screen.height);
    left = Math.max(left, mapped[0]);
    top = Math.max(top, mapped[1]);
    right = Math.max(right, mapped[2]);
    bottom = Math.max(bottom, mapped[3]);
    const mappedLeft = this.mapPunch(cut.leftRect, screen.width, screen.height);
    left = Math.max(left, mappedLeft[0]);
    top = Math.max(top, mappedLeft[1]);
    this.avoidLeft = left;
    this.avoidTop = top;
    this.avoidRight = right;
    this.avoidBottom = bottom;
  }
  private mapPunch(rect: window.Rect, screenW: number, screenH: number): number[] {
    const empty: number[] = [0, 0, 0, 0];
    if (rect.width <= 0 || rect.height <= 0 || screenW <= 0 || screenH <= 0) return empty;
    const left = this.pxToVp(rect.left);
    const top = this.pxToVp(rect.top);
    const width = this.pxToVp(rect.width);
    const height = this.pxToVp(rect.height);
    const vw = this.pxToVp(screenW);
    const vh = this.pxToVp(screenH);
    const cx = left + width / 2;
    const cy = top + height / 2;
    const out: number[] = [0, 0, 0, 0];
    if (cy < vh * 0.20) out[1] = top + height;
    if (cy > vh * 0.80) out[3] = vh - top;
    if (cy >= vh * 0.22 && cy <= vh * 0.78 && cx < vw * 0.22) out[0] = left + width;
    if (cy >= vh * 0.22 && cy <= vh * 0.78 && cx > vw * 0.78) out[2] = vw - left;
    return out;
  }
  private avoidEdge(rect: window.Rect, horizontal: boolean): number {
    if (rect.width <= 0 || rect.height <= 0) return 0;
    return this.pxToVp(horizontal ? rect.width : rect.height);
  }
  private pxToVp(px: number): number {
    if (px <= 0) return 0;
    try { return this.getUIContext().px2vp(px); } catch (_) { return px / 3.2; }
  }
  private photographic(): boolean { return this.photosOn && this.cover.length > 0; }
  private lockInk(): string { return this.photographic() ? '#FFFFFF' : '#F0EDE8'; }
  private lockMeta(): string { return this.photographic() ? '#D0D0D0' : '#ADA7A0'; }
  private blackAlphaHex(alpha: number): string {
    const clamped = Math.min(1, Math.max(0, alpha));
    const byte = Math.round(clamped * 255).toString(16).toUpperCase().padStart(2, '0');
    return `#${byte}000000`;
  }
  private coverVeilTop(): string {
    return this.blackAlphaHex(Math.min(0.62, Math.max(0.24, 0.20 + this.coverLuma * 0.56)));
  }
  private coverVeilMid(): string {
    return this.blackAlphaHex(Math.min(0.56, Math.max(0.16, 0.12 + this.coverLuma * 0.52)));
  }
  private coverVeilBottom(): string {
    return this.blackAlphaHex(Math.min(0.70, Math.max(0.48, 0.44 + this.coverLuma * 0.32)));
  }
  private syncLibrary(): void {
    this.cover = this.library.cover;
    this.coverLuma = this.library.coverLuma;
    this.musicTrack = this.library.track;
    this.musicFolder = this.library.folder;
    this.musicStatus = this.library.status;
    this.musicPlaying = this.library.playing;
    this.musicAvailable = this.library.available;
  }
  private lockUsage(): SaverRow[] {
    if (!this.presentationReady()) return [];
    return saverRows(this.cards(), Math.min(2, this.rowLimit(2)));
  }
  private lockTaskList(): LockTask[] {
    if (!this.presentationReady()) return [];
    return lockTasks(this.sources(), Math.min(2, this.rowLimit(2)));
  }
  private waitingCount(): number {
    if (!this.presentationReady()) return 0;
    return waitingActivityCount(this.activities(), this.sources());
  }
  private standbyOffline(): boolean {
    return !this.presentationReady() && (this.state.linkPhase === 'reconnecting' || this.state.linkPhase === 'failed');
  }
  private lockBar(row: SaverRow): number {
    const value = usagePercent(row.item);
    if (!Number.isFinite(value) || value <= 0) return 0;
    return Math.min(100, Math.max(2, Math.round(value)));
  }
  private lockBarTone(row: SaverRow): string {
    if (usageStale(row.item)) return '#66FFFFFF';
    const value = usagePercent(row.item);
    if (Number.isFinite(value) && value >= 90) return '#F4B96B';
    return '#E5AD91';
  }
  private rankedSources(): SyncItem[] {
    return sourceTaskGroups(this.sources()).map((group: SourceTaskGroup): SyncItem => {
      const item = copyItem(group.parent);
      item.value.status = familyStatus(group);
      item.value.source_observed_at = familyObservedAt(group);
      return item;
    });
  }
  private leaveLock(): void { this.page = this.coercePage(PAGE_USAGE); this.touch(); }
  private openStandbyInbox(): void { this.selected = ''; this.page = this.coercePage(PAGE_INBOX); this.touch(); }
  private setSkin(value: string): void {
    this.skin = value;
    try { this.prefStore?.putSync('uiSkin', value); this.prefStore?.flush(); } catch (_) {}
  }
  private cycleSkin(): void {
    this.setSkin(this.skin === 'light' ? 'dark' : 'light');
  }
  private pullWeather(): void {
    const request = http.createHttp();
    request.request('https://api.open-meteo.com/v1/forecast?latitude=31.23&longitude=121.47&current=temperature_2m,weather_code', { method: http.RequestMethod.GET, expectDataType: http.HttpDataType.STRING, connectTimeout: 8000, readTimeout: 8000 })
      .then((response: http.HttpResponse): void => {
        const body = `${response.result}`;
        const temp = /"temperature_2m":(-?\d+(?:\.\d+)?)/.exec(body);
        const code = /"weather_code":(\d+)/.exec(body);
        if (temp && code) this.weather = weatherText(Number.parseInt(code[1], 10), Number.parseFloat(temp[1]));
        request.destroy();
      })
      .catch((): void => { request.destroy(); });
  }
  private presentationReady(): boolean { return this.state.connected && this.state.linkPhase === 'ready'; }
  private connectionTitle(): string {
    if (this.state.linkPhase === 'verifying') return '正在验证设备授权';
    if (this.state.linkPhase === 'pairing') return '等待你确认配对';
    if (this.state.linkPhase === 'reconnecting') return '正在恢复同步';
    if (this.state.linkPhase === 'revoked') return '设备授权已失效';
    if (this.state.linkPhase === 'failed') return '暂时无法连接网关';
    return '连接后，让事情来到手边';
  }
  private connectionDetail(): string {
    if (this.state.linkPhase === 'verifying') return '正在核对设备的访问权限。验证完成后，再显示你的用量与事项。';
    if (this.state.linkPhase === 'pairing') return `请在网关管理页核对配对码 ${formatPairingCode(this.state.pairingCode)}，选择此设备可以查看的内容。`;
    if (this.state.linkPhase === 'reconnecting') return '正在尝试重新同步。恢复前不显示旧的私人内容，请确认网关与设备网络可达。';
    if (this.state.linkPhase === 'failed') return '连接已中断。请检查网关地址和网络，再从连接设置恢复。';
    if (this.state.linkPhase === 'revoked') return '先前的设备授权已失效。重新配对后，由你选择可以访问的内容。';
    return '连接自己的 Anyvia 网关，并明确授权这台设备。你的用量与事项会在授权后同步。';
  }
  @Builder StateCard(title: string, detail: string, busy: boolean = false, settingsAction: boolean = false) {
    Column({ space: 16 }) {
      if (busy) { LoadingProgress().width(32).height(32).color(this.accent()) }
      Text(title).fontSize(this.fs(22)).fontWeight(FontWeight.Medium).fontColor(this.page === PAGE_LOCK ? '#FFFFFF' : this.ink()).width('100%')
      Text(detail).fontSize(this.fs(15)).fontColor(this.page === PAGE_LOCK ? '#C7CBD4' : this.meta()).width('100%')
      if (settingsAction) {
        Button(this.state.linkPhase === 'unpaired' ? '连接我的网关' : '检查连接与授权').backgroundColor(this.buttonFill()).fontColor(this.buttonText()).height(48)
          .backgroundColor(this.accent()).fontColor(this.skin === 'dark' ? AnyviaUiColors.darkOnAction : AnyviaUiColors.lightOnAction)
          .onClick((): void => { this.page = PAGE_SETTINGS; this.touch(); }).id('state-primary-action')
      }
    }.width('100%').padding(24).backgroundColor(this.page === PAGE_LOCK ? '#E61B202B' : this.card()).borderRadius(24).alignItems(HorizontalAlign.Start).id('surface-state-card')
  }
  @Builder ConnectionCard() {
    Column({ space: 16 }) {
      if (this.state.linkPhase === 'verifying' || this.state.linkPhase === 'reconnecting') { LoadingProgress().width(32).height(32).color(this.accent()) }
      Text(this.connectionTitle()).fontSize(this.fs(22)).fontWeight(FontWeight.Medium).fontColor(this.page === PAGE_LOCK ? '#FFFFFF' : this.ink()).width('100%')
      Text(this.connectionDetail()).fontSize(this.fs(15)).fontColor(this.page === PAGE_LOCK ? '#C7CBD4' : this.meta()).width('100%')
      Button(this.state.linkPhase === 'unpaired' ? '连接我的网关' : '检查连接与授权').backgroundColor(this.buttonFill()).fontColor(this.buttonText()).height(48)
        .backgroundColor(this.accent()).fontColor(this.skin === 'dark' ? AnyviaUiColors.darkOnAction : AnyviaUiColors.lightOnAction)
        .onClick((): void => { this.page = PAGE_SETTINGS; this.touch(); }).id('state-primary-action')
    }.width('100%').padding(24).backgroundColor(this.page === PAGE_LOCK ? '#E61B202B' : this.card()).borderRadius(24).alignItems(HorizontalAlign.Start).id('connection-state-card')
  }
  @Builder GatedPage(title: string, scope: string) {
    Scroll(this.gatedScroller) {
      Column({ space: 24 }) {
        Text(title).fontSize(this.fs(28)).fontWeight(FontWeight.Medium).fontColor(this.ink()).width('100%')
        if (!this.presentationReady()) { this.ConnectionCard() }
        else { this.StateCard(`尚未授权查看${title}`, '设备已连接。请在网关管理页授予对应范围，授权后再刷新。', false, true) }
      }.width('100%').padding(24).alignItems(HorizontalAlign.Start)
    }.align(Alignment.TopStart).width('100%').height('100%')
      .onDidScroll((): void => { this.updateScrollCollapse(this.page, this.gatedScroller); })
  }
  private lockSubline(): string {
    const synced = clockSynced();
    const base = synced ? joinMeta(this.lockDate, this.weekday, this.weather) : '等待校时';
    if (this.standbyOffline()) {
      return base.length > 0 ? `${base} · 等待重连` : '等待重连';
    }
    return base;
  }
  @Builder LockPresencePill() {
    if (this.presentationReady() && this.waitingCount() > 0) {
      Text(`● 等待你确认 · ${this.waitingCount()}`)
        .fontSize(this.fs(14))
        .fontWeight(FontWeight.Medium)
        .fontFeature('"tnum" 1')
        .fontColor('#FFFFFF')
        .maxLines(1)
        .padding({ left: 16, right: 16, top: 8, bottom: 8 })
        .backgroundColor('#A65336')
        .borderRadius(999)
        .margin({ top: 6 })
        .onClick((): void => { this.openStandbyInbox(); })
        .id('standby-waiting-pill')
    } else if (this.presentationReady() && this.unread().length > 0) {
      Text(`⟋ ${this.unread().length} 项待查看`)
        .fontSize(this.fs(13))
        .fontWeight(FontWeight.Medium)
        .fontFeature('"tnum" 1')
        .fontColor('#F0EDE8')
        .maxLines(1)
        .padding({ left: 14, right: 14, top: 7, bottom: 7 })
        .backgroundColor('#33E5AD91')
        .borderRadius(999)
        .margin({ top: 6 })
        .onClick((): void => { this.openStandbyInbox(); })
        .id('standby-unread-pill')
    }
  }
  @Builder LockPage() {
    if (this.lockMinimal || this.ambientEdit) {
      AmbientStandby({
        editOnOpen: this.ambientEdit,
        clock: this.clock,
        date: joinMeta(this.lockDate, this.weekday),
        weather: this.weather,
        unreadCount: this.presentationReady() ? this.unread().length : 0,
        waitingCount: this.waitingCount(),
        authorized: this.presentationReady(),
        offline: this.standbyOffline(),
        onOpenInbox: (): void => { this.openStandbyInbox(); },
        onToggleCompanion: (): void => { this.toggleLockMinimal(); },
        onExit: (): void => {
          if (this.ambientEdit) {
            this.ambientEdit = false;
            this.page = PAGE_SETTINGS;
          } else {
            this.leaveLock();
          }
        }
      })
    } else {
      Stack({ alignContent: Alignment.TopEnd }) {
        if (this.isLandscape()) {
          this.LockLandscape()
        } else {
          this.LockPortrait()
        }
        Row() {
          Text('极简')
            .fontSize(this.fs(13))
            .fontWeight(FontWeight.Medium)
            .fontColor(this.lockMeta())
            .opacity(0.68)
            .padding({ left: 12, right: 12, top: 8, bottom: 8 })
            .onClick((): void => { this.toggleLockMinimal(); })
            .id('standby-minimal-toggle')
        }.padding({ top: this.lockPadTop(), right: this.lockPadEnd() })
      }.width('100%').height('100%')
    }
  }
  @Builder LockTime() {
    Column({ space: 6 }) {
      Row() {
        Text(this.clock.split(':')[0] ?? '--')
          .fontSize(this.lockClock())
          .fontWeight(FontWeight.Lighter)
          .fontFeature('"tnum" 1')
          .fontColor(this.lockInk())
        Text(':')
          .fontSize(Math.round(this.lockClock() * 0.78))
          .fontWeight(FontWeight.Lighter)
          .fontColor(this.lockMeta())
          .margin({ left: 2, right: 2, bottom: Math.round(this.lockClock() * 0.06) })
        Text(this.clock.split(':')[1] ?? '--')
          .fontSize(this.lockClock())
          .fontWeight(FontWeight.Lighter)
          .fontFeature('"tnum" 1')
          .fontColor(this.lockInk())
      }.alignItems(VerticalAlign.Bottom).onClick((): void => { this.leaveLock(); })
      Row() {
        Text(this.lockSubline())
          .fontSize(this.fs(this.isPortrait() ? 14 : 16))
          .fontColor(this.lockMeta())
          .letterSpacing(0.8)
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
        if (lockBatteryVisible(this.battery, this.hideBattery)) {
          Text(' · ').fontSize(this.fs(this.isPortrait() ? 14 : 16)).fontColor(this.lockMeta())
          Text(lockBatteryText(this.battery))
            .fontSize(this.fs(this.isPortrait() ? 14 : 16))
            .fontFeature('"tnum" 1')
            .fontColor(this.lockBatteryColor())
        }
      }.alignItems(VerticalAlign.Center).onClick((): void => { this.leaveLock(); })
      this.LockPresencePill()
    }.alignItems(HorizontalAlign.Start)
  }
  @Builder LockUsageBlock() {
    Column({ space: this.isPortrait() ? 8 : 10 }) {
      ForEach(this.lockUsage(), (row: SaverRow) => {
        Column({ space: 5 }) {
          Row() {
            Text(saverTitle(row, true))
              .fontSize(this.fs(14))
              .fontColor(usageStale(row.item) ? this.lockMeta() : this.lockInk())
              .layoutWeight(1)
              .maxLines(1)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
            if (usageStale(row.item)) {
              Text('旧').fontSize(this.fs(11)).fontColor('#E8BD70').margin({ left: 6 })
            }
            Text(usageValueText(row.item))
              .fontSize(this.fs(15))
              .fontFeature('"tnum" 1')
              .fontColor(usageStale(row.item) ? this.lockMeta() : this.lockInk())
              .margin({ left: 8 })
          }.width('100%').alignItems(VerticalAlign.Center)
          if (!row.item.value.window?.startsWith('money:') && row.item.value.metric !== 'token_count') {
            Stack({ alignContent: Alignment.Start }) {
              Row().width('100%').height(2).backgroundColor('#29FFFFFF').borderRadius(99)
              if (Number.isFinite(usagePercent(row.item)) && usagePercent(row.item) > 0) {
                Row().width(`${this.lockBar(row)}%`).height(2).backgroundColor(this.lockBarTone(row)).borderRadius(99)
              }
            }.width('100%').height(2)
          }
        }.width('100%')
      }, (row: SaverRow): string => row.id)
    }
    .width(folioUsageWidth(this.lockCanvas()))
    .flexGrow(0)
    .flexShrink(0)
    .alignItems(HorizontalAlign.Start)
    .onClick((): void => { this.leaveLock(); })
    .id('lock-usage')
  }
  @Builder LockTaskRows() {
    ForEach(this.lockTaskList(), (task: LockTask, index: number) => {
      Column() {
        if (index > 0) {
          Row().width('100%').height(1).backgroundColor('#1AFFFFFF').margin({ top: 2, bottom: 2 })
        }
        Row({ space: 10 }) {
          Text(this.lockMark(task.source))
            .fontSize(this.fs(10))
            .fontColor('#FFFFFF')
            .width(this.fs(20))
            .height(this.fs(20))
            .textAlign(TextAlign.Center)
            .borderRadius(this.fs(10))
            .backgroundColor('#33FFFFFF')
          Column({ space: 2 }) {
            Text(task.name)
              .fontSize(this.fs(14))
              .fontColor(task.status === 'completed' ? this.lockMeta() : this.lockInk())
              .width('100%')
              .maxLines(1)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
            if (this.lockTaskLine(task).length > 0) {
              Text(this.lockTaskLine(task))
                .fontSize(this.fs(11))
                .fontColor(this.lockMeta())
                .width('100%')
                .maxLines(1)
                .textOverflow({ overflow: TextOverflow.Ellipsis })
            }
          }.layoutWeight(1).alignItems(HorizontalAlign.Start)
          Text(taskStatusLabel(task.status))
            .fontSize(this.fs(12))
            .fontColor(task.status === 'needs_attention' ? '#F4B96B' : this.lockMeta())
        }.width('100%').padding({ top: 6, bottom: 6 }).alignItems(VerticalAlign.Center)
      }.width('100%')
    }, (task: LockTask): string => task.id)
  }
  @Builder LockTaskBlock() {
    Column() {
      this.LockTaskRows()
    }
    .width(this.isLandscape() ? folioTaskWidth(this.lockCanvas()) : '100%')
    .padding(16)
    .backgroundColor('#47000000')
    .borderRadius(20)
    .alignItems(HorizontalAlign.Start)
    .onClick((): void => { this.openStandbyInbox(); })
    .id('lock-tasks')
  }
  @Builder LockPlayMark() {
    if (this.musicPlaying) {
      Row({ space: 3 }) {
        Column().width(4).height(15).borderRadius(1).backgroundColor(this.lockInk())
        Column().width(4).height(15).borderRadius(1).backgroundColor(this.lockInk())
      }
    } else {
      Polygon({ width: 16, height: 16 }).points([[2, 1], [15, 8], [2, 15]]).fill(this.lockInk())
    }
  }
  @Builder LockNextMark() {
    Row({ space: 1 }) {
      Polygon({ width: 13, height: 16 }).points([[1, 1], [12, 8], [1, 15]]).fill(this.lockInk())
      Column().width(3).height(14).borderRadius(1).backgroundColor(this.lockInk())
    }
  }
  @Builder LockDockButton(play: boolean) {
    Row() {
      if (play) { this.LockPlayMark() } else { this.LockNextMark() }
    }.width(this.lockDockHit()).height(this.lockDockHit()).justifyContent(FlexAlign.Center)
      .onClick((): void => { if (play) { this.library.toggle(); } else { this.library.nextTrack(); } })
  }
  @Builder LockDock() {
    Column() {
      Row({ space: this.isPortrait() ? 10 : 16 }) {
        Column({ space: 2 }) {
          Text(this.musicAvailable ? this.library.title() : this.musicStatus)
            .fontSize(this.fs(15))
            .fontColor(this.lockInk())
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
          Text(this.musicAvailable ? joinMeta(this.musicFolder, this.musicStatus) : '等待导入')
            .fontSize(this.fs(12))
            .fontColor(this.lockMeta())
            .maxLines(1)
        }.layoutWeight(1).alignItems(HorizontalAlign.Start).onClick((): void => { if (this.musicAvailable) this.library.toggle(); })
        if (this.musicAvailable) {
          this.LockDockButton(true)
          this.LockDockButton(false)
        }
      }.width('100%').height(52).padding({
        left: this.lockPad(),
        right: this.lockPadEnd()
      }).alignItems(VerticalAlign.Center)
    }.width('100%').backgroundColor('#59000000')
  }
  @Builder LockLandscape() {
    Column() {
      Row() {
        Column() {
          this.LockTime()
          this.LockAvatar()
          Blank()
          if (this.lockUsage().length > 0) {
            this.LockUsageBlock()
          }
        }.width(folioUsageWidth(this.lockCanvas())).height('100%').alignItems(HorizontalAlign.Start)
        Blank().layoutWeight(1).constraintSize({ minWidth: folioArtGap(this.lockCanvas()) })
        if (this.lockTaskList().length > 0) {
          Column() {
            Blank()
            this.LockTaskBlock()
          }.width(folioTaskWidth(this.lockCanvas())).height('100%').alignItems(HorizontalAlign.End)
        }
      }.width('100%').layoutWeight(1).alignItems(VerticalAlign.Top).padding({
        left: this.lockPad(),
        right: this.lockPadEnd(),
        top: this.lockPadTop(),
        bottom: 44
      }).onClick((): void => { this.leaveLock(); })
      if (this.musicPlaying) { this.LockDock() }
    }.width('100%').height('100%').alignItems(HorizontalAlign.Start)
  }
  @Builder LockPortrait() {
    Column() {
      Column({ space: 20 }) {
        this.LockTime()
        this.LockAvatar()
        if (this.lockUsage().length > 0) {
          this.LockUsageBlock()
        }
        Blank().layoutWeight(1)
        if (this.lockTaskList().length > 0) {
          this.LockTaskBlock()
        }
      }.width('100%').layoutWeight(1).padding({
        left: this.lockPad(),
        right: this.lockPadEnd(),
        top: this.lockPadTop(),
        bottom: 44
      }).alignItems(HorizontalAlign.Start).onClick((): void => { this.leaveLock(); })
      if (this.musicPlaying) { this.LockDock() }
    }.width('100%').height('100%').alignItems(HorizontalAlign.Start)
  }

  @Builder LockAvatar() {
    if (this.avatarFile.length > 0) {
      Image(this.avatarFile).width(72).height(72).objectFit(ImageFit.Contain)
        .hitTestBehavior(HitTestMode.None).margin({ top: 12 }).id('harmony-lock-avatar')
    }
  }
  @Builder AnyviaMarkView(size: number) {
    if (this.isDarkSkin()) {
      Image($rawfile('marks/anyvia_dark.svg')).width(size).height(size).objectFit(ImageFit.Contain).draggable(false)
    } else {
      Image($rawfile('marks/anyvia.svg')).width(size).height(size).objectFit(ImageFit.Contain).draggable(false)
    }
  }
  private agentBrandKey(rawId: string, name: string): string {
    const hay = `${rawId} ${name}`.toLowerCase();
    if (hay.includes('antigravity') || hay.includes('agy')) return 'antigravity';
    if (hay.includes('claude') || hay.includes('anthropic')) return 'claude';
    if (hay.includes('codex') || hay.includes('openai') || hay.includes('chatgpt')) return 'codex';
    if (hay.includes('kimi') || hay.includes('moonshot')) return 'kimi';
    if (hay.includes('grok-bot') || (hay.includes('grok') && hay.includes('bot'))) return 'grok_bot';
    if (hay.includes('grok') || hay.includes('xai')) return 'grok';
    if (hay.includes('glm') || hay.includes('zai') || hay.includes('zhipu') || hay.includes('zcode')) return 'glm';
    if (hay.includes('devin') || hay.includes('cognition')) return 'devin';
    if (hay.includes('gemini')) return 'gemini';
    if (hay.includes('perplexity')) return 'perplexity';
    if (hay.includes('qwen') || hay.includes('tongyi')) return 'qwen';
    if (hay.includes('deepseek') || hay.includes('dsh') || hay.includes('harness')) return 'deepseek';
    if (hay.includes('opencode')) return 'opencode';
    if (hay.includes('cursor')) return 'cursor';
    return '';
  }
  private monoMarkTint(): string {
    return this.isDarkSkin() ? '#F4F4F4' : '#111111';
  }
  @Builder AgentMarkView(cardId: string, cardName: string, size: number) {
    if (this.agentBrandKey(cardId, cardName) === 'antigravity') {
      Image($rawfile('marks/antigravity.svg')).width(size).height(size).objectFit(ImageFit.Contain).draggable(false)
    } else if (this.agentBrandKey(cardId, cardName) === 'gemini') {
      Image($rawfile('marks/gemini.svg')).width(size).height(size).objectFit(ImageFit.Contain).draggable(false)
    } else if (this.agentBrandKey(cardId, cardName) === 'kimi') {
      Image(this.isDarkSkin() ? $rawfile('marks/kimi_on_dark.svg') : $rawfile('marks/kimi.svg')).width(size).height(size).objectFit(ImageFit.Contain).draggable(false)
    } else if (this.agentBrandKey(cardId, cardName) === 'claude') {
      Image($rawfile('marks/claude.svg')).width(size).height(size).objectFit(ImageFit.Contain).fillColor('#D97757').draggable(false)
    } else if (this.agentBrandKey(cardId, cardName) === 'codex') {
      Image($rawfile('marks/codex.svg')).width(size).height(size).objectFit(ImageFit.Contain).fillColor('#10A37F').draggable(false)
    } else if (this.agentBrandKey(cardId, cardName) === 'cursor') {
      Image($rawfile('marks/cursor.svg')).width(size).height(size).objectFit(ImageFit.Contain).fillColor(this.monoMarkTint()).draggable(false)
    } else if (this.agentBrandKey(cardId, cardName) === 'glm') {
      Image($rawfile('marks/glm.svg')).width(size).height(size).objectFit(ImageFit.Contain).fillColor(this.monoMarkTint()).draggable(false)
    } else if (this.agentBrandKey(cardId, cardName) === 'deepseek') {
      Image($rawfile('marks/deepseek.svg')).width(size).height(size).objectFit(ImageFit.Contain).fillColor('#4D6BFE').draggable(false)
    } else if (this.agentBrandKey(cardId, cardName) === 'opencode') {
      Image($rawfile('marks/opencode.svg')).width(size).height(size).objectFit(ImageFit.Contain).fillColor(this.monoMarkTint()).draggable(false)
    } else if (this.agentBrandKey(cardId, cardName) === 'grok_bot') {
      Image($rawfile('marks/grok_bot.svg')).width(size).height(size).objectFit(ImageFit.Contain).fillColor(this.monoMarkTint()).draggable(false)
    } else if (this.agentBrandKey(cardId, cardName) === 'grok') {
      Image($rawfile('marks/grok.svg')).width(size).height(size).objectFit(ImageFit.Contain).fillColor(this.monoMarkTint()).draggable(false)
    } else if (this.agentBrandKey(cardId, cardName) === 'devin') {
      Image($rawfile('marks/devin.svg')).width(size).height(size).objectFit(ImageFit.Contain).fillColor(this.monoMarkTint()).draggable(false)
    } else if (this.agentBrandKey(cardId, cardName) === 'perplexity') {
      Image($rawfile('marks/perplexity.svg')).width(size).height(size).objectFit(ImageFit.Contain).fillColor('#20808D').draggable(false)
    } else if (this.agentBrandKey(cardId, cardName) === 'qwen') {
      Image($rawfile('marks/qwen.svg')).width(size).height(size).objectFit(ImageFit.Contain).fillColor('#615CED').draggable(false)
    } else {
      Row() {
        Text(cardName.length > 0 ? cardName.substring(0, 1).toUpperCase() : '·').fontSize(Math.round(size * 0.5)).fontWeight(FontWeight.Medium).fontColor(this.accent())
      }.width(size).height(size).borderRadius(Math.round(size * 0.28)).backgroundColor(this.buttonFill()).justifyContent(FlexAlign.Center)
    }
  }
  private meterBarWidth(item: SyncItem): string {
    const pct = usagePercent(item);
    if (!Number.isFinite(pct) || pct <= 0) return '0%';
    return `${Math.min(100, Math.max(2, Math.round(pct)))}%`;
  }
  @Builder UsageWindowSlot(row: UsageRow, isPrimaryCell: boolean) {
    Column({ space: 4 }) {
      Row() {
        Text(row.label).fontSize(this.fs(14)).fontWeight(FontWeight.Medium).fontColor(this.ink())
          .layoutWeight(1).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
        if (isPrimaryCell) {
          Text(usageCardValueText(row.item)).fontSize(this.fs(16)).fontWeight(FontWeight.Medium).fontColor(this.ink())
            .fontFeature('"tnum" 1').maxLines(1).margin({ left: 8 }).id('usage-value')
        } else {
          Text(usageCardValueText(row.item)).fontSize(this.fs(16)).fontWeight(FontWeight.Medium).fontColor(this.ink())
            .fontFeature('"tnum" 1').maxLines(1).margin({ left: 8 })
        }
      }.width('100%').alignItems(VerticalAlign.Center)
      Row() {
        Text(resetCountdown(row.item).length > 0 ? resetCountdown(row.item) : ' ')
          .fontSize(this.fs(12)).fontColor(this.meta()).fontFeature('"tnum" 1')
          .layoutWeight(1).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
        if (usageStale(row.item)) {
          Text('旧采样 · 非实时').fontSize(this.fs(12)).fontColor(this.meta()).maxLines(1).margin({ left: 8 })
        }
      }.width('100%').alignItems(VerticalAlign.Center)
      Stack({ alignContent: Alignment.Start }) {
        Row().width('100%').height(6).backgroundColor(this.line()).borderRadius(99)
        if (Number.isFinite(usagePercent(row.item)) && usagePercent(row.item) > 0) {
          Row().width(this.meterBarWidth(row.item)).height(6).backgroundColor(this.accent()).borderRadius(99)
        }
      }.width('100%').height(6).margin({ top: 2 })
    }.width('100%').alignItems(HorizontalAlign.Start)
  }
  @Builder UsagePage() {
    Scroll(this.usageScroller) {
      Column({ space: this.isShortWide() ? 14 : 18 }) {
        Text('用量').fontSize(this.fs(this.isShortWide() ? 24 : 28)).fontWeight(FontWeight.Medium).fontColor(this.ink()).width('100%')
        Row() {
          Text(this.state.status).fontSize(this.fs(13)).fontColor(this.meta()).layoutWeight(1).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis }).id('connection-status')
          if (this.rankedSources().filter((s: SyncItem): boolean => s.value.status === 'running').length > 0) {
            Text(`${this.rankedSources().filter((s: SyncItem): boolean => s.value.status === 'running').length} 个来源任务运行中`)
              .fontSize(this.fs(13)).fontColor(this.ink()).fontFeature('"tnum" 1').margin({ left: 12 })
          } else {
            Text(`${this.dateLine}  ${this.weekday}${this.weather.length > 0 ? `  ${this.weather}` : ''}`)
              .fontSize(this.fs(13)).fontColor(this.meta()).margin({ left: 12 })
          }
        }.width('100%').alignItems(VerticalAlign.Center)
        if (this.unread().length > 0) {
          Button('有事项待查看').backgroundColor(this.buttonFill()).fontColor(this.buttonText()).width('100%').onClick(() => { this.page = this.coercePage(PAGE_INBOX); this.touch(); }).id('attention-banner')
        }
        if (this.usage().length === 0) { this.StateCard('还没有用量采样', '当前查看权限已就绪。来源产生有效采样后会显示在这里。') }
        if (this.cards().length > 0) {
          Text('订阅窗口').fontSize(this.fs(18)).fontWeight(FontWeight.Medium).fontColor(this.ink()).width('100%')
        }
        ForEach(this.rows(), (row: CardPack, packIndex: number) => {
          Row({ space: 14 }) {
            ForEach(row.cards, (card: UsageCard, cardIndex: number) => {
              Column() {
                Row({ space: 10 }) {
                  this.AgentMarkView(card.id, card.name, this.fs(22))
                  Text(card.account.length > 0 ? `${card.name} · ${card.account}` : card.name)
                    .fontSize(this.fs(16)).fontWeight(FontWeight.Medium).fontColor(this.ink())
                    .layoutWeight(1).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
                }.width('100%').alignItems(VerticalAlign.Center)
                Column({ space: 12 }) {
                  if (card.rows.length > 0) {
                    this.UsageWindowSlot(card.rows[0], packIndex === 0 && cardIndex === 0)
                  }
                  if (card.rows.length > 1) {
                    Row().width('100%').height(1).backgroundColor(this.line()).opacity(0.6)
                    this.UsageWindowSlot(card.rows[1], false)
                  }
                }.width('100%').margin({ top: 14 }).alignItems(HorizontalAlign.Start)
                Blank()
              }
                .layoutWeight(1)
                .height(this.fs(214))
                .padding(18)
                .backgroundColor(this.card())
                .borderRadius(this.radius())
                .border({ width: 1, color: this.line() })
                .alignItems(HorizontalAlign.Start)
            }, (card: UsageCard): string => card.id)
            ForEach(this.rowSpacers(row.cards.length), (_slot: number) => {
              Column().layoutWeight(1).height(1)
            }, (slot: number): string => `${row.id}-spacer-${slot}`)
          }.width('100%').alignItems(VerticalAlign.Top)
        }, (row: CardPack): string => row.id)
        Text('账号与窗口分别显示。锁屏只展示 7 天窗口。').fontSize(this.fs(12)).fontColor(this.meta()).width('100%')
      }.padding({
        left: this.isShortWide() ? 20 : 24,
        right: this.isShortWide() ? 20 : 24,
        top: this.isShortWide() ? 12 : 20,
        bottom: 24
      }).width('100%').constraintSize({ maxWidth: 1280 }).alignItems(HorizontalAlign.Start)
    }.align(Alignment.TopStart).layoutWeight(1).width('100%')
      .onDidScroll((): void => { this.updateScrollCollapse(PAGE_USAGE, this.usageScroller); })
  }
  @Builder ActivityList() {
    Scroll(this.inboxScroller) {
      Column({ space: 14 }) {
        Text('事项').fontSize(this.fs(28)).fontWeight(FontWeight.Medium).fontColor(this.ink()).width('100%')
        Text(`${this.activities().length} 项授权事项`).fontSize(this.fs(13)).fontColor(this.meta()).width('100%')
        if (this.activities().length === 0) { this.StateCard('暂时没有待查看事项', '有新事项时会显示在这里。查看与标记已读不会执行来源任务。') }
        ForEach(this.showHistory ? this.activities() : this.unread().concat(this.activities().filter((item: SyncItem): boolean => activityClosed(item)).slice(0, 8)), (item: SyncItem) => {
          Column({ space: 8 }) {
            Text(item.value.title ?? '有事项待查看').fontSize(this.fs(18)).fontColor(this.ink()).width('100%')
            Text(item.value.read_at === null || item.value.read_at === undefined ? '待查看' : '已读').fontSize(this.fs(12)).fontColor(this.meta()).width('100%')
          }.padding(20).width('100%').backgroundColor(this.card()).borderRadius(this.radius()).onClick(() => { this.selected = item.id; this.touch(); }).id(`activity-${item.id}`)
        }, (item: SyncItem): string => JSON.stringify(item))
        Text('来源任务').fontSize(this.fs(20)).fontColor(this.ink()).width('100%').margin({ top: 8 })
        ForEach(this.rankedSources(), (item: SyncItem) => {
          Column({ space: 6 }) {
            Text(item.value.title ?? '受限来源').fontSize(this.fs(16)).fontColor(this.ink()).width('100%')
            Text(item.value.status === 'running' ? '运行中' : item.value.status === 'needs_attention' ? '需要查看' : item.value.status ?? '未知').fontSize(this.fs(13)).fontColor(this.meta()).width('100%')
            Text(relativeTime(item.value.source_observed_at ?? '')).fontSize(this.fs(12)).fontColor(this.meta()).width('100%')
          }.width('100%').padding(16).backgroundColor(this.card()).borderRadius(this.radius())
        }, (item: SyncItem): string => `source-${item.id}`)
      }.padding(24).width('100%')
    }.align(Alignment.TopStart).width('100%').height('100%')
      .onDidScroll((): void => { this.updateScrollCollapse(PAGE_INBOX, this.inboxScroller); })
  }
  @Builder Detail() {
    Scroll() {
      Column({ space: 24 }) {
        if (this.selected === '') { Text('选择一个事项').fontSize(this.fs(22)).fontColor(this.ink()) }
        else if (this.detail() === undefined) { Text('内容已移除').fontSize(this.fs(22)).fontColor(this.ink()) }
        else {
          Text(this.detail()?.value.title ?? '有事项待查看').fontSize(this.fs(28)).fontColor(this.ink()).width('100%')
          Text(this.detail()?.value.body ?? '请在受信设备查看').fontSize(this.fs(18)).fontColor(this.ink()).width('100%')
          Text('打开页面不会自动已读，也不会执行来源任务。').fontSize(this.fs(13)).fontColor(this.meta())
          if (this.state.scopes.includes('activity:read')) {
            Button(this.detail()?.value.read_at ? '已读' : '标为已读').backgroundColor(this.buttonFill()).fontColor(this.buttonText()).enabled(!this.detail()?.value.read_at).onClick(() => { this.client?.markRead(this.selected); }).id('mark-read')
            Button(this.detail()?.value.status === 'dismissed' ? '已忽略' : '忽略此提醒').backgroundColor(this.buttonFill()).fontColor(this.buttonText()).enabled(this.detail()?.value.status !== 'dismissed').onClick(() => { this.client?.dismiss(this.selected); }).id('dismiss')
          }
        }
      }.padding(24).width('100%').alignItems(HorizontalAlign.Start)
    }.align(Alignment.TopStart).height('100%').width('100%')
  }
  @Builder InboxPage() {
    if (this.viewportWidth > 700) {
      Row() { Column() { this.ActivityList() }.width('40%'); Column() { this.Detail() }.width('60%') }.align(Alignment.TopStart).layoutWeight(1).width('100%')
    } else if (this.selected !== '') {
      Button('返回事项').backgroundColor(this.buttonFill()).fontColor(this.buttonText()).onClick(() => { this.selected = ''; })
      Column() { this.Detail() }.layoutWeight(1).width('100%')
    } else { Column() { this.ActivityList() }.layoutWeight(1).width('100%') }
  }
  private boundEndpointLabel(): string {
    const saved = (this.client?.rememberedEndpoint() ?? '').trim();
    if (saved.length > 0) return saved;
    const typed = this.address.trim();
    return typed.length > 0 ? typed : '当前网关';
  }
  private hasBoundGateway(): boolean {
    if (this.state.mock) return false;
    return this.state.connected || (this.client?.hasBinding() ?? false);
  }
  private gatewayHeading(): string {
    const target = this.boundEndpointLabel();
    if (this.state.connected) return `已连接至 ${target}`;
    if (this.state.linkPhase === 'reconnecting') return `正在重连 ${target}`;
    if (this.state.linkPhase === 'verifying') return `正在验证 ${target}`;
    return `已绑定 ${target}`;
  }
  private settingsTwoColumns(): boolean {
    return this.contentPaneWidth() >= 680 && this.fontStep <= 1;
  }
  @Builder SettingsGatewayCard() {
    Column({ space: 12 }) {
      Text('网关与提醒').fontSize(this.fs(14)).fontWeight(FontWeight.Medium).fontColor(this.meta()).width('100%')
      if (this.hasBoundGateway() && !this.switchingGateway) {
        Row({ space: 10 }) {
          Circle({ width: 8, height: 8 }).fill(this.state.connected ? (this.isDarkSkin() ? AnyviaUiColors.darkSuccess : AnyviaUiColors.lightSuccess) : this.accent())
          Text(this.gatewayHeading())
            .fontSize(this.fs(16))
            .fontWeight(FontWeight.Medium)
            .fontColor(this.ink())
            .layoutWeight(1)
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
            .id('gateway-connected-label')
          Button('切换')
            .backgroundColor(this.buttonFill())
            .fontColor(this.buttonText())
            .fontSize(this.fs(13))
            .height(36)
            .onClick((): void => {
              if (this.address.trim().length === 0) this.address = this.boundEndpointLabel();
              this.confirmDisconnect = false;
              this.switchingGateway = true;
            })
            .id('settings-switch-gateway')
          Button('断开')
            .backgroundColor(Color.Transparent)
            .fontColor('#D0533C')
            .fontSize(this.fs(13))
            .height(36)
            .onClick((): void => { this.confirmDisconnect = true; })
            .id('settings-disconnect')
        }.width('100%').alignItems(VerticalAlign.Center)
        if (this.confirmDisconnect) {
          Column({ space: 8 }) {
            Text('断开后将清除本机配对凭据，再次连接需在主人端重新批准。').fontSize(this.fs(12)).fontColor(this.meta()).width('100%')
            Row({ space: 10 }) {
              Button('确认断开')
                .backgroundColor('#D0533C')
                .fontColor('#FFFFFF')
                .fontSize(this.fs(13))
                .height(36)
                .onClick((): void => {
                  this.confirmDisconnect = false;
                  this.switchingGateway = false;
                  this.address = '';
                  this.disablePush(true);
                })
                .id('settings-confirm-disconnect')
              Button('取消')
                .backgroundColor(this.buttonFill())
                .fontColor(this.ink())
                .fontSize(this.fs(13))
                .height(36)
                .onClick((): void => { this.confirmDisconnect = false; })
            }
          }.width('100%').padding(12).backgroundColor(this.canvas()).borderRadius(12).alignItems(HorizontalAlign.Start)
        }
        Text(this.state.status).fontSize(this.fs(13)).fontColor(this.meta()).width('100%')
      } else {
        Row() {
          Text(this.state.mock ? '演示模式 · 输入网关地址以连接真实服务' : (this.switchingGateway ? '切换网关' : '在主人端核对配对码并批准授权范围'))
            .fontSize(this.fs(13))
            .fontColor(this.meta())
            .layoutWeight(1)
          if (this.switchingGateway && this.hasBoundGateway()) {
            Button('收起')
              .backgroundColor(Color.Transparent)
              .fontColor(this.accent())
              .fontSize(this.fs(13))
              .height(32)
              .onClick((): void => { this.switchingGateway = false; })
          }
        }.width('100%').alignItems(VerticalAlign.Center)
        Row({ space: 10 }) {
          TextInput({ placeholder: '局域网 HTTP 或 HTTPS 网关根地址', text: this.address })
            .fontColor(this.ink())
            .placeholderColor(this.meta())
            .backgroundColor(this.canvas())
            .layoutWeight(1)
            .onChange((value: string): void => { this.address = value; })
            .id('endpoint')
          Button('请求配对')
            .backgroundColor(this.accent())
            .fontColor(this.onAccent())
            .onClick((): void => {
              this.switchingGateway = false;
              this.confirmDisconnect = false;
              this.client?.connect(this.address);
            })
            .id('pair')
        }.width('100%').alignItems(VerticalAlign.Center)
        if (this.state.pairingCode !== '') {
          Text(formatPairingCode(this.state.pairingCode)).fontSize(this.fs(32)).fontWeight(FontWeight.Medium).fontFeature('"tnum" 1').fontColor(this.ink()).id('pairing-code')
        }
        Row({ space: 10 }) {
          Text(this.state.status).fontSize(this.fs(13)).fontColor(this.meta()).layoutWeight(1)
          Button('恢复本机配对').backgroundColor(this.buttonFill()).fontColor(this.buttonText()).fontSize(this.fs(13)).height(36).onClick((): void => { this.client?.restore(); })
        }.width('100%').alignItems(VerticalAlign.Center)
      }
      Row().width('100%').height(1).backgroundColor(this.line()).opacity(0.6)
      Text(this.state.pushStatus).fontColor(this.meta()).fontSize(this.fs(12)).width('100%')
      Row({ space: 10 }) {
        Button('启用后台提醒').backgroundColor(this.buttonFill()).fontColor(this.buttonText()).fontSize(this.fs(13)).height(38).onClick((): void => { this.enablePush(); }).id('enable-push')
        Button('关闭后台提醒').backgroundColor(this.buttonFill()).fontColor(this.buttonText()).fontSize(this.fs(13)).height(38).onClick((): void => { this.disablePush(); }).id('disable-push')
        Blank()
        Button('刷新同步').backgroundColor(this.buttonFill()).fontColor(this.buttonText()).fontSize(this.fs(13)).height(38).onClick((): void => { this.client?.refresh(); this.touch(); })
      }.width('100%').alignItems(VerticalAlign.Center)
      Text('锁屏与手表镜像仅提示有更新；打开后验证授权，不自动标为已读。').fontColor(this.meta()).fontSize(this.fs(12)).width('100%')
    }.width('100%').padding(20).backgroundColor(this.card()).borderRadius(this.radius()).border({ width: 1, color: this.line() }).alignItems(HorizontalAlign.Start)
  }
  @Builder SettingsAppearanceAndStandbyCard() {
    Column({ space: 12 }) {
      Text('外观与待机').fontSize(this.fs(14)).fontWeight(FontWeight.Medium).fontColor(this.meta()).width('100%')
      Row({ space: 10 }) {
        Button('Light · 浅色')
          .layoutWeight(1)
          .backgroundColor(this.skin === 'light' ? this.accent() : this.buttonFill())
          .fontColor(this.skin === 'light' ? AnyviaUiColors.lightOnAction : this.ink())
          .onClick((): void => { this.setSkin('light'); })
          .id('skin-light')
        Button('Dark · 深色')
          .layoutWeight(1)
          .backgroundColor(this.skin === 'dark' ? this.accent() : this.buttonFill())
          .fontColor(this.skin === 'dark' ? AnyviaUiColors.darkOnAction : this.ink())
          .onClick((): void => { this.setSkin('dark'); })
          .id('skin-dark')
      }.width('100%')
      Row({ space: 10 }) {
        Button(`字体大小  ${this.fontStepLabel()}`).backgroundColor(this.buttonFill()).fontColor(this.buttonText()).layoutWeight(1).onClick((): void => { this.cycleFontStep(); }).id('font-step')
        Button(`闲置回待机  ${idleLabel(this.idleSec)}`).backgroundColor(this.buttonFill()).fontColor(this.buttonText()).layoutWeight(1).onClick((): void => { this.cycleIdlePref(); })
      }.width('100%')
      Text('平板与手机默认常亮不自动跳待机；录音或核对草稿期间自动挂起闲置计时。').fontSize(this.fs(12)).fontColor(this.meta()).width('100%')
      Row().width('100%').height(1).backgroundColor(this.line()).opacity(0.6)
      Row({ space: 10 }) {
        Button(`待机风格 · ${this.lockMinimal ? '天光极简' : '画廊伴侣'}`)
          .backgroundColor(this.buttonFill())
          .fontColor(this.buttonText())
          .layoutWeight(1)
          .onClick((): void => { this.toggleLockMinimal(); })
        Button('进入待机')
          .backgroundColor(this.buttonFill())
          .fontColor(this.buttonText())
          .onClick((): void => { this.ambientEdit = false; this.page = PAGE_LOCK; this.touch(); })
          .id('settings-enter-standby')
        Button('待机布局')
          .backgroundColor(this.buttonFill())
          .fontColor(this.buttonText())
          .onClick((): void => { this.ambientEdit = true; this.page = PAGE_LOCK; })
      }.width('100%')
      Row({ space: 10 }) {
        Button(`待机照片  ${this.photographic() ? '开' : '关'}`).backgroundColor(this.buttonFill()).fontColor(this.buttonText()).layoutWeight(1).enabled(this.library.photos.length > 0).onClick((): void => { this.togglePhotosOn(); })
        Button(`隐藏电量  ${this.hideBattery ? '开' : '关'}`).backgroundColor(this.buttonFill()).fontColor(this.buttonText()).layoutWeight(1).onClick((): void => { this.toggleHideBattery(); })
      }.width('100%')
      Row({ space: 10 }) {
        Column({ space: 2 }) {
          Text(this.cover.length > 0 ? `待机照片 ${this.library.photos.length} 张` : '还没有待机照片').fontSize(this.fs(12)).fontColor(this.meta())
          Text(this.musicAvailable ? `音乐 ${this.library.tracks.length} 首 · ${this.musicStatus}` : this.musicStatus).fontSize(this.fs(12)).fontColor(this.meta())
        }.layoutWeight(1).alignItems(HorizontalAlign.Start)
        Button('扫描媒体').backgroundColor(this.buttonFill()).fontColor(this.buttonText()).fontSize(this.fs(13)).height(36).onClick((): void => { this.library.scan(); })
      }.width('100%').alignItems(VerticalAlign.Center)
    }.width('100%').padding(20).backgroundColor(this.card()).borderRadius(this.radius()).border({ width: 1, color: this.line() }).alignItems(HorizontalAlign.Start)
  }
  @Builder SettingsNavigationCard() {
    Column({ space: 10 }) {
      Text('导航栏页面').fontSize(this.fs(14)).fontWeight(FontWeight.Medium).fontColor(this.meta()).width('100%')
      Text('勾选展示；上移/下移调整顺序，滑动与导航栏按此顺序切换。').fontSize(this.fs(12)).fontColor(this.meta()).width('100%')
      ForEach(this.effectivePageDefs(), (def: PageDef, index: number) => {
        Row({ space: 10 }) {
          Text(`${index + 1}`).fontSize(this.fs(13)).fontColor(this.meta()).width(22)
          Text(def.title).fontSize(this.fs(15)).fontColor(this.pageHidden.includes(def.id) ? this.meta() : this.ink()).layoutWeight(1)
          Button('上移').backgroundColor(this.buttonFill()).fontColor(this.buttonText()).fontSize(this.fs(12)).height(34).enabled(index > 0).onClick((): void => { this.movePage(def.id, -1); }).id(`page-up-${def.id}`)
          Button('下移').backgroundColor(this.buttonFill()).fontColor(this.buttonText()).fontSize(this.fs(12)).height(34).enabled(index < this.effectivePageDefs().length - 1).onClick((): void => { this.movePage(def.id, 1); }).id(`page-down-${def.id}`)
          if (def.canHide) {
            Toggle({ type: ToggleType.Switch, isOn: !this.pageHidden.includes(def.id) }).selectedColor(this.accent())
              .onChange((on: boolean): void => { this.setPageHidden(def.id, !on); })
              .id(`page-toggle-${def.id}`)
          } else {
            Text('常驻').fontSize(this.fs(12)).fontColor(this.meta()).width(44).textAlign(TextAlign.End)
          }
        }.width('100%').alignItems(VerticalAlign.Center)
      }, (def: PageDef): string => def.id)
    }.width('100%').padding(20).backgroundColor(this.card()).borderRadius(this.radius()).border({ width: 1, color: this.line() }).alignItems(HorizontalAlign.Start)
  }
  @Builder SettingsAvatarAndGT3Card() {
    Column({ space: 12 }) {
      Text('语音形象与 GT3 桥接').fontSize(this.fs(14)).fontWeight(FontWeight.Medium).fontColor(this.meta()).width('100%')
      if (this.avatarFile.length > 0) {
        Image(this.avatarFile).width(80).height(80).objectFit(ImageFit.Contain).hitTestBehavior(HitTestMode.None).id('harmony-avatar')
      }
      Row({ space: 10 }) {
        Button(this.avatarCanConfigure ? (this.avatarOn ? '形象开' : '形象关') : '形象由主人端设置')
          .backgroundColor(this.buttonFill())
          .fontColor(this.buttonText())
          .fontSize(this.fs(13))
          .enabled(this.avatarCanConfigure)
          .onClick((): void => { this.toggleAvatar(); })
          .id('harmony-avatar-toggle')
        Button('语音触发说明')
          .backgroundColor(this.buttonFill())
          .fontColor(this.buttonText())
          .fontSize(this.fs(13))
          .onClick((): void => { this.speechStatus = '不会从历史作业里补播'; })
      }.width('100%')
      Text(`${this.avatarNote} · ${this.speechStatus}`).fontSize(this.fs(12)).fontColor(this.meta()).width('100%')
      Row().width('100%').height(1).backgroundColor(this.line()).opacity(0.6)
      Text('GT3 只读桥接（独立受限身份 · 手表无本机 TTS）').fontSize(this.fs(13)).fontWeight(FontWeight.Medium).fontColor(this.ink()).width('100%')
      Text(this.gt3Status).fontColor(this.meta()).fontSize(this.fs(12)).width('100%')
      Row({ space: 8 }) {
        Button('发现 GT3').backgroundColor(this.buttonFill()).fontColor(this.buttonText()).fontSize(this.fs(12)).height(36).onClick((): void => {
          this.gt3Bridge().discover(this.getUIContext().getHostContext() as common.UIAbilityContext);
        }).id('gt3-discover')
        Button('推送当前页').backgroundColor(this.buttonFill()).fontColor(this.buttonText()).fontSize(this.fs(12)).height(36).onClick((): void => {
          this.gt3Bridge().pushDisplay(this.getUIContext().getHostContext() as common.UIAbilityContext);
        }).id('gt3-push')
        Button('独立配对').backgroundColor(this.buttonFill()).fontColor(this.buttonText()).fontSize(this.fs(12)).height(36).onClick((): void => { this.gt3Bridge().pair(this.address); })
        Button('恢复').backgroundColor(this.buttonFill()).fontColor(this.buttonText()).fontSize(this.fs(12)).height(36).onClick((): void => { this.gt3Bridge().restore(); })
      }.width('100%')
      TextInput({ placeholder: '准确 Wear Engine randomId', text: this.gt3Peer }).fontColor(this.ink()).placeholderColor(this.meta()).backgroundColor(this.canvas()).onChange((value: string): void => { this.gt3Peer = value; })
      TextInput({ placeholder: 'GT3 应用包名', text: this.gt3Bundle }).fontColor(this.ink()).placeholderColor(this.meta()).backgroundColor(this.canvas()).onChange((value: string): void => { this.gt3Bundle = value; })
      TextInput({ placeholder: 'GT3 签名 SHA-256', text: this.gt3Fingerprint }).fontColor(this.ink()).placeholderColor(this.meta()).backgroundColor(this.canvas()).onChange((value: string): void => { this.gt3Fingerprint = value; })
      Row({ space: 8 }) {
        Button('启用 Wear Engine').backgroundColor(this.buttonFill()).fontColor(this.buttonText()).fontSize(this.fs(12)).height(36).onClick((): void => {
          this.gt3Bridge().start(this.getUIContext().getHostContext() as common.UIAbilityContext, this.gt3Peer, this.gt3Bundle, this.gt3Fingerprint).catch((): void => { this.gt3Status = 'Wear Engine 不可用；请检查设备、服务开通和签名，不代表 GT3 已连接'; });
        })
        Button('清除桥接').backgroundColor(this.buttonFill()).fontColor(this.buttonText()).fontSize(this.fs(12)).height(36).onClick((): void => { this.gt3?.clear(); })
      }.width('100%')
    }.width('100%').padding(20).backgroundColor(this.card()).borderRadius(this.radius()).border({ width: 1, color: this.line() }).alignItems(HorizontalAlign.Start)
  }
  @Builder SettingsMockCard() {
    Column({ space: 10 }) {
      Text('合成演示 · 无真实来源').fontSize(this.fs(14)).fontWeight(FontWeight.Medium).fontColor(this.meta()).width('100%')
      Flex({ wrap: FlexWrap.Wrap }) {
        ForEach(['unpaired', 'verifying', 'pairing', 'offline', 'revoked', 'empty', 'no-permission', 'long-content'], (name: string) => {
          Button(`状态 · ${name === 'unpaired' ? '未连接' : name === 'verifying' ? '验证中' : name === 'pairing' ? '配对中' : name === 'offline' ? '重连中' : name === 'revoked' ? '授权失效' : name === 'empty' ? '空内容' : name === 'no-permission' ? '未授权' : '长内容'}`)
            .backgroundColor(this.buttonFill())
            .fontColor(this.buttonText())
            .fontSize(this.fs(12))
            .height(34)
            .margin({ right: 8, bottom: 8 })
            .onClick((): void => { this.scenario(name); })
            .id(`mock-${name}`)
        }, (name: string): string => name)
        Button('平静用量').backgroundColor(this.buttonFill()).fontColor(this.buttonText()).fontSize(this.fs(12)).height(34).margin({ right: 8, bottom: 8 }).onClick((): void => { this.scenario('calm'); }).id('mock-calm')
        Button('任务运行').backgroundColor(this.buttonFill()).fontColor(this.buttonText()).fontSize(this.fs(12)).height(34).margin({ right: 8, bottom: 8 }).onClick((): void => { this.scenario('running'); }).id('mock-running')
        Button('需要查看').backgroundColor(this.buttonFill()).fontColor(this.buttonText()).fontSize(this.fs(12)).height(34).margin({ right: 8, bottom: 8 }).onClick((): void => { this.scenario('attention'); }).id('mock-attention')
        Button('过期采样').backgroundColor(this.buttonFill()).fontColor(this.buttonText()).fontSize(this.fs(12)).height(34).margin({ right: 8, bottom: 8 }).onClick((): void => { this.scenario('stale'); }).id('mock-stale')
        Button('未知用量').backgroundColor(this.buttonFill()).fontColor(this.buttonText()).fontSize(this.fs(12)).height(34).margin({ right: 8, bottom: 8 }).onClick((): void => { this.scenario('unknown'); }).id('mock-unknown')
      }.width('100%')
    }.width('100%').padding(20).backgroundColor(this.card()).borderRadius(this.radius()).border({ width: 1, color: this.line() }).alignItems(HorizontalAlign.Start)
  }
  @Builder SettingsPage() {
    Scroll(this.settingsScroller) {
      Column({ space: 16 }) {
        Text('设置').fontSize(this.fs(28)).fontWeight(FontWeight.Medium).fontColor(this.ink()).width('100%')
        if (this.settingsTwoColumns()) {
          Row({ space: 16 }) {
            Column({ space: 16 }) {
              this.SettingsGatewayCard()
              this.SettingsNavigationCard()
            }.layoutWeight(1).alignItems(HorizontalAlign.Start)
            Column({ space: 16 }) {
              this.SettingsAppearanceAndStandbyCard()
              this.SettingsAvatarAndGT3Card()
            }.layoutWeight(1).alignItems(HorizontalAlign.Start)
          }.width('100%').alignItems(VerticalAlign.Top)
        } else {
          this.SettingsGatewayCard()
          this.SettingsAppearanceAndStandbyCard()
          this.SettingsNavigationCard()
          this.SettingsAvatarAndGT3Card()
        }
        this.SettingsMockCard()
      }.width('100%').constraintSize({ maxWidth: 1160 }).padding(24).alignItems(HorizontalAlign.Start)
    }.align(Alignment.TopStart).layoutWeight(1).width('100%')
      .onDidScroll((): void => { this.updateScrollCollapse(PAGE_SETTINGS, this.settingsScroller); })
  }
  private onSpeechMessage(message: SpeechSocketMessage): void {
    if (message.type !== 'presentation.speech' || this.client === null || this.speechQueue.length >= 64) return;
    this.speechQueue.push(message);
    this.drainSpeech();
  }
  private async drainSpeech(): Promise<void> {
    if (this.speechDraining) return;
    this.speechDraining = true;
    try {
      while (this.speechQueue.length > 0) {
        const message = this.speechQueue.shift();
        const client = this.client;
        if (message === undefined || client === null) break;
        const epoch = this.speechEpoch;
        const context = this.getUIContext().getHostContext() as common.UIAbilityContext;
        const turn = message.origin?.turn ?? '';
        const kind = message.origin?.result_kind === 'action_result' ? 'action_result' : 'reply';
        const jobId = message.intent === 'hitl' ? (message.job_id ?? '') : '';
        if (turn === '' && jobId === '') continue;
        try {
          const text = await consumeAssignedSpeech(client, this.speechPlayer, context.cacheDir, (): number => this.speechEpoch, epoch, turn, kind, jobId, this.avatar);
          if (epoch === this.speechEpoch) this.speechStatus = text;
        } catch (_) { if (epoch === this.speechEpoch) this.speechStatus = '读不到语音设置'; }
      }
    } finally { this.speechDraining = false; }
  }
  private reloadAvatar(): void {
    const client = this.client;
    if (client === null) { this.avatar.clear(); this.avatarFile = ''; this.avatarCanConfigure = false; this.avatarOn = false; return; }
    const context = this.getUIContext().getHostContext() as common.UIAbilityContext;
    this.avatar.refresh(client, context.cacheDir).then((): void => {
      this.avatarFile = this.avatar.file;
      this.avatarOn = this.avatar.desired;
      this.avatarCanConfigure = this.avatar.canConfigure;
      this.avatarNote = this.avatar.note;
    }).catch((): void => {
      this.avatar.clear();
      this.avatarFile = '';
      this.avatarOn = false;
      this.avatarCanConfigure = false;
      this.avatarNote = '形象加载失败';
    });
  }
  private toggleAvatar(): void {
    const client = this.client;
    if (client === null) return;
    const context = this.getUIContext().getHostContext() as common.UIAbilityContext;
    this.avatar.toggle(client, context.cacheDir).then((): void => {
      this.avatarFile = this.avatar.file;
      this.avatarOn = this.avatar.desired;
      this.avatarCanConfigure = this.avatar.canConfigure;
      this.avatarNote = this.avatar.note;
    }).catch((): void => { this.avatarNote = '形象开关没有保存'; });
  }
  private loadSpeech(): void {
    const epoch = ++this.speechEpoch;
    this.speechPlayer.stop();
    const client = this.client;
    if (client === null) { this.speechStatus = '尚未连接'; return; }
    const context = this.getUIContext().getHostContext() as common.UIAbilityContext;
    consumeAssignedSpeech(client, this.speechPlayer, context.cacheDir, (): number => this.speechEpoch, epoch).then((text: string) => {
      if (epoch === this.speechEpoch) this.speechStatus = text;
    }).catch(() => {
      if (epoch === this.speechEpoch) this.speechStatus = '读不到语音设置';
    });
  }
  private voiceEnter(): void {
    this.refreshVoicePending();
    if (this.voiceProjects.length > 0 || this.voiceSessions.length > 0 || this.voiceCatalogNote.length > 0) return;
    const client = this.client;
    if (client === null || this.state.mock) { this.voiceCatalogNote = '连接网关后可选择项目目标。'; return; }
    const epoch = this.voiceEpoch;
    client.agentCatalog().then((value): void => {
      if (!this.foreground || epoch !== this.voiceEpoch) return;
      this.voiceProjects = Array.isArray(value.projects) ? value.projects : [];
      this.voiceSessions = Array.isArray(value.sessions) ? value.sessions : [];
      this.voiceCatalogNote = this.voiceProjects.length === 0 && this.voiceSessions.length === 0 ? '尚无项目提问授权，可在主人端登记。' : '';
    }).catch((): void => { if (this.foreground && epoch === this.voiceEpoch) this.voiceCatalogNote = '项目列表不可用，请重新核对连接与授权。'; });
  }
  private voicePick(id: string, label: string, project: boolean): void {
    if (this.voicePhase === 'starting' || this.voicePhase === 'recording' || this.voicePhase === 'recognizing' || this.voicePhase === 'sending') return;
    this.voiceTargetId = id; this.voiceTargetLabel = label; this.voicePicker = false;
    this.voiceEpoch++; this.queueEpoch++;
    this.voiceSession = ''; this.voiceQueue = []; this.voiceLines = [];
    this.voiceConfirmId = ''; this.voiceConfirmPrompt = ''; this.voiceTurn = '';
    this.voiceConversation = util.generateRandomUUID(true);
    clearTimeout(this.queueTimer); this.queueTimer = -1;
    this.voiceStatus = project ? '已选择项目新会话，请核对草稿后发送。' : '已选择通用助手。';
  }
  private voiceProject(): ProjectTarget | undefined {
    return this.voiceProjects.find((p: ProjectTarget): boolean => p.id === this.voiceTargetId);
  }
  private async ensureMic(): Promise<boolean> {
    try {
      const context = this.getUIContext().getHostContext() as common.UIAbilityContext;
      const result = await abilityAccessCtrl.createAtManager().requestPermissionsFromUser(context, ['ohos.permission.MICROPHONE' as Permissions]);
      return result.authResults.length > 0 && result.authResults[0] === abilityAccessCtrl.GrantStatus.PERMISSION_GRANTED;
    } catch (_) { return false; }
  }
  private voiceDown(y: number): void {
    if (this.voicePhase !== 'ready' && this.voicePhase !== 'failed') return;
    if (this.voiceText.trim().length > 0 || this.voiceConfirmId.length > 0) return;
    this.voiceDownY = y; this.voiceCancelHint = false;
    const attempt = util.generateRandomUUID(true); const epoch = this.voiceEpoch;
    this.voiceAttempt = attempt; this.voiceAttemptCancelled = false; this.voicePhase = 'starting';
    const current = (): boolean => this.foreground && this.page === PAGE_VOICE && epoch === this.voiceEpoch && this.voiceAttempt === attempt && !this.voiceAttemptCancelled;
    this.ensureMic().then(async (allowed: boolean): Promise<void> => {
      if (!current()) return;
      if (!allowed) { this.voicePhase = 'failed'; this.voiceStatus = '需要麦克风权限才能说话。'; return; }
      const started = await this.voiceCapture.start();
      if (!current()) return;
      if (!started) { this.voicePhase = 'failed'; this.voiceStatus = '麦克风暂时不可用，请稍后重试。'; return; }
      this.voiceAttemptProject = this.voiceTargetId !== 'anyvia';
      this.voiceAttemptCancelled = false;
      this.voiceElapsed = 0; this.voiceLevel = 0;
      this.voicePhase = 'recording'; this.voiceStatus = '正在聆听';
      clearInterval(this.voiceTimer);
      this.voiceTimer = setInterval((): void => {
        if (this.voicePhase !== 'recording') { clearInterval(this.voiceTimer); this.voiceTimer = -1; return; }
        this.voiceElapsed = this.voiceCapture.elapsedMs(); this.voiceLevel = this.voiceCapture.level;
        if (this.voiceElapsed >= this.voiceCapture.maxMs) this.voiceUp();
      }, 80);
    });
  }
  private voiceMove(y: number): void {
    if (this.voicePhase !== 'recording') return;
    this.voiceCancelHint = y < this.voiceDownY - 60;
  }
  private voiceUp(): void {
    if (this.voicePhase === 'starting') { this.voiceCancel(); return; }
    if (this.voicePhase !== 'recording') return;
    if (this.voiceCancelHint) { this.voiceCancel(); return; }
    const attempt = this.voiceAttempt; const client = this.client;
    this.voicePhase = 'recognizing'; this.voiceStatus = '正在识别'; this.voiceCancelHint = false;
    this.voiceCapture.stop().then(async (pcm: Uint8Array): Promise<void> => {
      if (attempt !== this.voiceAttempt || this.voiceAttemptCancelled) return;
      const duration = Math.floor(pcm.length * 1000 / 32000);
      if (duration < 300) { this.voicePhase = 'failed'; this.voiceStatus = '录音过短，请再说一次'; return; }
      if (client === null) { this.voicePhase = 'failed'; this.voiceStatus = '尚未连接'; return; }
      this.voiceTurn = util.generateRandomUUID(true);
      try {
        const result = await client.transcribeAudio(pcm, this.voiceConversation, this.voiceTurn);
        if (attempt !== this.voiceAttempt || this.voiceAttemptCancelled) return;
        const recognized = (result.text ?? '').trim();
        if (result.status !== 'recognized') { this.voicePhase = 'failed'; this.voiceStatus = result.error?.message ?? '识别失败'; return; }
        if (recognized.length === 0) { this.voicePhase = 'failed'; this.voiceStatus = '没有听到有效内容，请再说一次'; return; }
        this.voiceText = recognized;
        this.voicePhase = 'ready'; this.voiceStatus = '已形成文字草稿，请核对接收方后明确发送。';
      } catch (error) {
        if (attempt !== this.voiceAttempt || this.voiceAttemptCancelled) return;
        this.voicePhase = 'failed'; this.voiceStatus = `${error instanceof Error ? error.message : '识别失败'}`;
      }
    });
  }
  private voiceCancel(): void {
    if (this.voicePhase !== 'recording' && this.voicePhase !== 'starting') return;
    this.voiceAttemptCancelled = true; this.voiceAttempt = '';
    this.voiceCapture.cancel(); this.client?.cancelVoice(this.voiceConversation, this.voiceTurn);
    clearInterval(this.voiceTimer); this.voiceTimer = -1;
    this.voicePhase = 'ready'; this.voiceStatus = '已取消，本轮不会继续处理。'; this.voiceCancelHint = false;
  }
  private pushVoiceLine(role: string, text: string, source: string, state: string = ''): void {
    this.voiceLines = this.voiceLines.concat({ id: util.generateRandomUUID(true), role: role, text: text, source: source, state: state });
  }
  private submitAssistant(text: string): void {
    const client = this.client; if (client === null) return;
    const turn = this.voiceTurn;
    this.pushVoiceLine('user', text, 'voice', 'sending');
    this.voicePhase = 'sending'; this.voiceStatus = '等待回复';
    client.assistantTurn(this.voiceConversation, turn, text).then((reply): void => {
      if (this.voiceTurn !== turn) return;
      if (reply.status === 'needs_confirmation') {
        this.voiceConfirmId = reply.confirmation?.id ?? '';
        this.voiceConfirmPrompt = reply.confirmation?.prompt ?? reply.text;
        this.pushVoiceLine('assistant', reply.text.length > 0 ? reply.text : '需要你确认', 'assistant', 'confirming');
        this.voicePhase = 'ready'; this.voiceStatus = '需要你确认';
      } else if (reply.status === 'failed' || reply.status === 'cancelled') {
        this.voicePhase = 'failed'; this.voiceStatus = reply.error?.message ?? (reply.text.length > 0 ? reply.text : '没有完成，请重试。');
      } else {
        this.pushVoiceLine('assistant', reply.text.length > 0 ? reply.text : '网关返回了空回复。', 'assistant');
        this.voicePhase = 'ready'; this.voiceStatus = '';
      }
    }).catch((error: Error): void => {
      if (this.voiceTurn !== turn) return;
      this.voicePhase = 'failed'; this.voiceStatus = error.message.length > 0 ? error.message : '没有完成，请重试。';
    });
  }
  private voiceConfirm(option: string): void {
    const client = this.client; const turn = this.voiceTurn;
    if (client === null || this.voiceConfirmId.length === 0 || !this.foreground || !this.state.connected || this.voicePhase === 'sending') return;
    const confirmationId = this.voiceConfirmId;
    const epoch = this.voiceEpoch;
    const current = (): boolean => this.foreground && this.state.connected && epoch === this.voiceEpoch && this.voiceTurn === turn && this.voiceConfirmId === confirmationId && this.client === client;
    this.voicePhase = 'sending'; this.voiceStatus = '正在提交';
    client.assistantConfirm(this.voiceConversation, turn, confirmationId, option).then((result): void => {
      if (!current()) return;
      this.voiceConfirmId = ''; this.voiceConfirmPrompt = '';
      this.pushVoiceLine('assistant', result.text.length > 0 ? result.text : '已返回。', 'assistant');
      this.voicePhase = 'ready'; this.voiceStatus = '';
    }).catch((error: Error): void => {
      if (!current()) return;
      this.voicePhase = 'failed'; this.voiceStatus = error.message.length > 0 ? error.message : '没有完成，请重试。';
    });
  }
  private refreshVoicePending(): void {
    try {
      const pending = this.voicePending.load();
      this.voicePendingLabel = pending === null ? '' : pending.bindingId === this.client?.agentBindingId() ? pending.targetLabel : '另一设备绑定的原提交（请回原绑定核对）';
      const legacy = this.prefStore?.getSync('voice-pending', '') as string;
      if (legacy !== undefined && legacy.length > 0) { this.voicePendingLabel = '旧版未绑定提交（请在原绑定或主人端人工核对）'; }
    } catch (_) { this.voicePendingLabel = '原提交记录暂不可读；请解锁设备后核对，不会覆盖记录'; }
  }
  private submitProject(text: string): boolean {
    const client = this.client; if (client === null || !this.foreground || !this.state.connected || client.agentBindingId().length === 0) return false;
    try {
      const legacy = this.prefStore?.getSync('voice-pending', '') as string;
      if (this.voicePending.load() !== null || legacy !== undefined && legacy.length > 0) { this.refreshVoicePending(); this.voiceStatus = '原提交仍待核对；本次草稿保留，不会另建请求。'; return false; }
    } catch (_) { this.refreshVoicePending(); this.voiceStatus = '无法核对原提交，草稿保留。'; return false; }
    const body: VoiceRequest = { request_id: util.generateRandomUUID(true), text: text };
    if (this.voiceSession.length > 0) body.session_id = this.voiceSession;
    else {
      const project = this.voiceProject();
      if (project === undefined) { this.voicePhase = 'failed'; this.voiceStatus = '暂不可提问，尚无授权目标。'; return false; }
      body.project_id = project.id; body.workspace_revision = project.workspace_revision;
    }
    const pending: PendingVoiceRequest = { version: 1, bindingId: client.agentBindingId(), targetLabel: this.voiceTargetLabel, body: body };
    try { this.voicePending.save(pending); } catch (_) { this.voicePhase = 'failed'; this.voiceStatus = '无法安全保存原提交，草稿保留且未发送。'; return false; }
    this.pushVoiceLine('user', text, 'voice', 'sending');
    this.sendProjectBody(pending); return true;
  }
  private retryVoicePending(): void {
    if (this.voicePhase === 'sending') return;
    try {
      const legacy = this.prefStore?.getSync('voice-pending', '') as string;
      if (legacy !== undefined && legacy.length > 0) { this.voiceStatus = '旧版提交缺少绑定信息，请人工核对；原记录保留，不能重新发送。'; return; }
      const pending = this.voicePending.load();
      if (pending === null) { this.refreshVoicePending(); return; }
      const client = this.client;
      if (client === null || !this.foreground || !this.state.connected || client.agentBindingId() !== pending.bindingId) { this.voiceStatus = '请回到原设备绑定核对；没有重新发送。'; return; }
      this.voicePick(pending.body.project_id ?? pending.body.session_id ?? '', pending.targetLabel, pending.body.project_id !== undefined);
      this.voiceSession = pending.body.session_id ?? '';
      const epoch = this.voiceEpoch;
      const current = (): boolean => this.foreground && this.state.connected && this.client === client && epoch === this.voiceEpoch && client.agentBindingId() === pending.bindingId;
      this.voicePhase = 'sending'; this.voiceStatus = '正在按原请求核对是否已受理';
      client.agentOriginal(pending.body.request_id).then((result): void => {
        if (!current()) return;
        if (result === null) { this.sendProjectBody(pending); return; }
        if (typeof result.session_id !== 'string' || result.session_id.length === 0) throw new Error('原受理结果无效，记录保留');
        this.voicePending.clear(pending); this.refreshVoicePending(); this.voiceSession = result.session_id;
        this.voicePhase = 'ready'; this.voiceStatus = '已找到原受理结果，没有重新发送。'; this.armQueuePoll();
      }).catch((error: Error): void => { if (current()) { this.voicePhase = 'ready'; this.voiceStatus = `仍待核对，原记录保留。${error.message}`; } });
    } catch (_) { this.refreshVoicePending(); this.voiceStatus = '原提交记录暂不可读，没有重新发送。'; }
  }
  private sendProjectBody(pending: PendingVoiceRequest): void {
    const client = this.client;
    if (client === null || !this.foreground || !this.state.connected || pending.bindingId !== client.agentBindingId()) { this.voiceStatus = '原设备绑定不匹配，记录保留且没有重新发送。'; return; }
    const epoch = this.voiceEpoch; const body = pending.body;
    const current = (): boolean => this.foreground && this.state.connected && epoch === this.voiceEpoch && this.client === client && pending.bindingId === client.agentBindingId();
    this.refreshVoicePending();
    this.voicePhase = 'sending'; this.voiceStatus = '正在发送';
    client.agentPost('requests', JSON.stringify(body)).then((raw): void => {
      if (!current()) return;
      const result = JSON.parse(raw) as SubmitResult;
      if (typeof result.session_id !== 'string' || result.session_id.length === 0) throw new Error('受理结果无效，原提交保留');
      this.voicePending.clear(pending); this.refreshVoicePending();
      this.voiceSession = result.session_id;
      this.voicePhase = 'ready'; this.voiceStatus = '问题已保存；排队状态见下方。';
      this.armQueuePoll();
    }).catch((error: Error): void => {
      if (!current()) return;
      this.voicePhase = 'ready'; this.voiceStatus = `送达待核对。${error.message}`;
    });
  }
  private armQueuePoll(): void {
    clearTimeout(this.queueTimer);
    const epoch = this.voiceEpoch; const queueEpoch = ++this.queueEpoch; const session = this.voiceSession;
    const deadline = Date.now() + 5 * 60 * 1000;
    const current = (): boolean => this.foreground && this.state.connected && epoch === this.voiceEpoch && queueEpoch === this.queueEpoch && this.voiceSession === session && session.length > 0 && Date.now() < deadline;
    const poll = (): void => {
      const client = this.client; const session = this.voiceSession;
      if (client === null || !current()) { this.queueTimer = -1; return; }
      client.agentQueue(session).then((view): void => {
        if (!current()) return;
        this.voiceQueue = Array.isArray(view.messages) ? view.messages : [];
        this.voiceSteer = view.steer === true;
      }).catch((): void => { if (current()) this.voiceQueue = []; }).finally((): void => {
        if (current()) this.queueTimer = setTimeout(poll, 2000);
      });
    };
    this.queueTimer = setTimeout(poll, 2000);
  }
  private queueAction(message: QueueMessage, kind: string, expected: string = ''): void {
    const client = this.client; if (client === null || !this.foreground || !this.state.connected) return;
    const epoch = this.voiceEpoch; const session = this.voiceSession;
    const current = (): boolean => this.foreground && this.state.connected && epoch === this.voiceEpoch && this.voiceSession === session && this.client === client;
    const body: ActionBody = { action_id: util.generateRandomUUID(true), request_id: message.id, revision: message.revision, action: kind };
    if (expected.length > 0) body.expected_turn_id = expected;
    client.agentPost('actions', JSON.stringify(body)).then(async (): Promise<void> => {
      if (!current() || session.length === 0) return;
      const view = await client.agentQueue(session);
      if (current()) this.voiceQueue = Array.isArray(view.messages) ? view.messages : [];
    }).catch((error: Error): void => { if (current()) this.voiceStatus = `请刷新核对操作结果：${error.message}`; });
  }
  private voiceSend(): void {
    const text = this.voiceText.trim();
    if (text.length === 0 || this.voicePhase === 'sending' || !this.foreground || !this.state.connected || this.state.mock) return;
    this.voiceTurn = util.generateRandomUUID(true);
    if (this.voiceSession.length > 0 || this.voiceTargetId !== 'anyvia') { if (this.submitProject(text)) this.voiceText = ''; }
    else { this.submitAssistant(text); this.voiceText = ''; }
  }
  private voicePrimaryLabel(): string {
    if (this.voicePhase === 'sending') return '等待回复';
    if (this.voicePhase === 'recording') return '松开发送';
    if (this.voicePhase === 'recognizing') return '正在识别';
    if (this.voiceText.trim().length > 0) return '按住说话 · 发送文字';
    return '按住说话';
  }
  private queueStateLabel(state: string, reason: string): string {
    if (state === 'queued') return `已排队 · ${reason}`;
    if (state === 'dispatching') return '正在发送';
    if (state === 'delivered') return '原生已接收，正在等待结果';
    if (state === 'completed') return '原生轮次已结束';
    if (state === 'delivery_unknown') return '送达待核对 · 不会自动重发';
    if (state === 'cancelled') return '已撤回';
    if (state === 'expired') return '已过期，未发送';
    return `未完成 · ${reason}`;
  }

  @Builder PageSwiper() {
    Swiper() {
      ForEach(this.visiblePageDefs(), (def: PageDef) => {
        Column() {
          if (def.page === PAGE_LOCK) { this.LockPage() }
          else if (def.page === PAGE_USAGE && (!this.presentationReady() || !this.state.scopes.includes('quota:view'))) { this.GatedPage('用量', 'quota:view') }
          else if (def.page === PAGE_USAGE) { this.UsagePage() }
          else if (def.page === PAGE_INBOX && (!this.presentationReady() || !this.state.scopes.includes('activity:view'))) { this.GatedPage('事项', 'activity:view') }
          else if (def.page === PAGE_INBOX) { this.InboxPage() }
          else if (def.page === PAGE_CONSUMPTION && (!this.presentationReady() || !this.state.scopes.includes('consumption:view'))) { this.GatedPage('消耗', 'consumption:view') }
          else if (def.page === PAGE_CONSUMPTION) { this.ConsumptionPage() }
          else if (def.page === PAGE_VOICE) { this.VoicePage() }
          else { this.SettingsPage() }
        }.width('100%').height('100%')
      }, (def: PageDef): string => def.id)
    }
      .index(Math.max(this.pageIndexOf(this.page), 0))
      .autoPlay(false)
      .indicator(false)
      .loop(false)
      .duration(280)
      .disableSwipe(false)
      .layoutWeight(1)
      .onChange((index: number): void => {
        const defs = this.visiblePageDefs();
        if (index >= 0 && index < defs.length) { this.page = defs[index].page; this.touch(); }
      })
  }

  @Builder VoiceMicGlyph(color: string) {
    Column() {
      Column().width(7).height(11).borderRadius(4).backgroundColor(color)
      Column().width(13).height(7)
        .border({ width: { left: 1.8, right: 1.8, bottom: 1.8 }, color: color, radius: { bottomLeft: 7, bottomRight: 7 } })
        .margin({ top: -4 })
      Column().width(1.8).height(3).backgroundColor(color)
    }.width(18).height(18).justifyContent(FlexAlign.Center).alignItems(HorizontalAlign.Center)
  }
  private isIconOnlyVoice(availableWidth: number): boolean {
    return availableWidth < Math.round(132 * this.fontScale());
  }
  @Builder AnyviaVoiceButton(availableWidth: number, barWidth: string, barHeight: number, fontBase: number, marginV: number) {
    Button({ type: ButtonType.Normal }) {
      if (this.isIconOnlyVoice(availableWidth)) {
        Row() {
          this.VoiceMicGlyph(this.onAccent())
        }.justifyContent(FlexAlign.Center).alignItems(VerticalAlign.Center)
      } else {
        Row({ space: 8 }) {
          this.VoiceMicGlyph(this.onAccent())
          Text('Anyvia')
            .fontSize(this.fs(fontBase))
            .fontWeight(FontWeight.Medium)
            .fontColor(this.onAccent())
            .maxLines(1)
        }.justifyContent(FlexAlign.Center).alignItems(VerticalAlign.Center)
      }
    }
      .borderRadius(999)
      .height(barHeight)
      .width(this.isIconOnlyVoice(availableWidth) ? barHeight : barWidth)
      .backgroundColor(this.accent())
      .margin({ top: marginV, bottom: marginV })
      .accessibilityText('Anyvia')
      .onClick((): void => { this.page = this.coercePage(PAGE_VOICE); this.touch(); })
      .id('voice-fab')
  }

  @Builder Chrome() {
    if (this.page === PAGE_LOCK) {
      Stack({ alignContent: Alignment.Bottom }) {
        this.PageSwiper()
        Row() {
          ForEach(this.navPageDefs(), (def: PageDef) => {
            Button(def.title)
              .type(ButtonType.Normal)
              .width(`${100 / Math.max(this.navPageDefs().length, 1)}%`)
              .height(36)
              .fontSize(12)
              .backgroundColor(Color.Transparent)
              .fontColor(this.page === def.page ? '#ADFFFFFF' : '#59FFFFFF')
              .onClick((): void => { this.page = this.coercePage(def.page); this.touch(); })
              .id(`tab-${def.id}`)
          }, (def: PageDef): string => def.id)
        }.width('100%').padding({ bottom: Math.max(4, this.avoidBottom) }).backgroundColor(Color.Transparent)
      }
        .width('100%')
        .height('100%')
        .backgroundColor(Color.Transparent)
        .onAreaChange((_: Area, area: Area): void => { this.viewportWidth = Number(area.width); this.viewportHeight = Number(area.height); })
    } else if (this.wideShell()) {
      Row() {
        Column({ space: 6 }) {
          Row({ space: 8 }) {
            this.AnyviaMarkView(24)
            Text('Anyvia').fontSize(this.fs(16)).fontWeight(FontWeight.Medium).fontColor(this.ink()).maxLines(1)
          }.width('100%').padding({ left: 8, right: 8, top: 14, bottom: 14 }).alignItems(VerticalAlign.Center)
          ForEach(this.navPageDefs(), (def: PageDef) => {
            Button(def.title).type(ButtonType.Normal).borderRadius(12)
              .width('100%').height(44).fontSize(this.fs(14))
              .backgroundColor(this.page === def.page ? this.buttonFill() : Color.Transparent)
              .fontColor(this.page === def.page ? this.accent() : this.secondary())
              .onClick((): void => { this.page = this.coercePage(def.page); this.touch(); })
              .id(`tab-${def.id}`)
          }, (def: PageDef): string => def.id)
          Blank()
          if (this.page !== PAGE_VOICE) {
            Row() {
              this.AnyviaVoiceButton(116, '100%', 48, 14, 8)
            }.width('100%').justifyContent(FlexAlign.Center)
          }
        }
          .width(136)
          .height('100%')
          .padding({ left: 10, right: 10, bottom: 10 })
          .backgroundColor(this.card())
          .border({ width: { right: 1 }, color: this.line() })
          .alignItems(HorizontalAlign.Start)
        Column() {
          Column() {
            Row() {
              if (this.isHeaderCollapsed() && this.currentPageTitle().length > 0) {
                Text(this.currentPageTitle()).fontSize(this.fs(17)).fontWeight(FontWeight.Medium).fontColor(this.ink())
              } else if (!this.state.connected) {
                Text(headerStatus(this.state.connected, this.state.lastSync)).fontSize(this.fs(13)).fontColor(this.meta())
              }
              if (this.avatarFile.length > 0) {
                Image(this.avatarFile).width(36).height(36).objectFit(ImageFit.Contain).hitTestBehavior(HitTestMode.None).margin({ left: 8 })
              }
              Blank()
              Button(this.page === PAGE_SETTINGS ? '完成' : '设置').type(ButtonType.Normal).backgroundColor(Color.Transparent).fontColor(this.accent()).onClick((): void => {
                this.page = this.page === PAGE_SETTINGS ? this.coercePage(PAGE_USAGE) : PAGE_SETTINGS;
                this.touch();
              }).id('settings')
            }.width('100%').height(48).padding({ left: this.isShortWide() ? 20 : 24, right: 12 }).alignItems(VerticalAlign.Center)
            if (this.isHeaderCollapsed()) {
              Row().width('100%').height(1).backgroundColor(this.line())
            }
          }.width('100%')
          this.PageSwiper()
          if (this.state.error !== '') { Text(this.state.error).fontColor('#D9A441').fontSize(this.fs(13)).padding(12) }
        }.layoutWeight(1).height('100%').alignItems(HorizontalAlign.Start)
      }
        .width('100%')
        .height('100%')
        .backgroundColor(this.canvas())
        .padding({ top: this.avoidTop, bottom: this.avoidBottom, left: this.avoidLeft, right: this.avoidRight })
        .onAreaChange((_: Area, area: Area): void => { this.viewportWidth = Number(area.width); this.viewportHeight = Number(area.height); })
        .onTouch((): void => { this.touch(); })
        .onClick((): void => { this.touch(); })
    } else {
      Column() {
        Column() {
          Row() {
            this.AnyviaMarkView(22)
            Text('Anyvia').fontSize(this.fs(16)).fontWeight(FontWeight.Medium).fontColor(this.ink()).maxLines(1).margin({ left: 8 })
            if (this.isHeaderCollapsed() && this.currentPageTitle().length > 0) {
              Text('·').fontSize(this.fs(15)).fontColor(this.meta()).margin({ left: 6, right: 6 })
              Text(this.currentPageTitle()).fontSize(this.fs(16)).fontWeight(FontWeight.Medium).fontColor(this.ink())
            } else if (!this.state.connected) {
              Text(headerStatus(this.state.connected, this.state.lastSync)).fontSize(this.fs(13)).fontColor(this.meta()).margin({ left: 10 })
            }
            if (this.avatarFile.length > 0) {
              Image(this.avatarFile).width(36).height(36).objectFit(ImageFit.Contain).hitTestBehavior(HitTestMode.None).margin({ left: 8 })
            }
            Blank()
            Button(this.page === PAGE_SETTINGS ? '完成' : '设置').type(ButtonType.Normal).backgroundColor(Color.Transparent).fontColor(this.accent()).onClick((): void => {
              this.page = this.page === PAGE_SETTINGS ? this.coercePage(PAGE_USAGE) : PAGE_SETTINGS;
              this.touch();
            }).id('settings')
          }.width('100%').height(48).padding({ left: 20, right: 12 }).alignItems(VerticalAlign.Center)
          if (this.isHeaderCollapsed()) {
            Row().width('100%').height(1).backgroundColor(this.line())
          }
        }.width('100%')
        this.PageSwiper()
        if (this.state.error !== '') { Text(this.state.error).fontColor('#D9A441').fontSize(this.fs(13)).padding(12) }
        if (this.page !== PAGE_VOICE) {
          Row() {
            this.AnyviaVoiceButton(Math.round(this.viewportWidth * 0.9), '90%', 50, 17, 6)
          }.width('100%').justifyContent(FlexAlign.Center)
        }
        Row() {
          ForEach(this.navPageDefs(), (def: PageDef) => {
            Button(def.title).type(ButtonType.Normal).borderRadius(12)
              .width(`${100 / Math.max(this.navPageDefs().length, 1)}%`).height(48).fontSize(this.fs(14))
              .backgroundColor(this.page === def.page ? this.buttonFill() : Color.Transparent)
              .fontColor(this.page === def.page ? this.accent() : this.secondary())
              .onClick((): void => { this.page = this.coercePage(def.page); this.touch(); })
              .id(`tab-${def.id}`)
          }, (def: PageDef): string => def.id)
        }.width('100%').padding({ top: 6, bottom: 10 }).backgroundColor(this.card()).border({ width: { top: 1 }, color: this.line() })
      }.align(Alignment.TopStart).width('100%').height('100%').backgroundColor(this.canvas()).padding({ top: this.avoidTop, bottom: this.avoidBottom, left: this.avoidLeft, right: this.avoidRight }).onAreaChange((_: Area, area: Area): void => { this.viewportWidth = Number(area.width); this.viewportHeight = Number(area.height); }).onTouch((): void => { this.touch(); }).onClick((): void => { this.touch(); })
    }
  }
  @Builder
  VoicePage() {
    Scroll(this.voiceScroller) {
      Column({ space: 14 }) {
        Text('语音').fontSize(this.fs(28)).fontWeight(FontWeight.Medium).fontColor(this.ink()).width('100%')
        Button(`${this.voiceTargetLabel} ▾`).backgroundColor(this.buttonFill()).fontColor(this.buttonText())
          .enabled(this.voicePhase === 'ready' || this.voicePhase === 'failed')
          .onClick((): void => { this.voicePicker = !this.voicePicker; this.touch(); }).id('voice-target')
        if (this.voicePicker) {
          Column({ space: 8 }) {
            Button('通用助手 · 仅查询已授权信息').backgroundColor(this.buttonFill()).fontColor(this.buttonText()).width('100%').backgroundColor(this.card()).fontColor(this.ink())
              .onClick((): void => { this.voicePick('anyvia', '通用助手', false); }).id('target-anyvia')
            ForEach(this.voiceProjects, (project: ProjectTarget) => {
              Button(`${project.name} · ${project.provider} · 新会话`).backgroundColor(this.buttonFill()).fontColor(this.buttonText()).width('100%').backgroundColor(this.card()).fontColor(this.ink())
                .onClick((): void => { this.voicePick(project.id, project.name, true); }).id('target-project')
            }, (project: ProjectTarget): string => project.id)
            ForEach(this.voiceSessions.slice(0, 20), (session: SessionTarget) => {
              Button(`继续：${session.title}`).backgroundColor(this.buttonFill()).fontColor(this.buttonText()).width('100%').backgroundColor(this.card()).fontColor(this.ink())
                .onClick((): void => {
                  this.voicePick(session.id, session.title, true);
                  this.voiceSession = session.id; this.armQueuePoll();
                }).id('target-session')
            }, (session: SessionTarget): string => session.id)
            if (this.voiceProjects.length === 0 && this.voiceSessions.length === 0) {
              Text('尚无项目提问授权，请在主人端登记项目和控制实例。').fontSize(this.fs(13)).fontColor(this.meta()).width('100%')
            }
            Text('此处只展示已授权目标，不在此添加项目授权。').fontSize(this.fs(12)).fontColor(this.meta()).width('100%')
          }.padding(14).width('100%').backgroundColor(this.card()).borderRadius(this.radius()).alignItems(HorizontalAlign.Start)
        }
        Text(this.voiceSession.length > 0 ? '绑定原会话' : (this.voiceTargetId === 'anyvia' ? '仅查询已授权信息' : '项目 · 新会话')).fontSize(this.fs(13)).fontColor(this.meta()).width('100%')
        if (this.voiceStatus.length > 0) {
          Text(this.voiceStatus).fontSize(this.fs(13)).fontColor(this.voicePhase === 'failed' ? '#E6A45A' : this.meta()).width('100%').id('voice-status')
        }
        if (this.voiceLines.length === 0 && this.voiceQueue.length === 0) {
          Text(this.voiceCatalogNote.length > 0 ? this.voiceCatalogNote : '按住下方按钮说话，识别后核对文字与接收方，再明确发送。').fontSize(this.fs(14)).fontColor(this.meta()).width('100%')
        }
        if (this.voicePendingLabel.length > 0) {
          Text(`待核对原提交：${this.voicePendingLabel}`).fontSize(this.fs(13)).fontColor(this.meta()).width('100%')
          Button('重试原提交（复用原请求与原接收方）').onClick((): void => { this.retryVoicePending(); }).enabled(this.voicePhase !== 'sending' && this.state.connected)
        }
        ForEach(this.voiceLines, (line: VoiceLine) => {
          Column({ space: 4 }) {
            if (line.role === 'user' && line.source === 'voice') { Text('语音').fontSize(this.fs(11)).fontColor(this.meta()).width('100%') }
            Text(line.text).fontSize(this.fs(15)).fontColor(this.ink()).width('100%')
            if (line.state.length > 0) { Text(line.state).fontSize(this.fs(11)).fontColor(this.meta()).width('100%') }
          }
            .padding(12).width('100%')
            .backgroundColor(line.role === 'user' ? this.buttonFill() : this.card())
            .borderRadius(this.radius()).alignItems(HorizontalAlign.Start)
        }, (line: VoiceLine): string => line.id)
        ForEach(this.voiceQueue, (message: QueueMessage) => {
          Column({ space: 6 }) {
            Text(message.text).fontSize(this.fs(15)).fontColor(this.ink()).width('100%')
            Text(this.queueStateLabel(message.state, message.reason)).fontSize(this.fs(12)).fontColor(this.meta()).width('100%')
            if (message.result.length > 0) { Text(message.result).fontSize(this.fs(13)).fontColor(this.secondary()).width('100%') }
            if (message.state === 'queued') {
              Row({ space: 8 }) {
                Button('优先').backgroundColor(this.buttonFill()).fontColor(this.buttonText()).fontSize(this.fs(13)).backgroundColor(this.buttonFill()).fontColor(this.buttonText())
                  .onClick((): void => { this.queueAction(message, 'promote'); })
                Button('撤回').backgroundColor(this.buttonFill()).fontColor(this.buttonText()).fontSize(this.fs(13)).backgroundColor(this.card()).fontColor(this.secondary())
                  .onClick((): void => { this.queueAction(message, 'cancel'); })
                if (this.voiceSteer && this.voiceQueue.some((m: QueueMessage): boolean => m.state === 'delivered')) {
                  Button('补充当前轮').backgroundColor(this.buttonFill()).fontColor(this.buttonText()).fontSize(this.fs(13)).backgroundColor(this.card()).fontColor(this.secondary())
                    .onClick((): void => {
                      const delivered = this.voiceQueue.filter((m: QueueMessage): boolean => m.state === 'delivered');
                      const expected = delivered.length > 0 ? delivered[delivered.length - 1].native_turn : '';
                      if (expected.length > 0) this.queueAction(message, 'steer', expected);
                    })
                }
              }
            }
          }.padding(14).width('100%').backgroundColor(this.card()).borderRadius(this.radius()).alignItems(HorizontalAlign.Start)
        }, (message: QueueMessage): string => message.id)
        if (this.voiceConfirmId.length > 0) {
          Column({ space: 8 }) {
            Text(this.voiceConfirmPrompt).fontSize(this.fs(14)).fontColor(this.ink()).width('100%')
            Row({ space: 8 }) {
              Button('确认').backgroundColor(this.buttonFill()).fontColor(this.buttonText()).onClick((): void => { this.voiceConfirm('confirm'); }).id('voice-confirm')
              Button('取消').backgroundColor(this.buttonFill()).fontColor(this.buttonText()).backgroundColor(this.card()).fontColor(this.secondary()).onClick((): void => { this.voiceConfirm('cancel'); })
            }
          }.padding(14).width('100%').backgroundColor(this.card()).borderRadius(this.radius()).alignItems(HorizontalAlign.Start)
        }
      }.padding(24).width('100%').alignItems(HorizontalAlign.Start)
    }.align(Alignment.TopStart).layoutWeight(1).width('100%')
      .onDidScroll((): void => { this.updateScrollCollapse(PAGE_VOICE, this.voiceScroller); })
    if (this.voicePhase === 'recording' || this.voicePhase === 'recognizing') {
      Row({ space: 10 }) {
        Circle({ width: 10, height: 10 }).fill(this.voicePhase === 'recording' ? '#D0533C' : this.accent())
        Text(this.voicePhase === 'recording' ? `${Math.floor(this.voiceElapsed / 1000)}.${Math.floor((this.voiceElapsed % 1000) / 100)} / ${this.voiceCapture.maxMs / 1000} 秒` : '正在识别').fontSize(this.fs(14)).fontColor(this.ink())
        Row({ space: 3 }) {
          ForEach([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], (index: number) => {
            Column().width(3).height(this.voicePhase === 'recording' ? 4 + Math.round(24 * (this.voiceLevel / 100) * (0.4 + 0.6 * Math.abs(Math.sin(index * 43)))) : 4).backgroundColor(this.accent()).borderRadius(2)
          }, (index: number): string => `${index}`)
        }.layoutWeight(1).height(28)
        Button(this.voiceCancelHint ? '松开取消' : '取消').backgroundColor(this.buttonFill()).fontColor(this.buttonText()).fontSize(this.fs(13)).backgroundColor(this.card()).fontColor(this.secondary())
          .enabled(this.voicePhase === 'recording').onClick((): void => { this.voiceCancel(); })
      }.width('100%').padding({ left: 16, right: 16, top: 8, bottom: 4 })
      Text(this.voiceCancelHint ? '松开手指即取消本轮' : '松开发送 · 上滑取消').fontSize(this.fs(12)).fontColor(this.voiceCancelHint ? '#D0533C' : this.meta()).width('100%').padding({ left: 16, bottom: 8 })
    } else {
      Row({ space: 10 }) {
        TextInput({ text: this.voiceText, placeholder: '输入问题' })
          .fontSize(this.fs(15)).fontColor(this.ink()).placeholderColor(this.meta())
          .layoutWeight(1).enabled(this.voicePhase !== 'sending' && this.voiceConfirmId.length === 0)
          .onChange((value: string): void => { this.voiceText = value; }).id('voice-input')
        if (this.voiceText.trim().length > 0) {
          Button(this.voiceSession.length > 0 || this.voiceTargetId !== 'anyvia' ? '发送' : '发送').backgroundColor(this.buttonFill()).fontColor(this.buttonText())
            .backgroundColor(this.buttonFill()).fontColor(this.buttonText()).enabled(this.voicePhase !== 'sending')
            .onClick((): void => { this.voiceSend(); this.touch(); }).id('voice-send')
        } else {
          Button(this.voicePrimaryLabel()).backgroundColor(this.buttonFill()).fontColor(this.buttonText())
            .backgroundColor(this.voicePhase === 'sending' ? this.card() : this.buttonFill())
            .fontColor(this.voicePhase === 'sending' ? this.meta() : this.accent())
            .onTouch((event: TouchEvent): void => {
              if (event.type === TouchType.Down) this.voiceDown(event.touches[0].y);
              else if (event.type === TouchType.Move) this.voiceMove(event.touches[0].y);
              else if (event.type === TouchType.Up) this.voiceUp();
              else if (event.type === TouchType.Cancel) this.voiceCancel();
            }).id('voice-mic')
        }
      }.width('100%').padding({ left: 16, right: 16, top: 8, bottom: 4 })
      Text('按住说话 · 松开发送 · 上滑取消 · 也可输入文字').fontSize(this.fs(12)).fontColor(this.meta()).width('100%').padding({ left: 16, bottom: 12 })
    }
  }

  @Builder
  ConsumptionPage() {
    Scroll(this.consumptionScroller) {
      Column({ space: 16 }) {
        Text('消耗').fontSize(this.fs(28)).fontWeight(FontWeight.Medium).fontColor(this.ink()).width('100%')
        Row({ space: 8 }) {
          ForEach([7, 30, 90], (days: number) => {
            Button(`${days} 日`).backgroundColor(this.buttonFill()).fontColor(this.buttonText()).backgroundColor(this.consumptionDays === days ? this.buttonFill() : this.card()).fontColor(this.accent()).onClick(() => { this.consumptionDays = days; this.client?.refreshConsumption(days); }).id(`consumption-${days}`)
          })
        }.width('100%')
        if (this.state.consumption.length === 0) { this.StateCard(this.state.consumptionStatus.includes('读取') ? '正在读取消耗' : (this.state.consumptionStatus.includes('不可用') ? '暂时无法读取消耗' : '还没有消耗记录'), this.state.consumptionStatus, this.state.consumptionStatus.includes('读取')) }
        else { Text(this.state.consumptionStatus).fontSize(this.fs(13)).fontColor(this.meta()).width('100%') }
        ForEach(this.state.consumption, (fact: ConsumptionFact) => {
          Column({ space: 12 }) {
            Text(fact.tool === 'codex' ? 'Codex' : 'Claude Code').fontSize(this.fs(22)).fontColor(this.ink()).width('100%')
            Text(`${fact.from} 至 ${fact.to}（结束日不含） · ${fact.time_zone}`).fontSize(this.fs(12)).fontColor(this.meta()).width('100%')
            Text(`已观测 token  ${consumptionTokens(fact.summary.total_tokens)}`).fontSize(this.fs(22)).fontColor(this.ink()).width('100%')
            Text(`输入（含缓存） ${consumptionTokens(fact.summary.input_tokens)}   输出 ${consumptionTokens(fact.summary.output_tokens)}`).fontSize(this.fs(14)).fontColor(this.secondary()).width('100%')
            Text(`USD 参考小计  ${consumptionMoney(fact.summary.reference_cost_microusd)}`).fontSize(this.fs(22)).fontColor(this.ink()).width('100%')
            if (fact.stale) { Text('采样已过期，请勿作为当前消耗').fontColor(this.accent()).width('100%') }
            if (fact.failure !== null) { Text('来源读取失败，保留上次数据').fontColor(this.accent()).width('100%') }
            Text('本机原生日志；历史完整性未知').fontSize(this.fs(12)).fontColor(this.meta()).width('100%')
            Text(fact.requested_range_coverage.cost === 'complete' ? '所选日期计价覆盖完整' : '所选日期计价覆盖未完整确认').fontSize(this.fs(12)).fontColor(this.meta()).width('100%')
            if (fact.source_coverage.cost === 'partial') { Text('来源中存在未计价或估算记录').fontSize(this.fs(12)).fontColor(this.meta()).width('100%') }
            Text(`来源采样：${fact.observed_at === null ? '未知' : new Date(fact.observed_at).toLocaleString()}\n最近成功读取：${fact.last_success_at === null ? '未知' : new Date(fact.last_success_at).toLocaleString()}`).fontSize(this.fs(12)).fontColor(this.meta()).width('100%')
            Text('仅汇总已观测与已计价记录；缺失日不代表零，金额不代表实际账单。').fontSize(this.fs(12)).fontColor(this.meta()).width('100%')
            Button(this.consumptionExpanded === fact.key ? '收起日记录' : '按日记录').backgroundColor(this.buttonFill()).fontColor(this.buttonText()).onClick(() => { this.consumptionExpanded = this.consumptionExpanded === fact.key ? '' : fact.key; })
            if (this.consumptionExpanded === fact.key) {
              ForEach(fact.days, (day: ConsumptionDay) => { Text(`${day.day}   ${consumptionTokens(day.total_tokens)} token   ${consumptionMoney(day.reference_cost_microusd)}`).fontSize(this.fs(13)).fontColor(this.secondary()).width('100%') })
            }
          }.padding(20).width('100%').backgroundColor(this.card()).borderRadius(this.radius()).alignItems(HorizontalAlign.Start)
        }, (fact: ConsumptionFact): string => fact.key)
        Button('刷新消耗').backgroundColor(this.buttonFill()).fontColor(this.buttonText()).onClick(() => { this.client?.refreshConsumption(this.consumptionDays); })
      }.padding(24).width('100%').alignItems(HorizontalAlign.Start)
    }.width('100%').height('100%').id('consumption-page')
      .onDidScroll((): void => { this.updateScrollCollapse(PAGE_CONSUMPTION, this.consumptionScroller); })
  }

  build() {
    Stack() {
      if (this.page === PAGE_LOCK && !this.lockMinimal && !this.ambientEdit) {
        if (this.photographic()) {
          Image(this.cover).objectFit(ImageFit.Cover).width('100%').height('100%')
          Column().width('100%').height('100%').linearGradient({
            angle: 180,
            colors: [[this.coverVeilTop(), 0.0], [this.coverVeilMid(), 0.45], [this.coverVeilBottom(), 1.0]]
          })
        } else {
          Column().width('100%').height('100%').backgroundColor(AnyviaUiColors.darkCanvas)
        }
      }
      this.Chrome()
    }.width('100%').height('100%').expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.TOP, SafeAreaEdge.BOTTOM, SafeAreaEdge.START, SafeAreaEdge.END])
  }
}
