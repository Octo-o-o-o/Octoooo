import { preferences } from '@kit.ArkData';
import { common } from '@kit.AbilityKit';

class Part {
  type: string = 'clock';
  x: number = 0.15;
  y: number = 0.24;
  w: number = 0.7;
  h: number = 0.22;
  enabled: boolean = true;
  constructor(type: string, y: number, h: number) {
    this.type = type;
    this.y = y;
    this.h = h;
  }
}

class Layout {
  version: number = 1;
  celestial: boolean = false;
  parts: Part[] = [
    new Part('clock', 0.24, 0.22),
    new Part('date', 0.49, 0.07),
    new Part('weather', 0.57, 0.07)
  ];
}

class Sky {
  sky: string = '#101c30';
  ink: string = '#d6d2c4';
  earth: string = '#070f1b';
  constructor(sky: string, ink: string, earth: string) {
    this.sky = sky;
    this.ink = ink;
    this.earth = earth;
  }
}

const MINUTES: number[] = [0, 270, 360, 480, 720, 900, 1050, 1140, 1290, 1440];
const SKIES: number[] = [0x101c30, 0x203659, 0xc68769, 0x83b9d0, 0x74b2d2, 0xa2bbc5, 0xc77e58, 0x243e68, 0x132944, 0x101c30];
const INKS: number[] = [0xd6d2c4, 0xe4dbcf, 0x252e39, 0x303c42, 0x334249, 0x3b4141, 0x322e38, 0xf2e2cf, 0xe6dac7, 0xd6d2c4];
const EARTH: number[] = [0x070f1b, 0x102039, 0x6a5858, 0x426b81, 0x396b87, 0x526f7b, 0x664b55, 0x101e37, 0x081629, 0x070f1b];

function blend(a: number, b: number, t: number): string {
  let c = 0;
  for (let s = 0; s <= 16; s += 8) {
    c |= Math.round(((a >> s) & 255) * (1 - t) + ((b >> s) & 255) * t) << s;
  }
  return '#' + c.toString(16).padStart(6, '0');
}

function luma(hex: string): number {
  const c = Number.parseInt(hex.slice(1), 16);
  const v: number[] = [];
  for (let s = 16; s >= 0; s -= 8) {
    const x = ((c >> s) & 255) / 255;
    v.push(x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4));
  }
  return v[0] * 0.2126 + v[1] * 0.7152 + v[2] * 0.0722;
}

function palette(m: number): Sky {
  let i = 0;
  while (i < 8 && m >= MINUTES[i + 1]) i++;
  const t = (m - MINUTES[i]) / (MINUTES[i + 1] - MINUTES[i]);
  const p = new Sky(blend(SKIES[i], SKIES[i + 1], t), blend(INKS[i], INKS[i + 1], t), blend(EARTH[i], EARTH[i + 1], t));
  const x = luma(p.sky);
  const y = luma(p.ink);
  if ((Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) < 4.5) {
    p.ink = x > 0.179 ? '#000000' : '#FFFFFF';
  }
  return p;
}

function valid(v: Layout): boolean {
  if (v.version !== 1 || typeof v.celestial !== 'boolean' || !Array.isArray(v.parts) || v.parts.length !== 3) return false;
  for (let i = 0; i < v.parts.length; i++) {
    const p = v.parts[i];
    if (p.type !== ['clock', 'date', 'weather'][i] || typeof p.enabled !== 'boolean' ||
      ![p.x, p.y, p.w, p.h].every((n: number): boolean => Number.isFinite(n)) ||
      p.x < 0.04 || p.y < 0.05 || p.w < 0.2 || p.h < 0.05 || p.x + p.w > 0.96 || p.y + p.h > 0.78) return false;
  }
  return true;
}

@Component
export struct AmbientStandby {
  @Prop @Watch('onEditPropChange') editOnOpen: boolean = false;
  @Prop clock: string = '--:--';
  @Prop date: string = '';
  @Prop weather: string = '';
  @Prop unreadCount: number = 0;
  @Prop waitingCount: number = 0;
  @Prop authorized: boolean = false;
  @Prop offline: boolean = false;
  onExit: () => void = (): void => {};
  onOpenInbox: () => void = (): void => {};
  onToggleCompanion: () => void = (): void => {};
  @State private canvasW: number = 600;
  @State private canvasH: number = 800;
  @State private minute: number = 0;
  @State private synced: boolean = true;
  @State private layout: Layout = new Layout();
  @State private editing: boolean = false;
  @State private controls: boolean = false;
  @State private selected: number = 0;
  @State private error: string = '';
  private lastActionAt: number = 0;
  private saved: string = '';
  private dragX: number = 0;
  private dragY: number = 0;
  private touched: number = 0;
  private timer: number = -1;
  private hideTimer: number = -1;
  private store: preferences.Preferences | null = null;

