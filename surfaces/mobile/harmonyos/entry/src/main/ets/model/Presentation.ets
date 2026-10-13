import { media } from '@kit.MediaKit';
import { fileIo, fileUri } from '@kit.CoreFileKit';
import { SurfaceClient } from './SurfaceClient';

/** 手机/平板原生播放。默认不自动开口。没有真机签名验证前不能当成已验收。 */
export class PresentationPlayback {
  private player: media.AVPlayer | null = null;
  private occupant: string = 'idle';
  private generation: number = 0;
  private completed: boolean = false;
  onClock: ((positionMs: number, playing: boolean) => void) | null = null;
  desiredSpeech: boolean = false;
  desiredAvatar: boolean = false;

  claim(next: string): boolean {
    if (next === 'recording') {
      this.stop();
      this.occupant = next;
      return true;
    }
    if (this.occupant === 'recording') return false;
    this.occupant = next;
    return true;
  }

  async playFd(fd: number, offset: number, length: number, permitted: () => boolean = (): boolean => true): Promise<string> {
    if (!this.desiredSpeech) return 'disabled';
    if (!permitted()) return 'cancelled';
    this.stop();
    this.completed = false;
    if (!this.claim('speech')) return 'busy';
    const generation = this.generation;
    const player = await media.createAVPlayer();
    if (generation !== this.generation || !permitted()) { player.release(); return 'cancelled'; }
    this.player = player;
    player.on('stateChange', (state: string) => {
      if (this.player !== player || generation !== this.generation) return;
      if (state === 'initialized') {
        player.prepare();
      }
      if (state === 'prepared') {
        if (!permitted()) { this.stop(); return; }
        player.play();
      }
      if (state === 'completed' || state === 'error' || state === 'released') {
        this.completed = state === 'completed';
        if (this.onClock !== null) this.onClock(0, false);
        this.stop();
      }
    });
    player.fdSrc = { fd, offset, length };
    return 'started';
  }

  stop(): void {
    this.generation++;
    const player = this.player;
    this.player = null;
    if (player !== null) {
      player.pause();
      player.release();
    }
    if (this.onClock !== null) this.onClock(0, false);
    if (this.occupant === 'speech') this.occupant = 'idle';
  }

  currentTimeMs(): number {
    return this.player === null ? 0 : this.player.currentTime;
  }

  finished(): boolean { return this.completed; }

  playing(): boolean {
    return this.player !== null;
  }
}

interface SpeechPreference { desired_enabled?: boolean; }
interface SpeechBootstrap { tts?: SpeechPreference; }
interface SpeechJob {
  id: string;
  intent: string;
  playback: string;
  client_generation: number;
  state: string;
}

interface SpeechJobList {
  jobs: SpeechJob[];
}

interface SpeechPermit {
  may_play: boolean;
  fence_id: string;
  expires_at: number;
}

function wait(ms: number): Promise<void> {
  return new Promise<void>((resolve: () => void) => { setTimeout(resolve, ms); });
}

interface SpeechOriginBody { kind?: string; turn?: string; result_kind?: string; }
interface SpeechReference { opaque_ref: string; origin?: SpeechOriginBody; }
interface SpeechReferenceList { references: SpeechReference[]; }

