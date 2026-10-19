import { preferences } from '@kit.ArkData';
import { common } from '@kit.AbilityKit';

class Part {
  type: string = 'clock'; x: number = 0.15; y: number = 0.25; w: number = 0.7; h: number = 0.22;
  enabled: boolean = true;
  constructor(type: string, y: number, h: number) { this.type = type; this.y = y; this.h = h; }
}
class Layout {
  version: number = 1; celestial: boolean = true;
  parts: Part[] = [new Part('clock', 0.25, 0.22), new Part('date', 0.51, 0.07), new Part('weather', 0.63, 0.07)];
}
class Sky {
  sky: string = '#101c30'; ink: string = '#d6d2c4'; earth: string = '#070f1b';
  constructor(sky: string, ink: string, earth: string) { this.sky = sky; this.ink = ink; this.earth = earth; }
}
const MINUTES: number[] = [0,270,360,480,720,900,1050,1140,1290,1440];
const SKIES: number[] = [0x101c30,0x203659,0xc68769,0x83b9d0,0x74b2d2,0xa2bbc5,0xc77e58,0x243e68,0x132944,0x101c30];
const INKS: number[] = [0xd6d2c4,0xe4dbcf,0x252e39,0x303c42,0x334249,0x3b4141,0x322e38,0xf2e2cf,0xe6dac7,0xd6d2c4];
const EARTH: number[] = [0x070f1b,0x102039,0x6a5858,0x426b81,0x396b87,0x526f7b,0x664b55,0x101e37,0x081629,0x070f1b];
function blend(a: number,b: number,t: number): string {
  let c = 0;
  for (let s = 0; s <= 16; s += 8) c |= Math.round(((a >> s)&255)*(1-t)+((b >> s)&255)*t) << s;
  return '#' + c.toString(16).padStart(6,'0');
}
function luma(hex: string): number {
  const c = Number.parseInt(hex.slice(1),16); const v: number[] = [];
  for (let s = 16; s >= 0; s -= 8) { const x = ((c >> s)&255)/255; v.push(x <= 0.04045 ? x/12.92 : Math.pow((x+0.055)/1.055,2.4)); }
  return v[0]*0.2126+v[1]*0.7152+v[2]*0.0722;
}
function palette(m: number): Sky {
  let i = 0; while (i < 8 && m >= MINUTES[i+1]) i++;
  const t = (m-MINUTES[i])/(MINUTES[i+1]-MINUTES[i]);
  const p = new Sky(blend(SKIES[i],SKIES[i+1],t),blend(INKS[i],INKS[i+1],t),blend(EARTH[i],EARTH[i+1],t));
  const x = luma(p.sky); const y = luma(p.ink);
  if ((Math.max(x,y)+0.05)/(Math.min(x,y)+0.05)<4.5) p.ink = x > 0.179 ? '#000000' : '#FFFFFF';
  return p;
}
function valid(v: Layout): boolean {
  if (v.version !== 1 || typeof v.celestial !== 'boolean' || !Array.isArray(v.parts) || v.parts.length !== 3) return false;
  for (let i = 0; i < v.parts.length; i++) {
    const p = v.parts[i];
    if (p.type !== ['clock','date','weather'][i] || typeof p.enabled !== 'boolean' ||
      ![p.x,p.y,p.w,p.h].every((n: number): boolean => Number.isFinite(n)) ||
      p.x < 0.04 || p.y < 0.05 || p.w < 0.2 || p.h < 0.05 || p.x+p.w > 0.96 || p.y+p.h > 0.78) return false;
  }
  return true;
}

@Component
export struct AmbientStandby {
  @Prop editOnOpen: boolean = false;
  @Prop clock: string = '--:--';
  @Prop date: string = '';
  @Prop weather: string = '';
  onExit: () => void = (): void => {};
  @State private canvasW: number = 600;
  @State private canvasH: number = 800;
  @State private minute: number = 0;
  @State private layout: Layout = new Layout();
  @State private editing: boolean = false;
  @State private controls: boolean = false;
  @State private selected: number = 0;
  @State private error: string = '';
  private left: boolean = false;
  private saved: string = '';
  private dragX: number = 0;
  private dragY: number = 0;
  private touched: number = 0;
  private timer: number = -1;
  private store: preferences.Preferences | null = null;

