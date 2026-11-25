"""Public clear-sky standby and local layout editor. No gateway/identity reads."""
from __future__ import annotations
import argparse
from copy import deepcopy
from datetime import datetime
import json
import math
import os
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

STOPS = [(0,'101c30','d6d2c4','070f1b'),(270,'203659','e4dbcf','102039'),
 (360,'c68769','252e39','6a5858'),(480,'83b9d0','303c42','426b81'),
 (720,'74b2d2','334249','396b87'),(900,'a2bbc5','3b4141','526f7b'),
 (1050,'c77e58','322e38','664b55'),(1140,'243e68','f2e2cf','101e37'),
 (1290,'132944','e6dac7','081629'),(1440,'101c30','d6d2c4','070f1b')]
DEFAULT = {'version':1,'celestial':False,'components':[
 {'type':'clock','x':70,'y':160,'w':326,'h':95},
 {'type':'date','x':90,'y':275,'w':286,'h':45}]}
WEEKDAYS = ('周一', '周二', '周三', '周四', '周五', '周六', '周日')
PRESENCE_CENTER_Y = 352
PRESENCE_MAX_W = 176
OBSIDIAN_IVORY = (240, 237, 232)
OBSIDIAN_MUTED = (173, 167, 160)
OBSIDIAN_COPPER_DOT = (229, 173, 145)

def rgb(value): return tuple(int(value[i:i+2],16) for i in (0,2,4))
def mix(a,b,t): return tuple(round(x*(1-t)+y*t) for x,y in zip(a,b))
def luma(c):
    v=[x/255/12.92 if x/255<=.04045 else ((x/255+.055)/1.055)**2.4 for x in c]
    return sum(x*y for x,y in zip(v,(.2126,.7152,.0722)))
def palette(minute):
    minute%=1440
    for a,b in zip(STOPS,STOPS[1:]):
        if a[0]<=minute<b[0]:
            t=(minute-a[0])/(b[0]-a[0]);sky,ink,earth=[mix(rgb(a[i]),rgb(b[i]),t) for i in (1,2,3)]
            x,y=luma(sky),luma(ink)
            if (max(x,y)+.05)/(min(x,y)+.05)<4.5: ink=(0,0,0) if x>.179 else (255,255,255)
            return sky,ink,earth

def validate(value):
    if not isinstance(value,dict) or value.get('version')!=1 or type(value.get('celestial')) is not bool: raise ValueError('Invalid layout')
    items=value.get('components')
    if not isinstance(items,list) or len(items)>2: raise ValueError('At most two public components')
    seen=set()
    for item in items:
        if not isinstance(item,dict) or item.get('type') not in ('clock','date') or item['type'] in seen: raise ValueError('Invalid component')
        seen.add(item['type'])
        if any(type(item.get(k)) is not int for k in ('x','y','w','h')): raise ValueError('Invalid geometry')
        x,y,w,h=(item[k] for k in ('x','y','w','h'))
        if w<140 or h<32 or w>350 or h>120: raise ValueError('Invalid size')
        if any((px-233)**2+(py-233)**2>213**2 for px in (x,x+w) for py in (y,y+h)): raise ValueError('Outside safe circle')
        if y<34: raise ValueError('Device status area is reserved')
    for a,b in zip(items,items[1:]):
        if a['x']<b['x']+b['w'] and b['x']<a['x']+a['w'] and a['y']<b['y']+b['h'] and b['y']<a['y']+a['h']: raise ValueError('Components overlap')
    return deepcopy(value)

def load(path):
    try:
        if path.stat().st_size>4096: raise ValueError('Oversized layout')
        return validate(json.loads(path.read_text(encoding='utf8')))
    except (OSError,ValueError,TypeError): return deepcopy(DEFAULT)

def save(path,value):
    value=validate(value);temp=path.with_suffix(path.suffix+'.tmp')
    temp.write_text(json.dumps(value,ensure_ascii=False,indent=2),encoding='utf8');os.replace(temp,path)

def _load_font(font_path, size, light=False):
    p = Path(font_path)
    if light:
        for candidate in (
            p.with_name('msyhl.ttc') if p.name.lower() == 'msyh.ttc' else None,
            p.with_name(p.stem + '-Light' + p.suffix),
        ):
            if candidate is not None and candidate.exists():
                return ImageFont.truetype(str(candidate), size)
    return ImageFont.truetype(str(p), size)