export async function consumeAssignedSpeech(client: SurfaceClient, player: PresentationPlayback, cacheDir: string, epoch: () => number, current: number, turn: string = '', resultKind: string = '', jobId: string = '', avatar: AvatarStage | null = null): Promise<string> {
  const status = await client.presentationText('/v2/presentation/bootstrap');
  const bootstrap = JSON.parse(status) as SpeechBootstrap;
  const enabled = bootstrap.tts?.desired_enabled === true;
  if (!enabled) return '朗读默认关闭';
  player.desiredSpeech = true;
  let job: SpeechJob | null = null;
  if (jobId !== '') {
    job = { id: jobId, intent: 'hitl', playback: 'not_started', client_generation: 0, state: 'queued' };
  } else if (turn !== '') {
    const listedRefs = JSON.parse(await client.presentationText('/v2/presentation/references')) as SpeechReferenceList;
    let ref = '';
    for (let index = 0; index < listedRefs.references.length; index++) {
      const origin = listedRefs.references[index].origin;
      if (origin !== undefined && origin.kind === 'assistant_reply' && origin.turn === turn && origin.result_kind === resultKind) {
        ref = listedRefs.references[index].opaque_ref;
        break;
      }
    }
    if (ref === '') return '没有这一轮可朗读的结果';
    if (epoch() !== current) return '已取消';
    const mark = resultKind === 'action_result' ? 'ax' : 'ar';
    const nonce = (mark + turn.split('-').join('')).substring(0, 80);
    const created = JSON.parse(await client.presentationText('/v2/presentation/speech-jobs', true, `{"opaque_ref":"${ref}","nonce":"${nonce}","client_generation":1,"intent":"auto"}`)) as SpeechJob;
    job = created;
  } else {
    return '等待本轮回复或新的处理提醒';
  }
  if (job === null || job.id === '') return '没有待播放的语音';
  const active = job;
  let opened = false;
  let completed = false;
  let closed = false;
  const settle = async (done: boolean): Promise<void> => {
    if (closed || active.id === '') return;
    closed = true;
    if (!opened) {
      await client.presentationText(`/v2/presentation/speech-jobs/${active.id}/cancel`, true, '{}');
      return;
    }
    await client.presentationText(`/v2/presentation/speech-jobs/${active.id}/playback`, true, `{"state":"${done ? 'done' : 'cancelled'}"}`);
  };
  try {
  if (epoch() !== current) return '已取消';
  let ready = false;
  for (let attempt = 0; attempt < 48; attempt++) {
    if (epoch() !== current) return '已取消';
    const body = JSON.parse(await client.presentationText(`/v2/presentation/speech-jobs/${active.id}`)) as SpeechJob;
    if (body.state === 'ready') { ready = true; break; }
    if (body.state === 'failed' || body.state === 'cancelled' || body.state === 'expired' || body.state === 'upstream_unknown') return '语音没有就绪';
    await wait(500);
  }
  if (!ready || epoch() !== current) return '已取消';
  const audio = await client.presentationBytes(`/v2/presentation/audio/${active.id}`);
  if (epoch() !== current) return '已取消';
  if (avatar !== null) avatar.loadEnvelope(client, active.id, (): boolean => epoch() === current).catch(() => {});
  if (epoch() !== current) return '已取消';
  const started = JSON.parse(await client.presentationText(`/v2/presentation/speech-jobs/${active.id}/start`, true, `{"client_generation":${active.client_generation}}`)) as SpeechPermit;
  if (!started.may_play || epoch() !== current || !Number.isFinite(started.expires_at) || started.expires_at <= Date.now()) return '播放许可无效';
  opened = true;
  const path = `${cacheDir}/speech-${active.id}.wav`;
  let file: fileIo.File | null = null;
  let expires = Math.min(started.expires_at, Date.now() + 5000);
  const watchdog = setInterval((): void => {
    if (epoch() !== current) return;
    if (Date.now() >= expires) player.stop();
    else if (player.onClock !== null) player.onClock(player.currentTimeMs(), player.playing());
  }, 100);
  try {
  file = fileIo.openSync(path, fileIo.OpenMode.READ_WRITE | fileIo.OpenMode.CREATE | fileIo.OpenMode.TRUNC);
  fileIo.writeSync(file.fd, audio);
  const size = fileIo.statSync(path).size;
  if (epoch() !== current) return '已取消';
  const played = await player.playFd(file.fd, 0, size, (): boolean => epoch() === current && Date.now() < expires);
  if (played !== 'started') return played === 'disabled' ? '朗读默认关闭' : '播放已取消';
  while (epoch() === current && player.playing()) {
    const now = Date.now();
    if (now >= expires) {
      player.stop();
      return '播放许可已到期';
    }
    if (player.onClock !== null) player.onClock(player.currentTimeMs(), player.playing());
    await wait(Math.min(1000, expires - now));
    if (epoch() !== current || !player.playing()) break;
    try {
      const renewed = JSON.parse(await client.presentationText(`/v2/presentation/speech-jobs/${active.id}/renew`, true, `{"fence_id":"${started.fence_id}"}`)) as SpeechPermit;
      if (epoch() !== current || !player.playing()) break;
      if (!Number.isFinite(renewed.expires_at) || renewed.expires_at <= Date.now()) {
        player.stop();
        return '播放许可已到期';
      }
      if (epoch() !== current || !player.playing()) break;
      expires = Math.min(renewed.expires_at, Date.now() + 5000);
    } catch (_error) {
      if (epoch() === current) player.stop();
      return '播放许可已到期';
    }
  }
  completed = epoch() === current && player.finished();
  return completed ? '已播放待处理语音' : '已取消';
  } finally {
    clearInterval(watchdog);
    if (epoch() === current) player.stop();
    if (file !== null) {
      fileIo.closeSync(file);
      file = null;
    }
    try { fileIo.unlinkSync(path); } catch (_unlink) { /* already gone */ }
  }
  } finally {
    await settle(completed);
  }
}

