import { SurfaceClient, SurfaceState } from '../model/SurfaceClient';
import { SyncItem, usageLabel, usageStale } from '../model/SyncCache';
import { GT3Bridge } from '../model/GT3Bridge';
import { common } from '@kit.AbilityKit';
import { pushService } from '@kit.PushKit';
import { notificationManager } from '@kit.NotificationKit';
import { SurfaceLifecycle } from '../model/SurfaceLifecycle';
import { deviceInfo } from '@kit.BasicServicesKit';
@Entry
@Component
struct Index {
  @State state: SurfaceState = new SurfaceState();
  @State tab: number = 0;
  @State selected: string = '';
  @State settings: boolean = false;
  @State address: string = '';
  @State viewportWidth: number = 400;
  private pushIntent: number = 0;
  private client: SurfaceClient | null = null;
  private gt3: GT3Bridge | null = null;
  @State gt3Status: string = '未启用 Wear Engine · 需官方 Lite SDK 与签名';
  @State gt3Peer: string = '';
  @State gt3Bundle: string = '';
  @State gt3Fingerprint: string = '';
  aboutToAppear(): void {
    if (AppStorage.get<boolean>('r6Fixture') === true) this.address = 'http://127.0.0.1:19341';
    this.client = new SurfaceClient((state: SurfaceState): void => { this.state = state; }, deviceInfo.deviceType === 'tablet');
    SurfaceLifecycle.foreground = (): void => { this.client?.restoreIfPaired(); };
    SurfaceLifecycle.background = (): void => { this.client?.stop(); this.gt3?.stop(); };
    SurfaceLifecycle.notice = (): void => { this.client?.refresh(); };
    if (AppStorage.get<boolean>('r6Fixture') !== true) this.client.restoreIfPaired();
  }
  aboutToDisappear(): void { this.client?.stop(); this.gt3?.stop(); SurfaceLifecycle.foreground = null; SurfaceLifecycle.background = null; SurfaceLifecycle.notice = null; }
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
  private scenario(name: string): void { this.client?.mock(name); this.settings = false; this.selected = ''; this.tab = 0; }
  @Builder Usage() {
    Scroll() {
      Column({ space: 24 }) {
        Text('此刻，留给自己').fontSize(30).fontWeight(FontWeight.Medium).fontColor('#ffffff').width('100%')
        TextClock().format('HH:mm').fontSize(60).fontColor('#ffffff').width('100%')
        Text(this.state.status).fontSize(13).fontColor('#9da9be').width('100%').id('connection-status')
        if (this.activities().some((item: SyncItem): boolean => item.value.read_at === null || item.value.read_at === undefined)) {
          Button('有事项待查看').width('100%').backgroundColor('#263958').fontColor('#a8c4ff').onClick(() => { this.tab = 1; }).id('attention-banner')
        }
        Text('订阅窗口').fontSize(22).fontColor('#ffffff').width('100%')
        if (this.usage().length === 0) { Text('暂无已授权用量').fontColor('#9da9be').width('100%').id('empty-usage') }
        ForEach(this.usage(), (item: SyncItem) => {
          Column({ space: 16 }) {
            Row() {
              Text(item.value.provider ?? '订阅').fontSize(18).fontColor('#ffffff')
              Blank()
              Text(item.value.window ?? '窗口未知').fontSize(14).fontColor('#9da9be')
            }.width('100%')
            Text(usageLabel(item)).fontSize(38).fontColor('#ffffff').width('100%').id('usage-value')
            if ((item.value.metric ?? 'used_percent') === 'used_percent' && item.value.value !== null && item.value.value !== undefined && Number.isFinite(item.value.value) && item.value.value >= 0) {
              Progress({ value: Math.min(100, item.value.value ?? 0), total: 100, type: ProgressType.Linear }).color('#779fff').backgroundColor('#344159').width('100%')
            }
            Text(usageStale(item) ? '旧采样 · 非实时' : '采样有效').fontSize(13).fontColor('#9da9be').width('100%')
            Text(item.value.account ?? '受限账号').fontSize(12).fontColor('#9da9be').width('100%')
          }.padding(22).width('100%').backgroundColor('#192231').borderRadius(18)
        }, (item: SyncItem): string => JSON.stringify(item))
        Text('账号与窗口分别显示。重置后等待新采样，不自动归零。').fontSize(13).fontColor('#9da9be').width('100%')
      }.padding(24).width('100%').constraintSize({ maxWidth: 900 }).alignItems(HorizontalAlign.Start)
    }.align(Alignment.TopStart).layoutWeight(1).width('100%')
  }
  @Builder ActivityList() {
    Scroll() {
      Column({ space: 14 }) {
        Text('事项').fontSize(28).fontColor('#ffffff').width('100%')
        Text(`${this.activities().length} 项授权事项`).fontSize(13).fontColor('#9da9be').width('100%')
        if (this.activities().length === 0) { Text('暂时没有待查看事项').fontColor('#9da9be') }
        ForEach(this.activities(), (item: SyncItem) => {
          Column({ space: 8 }) {
            Text(item.value.title ?? '有事项待查看').fontSize(18).fontColor('#ffffff').width('100%')
            Text(item.value.read_at === null || item.value.read_at === undefined ? '待查看' : '已读').fontSize(12).fontColor('#9da9be').width('100%')
          }.padding(20).width('100%').backgroundColor('#192231').borderRadius(16).onClick(() => { this.selected = item.id; }).id(`activity-${item.id}`)
        }, (item: SyncItem): string => JSON.stringify(item))
      }.padding(24).width('100%')
    }.align(Alignment.TopStart).width('100%').height('100%')
  }
  @Builder Detail() {
    Scroll() {
      Column({ space: 24 }) {
        if (this.selected === '') { Text('选择一个事项').fontSize(22).fontColor('#ffffff') }
        else if (this.detail() === undefined) { Text('内容已移除').fontSize(22).fontColor('#ffffff') }
        else {
          Text(this.detail()?.value.title ?? '有事项待查看').fontSize(28).fontColor('#ffffff').width('100%')
          Text(this.detail()?.value.body ?? '请在受信设备查看').fontSize(18).fontColor('#ffffff').width('100%')
          Text('打开页面不会自动已读，也不会执行来源任务。').fontSize(13).fontColor('#9da9be')
          if (this.state.scopes.includes('activity:read')) {
            Button(this.detail()?.value.read_at ? '已读' : '标为已读').enabled(!this.detail()?.value.read_at).onClick(() => { this.client?.markRead(this.selected); }).id('mark-read')
            Button(this.detail()?.value.status === 'dismissed' ? '已忽略' : '忽略此提醒').enabled(this.detail()?.value.status !== 'dismissed').onClick(() => { this.client?.dismiss(this.selected); }).id('dismiss')
          }
        }
      }.padding(24).width('100%').alignItems(HorizontalAlign.Start)
    }.align(Alignment.TopStart).height('100%').width('100%')
  }
  @Builder Sources() {
    Scroll() {
      Column({ space: 20 }) {
        Text('来源').fontSize(28).fontColor('#ffffff').width('100%')
        Text('来源拥有任务状态，读态不会改变源任务。').fontSize(13).fontColor('#9da9be').width('100%')
        if (this.sources().length === 0) { Text('暂无已授权来源').fontColor('#9da9be') }
        ForEach(this.sources(), (item: SyncItem) => {
          Column({ space: 10 }) {
            Text(item.value.title ?? '受限来源').fontSize(20).fontColor('#ffffff').width('100%')
            Text(item.value.status === 'running' ? '运行中' : item.value.status === 'needs_attention' ? '需要查看' : item.value.status ?? '未知').fontColor('#9da9be').width('100%')
            Text(item.value.availability ?? '合成观测').fontSize(12).fontColor('#9da9be').width('100%')
          }.width('100%').padding(20).backgroundColor('#192231').borderRadius(16)
        }, (item: SyncItem): string => JSON.stringify(item))
      }.padding(24).width('100%')
    }.align(Alignment.TopStart).layoutWeight(1).width('100%')
  }
  @Builder Settings() {
    Scroll() {
      Column({ space: 16 }) {
        Text('设备配对').fontSize(28).fontColor('#ffffff')
        Text('在主人端核对配对码并批准来源和用量范围。').fontSize(14).fontColor('#9da9be')
        TextInput({ placeholder: 'https://网关根地址', text: this.address }).fontColor('#FFFFFF').placeholderColor('#A8B1C0').backgroundColor('#171B24').onChange((value: string): void => { this.address = value; }).id('endpoint')
        Button('请求配对').onClick(() => { this.client?.connect(this.address); }).id('pair')
        if (this.state.pairingCode !== '') { Text(this.state.pairingCode).fontSize(36).fontColor('#ffffff').id('pairing-code') }
        Text(this.state.status).fontSize(14).fontColor('#9da9be')
        Button('恢复本机配对').onClick(() => { this.client?.restore(); })
        Button('清除本机配对').onClick(() => { this.disablePush(true); })
        Text(this.state.pushStatus).fontColor('#9da9be').fontSize(13)
        Button('启用后台提醒').onClick(() => { this.enablePush(); }).id('enable-push')
        Button('关闭后台提醒').onClick(() => { this.disablePush(); }).id('disable-push')
        Text('锁屏与手表镜像仅提示有更新；打开后验证授权，不自动标为已读。').fontColor('#9da9be').fontSize(12)
        Button('刷新并返回').onClick(() => { this.client?.refresh(); this.settings = false; })
        Text('GT3 只读桥接').fontSize(18).fontColor('#ffffff')
        Text('独立受限身份；主人端批准时须绑定本手机或平板。').fontSize(13).fontColor('#9da9be')
        Text(this.gt3Status).fontColor('#9da9be').fontSize(13)
        Button('发现已连接 GT3').onClick(() => {
          this.gt3Bridge().discover(this.getUIContext().getHostContext() as common.UIAbilityContext);
        }).id('gt3-discover')
        Button('推送当前页到 GT3').onClick(() => {
          this.gt3Bridge().pushDisplay(this.getUIContext().getHostContext() as common.UIAbilityContext);
        }).id('gt3-push')
        Button('请求 GT3 独立配对').onClick(() => { this.gt3Bridge().pair(this.address); })
        Button('恢复 GT3 配对').onClick(() => { this.gt3Bridge().restore(); })
        TextInput({ placeholder: '准确 Wear Engine randomId', text: this.gt3Peer }).fontColor('#FFFFFF').placeholderColor('#A8B1C0').backgroundColor('#171B24').onChange((value: string): void => { this.gt3Peer = value; })
        TextInput({ placeholder: 'GT3 应用包名', text: this.gt3Bundle }).fontColor('#FFFFFF').placeholderColor('#A8B1C0').backgroundColor('#171B24').onChange((value: string): void => { this.gt3Bundle = value; })
        TextInput({ placeholder: 'GT3 签名 SHA-256', text: this.gt3Fingerprint }).fontColor('#FFFFFF').placeholderColor('#A8B1C0').backgroundColor('#171B24').onChange((value: string): void => { this.gt3Fingerprint = value; })
        Button('启用已配置的 Wear Engine').onClick(() => {
          this.gt3Bridge().start(this.getUIContext().getHostContext() as common.UIAbilityContext, this.gt3Peer, this.gt3Bundle, this.gt3Fingerprint).catch(() => { this.gt3Status = 'Wear Engine 不可用；请检查设备、服务开通和签名，不代表 GT3 已连接'; });
        })
        Button('清除 GT3 配对与桥接').onClick(() => { this.gt3?.clear(); })
        Text('合成演示 · 无真实来源').fontSize(18).fontColor('#ffffff')
        Button('平静用量').onClick(() => this.scenario('calm')).id('mock-calm')
        Button('任务运行').onClick(() => this.scenario('running')).id('mock-running')
        Button('需要查看').onClick(() => this.scenario('attention')).id('mock-attention')
        Button('过期采样').onClick(() => this.scenario('stale')).id('mock-stale')
        Button('未知用量').onClick(() => this.scenario('unknown')).id('mock-unknown')
      }.width('100%').padding(24)
    }.align(Alignment.TopStart).layoutWeight(1).width('100%')
  }
  build() {
    Column() {
      Row() {
        Text('OCTOOOO').fontSize(14).fontColor('#779fff').letterSpacing(3)
        Blank()
        Button(this.settings ? '完成' : '连接设置').type(ButtonType.Normal).backgroundColor(Color.Transparent).fontColor('#9dbdff').onClick(() => { this.settings = !this.settings; }).id('settings')
      }.width('100%').padding({ left: 24, right: 12, top: 12, bottom: 8 })
      if (this.settings) { this.Settings() }
      else if (this.tab === 0) { this.Usage() }
      else if (this.tab === 1) {
        if (this.viewportWidth > 700) {
          Row() { Column() { this.ActivityList() }.width('40%'); Column() { this.Detail() }.width('60%') }.align(Alignment.TopStart).layoutWeight(1).width('100%')
        } else if (this.selected !== '') {
          Button('返回事项').onClick(() => { this.selected = ''; })
          Column() { this.Detail() }.layoutWeight(1).width('100%')
        } else { Column() { this.ActivityList() }.layoutWeight(1).width('100%') }
      } else { this.Sources() }
      if (this.state.error !== '') { Text(this.state.error).fontColor('#ffd08a').fontSize(13).padding(12) }
      Row() {
        Button('用量').width('33%').backgroundColor(this.tab === 0 ? '#263958' : '#141b28').onClick(() => { this.tab = 0; this.settings = false; }).id('tab-0')
        Button('事项').width('34%').backgroundColor(this.tab === 1 ? '#263958' : '#141b28').onClick(() => { this.tab = 1; this.settings = false; }).id('tab-1')
        Button('来源').width('33%').backgroundColor(this.tab === 2 ? '#263958' : '#141b28').onClick(() => { this.tab = 2; this.settings = false; }).id('tab-2')
      }.width('100%').padding({ top: 8, bottom: 16 }).backgroundColor('#141b28')
    }.align(Alignment.TopStart).width('100%').height('100%').backgroundColor('#0c111c').onAreaChange((_: Area, area: Area): void => { this.viewportWidth = Number(area.width); })
  }
}
