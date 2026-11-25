import { common } from '@kit.AbilityKit';
import { fileIo, fileUri } from '@kit.CoreFileKit';
import { image } from '@kit.ImageKit';
import { media } from '@kit.MediaKit';

const PHOTO_EXT: string[] = ['.jpg', '.jpeg', '.png', '.webp'];
const TRACK_EXT: string[] = ['.wav', '.mp3', '.m4a', '.aac', '.ogg', '.flac'];

function isPhoto(name: string): boolean {
  const lower = name.toLowerCase();
  if (name.length === 0 || name.startsWith('.') || name.indexOf('/') >= 0) return false;
  return PHOTO_EXT.some((ext: string): boolean => lower.endsWith(ext));
}

function isTrack(name: string): boolean {
  const lower = name.toLowerCase();
  if (name.length === 0 || name.startsWith('.') || name.indexOf('/') >= 0) return false;
  return TRACK_EXT.some((ext: string): boolean => lower.endsWith(ext));
}

function trackTitle(name: string): string {
  const cut = name.lastIndexOf('.');
  return cut > 0 ? name.substring(0, cut) : name;
}

function listDir(path: string): string[] {
  try {
    if (!fileIo.accessSync(path)) return [];
    return fileIo.listFileSync(path);
  } catch (_) {
    return [];
  }
}

function ensureDir(path: string): void {
  const parts = path.split('/').filter((part: string): boolean => part.length > 0);
  let current = path.startsWith('/') ? '' : '';
  for (let i = 0; i < parts.length; i++) {
    current = `${current}/${parts[i]}`;
    try {
      if (!fileIo.accessSync(current)) fileIo.mkdirSync(current);
    } catch (_) {}
  }
}

class LibraryRoots {
  photos: string[] = [];
  music: string[] = [];
}

export class DisplayLibrary {
  photos: string[] = [];
  cover: string = '';
  coverLuma: number = 0.28;
  tracks: string[] = [];
  folders: string[] = [];
  track = '';
  folder = '';
  playing = false;
  available = false;
  status = '正在查找音乐';
  photoIndex = 0;
  private context: common.UIAbilityContext | null = null;
  private player: media.AVPlayer | null = null;
  private trackIndex = 0;
  private notify: (() => void) | null = null;

  attach(context: common.UIAbilityContext, notify: () => void): void {
    this.context = context;
    this.notify = notify;
    this.seed();
    this.scan();
  }

  scan(): void {
    const roots = this.roots();
    this.photos = [];
    this.tracks = [];
    const names: string[] = [];
    for (let i = 0; i < roots.photos.length; i++) {
      const dir = roots.photos[i];
      ensureDir(dir);
      const files = listDir(dir).filter(isPhoto).sort();
      for (let j = 0; j < files.length; j++) {
        this.photos.push(`${dir}/${files[j]}`);
      }
      if (this.photos.length > 0) break;
    }
    for (let i = 0; i < roots.music.length; i++) {
      const dir = roots.music[i];
      ensureDir(dir);
      const entries = listDir(dir);
      for (let j = 0; j < entries.length; j++) {
        const name = entries[j];
        const full = `${dir}/${name}`;
        try {
          const stat = fileIo.statSync(full);
          if (stat.isDirectory()) {
            const tracks = listDir(full).filter(isTrack).sort();
            if (tracks.length > 0) {
              names.push(name);
              for (let k = 0; k < tracks.length; k++) this.tracks.push(`${full}/${tracks[k]}`);
            }
          } else if (isTrack(name)) {
            names.push('导入');
            this.tracks.push(full);
          }
        } catch (_) {}
      }
      if (this.tracks.length > 0) break;
    }
    this.folders = names;
    this.available = this.tracks.length > 0;
    if (this.photos.length === 0) this.cover = '';
    else this.setPhoto(this.photoIndex);
    if (!this.available) {
      this.track = '';
      this.folder = '';
      this.playing = false;
      this.status = '把专辑放入应用文件 octoooo/music';
    } else {
      if (this.trackIndex >= this.tracks.length) this.trackIndex = 0;
      this.applyTrack(false);
    }
    this.emit();
  }

  nextPhoto(): void {
    if (this.photos.length < 2) return;
    this.setPhoto(this.photoIndex + 1);
    this.emit();
  }

  toggle(): void {
    if (!this.available) return;
    if (this.playing) {
      try { this.player?.pause(); } catch (_) {}
      this.playing = false;
      this.status = '已暂停';
      this.emit();
      return;
    }
    this.playCurrent();
  }

  nextTrack(): void {
    if (!this.available) return;
    this.trackIndex = (this.trackIndex + 1) % this.tracks.length;
    this.playCurrent();
  }

  private setPhoto(index: number): void {
    this.photoIndex = ((index % this.photos.length) + this.photos.length) % this.photos.length;
    const rawPath = this.photos[this.photoIndex];
    try { this.cover = fileUri.getUriFromPath(rawPath); }
    catch (_) { this.cover = rawPath; }
    this.sampleCoverLuma(rawPath);
  }