export function spritePose(positionMs: number, hopMs: number, energies: number[], mouth: boolean, playing: boolean): string {
  if (!mouth) return 'idle';
  if (!playing || hopMs <= 0 || energies.length === 0) return 'mouth_closed';
  let index = Math.floor(positionMs / hopMs);
  if (index < 0) index = 0;
  if (index >= energies.length) index = energies.length - 1;
  const energy = energies[index] ?? 0;
  if (energy > 0.18) return 'mouth_open';
  if (energy > 0.06) return 'mouth_half';
  return 'mouth_closed';
}

interface AvatarStatus { desired_enabled?: boolean; effective_enabled?: boolean; id?: string; version?: number; }
interface AvatarBoot { avatar?: AvatarStatus; preferences_writable?: boolean; }
interface AssetRow { path?: string; }
interface PoseRow { asset?: string; fallback?: string; }
interface AvatarStates { mouth_closed?: PoseRow; mouth_half?: PoseRow; mouth_open?: PoseRow; }
interface AvatarManifestBody { version?: number; poster?: string; assets?: AssetRow[]; states?: AvatarStates; }
interface PrefBody { revision?: number; avatar?: AvatarStatus; preferences_writable?: boolean; }
interface EnvelopeBody { values?: number[]; hop_ms?: number; }

export class AvatarStage {
  canConfigure: boolean = false;
  file: string = '';
  desired: boolean = false;
  note: string = '形象默认关闭';
  private poster: string = '';
  private mouthClosed: string = '';
  private mouthHalf: string = '';
  private mouthOpen: string = '';
  private energies: number[] = [];
  private hop: number = 20;
  private epoch: number = 0;

  clear(): void {
    this.epoch++;
    this.file = '';
    this.poster = '';
    this.mouthClosed = '';
    this.mouthHalf = '';
    this.mouthOpen = '';
    this.energies = [];
    this.desired = false;
    this.canConfigure = false;
    this.note = '形象默认关闭';
  }

