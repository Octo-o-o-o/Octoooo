import { ConsumptionFact, ConsumptionResponse } from './Consumption';
import { DEBUG } from 'BuildProfile';
import { webSocket, http } from '@kit.NetworkKit';
import { util, url } from '@kit.ArkTS';
import { BusinessError } from '@kit.BasicServicesKit';
import { SyncCache, SyncItem, SnapshotPage, DeltaPage } from './SyncCache';
import { CredentialVault, DeviceCredentials } from './CredentialVault';
export class SurfaceState {
  linkPhase: string = 'unpaired';
  consumption: ConsumptionFact[] = [];
  consumptionStatus: string = '连接后可查看 AI 消耗';
  items: SyncItem[] = [];
  status: string = '尚未配对';
  pairingCode: string = '';
  scopes: string[] = [];
  connected: boolean = false;
  mock: boolean = true;
  lastSync: string = '';
  error: string = '';
  pushStatus: string = '后台提醒未启用';
}
interface PresentationJob { id: string; }
interface PresentationJobs { jobs: PresentationJob[]; }
interface PresentationGeneration { generation: number; }
interface PushStatus { configured: string[]; }
interface PushRegistration { provider: string; token: string; }
interface DeviceInfo { scopes: string[]; }
export interface SpeechSocketOrigin { turn?: string; result_kind?: string; }
export interface SpeechSocketMessage { type: string; turn_id?: string; intent?: string; job_id?: string; origin?: SpeechSocketOrigin; client_generation?: number; generation?: number; }
interface SocketMessage extends SpeechSocketMessage { capabilities?: string[]; code?: string; token?: string; device_id?: string; device?: DeviceInfo; client_generation?: number; generation?: number; audio_id?: string; status?: string; text?: string; error?: SocketError; }
interface SocketError { code?: string; message?: string; }
export interface AudioResult { status: string; text: string; code: string; message: string; }
export interface ProjectTarget { id: string; name: string; provider: string; workspace_revision: string; }
export interface SessionTarget { id: string; title: string; }
export interface AgentCatalog { projects: ProjectTarget[]; sessions: SessionTarget[]; }
export interface QueueMessage { id: string; text: string; state: string; reason: string; result: string; revision: number; native_turn: string; }
export interface QueueView { messages: QueueMessage[]; steer: boolean; }
export interface SubmitResult { session_id: string; }
export interface AssistantReplyMsg { status: string; text: string; speech: string; confirmation?: ReplyConfirmation; error?: SocketError; }
export interface ReplyConfirmation { id: string; prompt: string; }
interface VoiceRound { audioId: string; resolve: (message: SocketMessage) => void; reject: (error: Error) => void; }
interface AudioBeginFrame { type: string; audio_id: string; codec: string; sample_rate: number; channels: number; duration_ms: number; conversation_id: string; turn_id: string; }
interface AudioChunkFrame { type: string; audio_id: string; seq: number; data: string; }
interface AudioEndFrame { type: string; audio_id: string; }
interface CancelFrame { type: string; conversation_id: string; turn_id: string; }
interface TurnBody { conversation_id: string; turn_id: string; text: string; channel: string; }
interface ConfirmBody { conversation_id: string; turn_id: string; confirmation_id: string; option: string; channel: string; }
interface DeviceProfile { form_factor: string; occasion: string; mobility: string; presentation_cap: string; auth_class: string; }
interface PairRequest { type: string; device_id: string; label: string; protocol_version: string; capabilities: string[]; profile: DeviceProfile; }
interface AuthRequest { type: string; device_id: string; token: string; protocol_version: string; capabilities: string[]; }
class HttpFailure extends Error { status: number; constructor(status: number) { super('Device request failed'); this.status = status; } }
export class SurfaceClient {
  private state: SurfaceState = new SurfaceState();
  private cache: SyncCache = new SyncCache();
  private vault: CredentialVault = new CredentialVault();
  private socket: webSocket.WebSocket | null = null;
  private requests: http.HttpRequest[] = [];
  private credentials: DeviceCredentials | null = null;
  private endpoint: string = '';
  private pendingId: string = '';
  private consumptionSerial: number = 0;
  private consumptionSupported: boolean = false;
  private helloReceived: boolean = false;
  private legacySocketEndpoints: string[] = [];
  private negotiatedCapabilities: string[] = [];
  clearConsumption(): void { this.consumptionSerial++; this.state.consumption = []; this.state.consumptionStatus = '连接后可查看 AI 消耗'; this.emit(); }
  async refreshConsumption(days: number): Promise<void> {
    this.clearConsumption();
    if (this.readOnly) { this.state.consumptionStatus = '请在受信任的手机或电脑查看 AI 消耗'; this.emit(); return; }
    if (!this.state.connected) return;
    if (this.state.mock) { this.state.consumptionStatus = '演示中没有消耗记录'; this.emit(); return; }
    if (!this.consumptionSupported) { this.state.consumptionStatus = '当前网关尚不支持 AI 消耗，请更新网关'; this.emit(); return; }
    if (!this.state.scopes.includes('consumption:view')) { this.state.consumptionStatus = '尚未授权消耗，请由主人配置工作场景权限与来源'; this.emit(); return; }
    const g = this.generation; const serial = this.consumptionSerial;
    this.state.consumptionStatus = '正在读取最近采样…'; this.emit();
    try {
      const value = JSON.parse(await this.request(`/v2/consumption?days=${[7, 30, 90].includes(days) ? days : 30}`)) as ConsumptionResponse;
      if (g !== this.generation || serial !== this.consumptionSerial || !this.state.connected || !this.state.scopes.includes('consumption:view')) return;
      if (!Array.isArray(value.facts)) throw new Error('Invalid consumption');
      this.state.consumption = value.facts;
      this.state.consumptionStatus = !value.configured ? '尚未连接消耗来源' : value.facts.length === 0 ? '尚未授权消耗来源' : '各来源分别展示；参考成本不是实际账单'; this.emit();
    } catch (_) {
      if (g === this.generation && serial === this.consumptionSerial && this.state.connected) { this.state.consumption = []; this.state.consumptionStatus = '消耗暂不可用，请检查连接与来源授权'; this.emit(); }
    }
  }
  private generation: number = 0;
  private speechReady: boolean = false;
  private speechPending: SpeechSocketMessage[] = [];
  private speechSeen: string[] = [];
  private timer: number = -1;
  private voiceRound: VoiceRound | null = null;
  private refreshing: boolean = false;
  private refreshDirty: boolean = false;
  private changed: (state: SurfaceState) => void;
  private pushToken: string = '';
  private pushEnabled: boolean = false;
  private pushTail: Promise<void> = Promise.resolve();
  private tablet: boolean;
  private readOnly: boolean;
  speechHandler: ((message: SpeechSocketMessage) => void) | null = null;
  constructor(changed: (state: SurfaceState) => void, tablet: boolean = false, readOnly: boolean = false) { this.changed = changed; this.tablet = tablet; this.readOnly = readOnly; if (readOnly) this.vault = new CredentialVault('octoooo-gt3-child-binding-v1'); this.mock(); }
  rememberedEndpoint(): string { try { return this.vault.load()?.endpoint ?? ''; } catch (_) { return ''; } }
  hasBinding(): boolean { try { return this.vault.load() !== null; } catch (_) { return false; } }
  agentBindingId(): string { return this.state.connected && !this.state.mock ? this.credentials?.bindingId ?? '' : ''; }
  private lanHost(host: string): boolean {
    if (host === 'localhost' || host === '127.0.0.1') return true;
    const parts = host.split('.');
    if (parts.length !== 4) return false;
    const oct = parts.map((part: string): number => Number.parseInt(part, 10));
    if (oct.some((value: number): boolean => !Number.isInteger(value) || value < 0 || value > 255)) return false;
    return oct[0] === 10 || oct[0] === 127 || (oct[0] === 172 && oct[1] >= 16 && oct[1] <= 31) ||
      (oct[0] === 192 && oct[1] === 168) || (oct[0] === 169 && oct[1] === 254);
  }
  private emit(): void { this.changed(JSON.parse(JSON.stringify(this.state)) as SurfaceState); }
  stop(): void {
    this.consumptionSerial++; this.consumptionSupported = false;
    this.generation++; this.state.consumption = []; this.consumptionSerial++; this.speechReady = false; this.speechPending = []; this.speechSeen = []; clearInterval(this.timer); this.timer = -1;
    if (this.voiceRound !== null) { const pending = this.voiceRound; this.voiceRound = null; pending.reject(new Error('连接已中断')); }
    if (this.socket !== null) { this.socket.off('message'); this.socket.off('open'); this.socket.off('close'); this.socket.off('error'); this.socket.close().catch(() => {}); this.socket = null; }
    this.requests.forEach((request: http.HttpRequest): void => request.destroy()); this.requests = [];
    this.cache.invalidate(); this.refreshing = false; this.refreshDirty = false; this.state = new SurfaceState(); this.state.mock = false; this.emit();
  }
  disconnect(): void { this.pushEnabled = false; this.pushToken = ''; this.stop(); this.credentials = null; try { this.vault.clear(); } catch (_) {} this.state.status = '已清除本机配对'; this.emit(); }
  restoreIfPaired(): void { try { if (this.vault.load() !== null) this.restore(); } catch (_) {} }
  restore(): void {
    try { const saved = this.vault.load(); if (saved !== null) this.connect(saved.endpoint, saved); else { this.state.status = '尚未配对'; this.emit(); } }
    catch (_) { this.state.status = '设备凭据不可用，请重新配对'; this.emit(); }
  }
  mock(scenario: string = 'calm'): void {
    this.stop(); this.state.mock = true; this.state.connected = true; this.state.linkPhase = 'ready'; this.state.status = '合成演示 · 未连接真实来源';
    this.state.scopes = this.readOnly ? ['activity:view', 'quota:view'] : ['activity:view', 'activity:read', 'quota:view', 'consumption:view'];
    const stamp = new Date(Date.now() - (scenario === 'stale' ? 600000 : 0)).toISOString();
    const usage: SyncItem = { kind: 'usage', id: 'fixture-usage', value: { provider: 'Codex', account: '演示账号', window: '5 小时', value: scenario === 'unknown' ? null : 42, observed_at: stamp, stale: scenario === 'stale' } };
    const weekly: SyncItem = { kind: 'usage', id: 'fixture-usage-7d', value: { provider: 'Codex', account: '演示账号', window: 'token:7d', window_minutes: 10080, value: scenario === 'unknown' ? null : 42, observed_at: stamp, stale: scenario === 'stale' } };
    this.state.items = [usage, weekly];
    if (scenario === 'running' || scenario === 'attention') this.state.items.push({ kind: 'source', id: 'fixture-source', value: { title: '合成任务', status: scenario === 'attention' ? 'needs_attention' : 'running' } });
    if (scenario === 'attention') this.state.items.push({ kind: 'activity', id: '00000000-0000-4000-8000-000000000001', value: { title: '设计方案等待查看', body: '合成来源已完成整理，查看后可显式标为已读。', read_at: null, status: 'unread' } });
    if (['unpaired', 'verifying', 'pairing', 'offline', 'revoked'].includes(scenario)) {
      this.state.items = []; this.state.scopes = []; this.state.connected = false;
      this.state.linkPhase = scenario === 'offline' ? 'reconnecting' : scenario;
      this.state.pairingCode = scenario === 'pairing' ? '482719' : '';
      this.state.status = scenario === 'verifying' ? '正在验证设备授权' : '演示连接状态';
    } else if (scenario === 'empty') this.state.items = [];
    else if (scenario === 'no-permission') { this.state.items = []; this.state.scopes = []; }
    else if (scenario === 'long-content') {
      for (let index = 0; index < 8; index++) this.state.items.push({ kind: 'activity', id: `visual-${index}`, value: { title: `跨设备界面适配与一段很长的项目任务标题，检查窄屏换行和状态完整展示 ${index + 1}`, body: '合成详情，用于检查阅读与操作布局。', read_at: null, status: 'unread' } });
    }
    this.state.lastSync = this.state.connected ? new Date().toISOString() : ''; this.emit();
  }
  connect(text: string, existing: DeviceCredentials | null = null): void {
    this.stop(); this.credentials = null;
    try {
      const endpoint = new url.URL(text);
      const fixture = DEBUG && endpoint.protocol === 'http:' && endpoint.hostname === '127.0.0.1' && endpoint.port === '19341';
      const lan = endpoint.protocol === 'http:' && this.lanHost(endpoint.hostname);
      if ((!fixture && !lan && endpoint.protocol !== 'https:') || endpoint.username.length > 0 || endpoint.password.length > 0 || endpoint.search.length > 0 || endpoint.hash.length > 0 || (endpoint.pathname !== '/' && endpoint.pathname !== '')) throw new Error('Invalid endpoint');
      this.endpoint = endpoint.origin;
    } catch (_) { this.state.status = '请输入局域网 HTTP 或 HTTPS 网关根地址'; this.emit(); return; }
    this.credentials = existing; this.pendingId = existing === null ? `harmony-${util.generateRandomUUID(true)}` : existing.deviceId;
    this.helloReceived = false;
    const g = this.generation; const socket = webSocket.createWebSocket(); this.socket = socket;
    this.state.linkPhase = 'verifying'; this.state.status = existing === null ? '等待主人批准配对' : '正在验证设备授权'; this.emit();
    socket.on('message', (_: BusinessError, data: string | ArrayBuffer): void => {
      if (g !== this.generation) return;
      try { const text = typeof data === 'string' ? data : new util.TextDecoder('utf-8').decodeToString(new Uint8Array(data)); this.handle(JSON.parse(text) as SocketMessage, g, socket); }
      catch (_) { this.cache.invalidate(); this.state.items = []; this.state.status = '消息无效 · 内容已清除'; this.emit(); }
    });
    socket.on('close', (): void => this.lost(g)); socket.on('error', (error: BusinessError): void => { console.warn(`AnyviaTransport websocket error ${error.code}`); this.lost(g); });
    socket.connect(this.endpoint.replace('https:', 'wss:').replace('http:', 'ws:') + (this.readOnly || this.legacySocketEndpoints.includes(this.endpoint) ? '/ws' : '/ws?consumption=1'), { header: { 'X-Anyvia-Harmony-Origin': this.endpoint } }).catch((error: BusinessError): void => { console.warn(`AnyviaTransport connect error ${error.code}`); this.lost(g); });
  }
  private lost(g: number): void { if (g !== this.generation) return;
    if (!this.helloReceived && !this.readOnly && !this.legacySocketEndpoints.includes(this.endpoint)) { this.legacySocketEndpoints.push(this.endpoint); this.connect(this.endpoint, this.credentials); return; } this.generation++; this.state.consumption = []; this.consumptionSerial++; this.speechReady = false; this.speechPending = []; this.speechSeen = []; clearInterval(this.timer); this.cache.invalidate(); this.state.items = []; this.state.scopes = []; this.state.connected = false; this.state.linkPhase = 'failed'; this.state.status = '连接中断 · 内容已清除'; this.emit(); }
  private auth(socket: webSocket.WebSocket, binding: DeviceCredentials): void {
    const request: AuthRequest = { type: 'auth', device_id: binding.deviceId, token: binding.token, protocol_version: '1.1.0', capabilities: this.negotiatedCapabilities };
    socket.send(JSON.stringify(request)).catch(() => {});
  }
  private handle(message: SocketMessage, g: number, socket: webSocket.WebSocket): void {
    switch (message.type) {
      case 'hello': {
        this.helloReceived = true;
        const advertised = message.capabilities ?? [];
        this.consumptionSupported = !this.readOnly && advertised.includes('consumption_v1');
        this.negotiatedCapabilities = ['device_profile', 'presentation_tiers'].filter((value: string): boolean => advertised.includes(value));
        if (this.consumptionSupported) this.negotiatedCapabilities.push('consumption_v1');
        if (this.credentials !== null) this.auth(socket, this.credentials);
        else {
          const request: PairRequest = { type: 'pair.request', device_id: this.pendingId, label: this.readOnly ? 'Octoooo GT3 child' : (this.tablet ? 'Anyvia MatePad' : 'Anyvia Harmony'), protocol_version: '1.1.0', capabilities: this.negotiatedCapabilities, profile: { form_factor: this.readOnly ? 'wearable' : (this.tablet ? 'tablet' : 'mobile'), occasion: 'mixed', mobility: 'mobile', presentation_cap: this.readOnly ? 'summary' : 'full', auth_class: 'weak' } };
          socket.send(JSON.stringify(request)).catch(() => this.lost(g));
        }
        break;
      }
      case 'pairing.required': this.state.linkPhase = 'pairing'; this.state.pairingCode = message.code ?? ''; this.emit(); break;
      case 'pairing.approved': {
        if (message.device_id !== this.pendingId || message.token === undefined) return;
        const binding: DeviceCredentials = { endpoint: this.endpoint, deviceId: this.pendingId, token: message.token, bindingId: util.generateRandomUUID(true) };
        try { this.vault.save(binding); } catch (_) { this.stop(); this.state.status = '无法安全保存设备凭据'; this.emit(); return; }
        this.credentials = binding; this.state.pairingCode = ''; this.auth(socket, binding); break;
      }
      case 'auth.ok':
        this.state.scopes = message.device?.scopes ?? []; this.state.connected = true; this.state.linkPhase = 'ready'; this.state.status = '已连接 · 设备授权范围'; this.emit();
        if (!this.readOnly && !this.pushEnabled) this.disablePush();
        else if (this.pushToken.length > 0) this.registerPush(this.pushToken);
        this.armSpeech(g); clearInterval(this.timer); this.refresh(); this.timer = setInterval(() => { if (g === this.generation) this.refresh(); }, 15000); break;
      case 'error':
        if (this.voiceRound !== null) { const pending = this.voiceRound; this.voiceRound = null; pending.reject(new Error(message.code ?? 'request_failed')); }
        if (message.code === 'authorization_changed') { const saved = this.credentials; this.stop(); if (saved !== null) this.connect(saved.endpoint, saved); }
        else if (message.code === 'auth_failed' || message.code === 'device_revoked') { this.disconnect(); this.state.linkPhase = 'revoked'; this.state.status = '授权失效，请重新配对'; this.emit(); }
        else { this.state.error = '请求未完成，请检查设备授权'; this.emit(); } break;
      case 'sync': case 'activity.created': case 'activity.updated': case 'quota.updated': this.refresh(); break;
      case 'presentation.speech':
        if (this.state.connected) this.offerSpeech(message, g);
        break;
      case 'audio.accepted': break;
      case 'audio.result': {
        const pending = this.voiceRound;
        if (pending !== null && message.audio_id === pending.audioId) { this.voiceRound = null; pending.resolve(message); }
        break;
      }
    }
  }
  private async armSpeech(g: number): Promise<void> {
    while (g === this.generation && this.state.connected) {
      try {
        const list = JSON.parse(await this.presentationText('/v2/presentation/speech-jobs')) as PresentationJobs;
        if (g !== this.generation) return;
        if (!Array.isArray(list.jobs)) throw new Error('Invalid baseline');
        this.speechSeen = list.jobs.map((job: PresentationJob): string => job.id).slice(-64);
        this.speechReady = true;
        const queued = this.speechPending; this.speechPending = [];
        for (const message of queued) await this.offerSpeech(message, g);
        return;
      } catch (_) { await new Promise<void>((resolve: () => void) => { setTimeout(resolve, 1000); }); }
    }
  }
  private async offerSpeech(message: SpeechSocketMessage, g: number): Promise<void> {
    if (g !== this.generation || !this.state.connected) return;
    if (!this.speechReady) {
      if (this.speechPending.length < 64) this.speechPending.push(message);
      return;
    }
    try {
      const boot = JSON.parse(await this.presentationText('/v2/presentation/bootstrap')) as PresentationGeneration;
      if (g !== this.generation || boot.generation !== message.generation) return;
      const key = message.job_id ?? `${message.origin?.turn ?? ''}:${message.origin?.result_kind ?? ''}`;
      if (this.speechSeen.includes(key)) return;
      this.speechSeen.push(key); if (this.speechSeen.length > 64) this.speechSeen.shift();
      if (this.speechHandler !== null) this.speechHandler(message);
    } catch (_) { /* A failed authorization check cannot start speech. */ }
  }
  private async request(path: string, post: boolean = false, data: string = '', remove: boolean = false, acceptAccepted: boolean = false): Promise<string> {
    if (this.state.mock) throw new Error('演示模式不连接真实服务');
    if (post && this.readOnly) throw new Error('Read-only surface');
    const binding = this.credentials; if (binding === null) throw new Error('No device binding');
    const generation = this.generation; const endpoint = this.endpoint;
    const request = http.createHttp(); this.requests.push(request);
    try {
      const options: http.HttpRequestOptions = { method: remove ? http.RequestMethod.DELETE : (post ? http.RequestMethod.POST : http.RequestMethod.GET), header: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${binding.token}`, 'x-octo-device-id': binding.deviceId, 'Octoooo-Protocol-Version': '1.1.0', 'Octoooo-Consumption-Version': '1' }, expectDataType: http.HttpDataType.STRING, usingCache: false, connectTimeout: 10000, readTimeout: 15000, maxRedirects: 0 };
      if (data.length > 0) options.extraData = data;
      const result = await request.request(endpoint + path, options);
      if (generation !== this.generation || this.credentials !== binding || this.endpoint !== endpoint) throw new Error('连接代次已变化');
      if ([401, 403, 404, 409].includes(result.responseCode)) throw new HttpFailure(result.responseCode);
      const accepted = result.responseCode === 200 || (acceptAccepted && result.responseCode === 202);
      if (!accepted || typeof result.result !== 'string') throw new Error('Invalid response'); return result.result;
    } finally { request.destroy(); this.requests = this.requests.filter((item: http.HttpRequest): boolean => item !== request); }
  }
  async presentationText(path: string, post: boolean = false, data: string = ''): Promise<string> {
    return this.request(path, post, data, false, true);
  }
  async presentationBytes(path: string): Promise<ArrayBuffer> {
    const binding = this.credentials;
    if (binding === null) throw new Error('No device binding');
    const request = http.createHttp();
    this.requests.push(request);
    try {
      const options: http.HttpRequestOptions = {
        method: http.RequestMethod.GET,
        header: { 'Authorization': `Bearer ${binding.token}`, 'x-octo-device-id': binding.deviceId, 'Octoooo-Protocol-Version': '1.1.0' },
        expectDataType: http.HttpDataType.ARRAY_BUFFER,
        usingCache: false,
        connectTimeout: 10000,
        readTimeout: 20000,
        maxRedirects: 0
      };
      const result = await request.request(this.endpoint + path, options);
      if (result.responseCode !== 200 || !(result.result instanceof ArrayBuffer)) throw new Error('Invalid audio');
      return result.result;
    } finally {
      request.destroy();
      this.requests = this.requests.filter((item: http.HttpRequest): boolean => item !== request);
    }
  }
  refresh(): void { this.refreshNow().catch(() => {}); }
  private async refreshNow(): Promise<void> {
    if (this.state.mock || !this.state.connected) return;
    if (this.refreshing) { this.refreshDirty = true; return; }
    this.refreshing = true; const g = this.generation; const epoch = this.cache.epoch;
    try {
      do {
      this.refreshDirty = false;
      if (this.cache.cursor === null) {
        let next: string | null = null;
        do {
          const path = next === null ? '/v2/sync/snapshot?limit=50' : `/v2/sync/snapshot?page=${encodeURIComponent(next)}&limit=50`;
          const page = JSON.parse(await this.request(path)) as SnapshotPage; if (g !== this.generation) return;
          if (!this.cache.snapshot(page, epoch)) throw new Error('Invalid snapshot'); next = page.next_page;
        } while (next !== null);
      } else {
        let more: boolean = false;
        do {
          const cursor = this.cache.cursor; if (cursor === null) break;
          const page = JSON.parse(await this.request(`/v2/sync/delta?cursor=${encodeURIComponent(cursor)}`)) as DeltaPage;
          if (g !== this.generation) return; if (!this.cache.delta(page, epoch, cursor)) throw new Error('Invalid delta'); more = page.has_more;
        } while (more);
      }
      if (g !== this.generation) return; this.state.items = this.cache.items(); this.state.lastSync = new Date().toISOString(); this.state.linkPhase = 'ready'; this.state.status = '已同步 · 设备授权范围'; this.emit();
      } while (this.refreshDirty && g === this.generation && this.state.connected);
    } catch (error) {
      if (g !== this.generation) return; this.cache.invalidate(); this.state.items = []; this.state.lastSync = ''; this.state.linkPhase = 'reconnecting'; this.state.status = '同步未完成 · 内容已清除';
      if (error instanceof HttpFailure && (error.status === 401 || error.status === 403)) { this.disconnect(); this.state.linkPhase = 'revoked'; this.state.status = '授权失效，请重新配对'; }
      this.emit();
    } finally { if (g === this.generation) this.refreshing = false; }
  }
  pushStatus(text: string): void { this.state.pushStatus = text; this.emit(); }
  async pushAvailable(): Promise<boolean> {
    if (this.readOnly || this.state.mock || !this.state.connected || !this.endpoint.startsWith('https:')) { this.pushStatus('请先连接已授权的 HTTPS 网关'); return false; }
    try { const status = JSON.parse(await this.request('/v2/device/push')) as PushStatus;
      if (status.configured.includes('harmony')) return true;
      this.pushStatus('Core 尚未配置 HarmonyOS 推送');
    } catch (_) { this.pushStatus('无法确认推送配置'); } return false;
  }
  private async pushRequest(binding: DeviceCredentials, remove: boolean, data: string = ''): Promise<void> {
    const remote = new url.URL(binding.endpoint);
    if (remote.protocol !== 'https:' || remote.username.length > 0 || remote.password.length > 0 || remote.search.length > 0 || remote.hash.length > 0 || (remote.pathname !== '/' && remote.pathname !== '')) throw new Error('HTTPS binding required');
    const request = http.createHttp();
    try {
      const options: http.HttpRequestOptions = { method: remove ? http.RequestMethod.DELETE : http.RequestMethod.POST, header: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${binding.token}`, 'x-octo-device-id': binding.deviceId }, usingCache: false, connectTimeout: 10000, readTimeout: 15000, maxRedirects: 0 };
      if (data.length > 0) options.extraData = data;
      const result = await request.request(remote.origin + '/v2/device/push', options);
      if (result.responseCode !== 200) throw new Error('Push registration unavailable');
    } finally { request.destroy(); }
  }
  enablePushIntent(): void { this.pushEnabled = true; }
  async registerPush(token: string): Promise<void> {
    if (!this.pushEnabled || this.readOnly || this.state.mock || !this.state.connected || !this.endpoint.startsWith('https:')) return;
    this.pushToken = token; const g = this.generation; const binding = this.credentials;
    const previous = this.pushTail;
    const operation = async (): Promise<void> => {
      await previous;
      if (!this.pushEnabled || g !== this.generation || binding === null) return;
      const registration: PushRegistration = { provider: 'harmony', token: token };
      try { await this.pushRequest(binding, false, JSON.stringify(registration)); if (g === this.generation && this.pushEnabled) this.pushStatus('已登记提醒 · 实际送达待验证'); }
      catch (_) { if (g === this.generation && this.pushEnabled) this.pushStatus('推送登记未完成'); }
    };
    this.pushTail = operation();
    await this.pushTail;
  }
  async disablePush(): Promise<void> {
    this.pushEnabled = false; this.pushToken = '';
    const g = this.generation; const previous = this.pushTail; const binding = this.credentials;
    const operation = async (): Promise<void> => {
      await previous;
      try { if (!this.readOnly && binding !== null) await this.pushRequest(binding, true); if (g === this.generation) this.pushStatus('已关闭后台提醒'); }
      catch (_) { if (g === this.generation) this.pushStatus('本机推送已停用 · Core 注销未确认'); }
    };
    this.pushTail = operation();
    await this.pushTail;
  }
  async agentCatalog(): Promise<AgentCatalog> {
    return JSON.parse(await this.request('/v2/agent-input/catalog')) as AgentCatalog;
  }
  async agentQueue(session: string): Promise<QueueView> {
    return JSON.parse(await this.request(`/v2/agent-input/queue?session_id=${encodeURIComponent(session)}`)) as QueueView;
  }
  async agentPost(path: string, data: string): Promise<string> {
    return this.request(`/v2/agent-input/${path}`, true, data, false, path === 'requests');
  }
  async agentOriginal(requestId: string): Promise<SubmitResult | null> {
    try { return JSON.parse(await this.request(`/v2/agent-input/request?request_id=${encodeURIComponent(requestId)}`)) as SubmitResult; }
    catch (error) { if (error instanceof HttpFailure && error.status === 404) return null; throw new Error(error instanceof Error ? error.message : '原提交核对暂不可用'); }
  }
  async assistantTurn(conversationId: string, turnId: string, text: string): Promise<AssistantReplyMsg> {
    const body: TurnBody = { conversation_id: conversationId, turn_id: turnId, text: text, channel: 'device' };
    return JSON.parse(await this.request('/v1/assistant/turns', true, JSON.stringify(body))) as AssistantReplyMsg;
  }
  async assistantConfirm(conversationId: string, turnId: string, confirmationId: string, option: string): Promise<AssistantReplyMsg> {
    const body: ConfirmBody = { conversation_id: conversationId, turn_id: turnId, confirmation_id: confirmationId, option: option, channel: 'device' };
    return JSON.parse(await this.request('/v1/assistant/confirmations', true, JSON.stringify(body))) as AssistantReplyMsg;
  }
  transcribeAudio(pcm: Uint8Array, conversationId: string, turnId: string): Promise<SocketMessage> {
    const socket = this.socket;
    if (socket === null || !this.state.connected) return Promise.reject(new Error('尚未连接'));
    if (pcm.length === 0 || pcm.length % 2 !== 0 || pcm.length > 5760000) return Promise.reject(new Error('录音格式或长度无效'));
    if (this.voiceRound !== null) return Promise.reject(new Error('请先结束上一轮提问'));
    const audioId = util.generateRandomUUID(true);
    return new Promise<SocketMessage>((resolve: (message: SocketMessage) => void, reject: (error: Error) => void): void => {
      const timer = setTimeout((): void => {
        if (this.voiceRound !== null && this.voiceRound.audioId === audioId) this.voiceRound = null;
        reject(new Error('识别超时'));
      }, 45000);
      this.voiceRound = { audioId: audioId, resolve: (message: SocketMessage): void => { clearTimeout(timer); resolve(message); },
        reject: (error: Error): void => { clearTimeout(timer); reject(error); } };
      const send = (value: AudioBeginFrame | AudioChunkFrame | AudioEndFrame): void => { socket.send(JSON.stringify(value)).catch((): void => {
        if (this.voiceRound !== null && this.voiceRound.audioId === audioId) { this.voiceRound = null; clearTimeout(timer); reject(new Error('发送失败')); }
      }); };
      const begin: AudioBeginFrame = { type: 'agent-input.audio.begin', audio_id: audioId, codec: 'pcm-s16le', sample_rate: 16000, channels: 1,
        duration_ms: Math.max(1, Math.floor(pcm.length * 1000 / 32000)), conversation_id: conversationId, turn_id: turnId };
      send(begin);
      const base64 = new util.Base64Helper();
      let offset = 0; let seq = 0;
      while (offset < pcm.length) {
        const end = Math.min(offset + 12000, pcm.length);
        const chunk: AudioChunkFrame = { type: 'audio.chunk', audio_id: audioId, seq: seq++, data: base64.encodeToStringSync(pcm.subarray(offset, end)) };
        send(chunk);
        offset = end;
      }
      const endFrame: AudioEndFrame = { type: 'audio.end', audio_id: audioId };
      send(endFrame);
    });
  }
  cancelVoice(conversationId: string, turnId: string): void {
    const pending = this.voiceRound; this.voiceRound = null;
    if (pending !== null) pending.reject(new Error('cancelled'));
    const frame: CancelFrame = { type: 'assistant.cancel', conversation_id: conversationId, turn_id: turnId };
    this.socket?.send(JSON.stringify(frame)).catch((): void => {});
  }
  markRead(id: string): void { this.updateReadState(id, false); }
  dismiss(id: string): void { this.updateReadState(id, true); }
  private updateReadState(id: string, dismiss: boolean): void {
    if (this.readOnly || !this.state.scopes.includes('activity:read')) return;
    const item = this.state.items.find((value: SyncItem): boolean => value.kind === 'activity' && value.id === id); if (item === undefined) return;
    if (this.state.mock) { if (!dismiss) item.value.read_at = new Date().toISOString(); item.value.status = dismiss ? 'dismissed' : 'read'; this.emit(); return; }
    if (!/^[0-9a-f-]{36}$/.test(id)) return;
    const g = this.generation;
    this.request(`/v1/activities/${id}/${dismiss ? 'dismiss' : 'read'}`, true).then(() => { if (g === this.generation) this.refresh(); }).catch(() => {
      if (g !== this.generation) return; this.cache.invalidate(); this.state.items = []; this.state.error = '未确认读态更新，请重新同步'; this.emit();
    });
  }
}