def obsidian_shift(minute: int) -> tuple[int, int]:
    theta = (int(minute) % 60) * (2.0 * math.pi / 60.0)
    return round(4.0 * math.cos(theta)), round(4.0 * math.sin(theta))

def lit_pixel_ratio(image: Image.Image) -> float:
    rgb_img = image.convert('RGB')
    total = rgb_img.width * rgb_img.height
    if total <= 0:
        return 0.0
    lit = sum(1 for px in rgb_img.get_flattened_data() if px != (0, 0, 0))
    return lit / total

def _draw_frameless_pill(image: Image.Image, center_y: int, max_w: int, fill, text_color, label: str, font_path):
    font_size = 22
    font = _load_font(font_path, font_size, light=False)
    probe = ImageDraw.Draw(image)
    while font_size > 16 and probe.textbbox((0, 0), label, font=font)[2] + 36 > max_w:
        font_size -= 1
        font = _load_font(font_path, font_size, light=False)
    tw = probe.textbbox((0, 0), label, font=font)[2]
    pw = min(max_w, max(120, int(round(tw)) + 36))
    ph = 42
    x1 = 233 - pw // 2
    y1 = center_y - ph // 2
    scale = 4
    layer = Image.new('RGBA', (pw * scale, ph * scale), (0, 0, 0, 0))
    ld = ImageDraw.Draw(layer)
    ld.rounded_rectangle((0, 0, pw * scale - 1, ph * scale - 1), radius=(ph * scale) // 2, fill=(*fill, 255))
    patch = layer.resize((pw, ph), Image.Resampling.LANCZOS)
    image.paste(patch, (x1, y1), patch)
    ImageDraw.Draw(image).text((233, center_y), label, font=font, fill=text_color, anchor='mm')
    return (x1, y1, x1 + pw, y1 + ph)

def render_obsidian(font_path, now=None, *, waiting_count=0, unread_count=0, gateway_ok=True):
    return render(
        font_path,
        now=now,
        waiting_count=waiting_count,
        unread_count=unread_count,
        gateway_ok=gateway_ok,
        obsidian=True,
    )

def render(font_path, value=None, now=None, *, waiting_count=0, unread_count=0, gateway_ok=True, obsidian=False):
    now = now or datetime.now()
    synced = now.year >= 2025
    clock_text = now.strftime('%H:%M') if synced else '--:--'
    date_text = f"{now.month:02d} / {now.day:02d} · {WEEKDAYS[now.weekday()]}" if synced else '等待校时'
    eff_waiting = max(0, int(waiting_count)) if gateway_ok else 0
    eff_unread = max(0, int(unread_count)) if gateway_ok else 0

    if obsidian:
        im = Image.new('RGB', (466, 466), (0, 0, 0))
        d = ImageDraw.Draw(im)
        dx, dy = obsidian_shift(now.minute if synced else 0)
        clock_font = _load_font(font_path, 88, light=True)
        date_font = _load_font(font_path, 24, light=False)
        d.text((233 + dx, 206 + dy), clock_text, font=clock_font, fill=OBSIDIAN_IVORY, anchor='mm')
        d.text((233 + dx, 278 + dy), date_text, font=date_font, fill=OBSIDIAN_MUTED, anchor='mm')
        if eff_waiting > 0 or eff_unread > 0:
            cx, cy = 233 + dx, 322 + dy
            d.ellipse((cx - 6, cy - 6, cx + 6, cy + 6), fill=OBSIDIAN_COPPER_DOT)
        return im

    value = validate(value or DEFAULT)
    m = (now.hour * 60 + now.minute) if synced else 0
    sky, ink, earth = palette(m)
    im = Image.new('RGB', (466, 466), sky)
    d = ImageDraw.Draw(im)
    # Legacy celestial settings remain readable; round standby no longer draws sun/moon.
    horizon = [(x, round((.76 + .16 * ((x / 466 - .5) / .5) ** 2) * 466)) for x in range(467)]
    d.polygon(horizon + [(466, 466), (0, 466)], fill=earth)
    d.line(horizon, fill=mix(earth, ink, 0.22), width=1)
    for item in value['components']:
        is_clock = item['type'] == 'clock'
        text = clock_text if is_clock else date_text
        size = min(item['h'] - 4, 92 if is_clock else 28)
        font = _load_font(font_path, size, light=is_clock)
        while d.textbbox((0, 0), text, font=font)[2] > item['w'] - 8 and size > 12:
            size -= 1
            font = _load_font(font_path, size, light=is_clock)
        d.text((item['x'] + item['w'] / 2, item['y'] + item['h'] / 2), text, font=font, fill=ink, anchor='mm')
    if eff_waiting > 0:
        earth_light = luma(earth) > 0.18
        pill_fill = (166, 83, 54) if earth_light else (217, 154, 124)
        pill_ink = (255, 255, 255) if earth_light else (32, 35, 32)
        _draw_frameless_pill(im, PRESENCE_CENTER_Y, PRESENCE_MAX_W, pill_fill, pill_ink, f"● {eff_waiting} 待确认", font_path)
    elif eff_unread > 0:
        pill_fill = mix(earth, ink, 0.20)
        fl, il = luma(pill_fill), luma(ink)
        pill_ink = ink if (max(fl, il) + .05) / (min(fl, il) + .05) >= 4.5 else ((0, 0, 0) if fl > .179 else (255, 255, 255))
        _draw_frameless_pill(im, PRESENCE_CENTER_Y, PRESENCE_MAX_W, pill_fill, pill_ink, f"⟋ {eff_unread} 待阅", font_path)
    return im

def editor(path,font):
    import tkinter as tk
    from tkinter import messagebox
    from PIL import ImageTk
    app=tk.Tk();app.title('Anyvia · 微雪圆屏布局');value=load(path);selected=0;start=None
    canvas=tk.Canvas(app,width=466,height=466);canvas.pack();status=tk.StringVar(value='拖动组件；保存后圆屏自动更新。')
    def draw():
        canvas.photo=ImageTk.PhotoImage(render(font,value));canvas.delete('all');canvas.create_image(0,0,image=canvas.photo,anchor='nw')
        for i,c in enumerate(value['components']):canvas.create_rectangle(c['x'],c['y'],c['x']+c['w'],c['y']+c['h'],outline='#ab7454' if i==selected else '#80909b',width=2)
    def press(e):
        nonlocal selected,start
        start=None
        for i,c in enumerate(value['components']):
            if c['x']<=e.x<=c['x']+c['w'] and c['y']<=e.y<=c['y']+c['h']: selected=i;start=(e.x,e.y,c['x'],c['y']);break
        draw()
    def move(e):
        if start is None:return
        candidate=deepcopy(value);c=candidate['components'][selected];c['x']=start[2]+e.x-start[0];c['y']=start[3]+e.y-start[1]
        try:validate(candidate)
        except ValueError:return
        value.update(candidate);draw()
    def resize(delta):
        if not value['components']:return
        candidate=deepcopy(value);c=candidate['components'][selected];c['w']+=delta*2;c['h']+=delta
        try:validate(candidate)
        except ValueError as error:status.set(str(error));return
        value.update(candidate);draw()
    def toggle(kind):
        nonlocal selected
        candidate=deepcopy(value);items=candidate['components']
        if any(c['type']==kind for c in items):candidate['components']=[c for c in items if c['type']!=kind]
        else:items.append(deepcopy(next(c for c in DEFAULT['components'] if c['type']==kind)))
        try:validate(candidate)
        except ValueError:status.set('默认位置与现有组件重叠，请先移开。');return
        value.update(candidate);selected=0;draw()
    def commit():
        try:save(path,value);status.set('已保存，圆屏将在下一帧更新。')
        except (OSError,ValueError) as error:messagebox.showerror('保存失败',str(error))
    canvas.bind('<Button-1>',press);canvas.bind('<B1-Motion>',move)
    row=tk.Frame(app);row.pack()
    for label,callback in [('时间',lambda:toggle('clock')),('日期',lambda:toggle('date')),('−',lambda:resize(-8)),('+',lambda:resize(8)),('保存',commit)]:tk.Button(row,text=label,command=callback).pack(side='left')
    tk.Label(app,textvariable=status).pack();draw();app.mainloop()

if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--layout',type=Path,required=True);p.add_argument('--font',type=Path,required=True)
    args=p.parse_args();editor(args.layout,args.font)
