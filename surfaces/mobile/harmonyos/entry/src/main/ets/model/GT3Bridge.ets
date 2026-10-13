import { wearEngine } from '@kit.WearEngine';
import { common } from '@kit.AbilityKit';
import { util } from '@kit.ArkTS';
import { BusinessError } from '@kit.BasicServicesKit';
import { notificationManager } from '@kit.NotificationKit';
import { SurfaceClient, SurfaceState } from './SurfaceClient';
import { GT3Protocol, GT3Request } from './GT3Protocol';
export class GT3Bridge {
  private client: SurfaceClient;
  private protocol: GT3Protocol = new GT3Protocol();
  private engine: wearEngine.P2pClient | null = null;
  private peer: string = '';
  private app: wearEngine.P2pAppParam | null = null;
  private epoch: number = 0;
  private lastWear: string = '';
  private changed: (status: string) => void;
  private receiver: (message: wearEngine.P2pMessage) => void = (message: wearEngine.P2pMessage): void => { this.receive(message); };
  constructor(changed: (status: string) => void) {
    this.changed = changed;
    this.client = new SurfaceClient((state: SurfaceState): void => {
      this.protocol.update(state);
      this.changed(state.pairingCode.length > 0 ? `GT3 独立配对码 ${state.pairingCode}` : state.status);
    }, false, true);
  }
  pair(endpoint: string): void { this.client.connect(endpoint); }
  restore(): void { this.client.restore(); }
  currentNotice(): [string, string] { return this.protocol.notice(); }
  async discover(context: common.UIAbilityContext): Promise<wearEngine.Device[]> {
    try {
      await wearEngine.getAuthClient(context).requestAuthorization({ permissions: [wearEngine.Permission.USER_STATUS] });
      const devices = await wearEngine.getDeviceClient(context).getConnectedDevices();
      const watches = devices.filter((device: wearEngine.Device): boolean => device.category === wearEngine.DeviceCategory.WATCH || device.category === wearEngine.DeviceCategory.BAND);
      if (watches.length === 1) this.peer = watches[0].randomId;
      this.lastWear = watches.length === 0 ? 'Wear Engine 已连通，但没有已连接手表' : watches.map((device: wearEngine.Device): string => `${device.name ?? '手表'} · ${device.model ?? '型号未知'}`).join('；');
      this.changed(this.lastWear);
      return watches;
    } catch (error) {
      this.lastWear = this.describe(error);
      this.changed(this.lastWear);
      return [];
    }
  }
  async pushDisplay(context: common.UIAbilityContext): Promise<void> {
    const notice = this.protocol.notice();
    const now = new Date();
    const stamp = `${now.getHours().toString().padStart(2, '0')}:${now.getMinutes().toString().padStart(2, '0')}`;
    const text = `${notice[1]} · ${stamp}`;
    let local = '本机通知未发送';
    try {
      await notificationManager.requestEnableNotification(context);
      if (await notificationManager.isNotificationEnabled()) {
        await notificationManager.publish({
          id: Date.now() % 2147483647,
          content: {
            notificationContentType: notificationManager.ContentType.NOTIFICATION_CONTENT_BASIC_TEXT,
            normal: { title: notice[0], text: text }
          }
        });
        local = '本机通知已发出，运动健康若开启消息同步才会镜像到表';
      } else {
        local = '系统通知权限未允许';
      }
    } catch (_) { local = '本机通知失败'; }
    try {
      const watches = await this.discover(context);
      if (watches.length === 0) {
        this.changed(`${local}；${this.lastWear}`);
        return;
      }
      const randomId = this.peer.length > 0 ? this.peer : watches[0].randomId;
      await wearEngine.getNotifyClient(context).notify(randomId, {
        notification: {
          type: wearEngine.NotificationType.NOTIFICATION_WITHOUT_BUTTONS,
          bundleName: context.abilityInfo.bundleName,
          title: notice[0],
          text: text
        },
        onAction: (_: wearEngine.NotificationFeedback): void => {}
      });
      this.changed(`${local}；Wear Engine 模板通知已交给 ${watches[0].name ?? '手表'}`);
    } catch (error) {
      this.changed(`${local}；${this.describe(error)}`);
    }
  }
  private describe(error: Object): string {
    const code = (error as BusinessError).code;
    if (code === 1008500004) return 'AGC 尚未给此包名开通 Wear Engine，官方通道不能用';
    if (code === 1008500006) return '运动健康隐私未同意';
    if (code === 1008500002) return 'Wear Engine 认为没有已绑定手表';
    if (code === 1008500003) return '手表已断开';
    if (code === 1008500007) return '此设备不支持该 Wear Engine 能力';
    if (code === 1008500008) return '平板未登录华为账号';
    if (code === 1008509999) return 'Wear Engine 内部错误：需在开发者联盟给此包开通服务，并写入 AGC client_id';
    return `Wear Engine 失败 ${String(code)}`;
  }
  async start(context: common.Context, randomId: string, bundleName: string, fingerprint: string): Promise<void> {
    await this.stopTransport();
    if (randomId.length === 0 || bundleName.length === 0 || !/^[a-fA-F0-9]{64}$/.test(fingerprint)) throw new Error('Peer identity and signing fingerprint required');
    const g = this.epoch;
    const devices = await wearEngine.getDeviceClient(context).getConnectedDevices();
    if (g !== this.epoch) return;
    if (!devices.some((device: wearEngine.Device): boolean => device.randomId === randomId)) throw new Error('Selected Wear Engine device is not connected');
    this.engine = wearEngine.getP2pClient(context); this.peer = randomId; this.app = { remoteApp: { bundleName: bundleName, fingerprint: fingerprint } };
    await this.engine.registerMessageReceiver(this.peer, this.app, this.receiver);
    if (g !== this.epoch) { await this.stopTransport(); return; }
    this.changed('Wear Engine 已注册 · 等待手表请求，尚无收包证明');
  }
  private async receive(message: wearEngine.P2pMessage): Promise<void> {
    const g = this.epoch;
    try {
      if (message.content.length > 2048 || this.engine === null || this.app === null) return;
      const request = JSON.parse(new util.TextDecoder('utf-8').decodeToString(message.content)) as GT3Request;
      const response = this.protocol.respond(request);
      if (response === null) { this.changed('手表应用已收包 · 不代表已读'); return; }
      const content = new util.TextEncoder().encodeInto(JSON.stringify(response));
      if (content.length > 2048) throw new Error('Restricted page exceeds envelope limit');
      if (g !== this.epoch) return;
      await this.engine.sendMessage(this.peer, this.app, { content: content });
    } catch (_) { if (g === this.epoch) this.changed('手表请求未完成，请刷新第一页；未执行任何业务写入'); }
  }
  private async stopTransport(): Promise<void> {
    this.epoch++;
    const engine = this.engine; const app = this.app; const peer = this.peer;
    this.engine = null; this.app = null; this.peer = '';
    if (engine !== null && app !== null) await engine.unregisterMessageReceiver(peer, app, this.receiver).catch(() => {});
  }
  async stop(): Promise<void> { this.client.stop(); await this.stopTransport(); }
  async clear(): Promise<void> { this.client.disconnect(); await this.stopTransport(); }
}