  aboutToAppear(): void {
    if (this.editOnOpen) this.begin();
    this.tick();
    this.timer = setInterval((): void => { this.tick(); },1000);
    preferences.getPreferences(getContext(this) as common.UIAbilityContext,'octoooo').then((s: preferences.Preferences): void => {
      this.store = s;
      try { const raw = s.getSync('ambient-layout-v1','') as string; if (raw.length > 0 && raw.length < 4096) { const v = JSON.parse(raw) as Layout; if (valid(v)) { this.layout = v; if (this.editOnOpen) this.saved = raw; } } } catch (_) {}
    }).catch((): void => {});
  }
  aboutToDisappear(): void { if (this.timer >= 0) clearInterval(this.timer); }
  private leave(): void { if (!this.left) { this.left = true; this.onExit(); } }
  private tick(): void {
    const now = new Date(); this.minute = now.getHours()*60+now.getMinutes();
    if (!this.editing && Date.now()-this.touched > 10000) this.controls = false;
  }
  private reveal(): void { this.controls = true; this.touched = Date.now(); }
  private sky(): Sky { return palette(this.minute); }
  private sun(): boolean { return this.minute >= 360 && this.minute < 1080; }
  private orbit(): number { return (this.sun() ? this.minute-360 : (this.minute+360)%1440)/720; }
  private orbX(): number { return 0.08+0.84*this.orbit(); }
  private radius(): number { return Math.min(this.canvasW,this.canvasH)*0.065; }
  private orbY(): number { return (0.76+0.16*Math.pow((this.orbX()-0.5)/0.5,2)-Math.sin(Math.PI*this.orbit())*0.52)*this.canvasH+this.radius()*0.36; }
  private horizon(): string { return `M 0 ${this.canvasH*0.92} Q ${this.canvasW/2} ${this.canvasH*0.60} ${this.canvasW} ${this.canvasH*0.92} L ${this.canvasW} ${this.canvasH} L 0 ${this.canvasH} Z`; }
  private text(p: Part): string { return p.type === 'clock' ? this.clock : p.type === 'date' ? this.date : this.weather || (this.editing ? '天气暂无数据' : ''); }
  private change(x: number,y: number,w: number,h: number): void {
    const v = JSON.parse(JSON.stringify(this.layout)) as Layout; const p = v.parts[this.selected];
    p.w = Math.max(0.2,Math.min(0.92,w)); p.h = Math.max(0.05,Math.min(0.35,h));
    p.x = Math.max(0.04,Math.min(0.96-p.w,x)); p.y = Math.max(0.05,Math.min(0.78-p.h,y));
    if (valid(v)) this.layout = v;
  }
  private begin(): void { this.saved = JSON.stringify(this.layout); this.editing = true; this.error = ''; }
  private commit(): void {
    if (!this.store) { this.error = '存储未就绪，请重试'; return; }
    try {
      this.store.putSync('ambient-layout-v1',JSON.stringify(this.layout));
      this.store.flush().then((): void => { this.editing = false; this.leave(); }).catch((): void => { this.error = '保存失败，请重试'; });
    } catch (_) { this.error = '保存失败，请重试'; }
  }
  private toggle(): void { const v = JSON.parse(JSON.stringify(this.layout)) as Layout; v.parts[this.selected].enabled = !v.parts[this.selected].enabled; this.layout = v; }
  private celestial(): void { const v = JSON.parse(JSON.stringify(this.layout)) as Layout; v.celestial = !v.celestial; this.layout = v; }

  build() {
    Stack({ alignContent: Alignment.TopStart }) {
      Column().width('100%').height('100%').backgroundColor(this.sky().sky)
      if (this.layout.celestial) {
        Circle().width(this.radius()*2).height(this.radius()*2).fill(this.sun() ? '#FFE1AA' : '#D9E1E9')
          .position({ x: this.orbX()*this.canvasW-this.radius(), y: this.orbY()-this.radius() })
      }
      Path().width('100%').height('100%').commands(this.horizon()).fill(this.sky().earth)
      ForEach(this.layout.parts, (p: Part,index: number) => {
        if (p.enabled) {
          Text(this.text(p)).fontSize(p.type === 'clock' ? Math.min(this.canvasW*p.w/3.2,this.canvasH*p.h*0.8,150) : Math.min(24,this.canvasW*0.04))
            .fontWeight(p.type === 'clock' ? FontWeight.Lighter : FontWeight.Normal).fontColor(this.sky().ink)
            .textAlign(TextAlign.Center).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
            .width(this.canvasW*p.w).height(this.canvasH*p.h).position({ x: this.canvasW*p.x, y: this.canvasH*p.y })
            .border({ width: this.editing ? 1 : 0, color: this.selected === index ? '#9B735A' : '#88939D', radius: 12 })
            .onClick((): void => { if (this.editing) this.selected = index; else this.leave(); })
            .gesture(PanGesture().onActionStart((): void => { this.selected = index; this.dragX = p.x; this.dragY = p.y; })
              .onActionUpdate((e: GestureEvent): void => { if (this.editing) this.change(this.dragX+e.offsetX/this.canvasW,this.dragY+e.offsetY/this.canvasH,p.w,p.h); }))
        }
      }, (p: Part): string => p.type)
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
            Button('−').onClick((): void => { const p = this.layout.parts[this.selected]; this.change(p.x,p.y,p.w-0.04,p.h-0.02); })
            Button('+').onClick((): void => { const p = this.layout.parts[this.selected]; this.change(p.x,p.y,p.w+0.04,p.h+0.02); })
            Button('取消').onClick((): void => { this.layout = JSON.parse(this.saved) as Layout; this.editing = false; this.leave(); })
            Button('保存').onClick((): void => { this.commit(); })
          }
          Text(this.error || '选中组件后拖动；保存布局后长期保留').fontSize(13).fontColor(this.sky().ink)
        }.width('100%').position({ x: 0, y: this.canvasH*0.8 })
      } else if (this.controls) {
        Row() {
          Button('布局').onClick((): void => { this.begin(); })
          Blank()
          Button('进入 Anyvia').onClick((): void => { this.leave(); })
        }.width('92%').position({ x: this.canvasW*0.04, y: this.canvasH*0.86 })
      }
    }.width('100%').height('100%').clip(true).onClick((): void => { if (!this.editing) this.leave(); })
      .onAreaChange((_: Area,a: Area): void => { this.canvasW = Number(a.width); this.canvasH = Number(a.height); })
  }
}