  private onEditPropChange(): void {
    if (this.editOnOpen && !this.editing) this.begin();
  }

  aboutToAppear(): void {
    if (this.editOnOpen) this.begin();
    this.tick();
    this.timer = setInterval((): void => { this.tick(); }, 10000);
    preferences.getPreferences(getContext(this) as common.UIAbilityContext, 'octoooo').then((s: preferences.Preferences): void => {
      this.store = s;
      try {
        const raw = s.getSync('ambient-layout-v1', '') as string;
        if (raw.length > 0 && raw.length < 4096) {
          const v = JSON.parse(raw) as Layout;
          if (valid(v)) {
            this.layout = v;
            if (this.editOnOpen) this.saved = raw;
          }
        }
      } catch (_) {}
    }).catch((): void => {});
  }

  aboutToDisappear(): void {
    if (this.timer >= 0) clearInterval(this.timer);
    if (this.hideTimer >= 0) clearTimeout(this.hideTimer);
  }

  private guardAction(): boolean {
    const now = Date.now();
    if (now - this.lastActionAt < 300) return false;
    this.lastActionAt = now;
    return true;
  }

  private leave(): void {
    if (this.guardAction()) this.onExit();
  }

  private openInboxDirect(): void {
    if (this.guardAction()) this.onOpenInbox();
  }

  private tick(): void {
    const now = new Date();
    const isSynced = now.getFullYear() >= 2025;
    if (isSynced !== this.synced) this.synced = isSynced;
    const nextMinute = now.getHours() * 60 + now.getMinutes();
    if (nextMinute !== this.minute) this.minute = nextMinute;
    if (!this.editing && this.controls && Date.now() - this.touched > 10000) this.controls = false;
  }

  private reveal(): void {
    this.controls = !this.controls;
    this.touched = Date.now();
    if (this.hideTimer >= 0) clearTimeout(this.hideTimer);
    if (this.controls) {
      this.hideTimer = setTimeout((): void => {
        if (!this.editing) this.controls = false;
      }, 10000);
    }
  }