  async refresh(client: SurfaceClient, cacheDir: string): Promise<void> {
    const epoch = ++this.epoch;
    try {
    const status = await client.presentationText('/v2/presentation/bootstrap');
    if (epoch !== this.epoch) return;
    const boot = JSON.parse(status) as AvatarBoot;
    const writable = boot.preferences_writable === true;
    this.canConfigure = writable;
    const avatar = boot.avatar;
    this.desired = avatar !== undefined && avatar.desired_enabled === true;
    if (avatar === undefined || avatar.effective_enabled !== true || avatar.id === undefined || avatar.id.length === 0) {
      const wanted = this.desired;
      this.clear();
      this.desired = wanted;
      this.canConfigure = writable;
      this.note = wanted ? '形象尚未授权' : '形象默认关闭';
      return;
    }
    const manifest = JSON.parse(await client.presentationText(`/v2/presentation/avatars/${avatar.id}/manifest`)) as AvatarManifestBody;
    if (epoch !== this.epoch) return;
    if (manifest.version !== avatar.version) { this.clear(); this.note = '形象加载失败'; return; }
    const assets: AssetRow[] = manifest.assets !== undefined ? manifest.assets : [];
    const saved = new Map<string, string>();
    for (let index = 0; index < assets.length; index++) {
      const path = assets[index].path;
      if (path === undefined || path.endsWith('.rgb565')) continue;
      const bytes = await client.presentationBytes(`/v2/presentation/avatars/${avatar.id}/assets/${path}`);
      if (epoch !== this.epoch) return;
      const target = `${cacheDir}/avatar-${avatar.id}-${path}`;
      const opened = fileIo.openSync(target, fileIo.OpenMode.READ_WRITE | fileIo.OpenMode.CREATE | fileIo.OpenMode.TRUNC);
      try { fileIo.writeSync(opened.fd, bytes); } finally { fileIo.closeSync(opened); }
      saved.set(path, fileUri.getUriFromPath(target));
    }
    if (epoch !== this.epoch) return;
    const poster = manifest.poster !== undefined ? saved.get(manifest.poster) : '';
    this.poster = poster !== undefined ? poster : '';
    const states = manifest.states;
    const closed = states !== undefined && states.mouth_closed !== undefined && states.mouth_closed.fallback !== 'static' ? states.mouth_closed.asset : undefined;
    const half = states !== undefined && states.mouth_half !== undefined && states.mouth_half.fallback !== 'static' ? states.mouth_half.asset : undefined;
    const open = states !== undefined && states.mouth_open !== undefined && states.mouth_open.fallback !== 'static' ? states.mouth_open.asset : undefined;
    this.mouthClosed = closed !== undefined ? (saved.get(closed) ?? '') : '';
    this.mouthHalf = half !== undefined ? (saved.get(half) ?? '') : '';
    this.mouthOpen = open !== undefined ? (saved.get(open) ?? '') : '';
    this.note = this.mouthOpen.length > 0 ? '形象跟播放时钟' : '静态形象';
    this.file = this.poster;
    } catch (_error) {
      if (epoch === this.epoch) { this.clear(); this.note = '形象加载失败'; }
    }
  }

  async toggle(client: SurfaceClient, cacheDir: string): Promise<void> {
    const prefs = JSON.parse(await client.presentationText('/v2/presentation/preferences')) as PrefBody;
    if (prefs.preferences_writable !== true) { this.canConfigure = false; this.note = '由主人端设置'; return; }
    const next = prefs.avatar === undefined || prefs.avatar.desired_enabled !== true;
    await client.presentationText('/v2/presentation/preferences', true, `{"expected_revision":${prefs.revision},"desired_avatar":${next}}`);
    await this.refresh(client, cacheDir);
  }

  async loadEnvelope(client: SurfaceClient, jobId: string, current: () => boolean): Promise<void> {
    const epoch = this.epoch;
    try {
      const envelope = JSON.parse(await client.presentationText(`/v2/presentation/envelopes/${jobId}`)) as EnvelopeBody;
      if (!current() || epoch !== this.epoch) return;
      this.energies = envelope.values !== undefined ? envelope.values : [];
      this.hop = envelope.hop_ms !== undefined && envelope.hop_ms > 0 ? envelope.hop_ms : 20;
    } catch (_error) {
      if (current() && epoch === this.epoch) this.energies = [];
    }
  }

  clock(positionMs: number, playing: boolean): string {
    const mouth = this.mouthOpen.length > 0 || this.mouthHalf.length > 0 || this.mouthClosed.length > 0;
    const pose = spritePose(positionMs, this.hop, this.energies, mouth, playing);
    const next = pose === 'mouth_open' ? this.mouthOpen : pose === 'mouth_half' ? this.mouthHalf : pose === 'mouth_closed' ? this.mouthClosed : this.poster;
    this.file = next.length > 0 ? next : this.poster;
    return this.file;
  }
}

class PresentationCapability {
  audio: string;
  avatar: string;
  constructor(audio: string, avatar: string) {
    this.audio = audio;
    this.avatar = avatar;
  }
}

export const GT3_PRESENTATION = new PresentationCapability('unsupported', 'static');