  private sampleCoverLuma(path: string): void {
    try {
      const src = image.createImageSource(path);
      const opts: image.DecodingOptions = {
        desiredSize: { width: 16, height: 16 },
        desiredPixelFormat: image.PixelMapFormat.RGBA_8888
      };
      src.createPixelMap(opts).then((pm: image.PixelMap): void => {
        const buf = new ArrayBuffer(16 * 16 * 4);
        pm.readPixelsToBuffer(buf).then((): void => {
          const bytes = new Uint8Array(buf);
          let sum = 0;
          for (let i = 0; i < bytes.length; i += 4) {
            const r = bytes[i] / 255;
            const g = bytes[i + 1] / 255;
            const b = bytes[i + 2] / 255;
            const rl = r <= 0.04045 ? r / 12.92 : Math.pow((r + 0.055) / 1.055, 2.4);
            const gl = g <= 0.04045 ? g / 12.92 : Math.pow((g + 0.055) / 1.055, 2.4);
            const bl = b <= 0.04045 ? b / 12.92 : Math.pow((b + 0.055) / 1.055, 2.4);
            sum += 0.2126 * rl + 0.7152 * gl + 0.0722 * bl;
          }
          pm.release();
          src.release();
          if (this.photos.length > 0 && this.photos[this.photoIndex] === path) {
            this.coverLuma = sum / 256;
            this.emit();
          }
        }).catch((): void => { pm.release(); src.release(); });
      }).catch((): void => { src.release(); });
    } catch (_) {
      this.coverLuma = 0.28;
    }
  }

  private applyTrack(start: boolean): void {
    const path = this.tracks[this.trackIndex];
    const parts = path.split('/');
    this.track = parts[parts.length - 1];
    this.folder = parts.length > 1 ? parts[parts.length - 2] : '';
    this.status = start ? '正在播放' : '已暂停';
    if (start) this.playCurrent();
  }

  private playCurrent(): void {
    const path = this.tracks[this.trackIndex];
    const parts = path.split('/');
    this.track = parts[parts.length - 1];
    this.folder = parts.length > 1 ? parts[parts.length - 2] : '';
    media.createAVPlayer().then((player: media.AVPlayer): void => {
      try { this.player?.release(); } catch (_) {}
      this.player = player;
      player.on('stateChange', (state: string): void => {
        if (state === 'initialized') {
          player.prepare().catch((): void => { this.playing = false; this.status = '无法播放'; this.emit(); });
        } else if (state === 'prepared') {
          player.play().then((): void => { this.playing = true; this.status = '正在播放'; this.emit(); })
            .catch((): void => { this.playing = false; this.status = '无法播放'; this.emit(); });
        } else if (state === 'completed') {
          this.nextTrack();
        }
      });
      fileIo.open(path).then((file: fileIo.File): void => {
        player.url = `fd://${file.fd}`;
      }).catch((): void => {
        this.playing = false;
        this.status = '无法打开音频';
        this.emit();
      });
    }).catch((): void => {
      this.playing = false;
      this.status = '播放器不可用';
      this.emit();
    });
  }

  private roots(): LibraryRoots {
    const files = this.context?.filesDir ?? '';
    const out = new LibraryRoots();
    if (files.length > 0) {
      out.photos.push(`${files}/octoooo/photos`);
      out.music.push(`${files}/octoooo/music`);
    }
    out.photos.push('/storage/media/100/local/files/Docs/octoooo/photos');
    out.photos.push('/storage/media/100/local/files/Docs/Download/octoooo/photos');
    out.music.push('/storage/media/100/local/files/Docs/octoooo/music');
    out.music.push('/storage/media/100/local/files/Docs/Download/octoooo/music');
    return out;
  }

  private seed(): void {
    const ctx = this.context;
    if (ctx === null) return;
    const files = ctx.filesDir;
    if (files.length === 0) return;
    const marker = `${files}/octoooo/.seeded-v2`;
    try { if (fileIo.accessSync(marker)) return; } catch (_) {}
    const photoDir = `${files}/octoooo/photos`;
    const ambient = `${files}/octoooo/music/ambient`;
    const piano = `${files}/octoooo/music/piano`;
    ensureDir(photoDir);
    ensureDir(ambient);
    ensureDir(piano);
    const oldPhotos = listDir(photoDir).filter(isPhoto);
    for (let i = 0; i < oldPhotos.length; i++) {
      try { fileIo.unlinkSync(`${photoDir}/${oldPhotos[i]}`); } catch (_) {}
    }
    const seeds: string[] = ['athens.jpg', 'city-rises.jpg', 'dance.jpg', 'kandinsky.jpg', 'primavera.jpg', 'venus.jpg'];
    for (let i = 0; i < seeds.length; i++) {
      this.writeRaw(ctx, seeds[i], `${photoDir}/${seeds[i]}`);
    }
    this.writeRaw(ctx, 'blue-hour.wav', `${ambient}/blue-hour.wav`);
    this.writeRaw(ctx, 'gymnopedie.mp3', `${piano}/gymnopedie.mp3`);
    try {
      const file = fileIo.openSync(marker, fileIo.OpenMode.READ_WRITE | fileIo.OpenMode.CREATE);
      fileIo.closeSync(file);
    } catch (_) {}
  }

  private writeRaw(ctx: common.UIAbilityContext, name: string, dest: string): void {
    try { if (fileIo.accessSync(dest)) return; } catch (_) {}
    try {
      const bytes = ctx.resourceManager.getRawFileContentSync(name);
      const file = fileIo.openSync(dest, fileIo.OpenMode.WRITE_ONLY | fileIo.OpenMode.CREATE | fileIo.OpenMode.TRUNC);
      fileIo.writeSync(file.fd, bytes.buffer);
      fileIo.closeSync(file);
    } catch (_) {}
  }

  private emit(): void { this.notify?.(); }

  title(): string { return trackTitle(this.track); }
}