  private sky(): Sky { return palette(this.minute); }
  private darkSky(): boolean { return luma(this.sky().sky) < 0.24; }
  private sun(): boolean { return this.minute >= 360 && this.minute < 1080; }
  private orbit(): number { return (this.sun() ? this.minute - 360 : (this.minute + 360) % 1440) / 720; }
  private orbX(): number { return 0.08 + 0.84 * this.orbit(); }
  private radius(): number { return Math.min(this.canvasW, this.canvasH) * 0.065; }
  private orbY(): number {
    return (0.76 + 0.16 * Math.pow((this.orbX() - 0.5) / 0.5, 2) - Math.sin(Math.PI * this.orbit()) * 0.52) * this.canvasH + this.radius() * 0.36;
  }
  private horizon(): string {
    return `M 0 ${this.canvasH * 0.92} Q ${this.canvasW / 2} ${this.canvasH * 0.60} ${this.canvasW} ${this.canvasH * 0.92} L ${this.canvasW} ${this.canvasH} L 0 ${this.canvasH} Z`;
  }
  private horizonCrest(): string {
    return `M 0 ${this.canvasH * 0.92} Q ${this.canvasW / 2} ${this.canvasH * 0.60} ${this.canvasW} ${this.canvasH * 0.92}`;
  }
  private crestStroke(): string {
    return luma(this.sky().sky) > 0.30 ? '#47FFFFFF' : '#33E6DAC7';
  }
  private clockText(): string {
    if (!this.synced) return '--:--';
    if (this.clock.length > 0 && this.clock !== '--:--') return this.clock;
    const h = Math.floor(this.minute / 60);
    const m = this.minute % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }
  private dateText(): string {
    const base = !this.synced ? '等待校时' : this.date.trim();
    if (!this.authorized && this.offline) {
      return base.length > 0 ? `${base} · 等待重连` : '等待重连';
    }
    return base;
  }
  private weatherDisplay(): string {
    const trimmed = this.weather.trim();
    if (!this.synced) return this.editing ? '天气暂无数据' : '';
    if (trimmed.length > 0) return trimmed;
    return this.editing ? '天气暂无数据' : '';
  }
  private partVisible(p: Part): boolean {
    if (!p.enabled) return false;
    if (this.editing) return true;
    if (p.type === 'weather') return this.synced && this.weather.trim().length > 0;
    if (p.type === 'date') return this.dateText().length > 0;
    return true;
  }
  private text(p: Part): string {
    if (p.type === 'clock') return this.clockText();
    if (p.type === 'date') return this.dateText();
    return this.weatherDisplay();
  }
  private presenceY(): number {
    let bottom = 0.56;
    for (let i = 0; i < this.layout.parts.length; i++) {
      const p = this.layout.parts[i];
      if (this.partVisible(p) && p.y + p.h > bottom) bottom = p.y + p.h;
    }
    return Math.min(0.76, bottom + 0.025) * this.canvasH;
  }
  private change(x: number, y: number, w: number, h: number): void {
    const v = JSON.parse(JSON.stringify(this.layout)) as Layout;
    const p = v.parts[this.selected];
    p.w = Math.max(0.2, Math.min(0.92, w));
    p.h = Math.max(0.05, Math.min(0.35, h));
    p.x = Math.max(0.04, Math.min(0.96 - p.w, x));
    p.y = Math.max(0.05, Math.min(0.78 - p.h, y));
    if (valid(v)) this.layout = v;
  }
  private begin(): void {
    this.saved = JSON.stringify(this.layout);
    this.editing = true;
    this.controls = false;
    this.error = '';
  }
  private commit(): void {
    if (!this.store) {
      this.error = '存储未就绪，请重试';
      return;
    }
    try {
      this.store.putSync('ambient-layout-v1', JSON.stringify(this.layout));
      this.store.flush().then((): void => {
        this.editing = false;
        if (this.editOnOpen) this.leave();
      }).catch((): void => { this.error = '保存失败，请重试'; });
    } catch (_) {
      this.error = '保存失败，请重试';
    }
  }
  private toggle(): void {
    const v = JSON.parse(JSON.stringify(this.layout)) as Layout;
    v.parts[this.selected].enabled = !v.parts[this.selected].enabled;
    this.layout = v;
  }
  private celestial(): void {
    const v = JSON.parse(JSON.stringify(this.layout)) as Layout;
    v.celestial = !v.celestial;
    this.layout = v;
  }

  build() {
    Stack({ alignContent: Alignment.TopStart }) {
      Column().width('100%').height('100%').backgroundColor(this.sky().sky)
      if (this.layout.celestial) {
        Circle().width(this.radius() * 2).height(this.radius() * 2).fill(this.sun() ? '#FFE1AA' : '#D9E1E9')
          .position({ x: this.orbX() * this.canvasW - this.radius(), y: this.orbY() - this.radius() })
      }
      Path().width('100%').height('100%').commands(this.horizon()).fill(this.sky().earth)
      Path().width('100%').height('100%').commands(this.horizonCrest()).fillOpacity(0).stroke(this.crestStroke()).strokeWidth(1.5)
      ForEach(this.layout.parts, (p: Part, index: number) => {
        if (this.partVisible(p)) {
          Text(this.text(p))
            .fontSize(p.type === 'clock' ? Math.min(this.canvasW * p.w / 3.1, this.canvasH * p.h * 0.82, 156) : Math.min(24, Math.max(15, this.canvasW * 0.036)))
            .fontWeight(p.type === 'clock' ? FontWeight.Lighter : FontWeight.Normal)
            .fontFeature('"tnum" 1')
            .fontColor(this.sky().ink)
            .textAlign(TextAlign.Center)
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
            .width(this.canvasW * p.w)
            .height(this.canvasH * p.h)
            .position({ x: this.canvasW * p.x, y: this.canvasH * p.y })
            .border({ width: this.editing ? 1 : 0, color: this.selected === index ? '#9B735A' : '#88939D', radius: 12 })
            .onClick((): void => {
              if (this.editing) this.selected = index;
              else this.leave();
            })
            .gesture(PanGesture().onActionStart((): void => {
              this.selected = index;
              this.dragX = p.x;
              this.dragY = p.y;
            }).onActionUpdate((e: GestureEvent): void => {
              if (this.editing) this.change(this.dragX + e.offsetX / this.canvasW, this.dragY + e.offsetY / this.canvasH, p.w, p.h);
            }))
        }
      }, (p: Part): string => p.type)

      if (!this.editing && this.authorized && this.waitingCount > 0) {
        Row() {
          Text('● 等待你确认 · ' + this.waitingCount)
            .fontSize(15)
            .fontWeight(FontWeight.Medium)
            .fontFeature('"tnum" 1')
            .fontColor('#FFFFFF')
            .maxLines(1)
            .padding({ left: 18, right: 18, top: 9, bottom: 9 })
            .backgroundColor('#A65336')
            .borderRadius(999)
            .onClick((): void => { this.openInboxDirect(); })
            .id('standby-waiting-pill')
        }.width('100%').justifyContent(FlexAlign.Center).position({ x: 0, y: this.presenceY() })
      } else if (!this.editing && this.authorized && this.unreadCount > 0) {
        Row() {
          Text('⟋ ' + this.unreadCount + ' 项待查看')
            .fontSize(14)
            .fontWeight(FontWeight.Medium)
            .fontFeature('"tnum" 1')
            .fontColor(this.darkSky() ? '#F0EDE8' : this.sky().ink)
            .maxLines(1)
            .padding({ left: 16, right: 16, top: 8, bottom: 8 })
            .backgroundColor(this.darkSky() ? '#33E5AD91' : '#22262321')
            .borderRadius(999)
            .onClick((): void => { this.openInboxDirect(); })
            .id('standby-unread-pill')
        }.width('100%').justifyContent(FlexAlign.Center).position({ x: 0, y: this.presenceY() })
      }

      if (this.editing) {
        Column({ space: 8 }) {
          Row({ space: 8 }) {
            Button('时间').onClick((): void => { this.selected = 0; })
            Button('日期').onClick((): void => { this.selected = 1; })
            Button('天气').onClick((): void => { this.selected = 2; })
            Button('日月').onClick((): void => { this.celestial(); })
          }
          Row({ space: 8 }) {
            Button(this.layout.parts[this.selected].enabled ? '隐藏' : '添加').onClick((): void => { this.toggle(); })
            Button('−').onClick((): void => {
              const p = this.layout.parts[this.selected];
              this.change(p.x, p.y, p.w - 0.04, p.h - 0.02);
            })
            Button('+').onClick((): void => {
              const p = this.layout.parts[this.selected];
              this.change(p.x, p.y, p.w + 0.04, p.h + 0.02);
            })
            Button('取消').onClick((): void => {
              this.layout = JSON.parse(this.saved) as Layout;
              this.editing = false;
              if (this.editOnOpen) this.leave();
            })
            Button('保存').onClick((): void => { this.commit(); })
          }
          Text(this.error || '选中组件后拖动；保存布局后长期保留').fontSize(13).fontColor(this.sky().ink)
        }.width('100%').position({ x: 0, y: this.canvasH * 0.78 })
      } else {
        Row({ space: 12 }) {
          Blank()
          if (this.controls) {
            Text('布局')
              .fontSize(13)
              .fontWeight(FontWeight.Medium)
              .fontColor(this.sky().ink)
              .opacity(0.76)
              .padding({ left: 10, right: 10, top: 8, bottom: 8 })
              .onClick((): void => { this.begin(); })
              .id('standby-layout-btn')
          }
          Text('伴侣')
            .fontSize(13)
            .fontWeight(FontWeight.Medium)
            .fontColor(this.sky().ink)
            .opacity(this.controls ? 0.80 : 0.44)
            .padding({ left: 10, right: 10, top: 8, bottom: 8 })
            .onClick((): void => { this.onToggleCompanion(); })
            .id('standby-minimal-toggle')
          Text('···')
            .fontSize(14)
            .fontColor(this.sky().ink)
            .opacity(this.controls ? 0.80 : 0.38)
            .padding({ left: 8, right: 8, top: 8, bottom: 8 })
            .onClick((): void => { this.reveal(); })
            .id('standby-controls-reveal')
        }.width('100%').padding({ left: 20, right: 20, top: 14 }).alignItems(VerticalAlign.Center)
      }
    }
    .width('100%')
    .height('100%')
    .clip(true)
    .onClick((): void => { if (!this.editing) this.leave(); })
    .onAreaChange((_: Area, a: Area): void => {
      this.canvasW = Math.max(1, Number(a.width));
      this.canvasH = Math.max(1, Number(a.height));
    })
  }
}
